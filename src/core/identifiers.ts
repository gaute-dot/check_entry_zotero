/**
 * Validation of identifiers already in an item, and finding identifiers
 * written elsewhere (Extra, URL, notes, the attached PDF).
 */
import { normalizeDOI } from "./citations";

/** ISBN-10 or ISBN-13 with a correct check digit */
export function validISBN(raw: string): boolean {
	const s = raw.replace(/[\s-‐‑]/g, "").toUpperCase();
	if (/^\d{9}[\dX]$/.test(s)) {
		let sum = 0;
		for (let i = 0; i < 10; i++) sum += (s[i] === "X" ? 10 : Number(s[i])) * (10 - i);
		return sum % 11 === 0;
	}
	if (/^\d{13}$/.test(s)) {
		let sum = 0;
		for (let i = 0; i < 13; i++) sum += Number(s[i]) * (i % 2 ? 3 : 1);
		return sum % 10 === 0 && /^97[89]/.test(s);
	}
	return false;
}

/** ISBN-10 -> ISBN-13 (catalogues index both, but not always) */
export function isbn13(raw: string): string {
	const s = raw.replace(/[\s-]/g, "").toUpperCase();
	if (s.length === 13) return s;
	const core = "978" + s.slice(0, 9);
	let sum = 0;
	for (let i = 0; i < 12; i++) sum += Number(core[i]) * (i % 2 ? 3 : 1);
	return core + ((10 - (sum % 10)) % 10);
}

export function validISSN(raw: string): boolean {
	const s = raw.replace(/[\s-]/g, "").toUpperCase();
	if (!/^\d{7}[\dX]$/.test(s)) return false;
	let sum = 0;
	for (let i = 0; i < 8; i++) sum += (s[i] === "X" ? 10 : Number(s[i])) * (8 - i);
	return sum % 11 === 0;
}

export function validDOI(raw: string): boolean {
	return /^10\.\d{4,9}\/\S+$/.test(raw.trim());
}

/** All ISBN-like strings in a text field (an ISBN field may hold several) */
export function isbnTokens(s: string): string[] {
	return (s.match(/(?:97[89][\s-]?)?\d{1,5}[\s-]?\d{1,7}[\s-]?\d{1,7}[\s-]?[\dX]\b/gi) ?? [])
		.map((t) => t.replace(/[\s-]/g, "").toUpperCase())
		.filter((t) => t.length === 10 || t.length === 13);
}

/** ISBN written with a label ("ISBN 978-0-19-…", "ISBN: 0198…") anywhere in a text */
export function labelledISBN(text: string): string | null {
	for (const m of text.matchAll(/ISBN(?:-1[03])?[\s:]*((?:97[89][\s-]?)?[\d\s-]{9,15}[\dX])/gi)) {
		const t = m[1].replace(/[\s-]/g, "").toUpperCase();
		if (validISBN(t)) return t;
	}
	return null;
}

export interface IdentifierProblem {
	field: string;
	id: "oc-issue-isbn-invalid" | "oc-issue-issn-invalid" | "oc-issue-doi-invalid";
	value: string;
}

/** Problems with identifiers stored in an item's own fields */
export function checkIdentifiers(fields: Record<string, string>): IdentifierProblem[] {
	const out: IdentifierProblem[] = [];
	const isbn = fields.ISBN?.trim();
	if (isbn) {
		const tokens = isbnTokens(isbn);
		if (!tokens.length || tokens.some((t) => !validISBN(t))) out.push({ field: "ISBN", id: "oc-issue-isbn-invalid", value: isbn });
	}
	const issn = fields.ISSN?.trim();
	if (issn && issn.split(/[\s,;]+/).some((t) => t && !validISSN(t))) out.push({ field: "ISSN", id: "oc-issue-issn-invalid", value: issn });
	const doi = fields.DOI?.trim();
	if (doi && !validDOI(normalizeDOI(doi) ?? doi)) out.push({ field: "DOI", id: "oc-issue-doi-invalid", value: doi });
	return out;
}
