import { pairedBook, receiveSnapshot, savedEvent, storageKey, temporaryOnly } from './notebook';
import { channel } from './sync-crypto';
import { readKeys } from './sync-keys';
import type { Conflict, Pair } from './sync-state';

type Controls = {
	paired?: (pair?: Pair) => void;
	conflict?: (item?: Conflict, choose?: (useRemote: boolean) => void) => void;
};
const waiting = 'Waiting for your other device. Open the notebook or songbook there.';

// A single outstanding receive per visible page. The HTTPS relay joins a
// sender and receiver even when browsers cannot establish a direct connection.
async function transfer(address: string, signal: AbortSignal, packet?: ArrayBuffer) {
	const response = await fetch('https://ppng.io/' + address, {
		method: packet ? 'POST' : 'GET', body: packet, signal, cache: 'no-store',
		credentials: 'omit', referrerPolicy: 'no-referrer', redirect: 'error',
	});
	if (!response.ok || !response.body) throw new Error('Relay unavailable.');
	const stream = response.body.getReader();
	const chunks = [];
	let size = 0;
	for (;;) {
		const { done, value } = await stream.read();
		if (done) break;
		size += value.byteLength;
		if (size > 20 * 1024 * 1024) {
			await stream.cancel();
			throw new Error('Message too large.');
		}
		chunks.push(value);
	}
	return new Blob(chunks).arrayBuffer();
}

type Session = {
	signal: AbortSignal;
	report: (text: string) => void;
	conflict: Controls['conflict'];
	failed: () => void;
	verified: () => void;
	invalid: () => void;
};

async function exchange(pair: Pair, key: ReturnType<typeof channel>, session: Session) {
	const { signal, report, conflict, failed, verified, invalid } = session;
	const outgoing = await key.address(pair.side);
	const incoming = await key.address(pair.side === 0 ? 1 : 0);
	const challenge = crypto.randomUUID();
	let destination = '';
	let sent = 0;
	let received = 0;
	let sending = false;
	let queued = false;
	let requestReply = false;
	let timeout: number | undefined;
	signal.addEventListener('abort', () => clearTimeout(timeout), { once: true });

	// Serialize writes and coalesce edits while a transfer is in progress.
	async function send(reply: boolean) {
		if (signal.aborted) return;
		requestReply ||= reply;
		if (sending) {
			queued = true;
			return;
		}
		sending = true;
		try {
			const local = pairedBook();
			if (!local || local.pair.manual || local.pair.slot !== pair.slot) return invalid();
			const message = destination
				? { from: challenge, to: destination, seq: ++sent, requestReply, state: local.state }
				: { hello: challenge };
			if (requestReply) {
				clearTimeout(timeout);
				timeout = window.setTimeout(failed, 45000);
			}
			requestReply = false;
			const packet = await key.seal(message);
			if (!signal.aborted) await transfer(outgoing, signal, packet);
		} catch { failed(); }
		finally {
			sending = false;
			if (queued && !signal.aborted) {
				queued = false;
				void send(false);
			}
		}
	}

	function apply(remote: unknown, seq: number, reply: boolean, choice?: Parameters<typeof receiveSnapshot>[2]) {
		if (signal.aborted || received !== seq) return;
		try {
			const result = receiveSnapshot(pair, remote, choice);
			if (result.changed || reply) void send(false);
			const item = result.conflicts[0];
			conflict?.(item, useRemote => apply(remote, seq, false, {
				field: item.field, useRemote, expected: result.state,
			}));
			if (item) report('Choose which edit to keep in My notebook → Device sync.');
			else if (result.matches) report('Synced with your other device.');
			else report('Syncing…');
		} catch { invalid(); }
	}

	// Bind updates to a fresh challenge on every page load. Ignore delayed
	// packets from an older tab and never merge unauthenticated messages.
	async function listen() {
		while (!signal.aborted) {
			const packet = await transfer(incoming, signal);
			const message = await key.open(packet);
			if (signal.aborted || !message || typeof message !== 'object') return invalid();
			if ('hello' in message && typeof message.hello === 'string' && message.hello.length === 36) {
				destination = message.hello;
				received = 0;
				void send(true);
				continue;
			}
			if (!('to' in message) || !('from' in message) || typeof message.from !== 'string' ||
				!('seq' in message) || typeof message.seq !== 'number' || !Number.isSafeInteger(message.seq) ||
				!('state' in message)) return invalid();
			if (message.to !== challenge) {
				destination = '';
				void send(true);
				continue;
			}
			if (destination !== message.from) received = 0;
			if (message.seq <= received) continue;
			destination = message.from;
			received = message.seq;
			clearTimeout(timeout);
			verified();
			apply(message.state, received, 'requestReply' in message && message.requestReply === true);
		}
	}
	if (!signal.aborted) {
		report(waiting);
		void listen().catch(failed);
		void send(true);
	}
	return () => { if (destination) void send(true); };
}

export function startSync(status: HTMLElement, controls: Controls = {}) {
	let active: Pair | undefined;
	let controller: AbortController | undefined;
	let timer: number | undefined;
	let debounce: number | undefined;
	let publish: (() => void) | undefined;
	let delay = 2000;
	const report = (text: string) => { status.textContent = text; };

	function stop() {
		clearTimeout(timer);
		timer = undefined;
		clearTimeout(debounce);
		publish = undefined;
		if (!active?.manual) controls.conflict?.();
		controller?.abort();
		controller = undefined;
	}
	function restart() {
		stop();
		update();
	}
	async function connect(pair: Pair) {
		controller = new AbortController();
		const { signal } = controller;
		const failed = () => {
			if (signal.aborted) return;
			stop();
			report('Reconnecting. Keep both devices online or use encrypted files.');
			timer = window.setTimeout(restart, delay);
			delay = Math.min(delay * 2, 30000);
		};
		const invalid = () => {
			if (signal.aborted) return;
			stop();
			report('Sync paused. Check browser storage and notebook limits or reconnect your devices.');
		};
		report('Connecting…');
		try {
			const key = channel(await readKeys(pair.slot), pair.side, 'online');
			if (signal.aborted) return;
			const send = await exchange(pair, key, {
				signal, report, failed, invalid, conflict: controls.conflict, verified: () => { delay = 2000; },
			});
			if (!signal.aborted) publish = send;
		} catch { invalid(); }
	}
	function update() {
		let pair;
		try { pair = pairedBook()?.pair; } catch { /* Storage unavailable. */ }
		if (active?.slot !== pair?.slot || active?.manual !== pair?.manual) {
			stop();
			delay = 2000;
			active = pair;
			controls.conflict?.();
			controls.paired?.(pair);
		}
		if (!pair) return report(temporaryOnly() ? 'Sync paused. Check browser storage.' : 'Saved on this device only.');
		if (pair.manual) return report('File mode. Exchange encrypted files to sync changes.');
		if (document.hidden || !navigator.onLine) {
			stop();
			return report('Offline. Changes are saved here until both devices reconnect.');
		}
		if (!controller && !timer) void connect(pair);
		else if (publish) {
			clearTimeout(debounce);
			report('Syncing…');
			debounce = window.setTimeout(publish, 500);
		}
	}
	window.addEventListener(savedEvent, update);
	window.addEventListener('storage', event => { if (!event.key || event.key === storageKey) update(); });
	window.addEventListener('pagehide', stop);
	window.addEventListener('pageshow', event => { if (event.persisted) restart(); });
	window.addEventListener('online', restart);
	window.addEventListener('offline', update);
	document.addEventListener('visibilitychange', restart);
	controls.paired?.();
	update();
	return restart;
}
