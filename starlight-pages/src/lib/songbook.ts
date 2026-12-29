import { readBook, readSong, receivedEvent, saveSong, storageKey, temporaryOnly, type SongPrefs } from './notebook';
import { emptySong } from './notebook-data';

const el = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById('sb-' + id) as T;
const dialog = el<HTMLDialogElement>('practice');
const list = el('list');
const search = el<HTMLInputElement>('search');
const guitarFilter = el<HTMLSelectElement>('guitar-filter');
const tuningFilter = el<HTMLSelectElement>('tuning-filter');
const statusFilter = el<HTMLSelectElement>('status-filter');
const views = document.querySelectorAll<HTMLButtonElement>('.sb-row button[data-view]');
const editor = el<HTMLDetailsElement>('editor');
const fields = {
	status: el<HTMLSelectElement>('status'),
	guitar: el<HTMLSelectElement>('guitar'),
	tuning: el<HTMLInputElement>('tuning'),
	capo: el<HTMLSelectElement>('capo'),
	notes: el<HTMLTextAreaElement>('notes'),
};
const date = new Intl.DateTimeFormat(undefined, { day: 'numeric', month: 'short', year: 'numeric' });
const rows = Array.from(list.querySelectorAll<HTMLElement>('[data-song]'), (card) => ({
	card,
	id: card.dataset.song!,
	title: card.querySelector('h2')!.textContent!,
	artist: card.querySelector('.sb-artist')!.textContent!,
	star: card.querySelector<HTMLButtonElement>('.sb-star')!,
	prefs: emptySong(),
}));
type Row = typeof rows[number];
let current: Row;
let view = 'all';
let lastLog = '';

function setup(row: Row) {
	const { prefs, card } = row;
	return {
		guitar: prefs.guitar || card.dataset.guitar || '',
		tuning: prefs.tuning.trim() || card.dataset.tuning || '',
		capo: prefs.capo || card.dataset.capo || '',
	};
}

function showSetup(node: HTMLElement, row: Row) {
	const { guitar, tuning, capo } = setup(row);
	const choice = Array.from(fields.guitar.options).find((option) => guitar && option.value === guitar);
	node.replaceChildren();
	if (choice?.dataset.slug) {
		const link = document.createElement('a');
		link.textContent = choice.text;
		link.href = '/guitars/' + choice.dataset.slug + '/';
		node.append(link);
	} else if (choice) node.append(choice.text);
	for (const item of [tuning, capo === '0' ? 'No capo' : capo && 'Capo ' + capo]) {
		if (item) node.append(node.hasChildNodes() ? ' · ' + item : item);
	}
	node.hidden = !node.hasChildNodes();
}

function showCard(row: Row) {
	const { card, prefs } = row;
	row.star.setAttribute('aria-pressed', String(prefs.favorite));
	showSetup(card.querySelector('.sb-setup')!, row);
	const progress = card.querySelector<HTMLElement>('.sb-progress')!;
	progress.hidden = prefs.status === 'Interested' && !prefs.history.length;
	progress.textContent = prefs.status + (prefs.history.length ? ' · Last played ' + date.format(new Date(prefs.history[0])) : '');
}

function showWarnings() {
	document.querySelectorAll<HTMLElement>('.sb-error').forEach((warning) => {
		warning.hidden = !temporaryOnly();
		if (!warning.hidden) warning.textContent = 'Browser storage unavailable. Changes will be lost when you leave this page.';
	});
}

function refreshTunings() {
	const selected = tuningFilter.value;
	const tunings = new Set(rows.map((row) => setup(row).tuning).filter(Boolean));
	// Keep an active filter visible even when the last matching setup changes.
	if (selected && selected !== ':unset') tunings.add(selected);
	tuningFilter.length = 2;
	for (const tuning of Array.from(tunings).sort()) tuningFilter.add(new Option(tuning, tuning));
	tuningFilter.value = selected;
}

function filter() {
	const query = search.value.trim().toLowerCase();
	const terms = query.split(/\s+/);
	const active = [guitarFilter, tuningFilter, statusFilter].filter((field) => field.value).length;
	el('filter-count').textContent = active ? String(active) : '';
	const filtered = active > 0 || !!query;
	el('clear').hidden = !filtered && view === 'all';
	views.forEach((button) => button.setAttribute('aria-pressed', String(button.dataset.view === view)));
	const ordered = view === 'recent'
		? [...rows].sort((a, b) => (b.prefs.history[0] || '').localeCompare(a.prefs.history[0] || ''))
		: rows;
	let count = 0;
	ordered.forEach((row, i) => {
		const { card, title, artist, prefs } = row;
		const { guitar, tuning } = setup(row);
		const name = (title + ' ' + artist).toLowerCase();
		card.hidden = (view === 'recent' && !prefs.history.length) || (view === 'favorites' && !prefs.favorite)
			|| !terms.every((term) => name.includes(term))
			|| (!!guitarFilter.value && guitarFilter.value !== (guitar || ':unset'))
			|| (!!tuningFilter.value && tuningFilter.value !== (tuning || ':unset'))
			|| (!!statusFilter.value && statusFilter.value !== prefs.status);
		if (list.children[i] !== card) list.insertBefore(card, list.children[i]);
		if (!card.hidden) count++;
	});
	let message = filtered ? count + (count === 1 ? ' song' : ' songs') : '';
	if (!count) {
		message = 'No matching songs. Try another search or clear the filters.';
		if (guitarFilter.value && !query && !statusFilter.value && !tuningFilter.value && view === 'all') {
			message = 'No songs match this guitar. Clear the filter and choose Practice → Setup and notes to assign a guitar.';
		}
		if (!filtered && view === 'favorites') message = 'Star a song to keep it here.';
		if (!filtered && view === 'recent') message = 'Log a session in Practice to see your recent songs.';
	}
	el('results').textContent = message;
}

function showSession() {
	const { history, notes } = current.prefs;
	showSetup(el('setup'), current);
	el('notes-preview').textContent = notes;
	const justLogged = !!lastLog && lastLog === history[0];
	el('log').hidden = justLogged || history.length >= 5000;
	el('undo').hidden = !justLogged;
	el('history').textContent = history.length === 0 ? 'No sessions logged yet.'
		: (justLogged ? 'Session logged. ' : '') + history.length + (history.length === 1 ? ' session' : ' sessions')
			+ ' · Last played ' + date.format(new Date(history[0]))
			+ (history.length >= 5000 ? ' · Session limit reached.' : '');
}

function fillEditor() {
	const values = { ...current.prefs, ...setup(current) };
	for (const key of Object.keys(fields) as (keyof typeof fields)[]) {
		if (fields[key].value !== values[key]) fields[key].value = values[key];
	}
	showSession();
}

function openSong(row: Row) {
	current = row;
	lastLog = '';
	editor.open = false;
	el('title').textContent = row.title;
	el('artist').textContent = row.artist;
	el('note').textContent = row.card.querySelector('.sb-note')?.textContent || '';
	el('links').replaceChildren(...Array.from(row.card.querySelectorAll('.sb-actions a'), (a) => a.cloneNode(true)));
	fillEditor();
	dialog.showModal();
	dialog.scrollTop = 0;
}

function update(row: Row, change: Partial<SongPrefs>) {
	row.prefs = { ...readSong(row.id), ...change };
	saveSong(row.id, row.prefs);
	showWarnings();
	if (change.notes !== undefined) {
		el('notes-preview').textContent = change.notes;
		return;
	}
	showCard(row);
	if (dialog.open) showSession();
	if (change.tuning !== undefined) refreshTunings();
	filter();
}

for (const row of rows) {
	row.star.addEventListener('click', () => {
		update(row, { favorite: !row.prefs.favorite });
		if (row.card.hidden) search.focus();
	});
	row.card.querySelector('.sb-primary')!.addEventListener('click', () => openSong(row));
}
for (const key of Object.keys(fields) as (keyof typeof fields)[]) {
	fields[key].addEventListener('input', () => update(current, { [key]: fields[key].value }));
}
el('log').addEventListener('click', () => {
	const { history } = readSong(current.id);
	if (history.length >= 5000 || lastLog === history[0]) return;
	lastLog = new Date().toISOString();
	update(current, { history: [lastLog, ...history] });
	el('undo').focus();
});
el('undo').addEventListener('click', () => {
	const { history } = readSong(current.id);
	if (!lastLog || history[0] !== lastLog) return;
	lastLog = '';
	update(current, { history: history.slice(1) });
	el('log').focus();
});
el('close').addEventListener('click', () => dialog.close());
el('done').addEventListener('click', () => {
	editor.open = false;
	el('close').focus();
	dialog.scrollTop = 0;
});

[search, guitarFilter, tuningFilter, statusFilter].forEach((input) => input.addEventListener('input', filter));
views.forEach((button) => button.addEventListener('click', () => {
	view = button.dataset.view!;
	filter();
}));
el('clear').addEventListener('click', () => {
	view = 'all';
	search.value = guitarFilter.value = tuningFilter.value = statusFilter.value = '';
	const url = new URL(location.href);
	if (url.searchParams.has('guitar')) {
		url.searchParams.delete('guitar');
		history.replaceState(history.state, '', url);
	}
	refreshTunings();
	filter();
	search.focus();
});

// Screen wake is opt-in and scoped to the visible practice dialog.
const awake = el<HTMLInputElement>('awake');
let lock: WakeLockSentinel | undefined;
let requesting = false;
async function syncWake() {
	const wanted = () => dialog.open && awake.checked && document.visibilityState === 'visible';
	if (!wanted()) {
		const old = lock;
		lock = undefined;
		await old?.release();
		return;
	}
	if (lock || requesting) return;
	requesting = true;
	try {
		const next = await navigator.wakeLock.request('screen');
		if (!wanted()) return await next.release();
		lock = next;
		next.addEventListener('release', () => {
			if (lock !== next) return;
			lock = undefined;
			if (wanted()) {
				awake.checked = false;
				el('wake-message').textContent = 'The device stopped keeping the screen awake.';
			}
		});
	} catch {
		if (wanted()) {
			awake.checked = false;
			el('wake-message').textContent = 'This device could not keep the screen awake.';
		}
	} finally {
		requesting = false;
	}
}
awake.parentElement!.hidden = !navigator.wakeLock;
awake.addEventListener('change', () => {
	el('wake-message').textContent = '';
	syncWake();
});
document.addEventListener('visibilitychange', syncWake);
dialog.addEventListener('close', () => {
	awake.checked = false;
	el('wake-message').textContent = '';
	syncWake();
	if (current.card.hidden) search.focus();
});

function refresh() {
	const { songs } = readBook();
	for (const row of rows) {
		row.prefs = Object.hasOwn(songs, row.id) ? songs[row.id] : emptySong();
		showCard(row);
	}
	if (dialog.open) fillEditor();
	refreshTunings();
	showWarnings();
	filter();
}
window.addEventListener('storage', (event) => {
	if (event.key === storageKey || event.key === null) refresh();
});
window.addEventListener('pageshow', (event) => { if (event.persisted) refresh(); });
if (__DEVICE_SYNC_ENABLED__) {
	window.addEventListener(receivedEvent, refresh);
	void import('./device-sync').then(({ startSync }) => startSync(el('sync')));
}
const instrument = new URLSearchParams(location.search).get('guitar');
if (instrument && Array.from(guitarFilter.options).some((option) => option.value === instrument)) {
	guitarFilter.value = instrument;
	el<HTMLDetailsElement>('filters').open = true;
}
refresh();
document.getElementById('practice-shelf')!.dataset.ready = '';
