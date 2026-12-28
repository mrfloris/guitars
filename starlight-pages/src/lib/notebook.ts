import { emptyBook, emptySong, id, parseBackup, validBook, validSong, type Notebook, type SongPrefs } from './notebook-data.ts';
import { discardKeys } from './sync-keys.ts';
import { mergeSnapshots, recordChanges, validSnapshot, type Pair, type Snapshot } from './sync-state.ts';

export { backupFile, categories, emptyBook, parseBackup, songStatuses, type Entry, type Notebook, type Setup, type SongPrefs } from './notebook-data.ts';
export const storageKey = 'floris-guitars.notebook.v1';
export const savedEvent = 'notebook-saved';
export const receivedEvent = 'notebook-received';

// One atomic write for the book and its sync history. The paired envelope is
// deliberately not a valid JSON backup. Exports contain only the notebook.
type Paired = { format: 'paired-v1'; pair: Pair; state: Snapshot };
function validSlot(value: unknown) {
	return typeof value === 'string' && /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/.test(value);
}
function load() {
	const raw = window.localStorage.getItem(storageKey);
	if (raw === null) return { book: emptyBook() };
	const data = JSON.parse(raw);
	if (validBook(data)) return { book: data };
	if (data?.format === 'paired-v1' && validSlot(data.pair?.slot) &&
		(data.pair.manual === undefined || typeof data.pair.manual === 'boolean') &&
		(data.pair.side === 0 || data.pair.side === 1) && validSnapshot(data.state)) {
		return { book: data.state.book, paired: data as Paired };
	}
	throw new Error('Unreadable notebook.');
}
function write(data: Paired | Notebook) {
	window.localStorage.setItem(storageKey, JSON.stringify(data));
}

// Keep unsaved edits accessible for this page if storage is blocked, malformed, or full.
// Never silently replace a snapshot that this version cannot read.
let temporary: Notebook | undefined;
export function readBook(): Notebook {
	if (temporary) return structuredClone(temporary);
	try {
		return load().book;
	} catch {
		temporary = emptyBook();
		return emptyBook();
	}
}
export function temporaryOnly() {
	return !!temporary;
}
export function saveBook(book: Notebook): boolean {
	if (!validBook(book)) throw new Error('Invalid notebook data.');
	if (!temporary) {
		try {
			const { paired } = load();
			write(paired ? { ...paired, state: recordChanges(book, paired.pair.side, paired.state) } : book);
			if (paired) window.dispatchEvent(new Event(savedEvent));
			return true;
		} catch { /* Continue with a temporary copy. */ }
	}
	temporary = structuredClone(book);
	window.dispatchEvent?.(new Event(savedEvent));
	return false;
}
// Confirmed restore and clear always remove the pairing in the same write.
// A failed restore leaves the previous data intact, including temporary edits.
export function restoreBook(source: string) {
	const book = parseBackup(source);
	let previous;
	try { previous = load().paired; } catch { /* A confirmed restore can replace damaged storage. */ }
	write(book);
	if (previous) void discardKeys(previous.pair.slot);
	temporary = undefined;
	window.dispatchEvent?.(new Event(savedEvent));
}
export function readSong(key: string): SongPrefs {
	const { songs } = readBook();
	return Object.hasOwn(songs, key) ? songs[key] : emptySong();
}
export function saveSong(key: string, value: SongPrefs): boolean {
	if (!id(key) || !validSong(value)) return false;
	const book = readBook();
	book.songs[key] = value;
	return saveBook(book);
}

export function pairedBook() {
	if (temporary) return;
	return load().paired;
}
export function pairDevice(pair: Pair) {
	const { book, paired } = load();
	if (temporary || paired || !validSlot(pair.slot)) throw new Error('Cannot pair this notebook.');
	write({ format: 'paired-v1', pair, state: recordChanges(book, pair.side) });
	window.dispatchEvent(new Event(savedEvent));
}
export function setManual(manual: boolean) {
	const local = pairedBook();
	if (!local) return;
	write({ ...local, pair: { ...local.pair, manual } });
	window.dispatchEvent(new Event(savedEvent));
}
export function forgetPair() {
	if (temporary) throw new Error('Unsaved changes.');
	const { book, paired } = load();
	write(book);
	if (paired) void discardKeys(paired.pair.slot);
	window.dispatchEvent(new Event(savedEvent));
}
// Read again after decryption. Never apply a delayed message to a restored,
// disconnected or newly paired notebook, or to a temporary copy.
export function receiveSnapshot(pair: Pair, remote: unknown,
	resolution?: { field: string; useRemote: boolean; expected: Snapshot }) {
	const local = pairedBook();
	if (!local || local.pair.slot !== pair.slot || local.pair.side !== pair.side ||
		!!local.pair.manual !== !!pair.manual || !validSnapshot(remote))
		throw new Error('Cannot sync this notebook.');
	const choice = resolution && JSON.stringify(resolution.expected) === JSON.stringify(local.state) ? resolution : undefined;
	const result = mergeSnapshots(local.state, remote, pair.side, choice);
	if (result.changed) {
		write({ ...local, state: result.state });
		window.dispatchEvent(new Event(receivedEvent));
	}
	return result;
}
