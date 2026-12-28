import { readdir, readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { parse } from 'parse5';

// Only the explicit external audit contacts these reviewed hosts. New domains
// get a warning until added here. Redirects never trigger a second request.
const referenceHosts = new Set([
	'furchguitars.com', 'github.com', 'nuxaudio.com', 'tabs.ultimate-guitar.com',
	'www.etsy.com', 'www.gibson.com', 'www.tfoa.eu', 'www.thomann.nl', 'www.youtube.com',
]);

function inspectPage(html) {
	const ids = new Set();
	const links = new Set();
	const assets = new Set();
	function visit(node, inTemplate = false) {
		if (node.attrs) {
			const { id, name, href, src, rel } = Object.fromEntries(node.attrs.map((attr) => [attr.name, attr.value]));
			if (id && !inTemplate) ids.add(id);
			if (name && node.tagName === 'a' && !inTemplate) ids.add(name);
			if (href && ['a', 'area'].includes(node.tagName)) links.add(href);
			if (href && node.tagName === 'link' && rel !== 'canonical') assets.add(href);
			if (src) assets.add(src);
		}
		// The notebook instantiates song links from an inert template.
		if (node.content) visit(node.content, true);
		for (const child of node.childNodes ?? []) visit(child, inTemplate);
	}
	visit(parse(html));
	return { ids, links, assets };
}

export async function checkLinks(directory, site) {
	const files = new Set();
	const pages = new Map();
	const errors = [];
	const external = new Map();
	for (const entry of await readdir(directory, { recursive: true, withFileTypes: true })) {
		if (!entry.isFile()) continue;
		const file = path.join(entry.parentPath, entry.name);
		const pathname = '/' + path.relative(directory, file).split(path.sep).join('/');
		files.add(pathname);
		if (entry.name.endsWith('.html')) {
			const route = pathname.replace(/\/index\.html$/, '/');
			pages.set(route, inspectPage(await readFile(file, 'utf8')));
		}
	}
	if (!pages.has('/')) errors.push('Missing dist/index.html. Build the site first.');

	for (const [route, page] of pages) {
		const base = new URL(route, site);
		for (const target of new Set([...page.links, ...page.assets])) {
			const url = URL.parse(target, base);
			if (!url || url.protocol === 'javascript:') {
				errors.push(`${route} contains an invalid link.`);
				continue;
			}
			if (!['https:', 'http:'].includes(url.protocol)) continue;
			if (url.host !== base.host) {
				if (page.links.has(target)) {
					url.hash = '';
					external.set(url.href, route);
				}
				continue;
			}

			let pathname, fragment;
			try {
				pathname = decodeURIComponent(url.pathname);
				fragment = decodeURIComponent(url.hash.slice(1).split(':~:text=')[0]);
			} catch {
				errors.push(`${route} has an incorrectly encoded link.`);
				continue;
			}
			const destination = pages.get(pathname.replace(/\/index\.html$/, '/')) ?? pages.get(pathname + '/');
			if (!destination && !files.has(pathname)) {
				errors.push(`${route} links to missing file or page ${url.pathname}`);
			} else if (destination && fragment && !destination.ids.has(fragment) && fragment.toLowerCase() !== 'top') {
				errors.push(`${route} links to missing section ${url.pathname}${url.hash}`);
			}
		}
	}
	return { errors, external, pages: pages.size };
}

export async function probeReference(target, request = fetch) {
	const url = new URL(target);
	if (url.protocol !== 'https:' || url.username || url.password || url.port || !referenceHosts.has(url.hostname)) {
		return 'Skipped unreviewed host or URL';
	}
	try {
		const response = await request(url, {
			method: 'HEAD',
			redirect: 'manual',
			signal: AbortSignal.timeout(8000),
		});
		if (!response.ok) return `HTTP ${response.status}`;
	} catch {
		return 'Timeout or connection error';
	}
}

async function main() {
	const project = fileURLToPath(new URL('../', import.meta.url));
	const host = (await readFile(path.join(project, 'public/CNAME'), 'utf8')).trim();
	const { errors, external, pages } = await checkLinks(path.join(project, 'dist'), `https://${host}/`);
	if (errors.length) {
		for (const error of errors) console.error('- ' + error);
		process.exitCode = 1;
		return;
	}
	console.log(`Internal links and sections verified across ${pages} HTML pages.`);
	if (!process.argv.includes('--external')) return;

	let warnings = 0;
	for (const [link, route] of external) {
		const problem = await probeReference(link);
		if (!problem) continue;
		warnings++;
		const { host, pathname } = new URL(link);
		const prefix = process.env.GITHUB_ACTIONS ? '::warning::' : 'Warning: ';
		console.warn(`${prefix}${problem} for ${host}${pathname} linked from ${route}. Review manually.`);
	}
	console.log(`${external.size} external destinations, ${warnings} advisory warnings.`);
}

if (process.argv[1] === fileURLToPath(import.meta.url)) await main();
