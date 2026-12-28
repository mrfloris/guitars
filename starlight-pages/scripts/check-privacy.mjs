// Flag likely values, not the archive's explanations of what stays private.
// Never include matched text in diagnostics, including CI logs.
const markers = [
	['email address', /[\w.+-]+@[\w.-]+\.[a-z]{2,}\b/i],
	['phone number', /(?:tel:|\bphone["'\s:|=]+|\+\d{1,3}[\s.-]?)(?:[\s().-]*\d){8,}/i],
	['private record identifier', /\b(?:serial|s\/n|invoice|order|shipment|tracking|lot|policy|payment|vat)(?:[-_\s]*(?:number|no|id))?\b[\s."'*:#=|\x60-]+(?=[a-z\d-]*\d)[a-z\d-]{4,}\b/i],
	['price or amount', /(?:[€£$]|\b(?:eur|usd|gbp)\b)\s*\d[\d.,]*|\d\s*(?:[€£]|\b(?:eur|usd|gbp)\b)/i],
	['private source link', /(?:mail\.google\.com\/|file:\/\/|(?:^|[\s(/"'])(?:resources|Users|home)\/)/i],
];

export function privacyFindings(source) {
	const findings = [];
	for (const [index, line] of source.split('\n').entries()) {
		for (const [kind, pattern] of markers) {
			if (pattern.test(line)) findings.push({ line: index + 1, kind });
		}
	}
	return findings;
}

export function warnAboutPrivacy(file, source) {
	for (const { line, kind } of privacyFindings(source)) {
		const prefix = process.env.GITHUB_ACTIONS ? '::warning::' : 'Warning: ';
		console.warn(`${prefix}Possible ${kind} in ${file}:${line}. Review PUBLICATION_POLICY.md before publishing.`);
	}
}
