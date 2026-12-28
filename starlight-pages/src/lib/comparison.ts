import type archive from '../data/instruments.json';

type Comparison = {
	id: string;
	name: string;
	href: string;
	fields: Record<string, string | undefined>;
};

export const fallback = 'Undocumented';

export function comparisonData(instruments: typeof archive) {
	const records: Comparison[] = instruments.filter(({ slug }) => slug).map((entry) => ({
		id: entry.id,
		name: entry.name,
		href: `/guitars/${entry.slug}/`,
		fields: {
			Type: entry.type,
			Handedness: entry.handedness,
			Year: entry.year ? `${entry.year} (${entry.yearKind?.toLowerCase()})` : undefined,
			...entry.specs,
			Status: entry.status,
			Notes: entry.summary,
		},
	}));
	const labels = [...new Set(records.flatMap(({ fields }) => Object.keys(fields)))].filter(
		(label) => label !== 'Status' && label !== 'Notes',
	);
	labels.push('Status', 'Notes');
	return { records, labels };
}

// A link from an instrument page can specify a single column. Preserve it when
// choosing the default partner, even if it would otherwise occupy that slot.
export function readPair(records: Comparison[], params: URLSearchParams) {
	const requested = (key: string) => records.find(({ id }) => id === params.get(key));
	const second = requested('second');
	const first = requested('first') ?? records.find((item) => item !== second)!;
	return [first, second && second !== first ? second : records.find((item) => item !== first)!];
}

export function attachComparison(comparison: HTMLElement) {
	const records: Comparison[] = JSON.parse(comparison.dataset.records!);
	const pickers = comparison.querySelector<HTMLElement>('.collection-pickers')!;
	const selects = Array.from(pickers.querySelectorAll('select'));
	const table = comparison.querySelector('table')!;
	const pair = readPair(records, new URLSearchParams(location.search));

	function render() {
		table.caption!.textContent = `Comparing ${pair[0].name} and ${pair[1].name}`;
		table.querySelectorAll('thead a').forEach((link, i) => {
			link.textContent = pair[i].name;
			link.setAttribute('href', pair[i].href);
			selects[i].value = pair[i].id;
		});
		for (const row of table.tBodies[0].rows) {
			const label = row.cells[0].textContent!;
			row.hidden = pair.every(({ fields }) => !fields[label]);
			pair.forEach(({ fields }, i) => {
				row.cells[i + 1].textContent = fields[label] || fallback;
			});
		}
	}

	selects.forEach((select, i) => {
		select.addEventListener('change', () => {
			const next = records[select.selectedIndex];
			// Choosing the opposite instrument swaps columns, so each pair stays distinct.
			if (next === pair[1 - i]) pair[1 - i] = pair[i];
			pair[i] = next;
			render();
			const url = new URL(location.href);
			url.searchParams.set('first', pair[0].id);
			url.searchParams.set('second', pair[1].id);
			url.hash = 'compare-instruments';
			history.replaceState(history.state, '', url);
		});
	});

	render();
	pickers.hidden = false;
}
