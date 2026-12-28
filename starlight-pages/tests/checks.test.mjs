import assert from 'node:assert/strict';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { validateData } from '../scripts/check-data.mjs';
import { checkLinks, probeReference } from '../scripts/check-links.mjs';
import { privacyFindings } from '../scripts/check-privacy.mjs';

function archive() {
	return {
		instruments: [{ id: 'jumbo', name: 'Jumbo', slug: 'jumbo', status: 'Owned', type: 'Acoustic', summary: 'Daily player' }],
		songs: [{ id: 'practice', artist: 'Player', title: 'Practice', lesson: 'https://example.org/', guitar: 'jumbo', capo: 0 }],
		gear: [{ id: 'combo', name: 'Combo', category: 'amps', summary: 'Practice amp', status: 'Owned' }],
	};
}

test('data validation checks the destinations of guitar and photo links', () => {
	const data = archive();
	Object.assign(data.instruments[0], { year: 2023, yearKind: 'Build year', photo: 'body.jpg', photoAlt: 'Body' });
	assert.deepEqual(validateData(data, { routes: new Set(['/guitars/jumbo/']), photos: new Set(['body.jpg']) }), []);
	const errors = validateData(data, { routes: new Set(), photos: new Set() });
	assert.match(errors.join('\n'), /missing guitar page/);
	assert.match(errors.join('\n'), /missing photo/);
});

test('data validation detects duplicate records and dangling references', () => {
	const data = archive();
	data.instruments.push({ ...data.instruments[0] });
	data.songs[0].guitar = 'missing';
	const errors = validateData(data).join('\n');
	assert.match(errors, /Duplicate id/);
	assert.match(errors, /Duplicate guitar slug/);
	assert.match(errors, /unknown guitar/);
});

test('invalid entries are rejected before publishing', () => {
	for (const [collection, values] of [
		['instruments', { year: 2024 }],
		['instruments', { id: 'general' }],
		['instruments', { id: 'gear-combo' }],
		['instruments', { photo: 'body.jpg' }],
		['instruments', { photo: '../body.jpg', photoAlt: 'Body' }],
		['instruments', { slug: '../wrong' }],
		['gear', { category: 'other' }],
		['gear', { id: 'g'.repeat(116) }],
		['gear', { url: 'https://user:pass@example.org/' }],
		['songs', { title: '  ' }],
		['songs', { lesson: undefined }],
		['songs', { chords: 'javascript:alert(1)' }],
		['songs', { capo: 13 }],
	]) {
		const data = archive();
		Object.assign(data[collection][0], values);
		assert.ok(validateData(data).length, `${collection}: ${Object.keys(values)}`);
	}
});

test('privacy diagnostics identify only the line and category of likely values', () => {
	const source = [
		'Serial numbers, invoices and exact prices stay private. Model code: LM1234.',
		'| Serial no. | S0123456 |',
		'{"invoiceId":"AB-1234"}',
		'Email: example@example.org',
		'Phone: +31 6 00000000',
		'Cost: €2,000',
		'[Archive](../../resources/notes.md)',
	].join('\n');
	assert.deepEqual(privacyFindings(source), [
		{ line: 2, kind: 'private record identifier' },
		{ line: 3, kind: 'private record identifier' },
		{ line: 4, kind: 'email address' },
		{ line: 5, kind: 'phone number' },
		{ line: 6, kind: 'price or amount' },
		{ line: 7, kind: 'private source link' },
	]);
});

test('checks rendered sections, paths and assets while ignoring markup in scripts', async (t) => {
	const dir = await mkdtemp(path.join(tmpdir(), 'guitar-links-'));
	t.after(() => rm(dir, { recursive: true, force: true }));
	await mkdir(path.join(dir, 'stories'));
	await writeFile(path.join(dir, 'stories', 'index.html'), `
		<h2 id="café">Café</h2><a href="#caf%C3%A9">Section</a>
		<a href="../#top">Home</a><a href="/stories">Self</a>
		<a href="https://example.org/?x=1&amp;y=2#one">External</a>
		<script>const text = '<a href="/no-page/">';</script>`);
	await writeFile(path.join(dir, 'index.html'), `
		<a href="https://example.com/stories/index.html?x=1#café">Story</a>
		<a href="https://example.org/?x=1&amp;y=2#two">Same external</a>
		<a href="stories/#removed">Stale section</a><a href="/gone/">Stale page</a>
		<template><a id="hidden" href="#hidden">Template links</a></template>
		<img src="/missing.jpg" alt="Photo">`);
	const { errors, external } = await checkLinks(dir, 'https://example.com');
	assert.deepEqual([...external.keys()], ['https://example.org/?x=1&y=2']);
	assert.equal(errors.length, 4);
	assert.match(errors.join('\n'), /missing section \/stories\/#removed/);
	assert.match(errors.join('\n'), /missing section \/#hidden/);
	assert.match(errors.join('\n'), /missing file or page \/gone\//);
	assert.match(errors.join('\n'), /missing file or page \/missing.jpg/);
});

test('advisory checks only use HEAD on reviewed HTTPS destinations, without following redirects', async () => {
	const target = 'https://github.com/mrfloris/guitars';
	const calls = [];
	const request = async (url, options) => {
		calls.push([url.href, options.method, options.redirect]);
		return { status: 301, ok: false };
	};
	assert.equal(await probeReference(target, request), 'HTTP 301');
	for (const link of ['http://github.com', 'https://127.0.0.1/', 'https://github.com:123/', 'https://example.org']) {
		assert.match(await probeReference(link, request), /Skipped/);
	}
	assert.deepEqual(calls, [[target, 'HEAD', 'manual']]);
	assert.equal(await probeReference(target, async () => ({ ok: true })), undefined);
	assert.match(await probeReference(target, async () => { throw new Error(); }), /Timeout/);
});
