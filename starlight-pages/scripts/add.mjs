import { closeSync, openSync, readFileSync, readdirSync, realpathSync, renameSync, unlinkSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { validateData } from './check-data.mjs';
import { privacyFindings } from './check-privacy.mjs';

const help = `Add a reviewed public entry from starlight-pages/

  npm run add -- guitar <id> --name NAME --type TYPE --status STATUS --summary TEXT
      [--handedness TEXT] [--year YEAR --year-kind KIND] [--sidebar-label TEXT]
  npm run add -- gear <id> --name NAME --category CATEGORY --status STATUS --summary TEXT [--url URL]
  npm run add -- song <id> --title TITLE --artist ARTIST [--chords URL] [--lesson URL]
      [--chord-label TEXT] [--guitar ID] [--tuning TEXT] [--capo 0-12] [--note TEXT]

Use --dry-run to preview without writing. Use lowercase, hyphenated IDs.
Songs need at least one HTTPS link. See AUTHORING.md for examples and statuses.`;

const collections = { guitar: 'instruments', gear: 'gear', song: 'songs' };
const fields = {
	guitar: ['name', 'type', 'status', 'summary', 'handedness', 'year', 'year-kind', 'sidebar-label'],
	gear: ['name', 'category', 'status', 'summary', 'url'],
	song: ['title', 'artist', 'chords', 'lesson', 'chord-label', 'guitar', 'tuning', 'capo', 'note'],
};

function argumentsForEntry(args) {
	const kind = args.find((arg) => !arg.startsWith('-'));
	if (!Object.hasOwn(collections, kind)) throw new Error('Choose guitar, gear or song.');
	const options = Object.fromEntries(fields[kind].map((key) => [key, { type: 'string' }]));
	options['dry-run'] = { type: 'boolean', default: false };
	const { positionals, values } = parseArgs({ args, options, allowPositionals: true });
	if (positionals.length !== 2) throw new Error('Supply one entry ID after the entry type.');
	const id = positionals[1];
	const entry = { id };
	if (kind === 'guitar') entry.slug = id;
	for (const key of fields[kind]) {
		if (values[key] === undefined) continue;
		const value = values[key].trim();
		if (/[\r\n\0]/.test(value)) throw new Error(`--${key} must be a single line.`);
		const field = key.replace(/-([a-z])/g, (_, letter) => letter.toUpperCase());
		if (key === 'year' || key === 'capo') {
			if (!/^\d+$/.test(value)) throw new Error(`--${key} needs a whole number.`);
			entry[field] = Number(value);
		} else {
			entry[field] = value;
		}
	}
	return { kind, entry, dryRun: values['dry-run'] };
}

function guitarPage(item) {
	const rows = [
		['Instrument', item.name], ['Type', item.type], ['Handedness', item.handedness],
		[item.yearKind, item.year], ['Status', item.status],
	];
	const escapeText = (value) => String(value).replace(/[\\`*_<>&[\]|]/g, '\\$&');
	return [
		'---',
		'title: ' + JSON.stringify(item.name),
		'description: ' + JSON.stringify(item.summary),
		'---', '',
		'## At A Glance', '',
		'| Detail | What is known |',
		'| --- | --- |',
		...rows.filter(([, value]) => value).map(([label, value]) => `| ${label} | ${escapeText(value)} |`),
		'', '## The Story', '',
		escapeText(item.summary), '',
		'## Still To Document', '',
		'- Confirm the specifications and record setup and maintenance notes.', '',
	].join('\n');
}

// Keep existing records byte-for-byte, including any manual formatting.
function appendEntry(source, entry, first) {
	const indent = source.match(/\n([ \t]+)\{/)?.[1] ?? '  ';
	const newline = source.includes('\r\n') ? '\r\n' : '\n';
	const item = JSON.stringify(entry, null, indent).split('\n').map((line) => indent + line).join(newline);
	const end = source.lastIndexOf(']');
	return source.slice(0, end).trimEnd() + (first ? '' : ',') + newline + item + newline + source.slice(end);
}

function writeNewFile(file, content) {
	const handle = openSync(file, 'wx');
	try {
		writeFileSync(handle, content);
	} catch (error) {
		unlinkSync(file);
		throw error;
	} finally {
		closeSync(handle);
	}
}

// One writer per collection. A failed page creation leaves the JSON untouched.
function writeEntry(file, before, after, page, content) {
	const staged = file + '.adding';
	writeNewFile(staged, after);
	let pageCreated = false;
	try {
		if (readFileSync(file, 'utf8') !== before) throw new Error('The data changed during editing. Please retry.');
		if (page) {
			writeNewFile(page, content);
			pageCreated = true;
		}
		renameSync(staged, file);
	} catch (error) {
		if (pageCreated) unlinkSync(page);
		unlinkSync(staged);
		throw error;
	}
}

export function addEntry(root, args) {
	const { kind, entry, dryRun } = argumentsForEntry(args);
	const project = realpathSync(root);
	// No command-line file imports or symlinks into the private archive.
	function publicPath(relative) {
		const file = path.join(project, relative);
		if (realpathSync(file) !== file) throw new Error(`Unexpected symlink in ${relative}.`);
		return file;
	}
	const collection = collections[kind];
	const data = {};
	const sources = {};
	for (const name of Object.values(collections)) {
		const file = publicPath(`src/data/${name}.json`);
		sources[name] = readFileSync(file, 'utf8');
		try {
			data[name] = JSON.parse(sources[name]);
		} catch {
			throw new Error(`Invalid JSON in ${name}.json.`);
		}
		if (!Array.isArray(data[name])) throw new Error(`Expected an array in ${name}.json.`);
	}

	data[collection].push(entry);
	const errors = validateData(data);
	if (errors.length) throw new Error(errors.join('\n'));
	for (const { kind } of privacyFindings(JSON.stringify(entry))) {
		throw new Error(`Possible ${kind}. Review PUBLICATION_POLICY.md and provide a public summary.`);
	}

	const file = publicPath(`src/data/${collection}.json`);
	const source = sources[collection];
	const updated = appendEntry(source, entry, data[collection].length === 1);
	let page, content;
	if (kind === 'guitar') {
		const directory = publicPath('src/content/docs/guitars');
		const routes = readdirSync(directory).map((name) => name.toLowerCase().replace(/\.mdx?$/, ''));
		if (entry.slug === 'index' || routes.includes(entry.slug)) throw new Error('That guitar page already exists.');
		page = path.join(directory, entry.slug + '.md');
		content = guitarPage(entry);
	}
	if (!dryRun) writeEntry(file, source, updated, page, content);
	const files = [file, page].filter(Boolean).map((name) => path.relative(project, name));
	return { dryRun, files, entry, content };
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
	const args = process.argv.slice(2);
	if (!args.length || args.includes('--help') || args.includes('-h')) {
		console.log(help);
	} else {
		try {
			const { dryRun, files, entry, content } = addEntry(fileURLToPath(new URL('../', import.meta.url)), args);
			if (dryRun) console.log(JSON.stringify(entry, null, 2), '\n' + (content ?? ''));
			console.log(dryRun ? 'Preview only' : 'Updated', files.join(', '));
		} catch (error) {
			console.error(error.message);
			console.error('See npm run add -- --help for usage.');
			process.exitCode = 1;
		}
	}
}
