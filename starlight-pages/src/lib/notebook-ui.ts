import {
	backupFile, emptyBook, parseBackup, readBook, receivedEvent, restoreBook, saveBook, storageKey,
	temporaryOnly, type Entry, type Notebook,
} from './notebook';

const el = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;
const instrument = el<HTMLSelectElement>('instrument');
const category = el<HTMLSelectElement>('category');
const strings = el<HTMLInputElement>('strings');
const tuning = el<HTMLInputElement>('tuning');
const date = el<HTMLInputElement>('entry-day');
const detail = el<HTMLTextAreaElement>('detail');
const pending = el<HTMLInputElement>('pending');
const form = el<HTMLFormElement>('new-entry');
const status = el('book-status');
const backupStatus = el('backup-status');
const fileInput = el<HTMLInputElement>('book-file');
const dialog = el<HTMLDialogElement>('book-confirm');
const names = new Map(Array.from(instrument.options, o => [o.value, o.text]));
const songs = new Map(Array.from(el<HTMLTemplateElement>('song-names').content.querySelectorAll('a'),
	a => [a.dataset.id, a]));
let editing: Entry | null = null;
let dirty = false;
let selected = instrument.value;
let visibleSessions = 10;

function today() {
	const now = new Date();
	return new Date(now.getTime() - now.getTimezoneOffset() * 60000).toISOString().slice(0, 10);
}
const dayText = (day: string) => new Date(day + 'T12:00:00').toLocaleDateString(undefined, {dateStyle:'medium'});

function ask(question: string, label: string, action: () => void) {
	el('book-question').textContent = question;
	el('confirm-label').textContent = label;
	dialog.returnValue = '';
	dialog.addEventListener('close', () => {
		if (dialog.returnValue === 'yes') action();
	}, {once:true});
	dialog.showModal();
}
function save(book: Notebook, message: string) {
	const stored = saveBook(book);
	status.textContent = stored ? message : 'Temporary change only.';
	el('book-warning').hidden = stored;
}
function beforeDiscard(action: () => void) {
	if (dirty) ask('Discard the changes to this unsaved entry?', 'Discard', action);
	else action();
}
form.addEventListener('input', () => { dirty = true; });
window.addEventListener('beforeunload', event => {
	if (dirty) event.preventDefault();
});
function resetEntry() {
	editing = null;
	dirty = false;
	form.reset();
	date.value = today();
	el('date-label').textContent = 'Date';
	el('cancel-edit').hidden = true;
	el('submit-entry').textContent = 'Save entry';
	detail.setCustomValidity('');
	status.textContent = '';
}
function setInstrument(id: string) {
	if (!names.has(id)) return;
	selected = instrument.value = id;
	const url = new URL(location.href);
	url.searchParams.set('instrument', id);
	url.hash = 'maintenance';
	history.replaceState(null, '', url);
}
function edit(entry: Entry) {
	setInstrument(entry.instrument);
	resetEntry();
	render();
	editing = entry;
	category.value = entry.category;
	date.value = entry.date;
	detail.value = entry.detail;
	pending.checked = entry.pending;
	el('date-label').textContent = pending.checked ? 'Due date' : 'Date';
	el('cancel-edit').hidden = false;
	el('submit-entry').textContent = 'Update entry';
	el('maintenance').scrollIntoView();
	detail.focus({ preventScroll: true });
}
function changeEntry(id: string, complete: boolean) {
	const book = readBook();
	const entry = book.entries.find(row => row.id === id);
	if (!entry) return render();
	if (complete) {
		entry.pending = false;
		entry.date = today();
	} else {
		book.entries = book.entries.filter(row => row.id !== id);
	}
	if (editing?.id === id) resetEntry();
	save(book, complete ? 'Task completed.' : 'Entry deleted.');
	render();
}
function button(text: string, action: () => void) {
	const node = document.createElement('button');
	node.type = 'button';
	node.textContent = text;
	node.addEventListener('click', action);
	return node;
}
function row(title: string, notes: string, actions: HTMLElement[]) {
	const li = document.createElement('li');
	const small = document.createElement('small');
	const body = document.createElement('div');
	const bar = document.createElement('div');
	small.textContent = title;
	body.textContent = notes;
	bar.className = 'actions';
	bar.append(...actions);
	li.append(small, body, bar);
	return li;
}
function list(id: string, entries: Entry[], none: string) {
	const items = entries.map(entry => {
		const actions = [
			button('Edit', () => beforeDiscard(() => edit(entry))),
			button('Delete', () => ask('Delete this log entry?', 'Delete', () => changeEntry(entry.id, false))),
		];
		if (entry.pending) actions.unshift(button('Complete today', () => {
			const finish = () => changeEntry(entry.id, true);
			if (editing?.id === entry.id) beforeDiscard(finish);
			else finish();
		}));
		const due = entry.pending ? (entry.date < today() ? 'Overdue · ' : 'Due · ') : '';
		return row([due + dayText(entry.date), names.get(entry.instrument) || entry.instrument,
			entry.category].join(' · '), entry.detail, actions);
	});
	el(id).replaceChildren(...(items.length ? items : [row(none, '', [])]));
}
function renderHistory(book: Notebook) {
	const sessions = Object.entries(book.songs).flatMap(([key, prefs]) =>
		prefs.history.map(stamp => ({key, stamp}))).sort((a, b) => b.stamp.localeCompare(a.stamp));
	const items = sessions.slice(0, visibleSessions).map(({key, stamp}) => {
		const link = songs.get(key);
		const remove = button('Remove', () => ask('Remove this practice session?', 'Remove', () => {
			const current = readBook();
			const stamps = current.songs[key]?.history;
			const index = stamps?.indexOf(stamp);
			if (index >= 0) {
				stamps.splice(index, 1);
				save(current, 'Session removed.');
			}
			renderHistory(current);
		}));
		const item = row(new Date(stamp).toLocaleString(undefined, {dateStyle:'medium',timeStyle:'short'}),
			link ? '' : key, [remove]);
		if (link) item.children[1].append(link.cloneNode(true));
		return item;
	});
	el('sessions').replaceChildren(...items);
	el('more-sessions').hidden = sessions.length <= visibleSessions;
}
function render() {
	const book = readBook();
	el('book-warning').hidden = !temporaryOnly();
	for (const { instrument: key } of book.entries) {
		if (!names.has(key)) {
			names.set(key, key);
			instrument.add(new Option(key, key));
		}
	}
	const id = instrument.value;
	const setup = Object.hasOwn(book.setups, id) ? book.setups[id] : undefined;
	if (strings.value !== (setup?.strings || '')) strings.value = setup?.strings || '';
	if (tuning.value !== (setup?.tuning || '')) tuning.value = setup?.tuning || '';
	el('setup-save').hidden = el('preferences').hidden = id === 'general' || id.startsWith('gear-');
	const entries = book.entries.filter(item => item.instrument === id).sort((a,b) => b.date.localeCompare(a.date));
	const latest = ['Strings','Setup','Service'].flatMap(label => {
		const last = entries.find(e => !e.pending && e.category === label);
		return last ? [label + ' · ' + dayText(last.date)] : [];
	});
	el('last-service').textContent = latest.join('   /   ');
	list('log', entries, 'No entries yet for this selection.');
	list('task-list', book.entries.filter(e => e.pending).sort((a,b) => a.date.localeCompare(b.date)), 'No open tasks.');
	renderHistory(book);
}
instrument.addEventListener('change', () => {
	const next = instrument.value;
	instrument.value = selected;
	beforeDiscard(() => {
		setInstrument(next);
		resetEntry();
		render();
	});
});
for (const field of [strings, tuning]) {
	field.addEventListener('input', () => {
		const book = readBook();
		book.setups[instrument.value] = { strings: strings.value, tuning: tuning.value };
		save(book, 'Preferences saved.');
	});
}
pending.addEventListener('change', () => {
	el('date-label').textContent = pending.checked ? 'Due date' : 'Date';
});
detail.addEventListener('input', () => detail.setCustomValidity(''));
el('cancel-edit').onclick = () => beforeDiscard(resetEntry);
form.addEventListener('submit', event => {
	event.preventDefault();
	if (!detail.value.trim()) {
		detail.setCustomValidity('Add a short description.');
		return void detail.reportValidity();
	}
	const book = readBook();
	const entry = {
		id: editing?.id || crypto.randomUUID(), instrument: instrument.value, date: date.value,
		category: category.value, detail: detail.value.trim(), pending: pending.checked,
	};
	const index = book.entries.findIndex(old => old.id === editing?.id);
	if (editing && JSON.stringify(book.entries[index]) !== JSON.stringify(editing)) {
		ask('This entry changed or was removed elsewhere. Save your changes as a separate entry?', 'Save a copy', () => {
			const latest = readBook();
			latest.entries.unshift({ ...entry, id: crypto.randomUUID() });
			resetEntry();
			save(latest, 'Copy saved.');
			render();
		});
		return;
	}
	if (index < 0) book.entries.unshift(entry);
	else book.entries[index] = entry;
	resetEntry();
	save(book, entry.pending ? 'Task saved.' : 'Entry saved.');
	render();
});
el('more-sessions').onclick = () => {
	visibleSessions += 20;
	renderHistory(readBook());
};
function download(blob: Blob, extension: string) {
	const a = document.createElement('a');
	a.href = URL.createObjectURL(blob);
	a.download = 'guitars-notebook-' + today() + extension;
	document.body.append(a);
	a.click();
	a.remove();
	setTimeout(() => URL.revokeObjectURL(a.href), 30000);
}
el('download-book').onclick = () => download(backupFile(readBook()), '.json');
function replace(source: string, message: string) {
	try {
		restoreBook(source);
		resetEntry();
		render();
		backupStatus.textContent = message;
	} catch {
		backupStatus.textContent = 'Could not write to this browser. Check storage permissions and free space.';
	}
}
const disconnectNotice = __DEVICE_SYNC_ENABLED__ ? ' This also disconnects sync.' : '';
el('open-backup').onclick = () => fileInput.click();
fileInput.onchange = async () => {
	const file = fileInput.files?.[0];
	if (!file) return;
	fileInput.value = '';
	try {
		if (file.size > 20 * 1024 * 1024) throw new Error('File too large.');
		const source = await file.text();
		const data = parseBackup(source);
		ask('Replace all local data with this backup? It contains ' + data.entries.length + ' log entries and ' +
			Object.keys(data.songs).length + ' song records.' + disconnectNotice + ' This cannot be undone.',
			'Restore', () => replace(source, 'Backup restored.'));
	} catch {
		backupStatus.textContent = 'Choose a valid guitars notebook JSON backup under 20 MB. No changes were made.';
	}
};
el('empty-book').onclick = () => ask(
	'Delete all local log entries, tasks, preferences, song notes and practice history in this browser?' +
		disconnectNotice + ' This cannot be undone.',
	'Clear all', () => replace(JSON.stringify(emptyBook()), 'Local data cleared.'));

const requested = new URL(location.href).searchParams.get('instrument');
if (requested && names.has(requested)) selected = instrument.value = requested;
resetEntry();
render();
el('notebook-app').hidden = false;
window.addEventListener('storage', e => {
	if (!e.key || e.key === storageKey) render();
});
window.addEventListener('pageshow', event => { if (event.persisted) render(); });
if (__DEVICE_SYNC_ENABLED__) {
	window.addEventListener(receivedEvent, render);
	void import('./sync-controls').then(({ setupSync }) => {
		setupSync(ask, download, id => names.get(id) || songs.get(id)?.textContent || id);
	});
}
