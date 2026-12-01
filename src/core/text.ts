/** Small text helpers used for comparing and cleaning values. */

export function collapse(s: string): string {
	return s.replace(/[\s ]+/g, " ").trim();
}

/** Lowercase, strip diacritics and punctuation — for "is this the same value?" checks. */
export function normalizeForCompare(s: string | undefined): string {
	if (!s) return "";
	return s
		.normalize("NFKD")
		.replace(/[̀-ͯ]/g, "")
		.toLowerCase()
		.replace(/<[^>]+>/g, "")
		.replace(/&amp;/g, "and")
		.replace(/[^a-z0-9æøå]+/g, " ")
		.trim();
}

export function sameValue(a: string | undefined, b: string | undefined): boolean {
	return normalizeForCompare(a) === normalizeForCompare(b);
}

/** Dice coefficient on word bigrams, 0..1. Used to decide whether a search hit is the same work. */
export function similarity(a: string | undefined, b: string | undefined): number {
	const x = normalizeForCompare(a);
	const y = normalizeForCompare(b);
	if (!x || !y) return 0;
	if (x === y) return 1;
	const grams = (s: string) => {
		const w = s.split(" ");
		if (w.length === 1) return [s];
		const out: string[] = [];
		for (let i = 0; i < w.length - 1; i++) out.push(w[i] + " " + w[i + 1]);
		return out;
	};
	const ga = grams(x);
	const gb = grams(y);
	const counts = new Map<string, number>();
	for (const g of ga) counts.set(g, (counts.get(g) ?? 0) + 1);
	let hits = 0;
	for (const g of gb) {
		const c = counts.get(g) ?? 0;
		if (c > 0) {
			hits++;
			counts.set(g, c - 1);
		}
	}
	return (2 * hits) / (ga.length + gb.length);
}

/** Strip HTML/JATS tags that Crossref sometimes includes in titles. */
export function stripTags(s: string): string {
	return collapse(
		s
			.replace(/<[^>]+>/g, "")
			.replace(/&amp;/g, "&")
			.replace(/&lt;/g, "<")
			.replace(/&gt;/g, ">")
			.replace(/&quot;/g, '"')
			.replace(/&#39;/g, "'"),
	);
}

/** "CASE OF OSMAN v. THE UNITED KINGDOM" -> "Osman v the United Kingdom" */
export function tidyCaseName(s: string): string {
	let t = collapse(s)
		.replace(/^(CASE OF|AFFAIRE|CASE)\s+/i, "")
		.replace(/\s+(?:vs?\.?|versus)\s+/gi, " v ")
		.replace(/\s*\.$/, "");
	if (t.replace(/ v /g, " V ") === t.replace(/ v /g, " V ").toUpperCase()) {
		const small = new Set(["v", "and", "of", "the", "for", "in", "on", "a", "an", "de", "la", "le", "du"]);
		t = t
			.toLowerCase()
			.split(" ")
			.map((w, i) => (i > 0 && small.has(w) ? w : w.charAt(0).toUpperCase() + w.slice(1)))
			.join(" ")
			.replace(/\bUk\b/g, "UK");
	}
	return t;
}

export function isoDate(y: number | string, m?: number | string, d?: number | string): string {
	let s = String(y);
	if (m) s += "-" + String(m).padStart(2, "0");
	if (m && d) s += "-" + String(d).padStart(2, "0");
	return s;
}

const MONTHS: Record<string, number> = {
	jan: 1, feb: 2, mar: 3, apr: 4, may: 5, jun: 6, jul: 7, aug: 8, sep: 9, oct: 10, nov: 11, dec: 12,
};

/** "10 December 1984", "8 Jan. 2016", "3 Sept. 2019" -> ISO date; "" if not recognised */
export function englishDateToISO(s: string | undefined): string {
	if (!s) return "";
	const iso = /\b(\d{4})-(\d{2})-(\d{2})\b/.exec(s);
	if (iso) return iso[0];
	const m = /\b(\d{1,2})\s+([A-Za-z]{3})[a-z]*\.?,?\s+(\d{4})\b/.exec(s);
	if (!m || !MONTHS[m[2].toLowerCase()]) return "";
	return `${m[3]}-${String(MONTHS[m[2].toLowerCase()]).padStart(2, "0")}-${m[1].padStart(2, "0")}`;
}

/** First year (1500–2099) in a string, or "" */
export function yearOf(s: string | undefined): string {
	return /\b(1[5-9]\d\d|20\d\d)\b/.exec(s ?? "")?.[1] ?? "";
}

/** decodeURIComponent that never throws (a stray "%" in a URL is left as it is) */
export function safeDecode(s: string): string {
	try {
		return decodeURIComponent(s);
	} catch {
		return s;
	}
}

/** Edit distance, for comparing surnames that may be misspelt */
export function editDistance(a: string, b: string): number {
	const d = Array.from({ length: a.length + 1 }, (_, i) => [i, ...new Array(b.length).fill(0)]);
	for (let j = 1; j <= b.length; j++) d[0][j] = j;
	for (let i = 1; i <= a.length; i++)
		for (let j = 1; j <= b.length; j++) d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
	return d[a.length][b.length];
}

/** Same surname, allowing one typo in longer names ("Smyth"/"Smith", "Lempkin"/"Lemkin"); never matches an empty name */
export function sameSurname(a: string | undefined, b: string | undefined): boolean {
	const x = normalizeForCompare(a);
	const y = normalizeForCompare(b);
	if (!x || !y) return false;
	if (x === y) return true;
	const lastX = x.split(" ").pop()!;
	const lastY = y.split(" ").pop()!;
	if (lastX === lastY && lastX.length >= 3) return true;
	return Math.min(x.length, y.length) >= 5 && editDistance(x, y) <= 1;
}
