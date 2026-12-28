import assert from 'node:assert/strict';
import test from 'node:test';
import instruments from '../src/data/instruments.json' with { type: 'json' };
import { comparisonData, readPair } from '../src/lib/comparison.ts';

const { records, labels } = comparisonData(instruments);
const pair = (params) => readPair(records, new URLSearchParams(params));

test('comparison only links profiles and preserves the source of each year and specification', () => {
	assert.equal(records.length, instruments.filter((entry) => entry.slug).length);
	for (const { id, fields, href } of records) {
		const source = instruments.find((entry) => entry.id === id);
		assert.ok(source.slug);
		assert.equal(href, `/guitars/${source.slug}/`);
		assert.equal(fields.Year, source.year ? `${source.year} (${source.yearKind.toLowerCase()})` : undefined);
		for (const [label, value] of Object.entries(source.specs ?? {})) {
			assert.ok(labels.includes(label));
			assert.equal(fields[label], value);
		}
	}
	assert.equal(new Set(labels).size, labels.length);
});

test('any two profiles can be compared in either order and shared by URL', () => {
	for (const first of records) {
		for (const second of records) {
			const [a, b] = pair({ first: first.id, second: second.id });
			assert.equal(a, first);
			assert.notEqual(a, b);
			if (first !== second) assert.equal(b, second);
		}
	}
});

test('partial, unknown and duplicate selections always have a distinct partner', () => {
	assert.deepEqual(pair({ first: 'missing', second: 'missing' }), records.slice(0, 2));
	for (const record of records) {
		assert.equal(pair({ first: record.id })[0], record);
		assert.equal(pair({ second: record.id })[1], record);
		assert.notEqual(pair({ first: record.id, second: record.id })[1], record);
	}
});
