/** Resolvers for secondary sources: Crossref, OpenAlex and Open Library. */
import type { Detected } from "../core/detect";
import { isoDate, sameSurname, similarity, stripTags, yearOf } from "../core/text";
import type { Candidate, Creator, Env, ItemData } from "../core/types";
import type { Resolver } from "./index";
import { getJSON, splitName } from "./util";
import { findBook, googleByISBN, googleEnabled, nbByISBN, openAlexHeaders, type CatalogueHit } from "./catalogues";
import { isbn13 } from "../core/identifiers";

const SCHOLARLY_TYPES = [
	"journalArticle", "bookSection", "book", "report", "conferencePaper", "thesis", "preprint",
	"magazineArticle", "newspaperArticle", "encyclopediaArticle", "dictionaryEntry", "document", "manuscript", "webpage",
];
/** Types that are searched by title when they have no DOI (books go to the book catalogues) */
const SEARCHABLE = ["journalArticle", "preprint", "conferencePaper", "bookSection", "encyclopediaArticle", "magazineArticle"];

function titleOf(item: ItemData): string {
	return item.fields.title ?? "";
}

function firstAuthorLast(item: ItemData): string {
	const a = item.creators.find((c) => c.creatorType === "author") ?? item.creators[0];
	return a ? (a.lastName ?? a.name ?? "") : "";
}

// ---------------------------------------------------------------- Crossref

interface CrossrefWork {
	DOI: string;
	type?: string;
	title?: string[];
	subtitle?: string[];
	author?: { given?: string; family?: string; name?: string }[];
	editor?: { given?: string; family?: string; name?: string }[];
	"container-title"?: string[];
	"short-container-title"?: string[];
	volume?: string;
	issue?: string;
	page?: string;
	publisher?: string;
	"publisher-location"?: string;
	ISSN?: string[];
	ISBN?: string[];
	issued?: { "date-parts"?: (number | null)[][] };
	"published-print"?: { "date-parts"?: (number | null)[][] };
	edition?: string;
}

function crossrefCreators(w: CrossrefWork, itemType: string): Creator[] {
	const map = (list: CrossrefWork["author"], type: string): Creator[] =>
		(list ?? []).map((p) =>
			p.family ? { creatorType: type, firstName: p.given ?? "", lastName: p.family } : { creatorType: type, name: p.name ?? "" },
		);
	const out = map(w.author, "author");
	if (itemType === "bookSection" || (itemType === "book" && out.length === 0)) out.push(...map(w.editor, "editor"));
	return out;
}

export function crossrefToCandidate(w: CrossrefWork, itemType: string, confidence: number): Candidate {
	// OSCOLA cites the print year: "issued" is the earliest date, often the online-first one
	const dp = (w["published-print"]?.["date-parts"]?.[0]?.[0] ? w["published-print"] : w.issued)?.["date-parts"]?.[0];
	const date = dp && dp[0] ? isoDate(dp[0], dp[1] ?? undefined, dp[2] ?? undefined) : "";
	const title = stripTags([w.title?.[0], w.subtitle?.[0]].filter(Boolean).join(": "));
	const container = stripTags(w["container-title"]?.[0] ?? "");
	const f: Record<string, string> = { title, date, DOI: w.DOI };
	switch (itemType) {
		case "journalArticle":
			Object.assign(f, {
				publicationTitle: container,
				journalAbbreviation: w["short-container-title"]?.[0] ?? "",
				volume: w.volume ?? "",
				issue: w.issue ?? "",
				pages: w.page ?? "",
				ISSN: w.ISSN?.[0] ?? "",
			});
			break;
		case "bookSection":
			Object.assign(f, {
				bookTitle: container,
				pages: w.page ?? "",
				publisher: w.publisher ?? "",
				place: w["publisher-location"] ?? "",
				ISBN: w.ISBN?.[0] ?? "",
			});
			break;
		case "book":
			Object.assign(f, {
				publisher: w.publisher ?? "",
				place: w["publisher-location"] ?? "",
				ISBN: w.ISBN?.[0] ?? "",
				edition: w.edition ?? "",
			});
			break;
		default:
			Object.assign(f, { publisher: w.publisher ?? "" });
	}
	return { source: "crossref", fields: f, creators: crossrefCreators(w, itemType), confidence };
}

export const crossref: Resolver = {
	id: "crossref",
	applies: (item: ItemData, d: Detected) =>
		SCHOLARLY_TYPES.includes(item.itemType) && (!!d.doi || (SEARCHABLE.includes(item.itemType) && titleOf(item).length >= 8)),
	async resolve(item: ItemData, d: Detected, env: Env) {
		const mailto = env.contactEmail ? `mailto=${encodeURIComponent(env.contactEmail)}` : "";
		if (d.doi) {
			const res = await getJSON<{ message: CrossrefWork }>(
				env,
				`https://api.crossref.org/works/${encodeURIComponent(d.doi)}${mailto ? "?" + mailto : ""}`,
			);
			return { ...crossrefToCandidate(res.message, item.itemType, 1), ...idOrigin(`DOI ${d.doi}`, d.doiTrusted) };
		}
		// 1. full title + first author + year; 2. main title only (before a colon)
		const title = titleOf(item);
		const author = firstAuthorLast(item);
		const year = yearOf(item.fields.date);
		const queries = [[title, year].filter(Boolean).join(" "), title.split(/\s*[:;]\s/)[0]];
		let low: Candidate | null = null;
		for (const q of [...new Set(queries)]) {
			const params = `rows=10&query.bibliographic=${encodeURIComponent(q)}` + (author ? `&query.author=${encodeURIComponent(author)}` : "");
			const res = await getJSON<{ message: { items: CrossrefWork[] } }>(env, `https://api.crossref.org/works?${params}${mailto ? "&" + mailto : ""}`);
			const c = bestMatch(item, res.message.items ?? [], (w) => [w.title?.[0], w.subtitle?.[0]].filter(Boolean).join(": "), (w, conf) =>
				crossrefToCandidate(w, item.itemType, conf),
			);
			if (c && c.confidence >= 0.8) return c;
			low ??= c;
		}
		return low;
	},
};

/**
 * Pick the search hit whose title matches best. Requires a near-identical
 * title and, if the item has an author, the same first-author surname.
 */
function bestMatch<T>(item: ItemData, hits: T[], title: (t: T) => string, toCandidate: (t: T, conf: number) => Candidate): Candidate | null {
	let best: { hit: T; score: number } | null = null;
	for (const h of hits) {
		const t = title(h);
		const score = Math.max(similarity(titleOf(item), t), similarity(titleOf(item), t.split(":")[0]));
		if (!best || score > best.score) best = { hit: h, score };
	}
	if (!best || best.score < 0.85) return null;
	const c = toCandidate(best.hit, best.score);
	const authors = item.creators.map((x) => x.lastName ?? x.name ?? "").filter(Boolean);
	if (authors.length) {
		// the record must share an author with the item
		const theirs = (c.creators ?? []).map((x) => x.lastName ?? x.name ?? "").filter(Boolean);
		if (!theirs.length || !authors.some((a) => theirs.some((t) => sameSurname(a, t)))) return { ...c, confidence: 0.5 };
	} else {
		// No author to compare: a title alone matches reviews, editorials and other works with the same
		// title, so the year must agree too. Without a year, nothing is accepted.
		const mine = yearOf(item.fields.date);
		const theirs = yearOf(c.fields.date);
		if (!mine || !theirs || Math.abs(Number(mine) - Number(theirs)) > 1) return { ...c, confidence: 0.5 };
	}
	return c;
}

// ---------------------------------------------------------------- OpenAlex (fallback when Crossref has nothing)

interface OpenAlexWork {
	display_name?: string;
	publication_date?: string;
	publication_year?: number;
	doi?: string;
	authorships?: { author?: { display_name?: string } }[];
	primary_location?: { source?: { display_name?: string; issn_l?: string } };
	biblio?: { volume?: string; issue?: string; first_page?: string; last_page?: string };
}

export const openalex: Resolver = {
	id: "openalex",
	fallbackFor: "crossref",
	applies: (item, d) => SCHOLARLY_TYPES.includes(item.itemType) && (!!d.doi || (SEARCHABLE.includes(item.itemType) && titleOf(item).length >= 8)),
	async resolve(item, d, env) {
		if (!d.doi) {
			const res = await getJSON<{ results?: OpenAlexWork[] }>(
				env,
				`https://api.openalex.org/works?search=${encodeURIComponent(titleOf(item))}&per-page=10`,
				"application/json",
				openAlexHeaders(env),
			);
			return bestMatch(item, res.results ?? [], (w) => w.display_name ?? "", (w, conf) => ({ ...openAlexToCandidate(w, item, w.doi?.replace(/^https?:\/\/doi\.org\//, "") ?? ""), confidence: conf }));
		}
		const w = await getJSON<OpenAlexWork>(env, `https://api.openalex.org/works/doi:${encodeURIComponent(d.doi!)}`, "application/json", openAlexHeaders(env));
		return { ...openAlexToCandidate(w, item, d.doi!), ...idOrigin(`DOI ${d.doi}`, d.doiTrusted) };
	},
};

function openAlexToCandidate(w: OpenAlexWork, item: ItemData, doi: string): Candidate {
	const b = w.biblio ?? {};
	const pages = b.first_page ? b.first_page + (b.last_page && b.last_page !== b.first_page ? "–" + b.last_page : "") : "";
	const fields: Record<string, string> = {
		title: stripTags(w.display_name ?? ""),
		date: w.publication_date ?? (w.publication_year ? String(w.publication_year) : ""),
		DOI: doi,
		pages,
	};
	if (item.itemType === "journalArticle") {
		Object.assign(fields, {
			publicationTitle: w.primary_location?.source?.display_name ?? "",
			volume: b.volume ?? "",
			issue: b.issue ?? "",
			ISSN: w.primary_location?.source?.issn_l ?? "",
		});
	}
	const creators = (w.authorships ?? []).map((a) => splitName(a.author?.display_name ?? "")).filter((c) => c.lastName || c.name);
	return { source: "openalex", fields, creators, confidence: 1 };
}

// ---------------------------------------------------------------- Open Library (books by ISBN)

interface OpenLibraryBook {
	title?: string;
	subtitle?: string;
	authors?: { name: string }[];
	publishers?: { name: string }[];
	publish_places?: { name: string }[];
	publish_date?: string;
	number_of_pages?: number;
}

function hitToCandidate(h: CatalogueHit, itemType: string, by: Partial<Candidate>): Candidate {
	const fields: Record<string, string> = { date: h.year, publisher: h.publisher ?? "" };
	if (itemType === "book") {
		fields.title = h.title;
		if (h.pages) fields.numPages = h.pages;
		return { source: h.source, fields, creators: h.creators, confidence: 1, ...by };
	}
	fields.bookTitle = h.title;
	return { source: h.source, fields, confidence: 1, ...by };
}

/** A record found by the item's own identifier corrects the item; one found via a note or the PDF must first prove it is the same work */
function idOrigin(label: string, trusted: boolean): Partial<Candidate> {
	return trusted ? { verifiedBy: label } : { checkSameWork: label };
}

/**
 * Books: by ISBN in Open Library, then the National Library, then Google Books
 * (if switched on); without an ISBN, by title and author in all catalogues.
 */
export const openlibrary: Resolver = {
	id: "openlibrary",
	sources: ["openlibrary", "nb", "google-books"],
	applies: (item, d) => ((item.itemType === "book" || item.itemType === "bookSection") && !!d.isbn) || (item.itemType === "book" && !!item.fields.title),
	async resolve(item, d, env) {
		if (!d.isbn) {
			const year = /\b(1[5-9]\d\d|20\d\d)\b/.exec(item.fields.date ?? "")?.[1];
			return findBook(env, item.fields.title ?? "", item.creators, year);
		}
		const by = idOrigin(`ISBN ${d.isbn}`, d.isbnTrusted);
		const withIsbn = (c: Candidate): Candidate => (d.isbnTrusted ? c : { ...c, fields: { ...c.fields, ISBN: d.isbn! } });
		if (env.enabledSources?.openlibrary !== false) {
			const key = `ISBN:${d.isbn}`;
			const res = await getJSON<Record<string, OpenLibraryBook>>(
				env,
				`https://openlibrary.org/api/books?bibkeys=${encodeURIComponent(key)}&format=json&jscmd=data`,
			).catch(() => ({}) as Record<string, OpenLibraryBook>);
			const b = res[key];
			if (b) {
				const title = [b.title, b.subtitle].filter(Boolean).join(": ");
				const year = /\b(1[5-9]\d\d|20\d\d)\b/.exec(b.publish_date ?? "")?.[1] ?? "";
				const fields: Record<string, string> = {
					publisher: b.publishers?.[0]?.name ?? "",
					place: b.publish_places?.[0]?.name ?? "",
					date: year,
				};
				if (item.itemType === "book") {
					fields.title = title;
					fields.numPages = b.number_of_pages ? String(b.number_of_pages) : "";
					return withIsbn({ source: "openlibrary", fields, creators: (b.authors ?? []).map((a) => splitName(a.name)), confidence: 1, ...by });
				}
				fields.bookTitle = title;
				return withIsbn({ source: "openlibrary", fields, confidence: 1, ...by });
			}
		}
		if (env.enabledSources?.nb !== false) {
			const h = await nbByISBN(env, isbn13(d.isbn)).catch(() => null);
			if (h) return withIsbn(hitToCandidate(h, item.itemType, by));
		}
		if (googleEnabled(env)) {
			const h = await googleByISBN(env, d.isbn).catch(() => null);
			if (h) return withIsbn(hitToCandidate(h, item.itemType, by));
		}
		return null;
	},
};
