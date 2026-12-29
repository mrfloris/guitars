import '../styles/device-sync.css';
import { startSync } from './device-sync';
import { forgetPair, pairDevice, pairedBook, receiveSnapshot, setManual, temporaryOnly } from './notebook';
import { agree, channel, identity } from './sync-crypto';
import { discardKeys, readKeys, saveKeys } from './sync-keys';
import type { Conflict } from './sync-state';

const el = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;

function describe(value: Conflict['here']) {
	if (value === undefined) return 'Removed or reset to default';
	if (typeof value !== 'object') return String(value);
	return [value.instrument, value.date, value.category, value.pending ? 'Open task' : 'Log entry', value.detail].join('\n');
}

export function setupSync(ask: (question: string, label: string, action: () => void) => void,
	download: (blob: Blob, extension: string) => void, name: (key: string) => string) {
	const mine = el<HTMLInputElement>('sync-mine');
	const theirs = el<HTMLInputElement>('sync-theirs');
	const feedback = el('sync-feedback');
	const start = el<HTMLButtonElement>('sync-start');
	const review = el<HTMLButtonElement>('sync-review');
	const confirm = el<HTMLButtonElement>('sync-confirm');
	let device: Awaited<ReturnType<typeof identity>> | undefined;
	let candidate: Awaited<ReturnType<typeof agree>> | undefined;
	const manual = el<HTMLInputElement>('sync-manual');
	function showConflict(item?: Conflict, choose?: (useRemote: boolean) => void) {
		const [kind, id, field] = item?.field.split('/') ?? [];
		el('sync-conflict').hidden = !item;
		el('sync-field').textContent = !item ? '' : kind === 'entry' ? 'Notebook entry' : name(id) + ' · ' + field;
		el('sync-here').textContent = item ? describe(item.here) : '';
		el('sync-there').textContent = item ? describe(item.there) : '';
		el('keep-here').onclick = choose ? () => choose(false) : null;
		el('keep-there').onclick = choose ? () => choose(true) : null;
	}
	function mode(onlyFiles: boolean) {
		manual.checked = onlyFiles;
		el('sync-automatic').hidden = el('sync-retry').hidden = onlyFiles;
		el('sync-manual-help').hidden = el('sync-files').hidden = !onlyFiles;
	}
	function reset() {
		device = candidate = undefined;
		theirs.value = mine.value = '';
		el('sync-match').textContent = feedback.textContent = '';
		el('sync-join').hidden = el('sync-check').hidden = true;
		start.hidden = false;
	}
	const reconnect = startSync(el('sync-status'), {
		paired(current) {
			reset();
			el('sync-off').hidden = !!current || temporaryOnly();
			el('sync-on').hidden = !current;
			mode(!!current?.manual);
		},
		conflict: showConflict,
	});
	manual.onchange = () => {
		try {
			setManual(manual.checked);
			mode(manual.checked);
		} catch {
			mode(!manual.checked);
			feedback.textContent = 'Could not change sync mode. Check browser storage.';
		}
	};
	start.onclick = async () => {
		start.disabled = true;
		try {
			const pending = await identity();
			if (pairedBook()) return;
			device = pending;
			mine.value = pending.id;
			start.hidden = true;
			el('sync-join').hidden = false;
			feedback.textContent = '';
		} catch {
			feedback.textContent = 'Use HTTPS and a browser that supports Web Crypto and local storage.';
		} finally { start.disabled = false; }
	};
	el('sync-cancel').onclick = reset;
	el('sync-copy').onclick = async () => {
		try {
			await navigator.clipboard.writeText(mine.value);
			feedback.textContent = 'Public ID copied.';
		} catch {
			mine.select();
			feedback.textContent = 'Copy the selected public ID manually.';
		}
	};
	theirs.oninput = () => {
		candidate = undefined;
		el('sync-check').hidden = true;
		el('sync-match').textContent = feedback.textContent = '';
	};
	review.onclick = async () => {
		if (!device) return;
		const pending = device;
		const input = theirs.value.trim();
		review.disabled = true;
		try {
			const result = await agree(pending, input);
			if (pending !== device || input !== theirs.value.trim()) return;
			candidate = result;
			el('sync-match').textContent = result.fingerprint;
			el('sync-check').hidden = false;
			feedback.textContent = '';
		} catch {
			feedback.textContent = 'Use a different device’s complete public ID.';
		} finally { review.disabled = false; }
	};
	confirm.onclick = async () => {
		if (!candidate) return;
		const choice = candidate;
		const slot = crypto.randomUUID();
		confirm.disabled = true;
		try {
			await saveKeys(slot, choice.keys);
			if (candidate !== choice) return void discardKeys(slot);
			pairDevice({ slot, side: choice.side, manual: manual.checked });
		} catch {
			void discardKeys(slot);
			feedback.textContent = 'Could not link. Check that this browser allows site storage.';
		} finally { confirm.disabled = false; }
	};
	el('sync-retry').onclick = reconnect;
	el('sync-download').onclick = async () => {
		try {
			const local = pairedBook();
			if (!local?.pair.manual) return;
			const key = channel(await readKeys(local.pair.slot), local.pair.side, 'file');
			const packet = await key.seal({ format: 'file-v1', state: local.state });
			if (pairedBook()?.pair.slot !== local.pair.slot) return;
			download(new Blob([packet], { type: 'application/octet-stream' }), '.guitars-sync');
			feedback.textContent = 'Merge this encrypted file on your other device.';
		} catch { feedback.textContent = 'Could not create an encrypted file.'; }
	};
	const fileInput = el<HTMLInputElement>('sync-file');
	el('sync-upload').onclick = () => fileInput.click();
	fileInput.onchange = async () => {
		const file = fileInput.files?.[0];
		fileInput.value = '';
		if (!file) return;
		try {
			const local = pairedBook();
			if (!local?.pair.manual || file.size > 20 * 1024 * 1024) throw new Error();
			const key = channel(await readKeys(local.pair.slot), local.pair.side, 'file');
			const data = await key.open(await file.arrayBuffer());
			if (!data || typeof data !== 'object' || !('format' in data) || data.format !== 'file-v1' || !('state' in data))
				throw new Error();
			const apply = (choice?: Parameters<typeof receiveSnapshot>[2]) => {
				try {
					const result = receiveSnapshot(local.pair, data.state, choice);
					const item = result.conflicts[0];
					showConflict(item, useRemote => apply({ field: item.field, useRemote, expected: result.state }));
					feedback.textContent = item ? 'Review conflicting edits below.'
						: 'Changes merged. Send a new file back to include edits from this device.';
				} catch { feedback.textContent = 'Could not merge. Check the pairing, notebook size and free space.'; }
			};
			apply();
		} catch {
			feedback.textContent = 'Choose an encrypted file from the other paired browser, up to 20 MB.';
		}
	};
	el('sync-forget').onclick = () => ask(
		'Stop syncing and remove the keys here? Both devices keep their notes. Disconnect the other device there too.',
		'Disconnect', () => {
			try { forgetPair(); }
			catch { feedback.textContent = 'Could not disconnect. Check browser storage.'; }
		});
}
