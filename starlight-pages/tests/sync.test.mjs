import test from 'node:test';
import assert from 'node:assert/strict';
import { agree, channel, identity } from '../src/lib/sync-crypto.ts';
import { emptyBook, emptySong } from '../src/lib/notebook-data.ts';
import { mergeSnapshots, recordChanges, validSnapshot } from '../src/lib/sync-state.ts';
import * as store from '../src/lib/notebook.ts';

const earlier = '2026-03-24T11:00:00.000Z';
const later = '2026-04-04T20:10:00.000Z';
const log = { id: 'my-task', instrument: 'general', date: '2026-08-15', category: 'Reminder', detail: 'Practice', pending: true };
function example() {
	const book = emptyBook();
	book.entries.push({ ...log });
	book.songs.weak = { ...emptySong(), favorite: true, history: [earlier] };
	book.setups.acoustic = { strings: 'Light', tuning: '' };
	return book;
}

test('public identities alone do not provide access and device keys are non-extractable', async () => {
	const [a, b, outsider] = await Promise.all([identity(), identity(), identity()]);
	await assert.rejects(agree(a, a.id));
	await assert.rejects(agree(a, 'invalid'));
	await assert.rejects(crypto.subtle.exportKey('pkcs8', a.privateKey));
	const left = await agree(a, b.id);
	const right = await agree(b, a.id);
	const wrong = await agree(outsider, a.id);
	assert.ok(left.fingerprint === right.fingerprint && left.fingerprint !== wrong.fingerprint);
	assert.notEqual(left.side, right.side);
	await assert.rejects(crypto.subtle.exportKey('raw', left.keys.encryption));
	await assert.rejects(crypto.subtle.exportKey('raw', left.keys.routing));
	const sender = channel(left.keys, left.side, 'online');
	const recipient = channel(right.keys, right.side, 'online');
	assert.ok(await sender.address(0) === await recipient.address(0));
	assert.ok(await sender.address(0) !== await sender.address(1));
	const packet = await sender.seal({ notes: 'Private' });
	await assert.rejects(channel(wrong.keys, right.side, 'online').open(packet));
	await assert.rejects(channel(right.keys, right.side, 'file').open(packet));
	assert.deepEqual(await recipient.open(packet), { notes: 'Private' });
});

test('encryption rejects corruption, truncation and reflected packets and supports large notes', async () => {
	const keys = (await agree(await identity(), (await identity()).id)).keys;
	const a = channel(keys, 0, 'online');
	const b = channel(keys, 1, 'online');
	const message = { notes: 'Private rehearsal notes 🎸' };
	const packet = await a.seal(message);
	assert.ok(!Buffer.from(packet).includes('Private'));
	assert.notDeepEqual(await a.seal(message), packet);
	assert.deepEqual(await b.open(packet), message);
	const large = { notes: '🎸'.repeat(4500) };
	assert.deepEqual(await b.open(await a.seal(large)), large);
	await assert.rejects(a.open(packet));
	await assert.rejects(b.open(packet.slice(0, -1)));
	new Uint8Array(packet)[15] ^= 1;
	await assert.rejects(b.open(packet));
	await assert.rejects(b.open({}));
});

test('first sync unions existing entries, setup fields, favourites, notes and sessions on both devices', () => {
	const a = recordChanges(example(), 0);
	const other = emptyBook();
	other.entries.push({ ...log, id: 'second' });
	other.songs.weak = { ...emptySong(), history: [later, earlier], notes: 'Acoustic' };
	other.setups.acoustic = { strings: '', tuning: 'Drop D' };
	const b = recordChanges(other, 1);
	const left = mergeSnapshots(a, b, 0);
	const right = mergeSnapshots(b, a, 1);
	assert.deepEqual(left.conflicts, []);
	assert.deepEqual(left.state.book.songs.weak, { ...other.songs.weak, favorite: true });
	assert.deepEqual(left.state.book.setups.acoustic, { strings: 'Light', tuning: 'Drop D' });
	assert.equal(left.state.book.entries.length, 2);
	assert.equal(mergeSnapshots(left.state, right.state, 0).matches, true);
	assert.equal(mergeSnapshots(right.state, left.state, 1).changed, false);
});

test('offline removals propagate, unrelated edits survive and stale snapshots cannot undo them', () => {
	const base = recordChanges(example(), 0);
	const first = example();
	first.entries = [];
	first.songs.weak.favorite = false;
	first.songs.weak.history = [];
	first.setups.acoustic.strings = '';
	const a = recordChanges(first, 0, base);
	const second = example();
	second.songs.weak.notes = 'Play on Friday';
	second.songs.weak.history.unshift(later);
	const b = recordChanges(second, 1, base);
	const merged = mergeSnapshots(a, b, 0);
	assert.deepEqual(merged.conflicts, []);
	assert.deepEqual(merged.state.book.songs.weak, { ...emptySong(), notes: 'Play on Friday', history: [later] });
	assert.deepEqual(merged.state.book.entries, []);
	assert.deepEqual(merged.state.book.setups, {});
	assert.equal(mergeSnapshots(merged.state, base, 0).changed, false);
	assert.deepEqual(mergeSnapshots(b, a, 1).state, merged.state);
});

test('concurrent notes and edit versus delete wait for choices, then converge', () => {
	const base = recordChanges(example(), 0);
	const first = example();
	first.songs.weak.notes = 'First';
	first.entries = [];
	const second = example();
	second.songs.weak.notes = 'Second';
	second.entries[0].pending = false;
	const a = recordChanges(first, 0, base);
	const b = recordChanges(second, 1, base);
	const result = mergeSnapshots(a, b, 0);
	assert.equal(result.conflicts.length, 2);
	assert.equal(result.state.book.songs.weak.notes, 'First');
	assert.equal(result.state.book.entries.length, 0);
	const chooseNote = mergeSnapshots(a, b, 0, { field: 'song/weak/notes', useRemote: false });
	assert.equal(chooseNote.conflicts.length, 1);
	const resolved = mergeSnapshots(chooseNote.state, b, 0, { field: 'entry/my-task', useRemote: true });
	assert.equal(resolved.conflicts.length, 0);
	assert.equal(resolved.state.book.songs.weak.notes, 'First');
	assert.equal(resolved.state.book.entries[0].pending, false);
	assert.deepEqual(mergeSnapshots(b, resolved.state, 1).state, resolved.state);
});

test('rejects invalid sync metadata, notebook data and missing revisions', () => {
	const good = recordChanges(example(), 1);
	assert.equal(validSnapshot(good), true);
	for (const revisions of [{}, { ...good.revisions, 'song/weak/notes': [1, -1] },
		{ ...good.revisions, 'setup/__proto__/strings': [1, 0] }, { ...good.revisions, 'entry/ok': [0, 0] }]) {
		assert.equal(validSnapshot({ ...good, revisions }), false);
	}
	assert.equal(validSnapshot({ ...good, book: { version: 3 } }), false);
});

function browser(t) {
	const memory = new Map();
	const browser = new EventTarget();
	browser.localStorage = { getItem: key => memory.get(key) ?? null, setItem: (key, value) => memory.set(key, value) };
	globalThis.window = browser;
	t.after(() => { delete globalThis.window; });
	return memory;
}

test('pairing is opt-in, excludes the storage reference from messages and backups, and clear or restore stops late arrivals', async t => {
	const memory = browser(t);
	const pair = { slot: crypto.randomUUID(), side: 0 };
	store.saveBook(example());
	assert.deepEqual(JSON.parse(memory.get(store.storageKey)), example());
	store.pairDevice(pair);
	assert.deepEqual(store.readBook(), example());
	const remote = recordChanges(example(), 1);
	const backup = await store.backupFile(store.readBook()).text();
	assert.equal(backup, JSON.stringify(example()));
	assert.ok(!JSON.stringify(store.pairedBook().state).includes(pair.slot));
	assert.throws(() => store.parseBackup(memory.get(store.storageKey)));
	store.forgetPair();
	assert.equal(store.pairedBook(), undefined);
	assert.equal(memory.get(store.storageKey), backup);
	store.pairDevice(pair);
	store.restoreBook(JSON.stringify(emptyBook()));
	assert.throws(() => store.receiveSnapshot(pair, remote));
	assert.deepEqual(store.readBook(), emptyBook());
	assert.equal(store.pairedBook(), undefined);
});

test('incoming changes merge with edits made during transmission and fail atomically if disk is full', async t => {
	const memory = browser(t);
	const pair = { slot: crypto.randomUUID(), side: 0 };
	store.pairDevice(pair);
	store.saveSong('weak', { ...emptySong(), notes: 'Newest edit' });
	const incoming = recordChanges(example(), 1);
	const before = memory.get(store.storageKey);
	const write = window.localStorage.setItem;
	window.localStorage.setItem = () => { throw new Error('Storage full'); };
	assert.throws(() => store.receiveSnapshot(pair, incoming), /Storage full/);
	assert.equal(memory.get(store.storageKey), before);
	window.localStorage.setItem = write;
	store.receiveSnapshot(pair, incoming);
	assert.deepEqual(store.readSong('weak'), { ...example().songs.weak, notes: 'Newest edit' });
});

test('file mode rejects late automatic messages and accepts a matching encrypted exchange', async t => {
	const memory = browser(t);
	const pair = { slot: crypto.randomUUID(), side: 0 };
	store.pairDevice(pair);
	store.setManual(true);
	const local = store.pairedBook();
	assert.equal(local.pair.manual, true);
	const prior = memory.get(store.storageKey);
	const incoming = recordChanges(example(), 1);
	assert.throws(() => store.receiveSnapshot(pair, incoming));
	assert.equal(memory.get(store.storageKey), prior);
	const keys = (await agree(await identity(), (await identity()).id)).keys;
	const sender = channel(keys, 1, 'file');
	const recipient = channel(keys, 0, 'file');
	const packet = await sender.seal({ format: 'file-v1', state: incoming });
	const file = await recipient.open(packet);
	store.receiveSnapshot(local.pair, file.state);
	assert.deepEqual(store.readBook(), example());
	store.setManual(false);
	assert.throws(() => store.receiveSnapshot(local.pair, file.state));
	assert.deepEqual(store.readBook(), example());
});

test('a stale conflict choice cannot overwrite a more recent edit', async t => {
	browser(t);
	const pair = { slot: crypto.randomUUID(), side: 0 };
	store.pairDevice(pair);
	store.saveSong('weak', { ...emptySong(), notes: 'First edit' });
	const other = example();
	other.songs.weak.notes = 'Phone edit';
	const incoming = recordChanges(other, 1);
	const initial = store.receiveSnapshot(pair, incoming);
	assert.equal(initial.conflicts.length, 1);
	store.saveSong('weak', { ...store.readSong('weak'), notes: 'Third edit' });
	const result = store.receiveSnapshot(pair, incoming, {
		field: 'song/weak/notes', useRemote: true, expected: initial.state,
	});
	assert.equal(result.conflicts.length, 1);
	assert.equal(store.readSong('weak').notes, 'Third edit');
});

test('a combined session history above the limit fails without dropping any saved session', async t => {
	const memory = browser(t);
	const pair = { slot: crypto.randomUUID(), side: 0 };
	const book = example();
	book.songs.weak.history = Array.from({ length: 5000 }, (_, i) => new Date(i).toISOString());
	store.saveBook(book);
	store.pairDevice(pair);
	const before = memory.get(store.storageKey);
	assert.throws(() => store.receiveSnapshot(pair, recordChanges(example(), 1)), /record limit/);
	assert.equal(memory.get(store.storageKey), before);
});
