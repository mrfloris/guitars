import { readdir, readFile, realpath } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { validateData } from './check-data.mjs';
import { warnAboutPrivacy } from './check-privacy.mjs';

const projectRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const repositoryRoot = path.resolve(projectRoot, '..');
const docsRoot = path.join(projectRoot, 'src', 'content', 'docs');
const dataRoot = path.join(projectRoot, 'src', 'data');
const configPath = path.join(projectRoot, 'astro.config.mjs');
const cnamePath = path.join(projectRoot, 'public', 'CNAME');
const readmePath = path.join(repositoryRoot, 'README.md');

async function publicFiles(directory) {
	const files = [];
	for (const entry of await readdir(directory, { withFileTypes: true })) {
		if (entry.name.startsWith('.') || entry.name === 'resources') continue;
		const file = path.join(directory, entry.name);
		if (entry.isDirectory()) files.push(...await publicFiles(file));
		if (entry.isFile() && /\.(mdx?|astro|json|html|svg|txt|js|ts|guitars-sync)$/i.test(file)) files.push(file);
	}
	return files;
}

function routeFor(file) {
	const relativePath = path.relative(docsRoot, file).split(path.sep).join('/');
	const withoutExtension = relativePath.replace(/\.(?:md|mdx)$/, '');
	const route = withoutExtension === 'index' ? '' : withoutExtension.replace(/\/index$/, '');
	return route ? `/${route}/` : '/';
}

function normalizeRoute(target) {
	const pathname = target.split(/[?#]/, 1)[0];
	if (pathname === '/') return pathname;
	return `${pathname.replace(/\/+$/, '')}/`;
}

function internalLinks(source) {
	const targets = [];
	const patterns = [
		/\]\((\/[^)\s]+)\)/g,
		/href=\\?["'](\/[^"'\\\s]+)\\?["']/g,
		/^\s*link:\s*(\/\S+)\s*$/gm,
	];

	for (const pattern of patterns) {
		for (const match of source.matchAll(pattern)) targets.push(match[1]);
	}

	return targets;
}

const docs = new Map();
const routes = new Map();
const errors = [];
const data = {};

// Only inspect text destined for publication. Never traverse the research archive.
for (const root of [docsRoot, dataRoot, path.join(projectRoot, 'src/components'), path.join(projectRoot, 'public')]) {
	if (await realpath(root) !== root) throw new Error('Public content directories must not be symlinks.');
	for (const file of await publicFiles(root)) {
		const relativeFile = path.relative(projectRoot, file);
		if (/^guitars-notebook-.*\.json$|\.guitars-sync$/i.test(path.basename(file))) {
			errors.push('Remove the private notebook backup or sync file from the public source tree before building.');
			continue;
		}
		const source = await readFile(file, 'utf8');
		if (/-----BEGIN (?:[A-Z]+ )?PRIVATE KEY-----|["'](?:privateKey|accessToken|refreshToken)["']\s*:\s*["'][^"']{16,}/i.test(source)) {
			errors.push('Remove private credentials from published content before building.');
			continue;
		}
		warnAboutPrivacy(relativeFile, source);
		if (root === docsRoot && /\.mdx?$/.test(file)) docs.set(file, source);
		if (path.dirname(file) === dataRoot && file.endsWith('.json')) {
			try {
				data[path.basename(file, '.json')] = JSON.parse(source);
			} catch {
				errors.push(`${relativeFile} must be valid JSON.`);
			}
		}
	}
}

for (const [file, source] of docs) {
	const route = routeFor(file);
	const relativeFile = path.relative(projectRoot, file);
	if (routes.has(route)) {
		errors.push(`Duplicate route ${route}: ${routes.get(route)} and ${relativeFile}`);
	}
	routes.set(route, relativeFile);

	const frontmatter = source.match(/^---\r?\n([\s\S]*?)\r?\n---(?:\r?\n|$)/);
	if (!frontmatter || !/^title:\s*.+$/m.test(frontmatter[1])) {
		errors.push(`${relativeFile} is missing a title in its frontmatter.`);
	}
}

const photoDirectory = path.join(projectRoot, 'src', 'assets', 'instruments');
const entries = await readdir(photoDirectory, { withFileTypes: true }).catch((error) => {
	if (error.code === 'ENOENT') return [];
	throw error;
});
const photos = new Set(entries.filter((entry) => entry.isFile()).map((entry) => entry.name));
errors.push(...validateData(data, { routes, photos }));

for (const [file, source] of docs) {
	const relativeFile = path.relative(projectRoot, file);
	for (const target of internalLinks(source)) {
		const route = normalizeRoute(target);
		if (!routes.has(route)) errors.push(`${relativeFile} links to missing route ${target}`);
	}
}

const config = await readFile(configPath, 'utf8');
for (const match of config.matchAll(/\bslug:\s*['"]([^'"]+)['"]/g)) {
	const route = normalizeRoute(`/${match[1]}/`);
	if (!routes.has(route)) errors.push(`astro.config.mjs sidebar links to missing route ${route}`);
}

const siteMatch = config.match(/\bsite:\s*['"]([^'"]+)['"]/);
if (!siteMatch) {
	errors.push('astro.config.mjs is missing the canonical site URL.');
} else {
	const siteUrl = new URL(siteMatch[1]);
	const cname = (await readFile(cnamePath, 'utf8')).trim();
	if (siteUrl.hostname !== cname) {
		errors.push(`public/CNAME (${cname}) does not match the configured site host (${siteUrl.hostname}).`);
	}

	const readme = await readFile(readmePath, 'utf8');
	const publicUrlPattern = new RegExp(
		`https://${siteUrl.hostname.replaceAll('.', '\\.')}(/[^)\\s]*)?`,
		'g',
	);
	for (const match of readme.matchAll(publicUrlPattern)) {
		const route = normalizeRoute(match[1] || '/');
		if (!routes.has(route)) errors.push(`README.md links to missing public route ${route}`);
	}
}

if (errors.length > 0) {
	console.error('Documentation consistency check failed:\n');
	for (const error of errors) console.error(`- ${error}`);
	process.exitCode = 1;
} else {
	console.log(`Documentation and archive data checks passed for ${docs.size} pages.`);
}
