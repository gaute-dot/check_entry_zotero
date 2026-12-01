import {
	normalizeDOI,
	parseECHRAppNo,
	parseECLI,
	parseEUCase,
	parseEULegislation,
	parseNeutralCitation,
	parseNorwegianAct,
	parseNorwegianCase,
	parseReportCitation,
	parseUKLegislationRef,
	parseUNSymbol,
	parseCitationInTitle,
	parseGeneralComment,
	unBodyFromText,
	type TitleCitation,
	parseTreatySeries,
	parseICJReport,
	looksLikeTreatyTitle,
	type TreatySeriesRef,
	type UNSymbol,
	type EUCase,
	type EULegislation,
	type NeutralCitation,
	type NorwegianAct,
	type NorwegianCase,
	type ReportCitation,
	type UKLegislationRef,
} from "./citations";
import type { ItemData } from "./types";
import { safeDecode } from "./text";
import { isbnTokens, labelledISBN, validISBN } from "./identifiers";

function firstValidISBN(s: string | undefined): string | null {
	return isbnTokens(s ?? "").find(validISBN) ?? null;
}

/** A DOI in notes or the PDF, only when it is labelled or a doi.org link (DOIs of cited works are everywhere) */
function hintDOI(hints: string | undefined): string | null {
	if (!hints) return null;
	const m = /(?:\bdoi\s*:?\s*|doi\.org\/)(10\.\d{4,9}\/[^\s"<>]+)/i.exec(hints.slice(0, 6000));
	return m ? normalizeDOI(m[1]) : null;
}

export type Jurisdiction = "uk" | "eu" | "echr" | "no" | "un" | "treaty" | "icj" | "unknown";

/** Everything recognisable about an item, gathered from all of its fields. */
export interface Detected {
	jurisdiction: Jurisdiction;
	ncn: NeutralCitation | null;
	report: ReportCitation | null;
	euCase: EUCase | null;
	ecli: string | null;
	euLegislation: EULegislation | null;
	echrAppNo: string | null;
	noCase: NorwegianCase | null;
	noAct: NorwegianAct | null;
	ukLegislation: UKLegislationRef | null;
	doi: string | null;
	isbn: string | null;
	/** The DOI/ISBN is in the item's own fields (DOI, ISBN, URL, Extra), not only in notes or the PDF */
	doiTrusted: boolean;
	isbnTrusted: boolean;
	/** UN document symbol, e.g. A/RES/70/1 */
	unSymbol: UNSymbol | null;
	/** A whole citation typed into the Title field */
	titleCitation: TitleCitation | null;
	/** UN body named in the author or title, in OSCOLA form, when there is no symbol */
	unBody: { body: string; committee?: string } | null;
	/** "General Comment No 22" of a treaty body */
	generalComment: { committee: string; number: number } | null;
	/** The item is (or should be) a treaty */
	treaty: boolean;
	treatySeries: TreatySeriesRef | null;
	/** UN Treaty Collection "MTDSG" number, e.g. "IV-9", from a treaties.un.org URL */
	untcNo: { no: string; chapter: string } | null;
	/** The item is an ICJ (or PCIJ) decision */
	icj: boolean;
	icjCaseId: string | null;
	/** Item type the identifiers point to, if different from the current one */
	impliedType: string | null;
}

const ECHR_COURT_RE = /\b(ECtHR|ECHR|EMD|European Court of Human Rights|Den europeiske menneskerettsdomstol(?:en)?)\b/i;
const CJEU_COURT_RE = /\b(CJEU|ECJ|EUCJ|Court of Justice|General Court|EU-domstolen)\b/i;

export function detect(item: ItemData): Detected {
	const f: Record<string, string | undefined> = { ...item.fields, title: item.fields.title || item.fields.caseName || item.fields.nameOfAct || "" };
	const all = Object.values(f).join("\n");
	const legalText = [f.title, f.docketNumber, f.reporter, f.court, f.history, f.extra, f.publicationTitle, f.url]
		.filter(Boolean)
		.join("\n");

	const courtField = f.court ?? "";
	const isECHRCourt = ECHR_COURT_RE.test(courtField) || /hudoc\.echr\.coe\.int/.test(f.url ?? "");

	const d: Detected = {
		jurisdiction: "unknown",
		ncn: parseNeutralCitation(legalText),
		report: parseReportCitation(legalText),
		euCase: parseEUCase([f.title, f.docketNumber, f.extra].filter(Boolean).join("\n")),
		ecli: parseECLI(all),
		euLegislation: null,
		echrAppNo: parseECHRAppNo([f.title, f.docketNumber, f.extra].filter(Boolean).join("\n"), false),
		noCase: parseNorwegianCase(legalText),
		noAct: parseNorwegianAct(all),
		ukLegislation: parseUKLegislationRef(all),
		doi: normalizeDOI(f.DOI) ?? normalizeDOI(f.url) ?? normalizeDOI(f.extra) ?? hintDOI(item.hints),
		// a valid ISBN from the ISBN field, else one written in Extra, notes or the PDF
		isbn: firstValidISBN(f.ISBN) ?? labelledISBN(f.extra ?? "") ?? labelledISBN(item.hints ?? ""),
		// identifiers from the item's own fields are trusted; ones from notes or the PDF may belong to another work
		doiTrusted: !!(normalizeDOI(f.DOI) ?? normalizeDOI(f.url) ?? normalizeDOI(f.extra)),
		isbnTrusted: !!(firstValidISBN(f.ISBN) ?? labelledISBN(f.extra ?? "")),
		unSymbol: parseUNSymbol([f.reportNumber, f.number, f.publicLawNumber, f.billNumber, f.documentNumber, f.title, f.shortTitle, f.extra, safeDecode(f.url ?? "").replace(/^https?:\/\/[^/]+\//, " ")].filter(Boolean).join("\n")),
		titleCitation: null,
		unBody: null,
		generalComment: null,
		treaty: false,
		treatySeries: parseTreatySeries(
			[f.title, f.extra, f.history, [f.codeNumber, f.code, f.pages].filter(Boolean).join(" "), [f.code, f.publicLawNumber].filter(Boolean).join(" ")]
				.filter(Boolean)
				.join("\n"),
		),
		untcNo: null,
		icj: false,
		icjCaseId: /icj-cij\.org\/(?:en\/)?case\/(\d+)/.exec(f.url ?? "")?.[1] ?? null,
		impliedType: null,
	};

	// UN documents entered without a symbol
	if (!["case", "journalArticle", "book", "bookSection", "thesis"].includes(item.itemType)) {
		d.titleCitation = parseCitationInTitle(f.title);
		if (!d.unSymbol && d.titleCitation?.symbol) d.unSymbol = parseUNSymbol(d.titleCitation.symbol);
		const authorText = item.creators.map((c) => c.name ?? [c.firstName, c.lastName].filter(Boolean).join(" ")).join("; ");
		d.unBody =
			unBodyFromText(d.titleCitation?.author) ??
			unBodyFromText(authorText) ??
			(/^(UN|United Nations|De forente nasjoner|FN)\b/i.test(f.title ?? "") || parseGeneralComment(f.title) ? unBodyFromText(f.title) : null);
		const gc = parseGeneralComment([d.titleCitation?.title, f.title, f.shortTitle].filter(Boolean).join("\n"));
		if (gc && d.unBody?.committee) d.generalComment = { committee: d.unBody.committee, number: gc.number };
	}

	const untc = /treaties\.un\.org\/[^\s]*mtdsg_no=([A-Z]+-\d+(?:-[a-z])?)[^\s]*?chapter=(\d+)/i.exec(f.url ?? "");
	if (untc) d.untcNo = { no: untc[1].toUpperCase().replace(/-([A-Z])$/, (m) => m.toLowerCase()), chapter: untc[2] };
	d.icj =
		!!d.icjCaseId ||
		/\b(ICJ|I\.C\.J\.|PCIJ|International Court of Justice|Den internasjonale domstolen)\b/.test(courtField) ||
		/^ICJ Rep|^I\.?C\.?J\.? Rep/.test(f.reporter ?? "") ||
		!!parseICJReport(legalText);
	const typeTreaty = /^\s*type:\s*treaty\s*$/im.test(f.extra ?? "");
	d.treaty =
		item.itemType !== "case" &&
		(typeTreaty ||
			!!d.untcNo ||
			!!d.treatySeries ||
			(looksLikeTreatyTitle(f.title) && !parseUKLegislationRef(all) && !parseNorwegianAct(all) && !parseEULegislation(f.title)));

	if (!d.echrAppNo && isECHRCourt) d.echrAppNo = parseECHRAppNo(f.docketNumber, true);
	if (item.itemType === "statute" || item.itemType === "bill" || /eur-lex/i.test(f.url ?? "")) {
		d.euLegislation = parseEULegislation([f.title, f.publicLawNumber, f.extra, f.url].filter(Boolean).join("\n"));
	}
	// An EU case number inside an ECHR application number ("C-1/99" is unlikely there, but be safe)
	if (d.euCase && isECHRCourt) d.euCase = null;

	if (d.icj && item.itemType !== "statute") {
		d.jurisdiction = "icj";
	} else if (d.treaty) {
		d.jurisdiction = "treaty";
	} else if ((d.unSymbol || d.unBody) && UN_DOC_TYPES.includes(item.itemType) && !(item.itemType === "book" && d.isbn)) {
		d.jurisdiction = "un";
	} else if (d.noCase || d.noAct || /lovdata\.no/.test(f.url ?? "") || /^(no|nb|nn|nob|nno)\b/i.test(f.language ?? "")) {
		d.jurisdiction = "no";
	} else if (d.echrAppNo || isECHRCourt) {
		d.jurisdiction = "echr";
	} else if (
		d.euCase ||
		d.euLegislation ||
		(d.ecli && d.ecli.startsWith("ECLI:EU:")) ||
		CJEU_COURT_RE.test(courtField) ||
		/eur-lex|curia\.europa/.test(f.url ?? "")
	) {
		d.jurisdiction = "eu";
	} else if (d.ncn || d.report || d.ukLegislation) {
		d.jurisdiction = "uk";
	}

	d.impliedType = impliedType(item, d);
	return d;
}

const CASE_URL_RE = /caselaw\.nationalarchives\.gov\.uk|bailii\.org\/[a-z]+\/cases|hudoc\.echr\.coe\.int|curia\.europa\.eu|lovdata\.no\/(?:dokument\/)?(?:HR|LB|LG|LA|LE|LF|LH|RG)/i;
const LEG_URL_RE = /legislation\.gov\.uk\/(?:id\/)?[a-z]+\/\d{4}\/\d+|lovdata\.no\/(?:dokument\/(?:NL|SF)\/)?(?:lov|forskrift)\//i;

const UN_DOC_TYPES = ["document", "webpage", "bill", "statute", "hearing", "manuscript", "book", "report"];

function impliedType(item: ItemData, d: Detected): string | null {
	const t = item.itemType;
	if (t === "case") return null;
	// UN resolutions and documents: OSCOLA formats them as reports with a UN Doc number.
	// Books with an ISBN are UN publications and stay books.
	if (d.jurisdiction === "un" && UN_DOC_TYPES.includes(t) && !(t === "book" && d.isbn)) return t === "report" ? null : "report";
	if (d.jurisdiction === "treaty") return t === "statute" ? null : ["document", "report", "webpage", "bill", "hearing", "book"].includes(t) ? "statute" : null;
	if (d.jurisdiction === "icj") return ["document", "report", "webpage", "journalArticle"].includes(t) ? "case" : null;
	if (t === "statute" || t === "bill" || t === "hearing") return null;
	const url = item.fields.url ?? "";
	const title = item.fields.title || item.fields.caseName || item.fields.nameOfAct || "";
	const looksLikeCase =
		CASE_URL_RE.test(url) ||
		!!parseNeutralCitation(title) ||
		!!parseReportCitation(title) ||
		!!parseNorwegianCase(title) ||
		(!!parseEUCase(title) && / v\.? /.test(title));
	if (looksLikeCase) return "case";
	const looksLikeLegislation =
		LEG_URL_RE.test(url) ||
		(!!d.noAct && /^(lov|forskrift)\b/i.test(title)) ||
		(!!d.euLegislation && /^(?:(?:Council|Commission)\s+)?(Regulation|Directive)/i.test(title)) ||
		(/\bAct\s+\d{4}$/.test(title) && item.creators.length === 0);
	if (looksLikeLegislation) return "statute";
	return null;
}
