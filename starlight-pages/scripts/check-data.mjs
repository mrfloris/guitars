import { z } from 'astro/zod';

const text = z.string().trim().min(1);
// Notebook keys accept 120 characters, including the gear- prefix.
const id = z.string().max(120).regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/, 'Expected a lowercase slug');
const link = z.url({ protocol: /^https$/, hostname: z.regexes.domain }).refine((value) => {
	const url = URL.parse(value);
	return value.startsWith('https://') && url && !url.username && !url.password && !/\.(?:localhost|local|internal)$/i.test(url.hostname);
}, 'Expected a public HTTPS URL without credentials');

const instrument = z.object({
	id: id.refine((value) => value !== 'general' && !value.startsWith('gear-'), 'Reserved notebook ID'),
	name: text,
	slug: id.nullable(),
	status: z.enum(['Owned', 'Inherited', 'Build project', 'Identification pending', 'On loan']),
	type: text,
	summary: text,
	handedness: text.optional(),
	year: z.int().positive().optional(),
	yearKind: z.enum(['Build year', 'Model year']).optional(),
	group: text.optional(),
	specs: z.record(text, text).optional(),
	photo: z.string().regex(/^[a-zA-Z0-9_-]+\.(?:jpe?g|png|webp|avif)$/, 'Expected a photo filename').optional(),
	photoAlt: text.optional(),
	sidebarLabel: text.optional(),
}).refine((item) => Boolean(item.year) === Boolean(item.yearKind), 'Include year and yearKind together')
	.refine((item) => !item.photo || item.photoAlt, 'Include photoAlt with each photo');

const song = z.object({
	id,
	title: text,
	artist: text,
	chords: link.optional(),
	chordLabel: text.optional(),
	lesson: link.optional(),
	guitar: id.optional(),
	tuning: text.max(100).optional(),
	capo: z.int().min(0).max(12).optional(),
	note: text.optional(),
}).refine((item) => item.chords || item.lesson, 'Include a chords or lesson link');

const gearItem = z.object({
	id: id.max(115),
	name: text,
	category: z.enum(['amps', 'pedalboards', 'accessories']),
	summary: text,
	url: link.optional(),
	status: z.enum(['Owned', 'On loan', 'Research', 'Former', 'Project']),
});

const archive = z.object({
	instruments: z.array(instrument),
	songs: z.array(song),
	gear: z.array(gearItem),
});

// Shared by the entry generator and check:docs. No writes or transformations.
export function validateData(input, { routes, photos } = {}) {
	const result = archive.safeParse(input);
	if (!result.success) {
		return result.error.issues.map(({ path, message }) => `${path.join('.')}: ${message}`);
	}

	const errors = [];
	for (const [name, entries] of Object.entries(result.data)) {
		const ids = new Set();
		for (const { id } of entries) {
			if (ids.has(id)) errors.push(`Duplicate id in ${name}.json: ${id}`);
			ids.add(id);
		}
	}
	const { instruments, songs } = result.data;
	const slugs = new Set();
	for (const { id, slug, photo } of instruments) {
		if (slug) {
			if (slugs.has(slug)) errors.push(`Duplicate guitar slug: ${slug}`);
			slugs.add(slug);
			if (routes && !routes.has(`/guitars/${slug}/`)) errors.push(`${id} links to a missing guitar page.`);
		}
		if (photo && photos && !photos.has(photo)) errors.push(`${id} has a missing photo in src/assets/instruments/.`);
	}
	const instrumentIds = new Set(instruments.map(({ id }) => id));
	for (const { id, guitar } of songs) {
		if (guitar && !instrumentIds.has(guitar)) errors.push(`${id} references an unknown guitar.`);
	}
	return errors;
}
