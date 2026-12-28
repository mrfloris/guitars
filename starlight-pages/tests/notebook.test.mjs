import assert from 'node:assert/strict';
import test from 'node:test';
import originalSongs from '../src/data/songs.json' with { type: 'json' };

// A fresh module per test keeps the temporary copy scoped to one simulated page.
async function page(t, raw = null) {
	const api = await import(`../src/lib/notebook.ts?test=${encodeURIComponent(t.name)}`);
	const store = {
		raw, writes: 0, blocked: false, full: false,
		getItem(key) { return key === api.storageKey ? this.raw : null; },
		setItem(key, value) {
			if (this.full) throw new Error('Storage full');
			assert.equal(key, api.storageKey);
			this.raw = value;
			this.writes++;
		},
	};
	globalThis.window = {
		get localStorage() {
			if (store.blocked) throw new Error('Storage blocked');
			return store;
		},
	};
	t.after(() => { delete globalThis.window; });
	return { ...api, store };
}

function sample() {
	return {
		version: 1,
		songs: {
			'glory-box': {
				favorite: true, status: 'Learning', guitar: 'ibanez-acoustic', tuning: 'Standard',
				capo: '0', notes: 'Try the acoustic', history: ['2026-05-01T10:00:00.000Z'],
			},
		},
		setups: { 'ibanez-acoustic': { strings: 'Light', tuning: 'Standard' } },
		entries: [{
			id: 'entry-1', instrument: 'ibanez-acoustic', date: '2024-02-29',
			category: 'Strings', detail: 'Changed strings', pending: false,
		}],
	};
}

test('saving song preferences leaves the maintenance log, setups and other sessions intact', async (t) => {
	const { store, emptyBook, readBook, saveBook, readSong, saveSong } = await page(t);
	assert.deepEqual(readBook(), emptyBook());
	const defaults = readSong('weak');
	assert.deepEqual(defaults, { favorite: false, status: 'Interested', guitar: '', tuning: '', capo: '', notes: '', history: [] });
	assert.equal(store.writes, 0);
	const book = sample();
	assert.equal(saveBook(book), true);
	const weak = { ...defaults, favorite: true, status: 'Playable', capo: '12' };
	assert.equal(saveSong('weak', weak), true);
	book.songs.weak = weak;
	assert.deepEqual(JSON.parse(store.raw), book);
	assert.deepEqual(readSong('glory-box'), book.songs['glory-box']);
	assert.deepEqual(readBook(), book);
});

test('rejects invalid entries, settings and backup versions before changing stored data', async (t) => {
	const original = JSON.stringify(sample());
	const { store, restoreBook, saveBook, saveSong, readSong } = await page(t, original);
	const book = sample();
	const entry = book.entries[0];
	for (const change of [
		{ version: 2 }, { entries: [entry, entry] }, { entries: [{}] },
		{ entries: [{ ...entry, date: '2025-02-29' }] },
		{ entries: [{ ...entry, detail: '  ' }] },
		{ entries: [{ ...entry, category: 'Unknown' }] },
		{ setups: { guitar: { strings: [], tuning: '' } } },
	]) {
		const invalid = { ...book, ...change };
		assert.throws(() => saveBook(invalid));
		assert.throws(() => restoreBook(JSON.stringify(invalid)));
	}
	for (const change of [
		{ status: 'Unknown' }, { capo: '13' }, { guitar: '../somewhere' }, { notes: 'x'.repeat(10001) },
		{ history: ['yesterday'] }, { history: ['2025-02-29T10:00:00.000Z'] },
	]) {
		const invalid = { ...readSong('weak'), ...change };
		assert.equal(saveSong('weak', invalid), false);
		assert.throws(() => restoreBook(JSON.stringify({ ...book, songs: { weak: invalid } })));
	}
	assert.equal(saveSong('__proto__', readSong('weak')), false);
	assert.throws(() => restoreBook('{'));
	assert.equal(store.writes, 0);
	assert.equal(store.raw, original);
});

test('blocked storage keeps edits in memory and isolates reads and writes from caller mutations', async (t) => {
	const { store, readBook, saveBook, emptyBook, temporaryOnly, restoreBook } = await page(t);
	store.blocked = true;
	assert.deepEqual(readBook(), emptyBook());
	assert.equal(temporaryOnly(), true);
	const book = sample();
	assert.equal(saveBook(book), false);
	book.entries.length = 0;
	readBook().songs['glory-box'].history.length = 0;
	assert.deepEqual(readBook(), sample());
	assert.throws(() => restoreBook(JSON.stringify(emptyBook())), /Storage blocked/);
	assert.deepEqual(readBook(), sample());
	assert.equal(store.writes, 0);
});

test('storage quota failures preserve both the last saved copy and the unsaved work until explicit restore', async (t) => {
	const original = JSON.stringify(sample());
	const { store, readSong, saveSong, readBook, emptyBook, temporaryOnly, restoreBook } = await page(t, original);
	store.full = true;
	const update = { ...readSong('glory-box'), status: 'Mastered' };
	assert.equal(saveSong('glory-box', update), false);
	assert.equal(temporaryOnly(), true);
	assert.throws(() => restoreBook(JSON.stringify(emptyBook())), /Storage full/);
	assert.equal(store.raw, original);
	assert.deepEqual(readSong('glory-box'), update);
	store.full = false;
	restoreBook(JSON.stringify(emptyBook()));
	assert.equal(store.writes, 1);
	assert.equal(temporaryOnly(), false);
	assert.deepEqual(readBook(), emptyBook());
});

test('ordinary edits never overwrite unreadable storage, even if it changes after loading', async (t) => {
	const { store, saveBook, restoreBook, readBook, temporaryOnly } = await page(t, JSON.stringify(sample()));
	const book = readBook();
	store.raw = '{broken';
	assert.equal(saveBook(book), false);
	assert.equal(temporaryOnly(), true);
	assert.equal(store.raw, '{broken');
	assert.deepEqual(readBook(), book);
	assert.throws(() => restoreBook('{}'));
	assert.equal(store.writes, 0);
	restoreBook(JSON.stringify(book));
	assert.equal(store.writes, 1);
	assert.equal(temporaryOnly(), false);
	assert.deepEqual(JSON.parse(store.raw), book);
});

test('a newer notebook version is isolated from songbook changes on first load', async (t) => {
	const future = JSON.stringify({ ...sample(), version: 2 });
	const { store, readSong, saveSong, temporaryOnly } = await page(t, future);
	const song = { ...readSong('weak'), notes: 'Keep for this page' };
	assert.equal(saveSong('weak', song), false);
	assert.equal(temporaryOnly(), true);
	assert.deepEqual(readSong('weak'), song);
	assert.equal(store.raw, future);
});

test('the original songs keep their stable IDs, practice links and acoustic version preference', () => {
	const songs = new Map(originalSongs.map(song => [song.id, song]));
	for (const [id, artist, linkId] of [
		['fields-of-joy', 'Lenny Kravitz', '3626309'], ['weak', 'Skunk Anansie', '51682'],
		['live-forever', 'Oasis', '854525'], ['glory-box', 'Portishead', '3672263'],
	]) {
		assert.equal(songs.get(id)?.artist, artist);
		assert.ok(songs.get(id).chords.endsWith('-' + linkId));
	}
	assert.match(songs.get('glory-box').chordLabel, /v2|version 2/i);
	assert.match(songs.get('glory-box').note, /acoustic/i);
});

test('a downloaded JSON backup round-trips the log, song preferences and practice history', async (t) => {
	const { backupFile, readBook, restoreBook, emptyBook } = await page(t, null);
	const original = sample();
	original.entries[0].detail = 'Guitar 🎸 · ½ step\nSecond line';
	const file = backupFile(original);
	assert.equal(file.type, 'application/json');
	assert.deepEqual(readBook(), emptyBook());
	restoreBook(await file.text());
	assert.deepEqual(readBook(), original);
});
