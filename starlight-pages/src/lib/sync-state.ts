import { emptyBook, emptySong, id, validBook, type Entry, type Notebook } from './notebook-data.ts';

// Each device advances its own counter. Neither device needs a correct wall clock.
// A revision without a value records a deletion so an older copy cannot resurrect it.
export type Side = 0 | 1;
export type Pair = { slot: string; side: Side; manual?: boolean };
type Revision = [number, number];
export type Snapshot = { book: Notebook; revisions: Record<string, Revision> };
type Value = string | boolean | Entry;
export type Conflict = { field: string; here?: Value; there?: Value };
const songFields = ['favorite', 'status', 'guitar', 'tuning', 'capo', 'notes'] as const;
const setupFields = ['strings', 'tuning'] as const;

function values(book: Notebook) {
	const cells = new Map<string, Value>();
	const defaults = emptySong();
	for (const [key, song] of Object.entries(book.songs)) {
		for (const field of songFields) {
			if (song[field] !== defaults[field]) cells.set('song/' + key + '/' + field, song[field]);
		}
		for (const stamp of song.history) cells.set('play/' + key + '/' + stamp, true);
	}
	for (const [key, setup] of Object.entries(book.setups)) {
		for (const field of setupFields) if (setup[field]) cells.set('setup/' + key + '/' + field, setup[field]);
	}
	for (const entry of book.entries) cells.set('entry/' + entry.id, entry);
	return cells;
}

function assemble(cells: Map<string, Value>) {
	const book = emptyBook();
	for (const [path, value] of cells) {
		const [type, key, field] = path.split('/');
		if (type === 'entry') book.entries.push(value as Entry);
		else if (type === 'setup') {
			if (!Object.hasOwn(book.setups, key)) book.setups[key] = { strings: '', tuning: '' };
			Object.assign(book.setups[key], { [field]: value });
		} else {
			if (!Object.hasOwn(book.songs, key)) book.songs[key] = emptySong();
			if (type === 'play') book.songs[key].history.push(field);
			else Object.assign(book.songs[key], { [field]: value });
		}
	}
	for (const song of Object.values(book.songs)) song.history.sort().reverse();
	if (!validBook(book)) throw new Error('The merged notebook exceeds a record limit.');
	return book;
}

function validField(path: string) {
	const [kind, key, field, extra] = path.split('/');
	if (!id(key) || extra !== undefined) return false;
	if (kind === 'entry') return field === undefined;
	if (kind === 'setup') return setupFields.some(f => f === field);
	if (kind === 'song') return songFields.some(f => f === field);
	return kind === 'play' && field?.length === 24 && Number.isFinite(Date.parse(field)) &&
		new Date(field).toISOString() === field;
}

export function validSnapshot(value: unknown): value is Snapshot {
	if (!value || typeof value !== 'object') return false;
	const { book, revisions } = value as Snapshot;
	if (!validBook(book) || !revisions || typeof revisions !== 'object' || Array.isArray(revisions)) return false;
	for (const [field, rev] of Object.entries(revisions)) {
		if (!validField(field) || !Array.isArray(rev) || rev.length !== 2 ||
			!rev.every(n => Number.isSafeInteger(n) && n >= 0) || (!rev[0] && !rev[1])) return false;
	}
	for (const path of values(book).keys()) if (!Object.hasOwn(revisions, path)) return false;
	return true;
}

function same(a?: Value, b?: Value) {
	return a === b || (typeof a === 'object' && typeof b === 'object' && JSON.stringify(a) === JSON.stringify(b));
}

export function recordChanges(book: Notebook, side: Side, previous?: Snapshot): Snapshot {
	const revisions = { ...previous?.revisions };
	const before = values(previous?.book ?? emptyBook());
	const after = values(book);
	for (const path of new Set([...before.keys(), ...after.keys()])) {
		if (same(before.get(path), after.get(path))) continue;
		const rev: Revision = [...(revisions[path] ?? [0, 0])];
		rev[side]++;
		revisions[path] = rev;
	}
	return { book, revisions };
}

// Independent changes merge immediately. Only concurrent, different edits to
// the same field require a choice. Until then both devices keep their own value.
export function mergeSnapshots(local: Snapshot, remote: Snapshot, side: Side,
	choice?: { field: string; useRemote: boolean }) {
	const cells = values(local.book);
	const other = values(remote.book);
	const revisions = { ...local.revisions };
	const conflicts: Conflict[] = [];
	let changed = false;
	for (const [path, incoming] of Object.entries(remote.revisions)) {
		const here = cells.get(path);
		const there = other.get(path);
		const current = revisions[path] ?? [0, 0];
		const ahead = current[0] > incoming[0] || current[1] > incoming[1];
		const behind = current[0] < incoming[0] || current[1] < incoming[1];
		if (!behind) {
			if (!ahead && !same(here, there)) throw new Error('Inconsistent notebook versions.');
			continue;
		}
		const rev: Revision = [Math.max(current[0], incoming[0]), Math.max(current[1], incoming[1])];
		let takeRemote = true;
		if (ahead && !same(here, there)) {
			if (choice?.field !== path) {
				conflicts.push({ field: path, here, there });
				continue;
			}
			takeRemote = choice.useRemote;
			rev[side]++;
		}
		revisions[path] = rev;
		if (takeRemote) {
			if (there === undefined) cells.delete(path);
			else cells.set(path, there);
		}
		changed = true;
	}
	const state = changed ? { book: assemble(cells), revisions } : local;
	const matches = Object.keys(revisions).every(path => {
		const rev = remote.revisions[path];
		return rev && rev[0] === revisions[path][0] && rev[1] === revisions[path][1];
	});
	return { state, changed, conflicts, matches };
}
