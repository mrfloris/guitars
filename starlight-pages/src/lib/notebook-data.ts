export const songStatuses = ['Interested', 'Learning', 'Playable', 'Mastered'];
export type SongPrefs = {
	favorite: boolean;
	status: string;
	guitar: string;
	tuning: string;
	capo: string;
	notes: string;
	history: string[];
};
export const categories = ['Strings', 'Setup', 'Service', 'Repair', 'Documentation', 'Reminder', 'Note'];
export type Entry = {
	id: string;
	instrument: string;
	date: string;
	category: string;
	detail: string;
	pending: boolean;
};
export type Setup = { strings: string; tuning: string };
export type Notebook = {
	version: 1;
	songs: Record<string, SongPrefs>;
	setups: Record<string, Setup>;
	entries: Entry[];
};

export const emptySong = (): SongPrefs => ({
	favorite: false, status: 'Interested', guitar: '', tuning: '', capo: '', notes: '', history: [],
});
export const emptyBook = (): Notebook => ({ version: 1, songs: {}, setups: {}, entries: [] });

function object(value: unknown): value is Record<string, unknown> {
	return !!value && typeof value === 'object' && !Array.isArray(value);
}
function text(value: unknown, limit: number): value is string {
	return typeof value === 'string' && value.length <= limit;
}
export function id(value: unknown): value is string {
	return text(value, 120) && /^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(value);
}
function day(value: unknown) {
	return text(value, 10) && /^\d{4}-\d{2}-\d{2}$/.test(value) &&
		Number.isFinite(Date.parse(value)) && new Date(value).toISOString().slice(0, 10) === value;
}
export function validSong(song: unknown) {
	return object(song) && typeof song.favorite === 'boolean' &&
		text(song.status, 20) && songStatuses.includes(song.status) &&
		text(song.notes, 10000) && (song.guitar === '' || id(song.guitar)) && text(song.tuning, 100) &&
		text(song.capo, 2) && /^(?:|[0-9]|1[0-2])$/.test(song.capo) && Array.isArray(song.history) && song.history.length <= 5000 &&
		song.history.every((stamp: unknown) => text(stamp, 24) && Number.isFinite(Date.parse(stamp)) &&
			new Date(stamp).toISOString() === stamp);
}
export function validBook(value: unknown): value is Notebook {
	if (!object(value) || value.version !== 1 || !object(value.songs) ||
		!object(value.setups) || !Array.isArray(value.entries)) return false;
	const seen = new Set<string>();
	for (const entry of value.entries) {
		if (!object(entry) || !id(entry.id) || seen.has(entry.id) || !id(entry.instrument) ||
			!day(entry.date) || !text(entry.category, 30) || !categories.includes(entry.category) ||
			!text(entry.detail, 10000) || !entry.detail.trim() || typeof entry.pending !== 'boolean') return false;
		seen.add(entry.id);
	}
	return Object.entries(value.songs).every(([key, song]) => id(key) && validSong(song)) &&
		Object.entries(value.setups).every(([key, setup]) => id(key) && object(setup) &&
			text(setup.strings, 150) && text(setup.tuning, 100));
}
export function backupFile(book: Notebook): Blob {
	if (!validBook(book)) throw new Error('Invalid notebook data.');
	return new Blob([JSON.stringify(book)], { type: 'application/json' });
}
export function parseBackup(source: string): Notebook {
	const data: unknown = JSON.parse(source);
	if (!validBook(data)) throw new Error('Unsupported or damaged notebook.');
	return data;
}
