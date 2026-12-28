import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, readFileSync, readdirSync, renameSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { addEntry } from '../scripts/add.mjs';

const guitar = ['guitar', 'test-model', '--name', 'Model: "One" | Left', '--type', 'Electric',
	'--status', 'Owned', '--summary', 'A test & a reminder.', '--year', '2022', '--year-kind', 'Model year'];
const song = ['song', 'test-piece', '--title', 'Practice', '--artist', 'Test', '--lesson', 'https://example.org/lesson'];
const gear = ['gear', 'sample-amp', '--name', 'Combo', '--category', 'amps', '--status', 'Research',
	'--summary', 'Still comparing.', '--url', 'https://example.org/amp'];
const previous = '\t{"id":"other","artist":"Test","title":"Other","lesson":"https://example.org"}';

function fixture(t) {
	const root = mkdtempSync(path.join(tmpdir(), 'archive-entry-'));
	t.after(() => rmSync(root, { recursive: true, force: true }));
	const dir = path.join(root, 'src/data');
	const pages = path.join(root, 'src/content/docs/guitars');
	mkdirSync(dir, { recursive: true });
	mkdirSync(pages, { recursive: true });
	writeFileSync(path.join(dir, 'instruments.json'), '[]\n');
	writeFileSync(path.join(dir, 'gear.json'), '[]\n');
	writeFileSync(path.join(dir, 'songs.json'), '[\r\n' + previous + '\r\n]\r\n');
	const read = (file) => readFileSync(path.join(dir, file), 'utf8');
	return { root, dir, pages, read, add: (args) => addEntry(root, args) };
}

test('dry-run previews the public data and page without touching any files', (t) => {
	const { add, pages, read } = fixture(t);
	const preview = add([...guitar, '--dry-run']);
	assert.ok(preview.dryRun);
	assert.equal(preview.entry.yearKind, 'Model year');
	assert.match(preview.content, /## The Story/);
	assert.deepEqual(readdirSync(pages), []);
	assert.equal(read('instruments.json'), '[]\n');
});

test('guitars generate one escaped Markdown page and a matching record', (t) => {
	const { add, pages, read } = fixture(t);
	const { files } = add(guitar);
	assert.equal(files.length, 2);
	const [entry] = JSON.parse(read('instruments.json'));
	assert.equal(entry.slug, 'test-model');
	assert.equal(entry.year, 2022);
	const page = readFileSync(path.join(pages, 'test-model.md'), 'utf8');
	assert.equal(page.split('\n')[1], 'title: ' + JSON.stringify(entry.name));
	assert.ok(page.includes('Model: "One" \\| Left'));
	assert.match(page, /Model year \| 2022/);
	assert.doesNotMatch(page, /Handedness/);
	assert.throws(() => add(guitar), /Duplicate id/);
	assert.equal(JSON.parse(read('instruments.json')).length, 1);
});

test('songs and gear append public JSON, keeping earlier entries and formatting', (t) => {
	const { add, read, pages } = fixture(t);
	add(gear);
	assert.equal(JSON.parse(read('gear.json'))[0].category, 'amps');
	add([...song, '--capo', '0', '--tuning', 'Standard']);
	const songs = read('songs.json');
	assert.ok(songs.startsWith('[\r\n' + previous + ',\r\n\t{'));
	assert.equal(JSON.parse(songs)[1].capo, 0);
	assert.deepEqual(readdirSync(pages), []);
	assert.throws(() => add(song), /Duplicate id/);
	assert.equal(read('songs.json'), songs);
});

test('invalid input, private records and unsafe links never reach public files', (t) => {
	const { add, read, pages } = fixture(t);
	for (const args of [
		['guitar', '../other', ...guitar.slice(2)],
		['guitar', 'index', ...guitar.slice(2)],
		guitar.slice(0, -2),
		[...guitar, '--handedness', 'Left\n---'],
		[...song, '--guitar', 'unknown'],
		[...song, '--note', 'Serial: ABC1234'],
		[...song, '--note', '../resources/notes.md'],
		[...song, '--capo', '12.5'],
		[...song, '--import', '../resources/'],
		[...gear.slice(0, -1), 'file:///private.txt'],
		[...gear.slice(0, -1), 'https://127.0.0.1/'],
	]) assert.throws(() => add(args));
	assert.equal(read('instruments.json'), '[]\n');
	assert.equal(read('gear.json'), '[]\n');
	assert.equal(read('songs.json'), '[\r\n' + previous + '\r\n]\r\n');
	assert.deepEqual(readdirSync(pages), []);
});

test('existing pages, staged work and symlinked data are left alone', (t) => {
	const { add, read, pages, dir } = fixture(t);
	const existing = path.join(pages, 'test-model.mdx');
	writeFileSync(existing, 'Existing content');
	assert.throws(() => add(guitar), /already exists/);
	assert.equal(readFileSync(existing, 'utf8'), 'Existing content');
	assert.equal(read('instruments.json'), '[]\n');
	writeFileSync(path.join(dir, 'gear.json.adding'), 'Staged update');
	assert.throws(() => add(gear), { code: 'EEXIST' });
	assert.equal(read('gear.json.adding'), 'Staged update');
	assert.equal(read('gear.json'), '[]\n');
	renameSync(path.join(dir, 'songs.json'), path.join(dir, 'other.json'));
	symlinkSync('other.json', path.join(dir, 'songs.json'));
	assert.throws(() => add(song), /symlink/);
});
