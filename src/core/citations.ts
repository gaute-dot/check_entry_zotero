/**
 * Parsers for legal citations and identifiers that appear in item fields.
 * All functions are pure and return null when nothing is recognised.
 */
import { yearOf as firstYear } from "./text";

// ---------------------------------------------------------------- UK / Irish neutral citations

/** Courts that use medium neutral citations, with Find Case Law URL paths. */
const NCN_COURTS: Record<string, { fcl?: string; divisions?: boolean }> = {
	"UKSC": { fcl: "uksc" },
	"UKPC": { fcl: "ukpc" },
	"UKHL": {},
	"EWCA Civ": { fcl: "ewca/civ" },
	"EWCA Crim": { fcl: "ewca/crim" },
	"EWHC": { fcl: "ewhc", divisions: true },
	"EWCOP": { fcl: "ewcop" },
	"EWFC": { fcl: "ewfc" },
	"UKUT": { fcl: "ukut", divisions: true },
	"UKFTT": { fcl: "ukftt", divisions: true },
	"UKEAT": { fcl: "eat" },
	"EAT": { fcl: "eat" },
	"UKIPTrib": { fcl: "ukiptrib" },
	"UKAIT": {},
	"CSIH": {},
	"CSOH": {},
	"HCJAC": {},
	"SAC": {},
	"NICA": {},
	"NIQB": {},
	"NIKB": {},
	"NICh": {},
	"NIFam": {},
	"IESC": {},
	"IECA": {},
	"IEHC": {},
};

const NCN_RE = new RegExp(
	"\\[(\\d{4})\\]\\s+(" +
		Object.keys(NCN_COURTS)
			.sort((a, b) => b.length - a.length)
			.map((c) => c.replace(" ", "\\s+"))
			.join("|") +
		")\\s+(B?\\s?\\d+)(?:\\s*\\(([A-Za-z]+)\\))?",
);

export interface NeutralCitation {
	year: string;
	/** Normalised court code, e.g. "EWCA Civ" */
	court: string;
	number: string;
	/** Division in brackets, e.g. "Ch" for "[2018] EWHC 456 (Ch)" */
	division?: string;
	/** The citation as matched */
	text: string;
	/** Canonical form, e.g. "[2018] EWHC 456 (Ch)" */
	canonical: string;
}

export function parseNeutralCitation(s: string | undefined): NeutralCitation | null {
	if (!s) return null;
	const m = NCN_RE.exec(s);
	if (!m) return null;
	const court = m[2].replace(/\s+/g, " ");
	const number = m[3].replace(/\s+/g, "");
	const division = m[4];
	const canonical = `[${m[1]}] ${court} ${number}` + (division ? ` (${division})` : "");
	return { year: m[1], court, number, division, text: m[0], canonical };
}

/** Find Case Law path, e.g. "ewhc/ch/2018/456", or null if the court is not covered. */
export function findCaseLawPath(ncn: NeutralCitation): string | null {
	const info = NCN_COURTS[ncn.court];
	if (!info?.fcl) return null;
	let path = info.fcl;
	if (info.divisions) {
		if (!ncn.division) return null;
		path += "/" + ncn.division.toLowerCase();
	}
	return `${path}/${ncn.year}/${ncn.number.toLowerCase()}`;
}

// ---------------------------------------------------------------- Law report citations

/**
 * Report series. `square` = the year is part of the citation and goes in
 * square brackets (e.g. [1932] AC 562); otherwise volumes are numbered and
 * the year goes in round brackets (e.g. (1998) 29 EHRR 245).
 */
export const REPORTERS: Record<string, { square: boolean }> = {
	"AC": { square: true },
	"QB": { square: true },
	"KB": { square: true },
	"Ch": { square: true },
	"Fam": { square: true },
	"P": { square: true },
	"WLR": { square: true },
	"All ER": { square: true },
	"All ER (D)": { square: true },
	"All ER (Comm)": { square: true },
	"Lloyd's Rep": { square: true },
	"BCLC": { square: true },
	"BCC": { square: true },
	"ICR": { square: true },
	"IRLR": { square: true },
	"FLR": { square: true },
	"FCR": { square: true },
	"FSR": { square: true },
	"RPC": { square: true },
	"EMLR": { square: true },
	"UKHRR": { square: true },
	"HRLR": { square: true },
	"PNLR": { square: true },
	"STC": { square: true },
	"Env LR": { square: true },
	"Med LR": { square: true },
	"Lloyd's Rep Med": { square: true },
	"ECR": { square: true },
	"SC": { square: false },
	"SLT": { square: false },
	"NI": { square: true },
	"Cr App R": { square: false },
	"Cr App R (S)": { square: false },
	"EHRR": { square: false },
	"CMLR": { square: false },
	"BMLR": { square: false },
	"HLR": { square: false },
	"P & CR": { square: false },
	"LGR": { square: false },
	"Rt": { square: true },
	"ICJ Rep": { square: true },
};

const REPORTER_RE_PART = Object.keys(REPORTERS)
	.sort((a, b) => b.length - a.length)
	.map((r) =>
		r
			.split("")
			.map((ch) =>
				ch === " " ? "\\.?\\s*" : ch === "'" ? "['’]" : /[A-Za-z]/.test(ch) ? ch + "\\.?" : ch.replace(/[.*+?^${}()|[\]\\&]/g, "\\$&"),
			)
			.join(""),
	)
	.join("|");

const REPORT_RE = new RegExp(
	"([\\[(])(\\d{4})[\\])]\\s+(?:(\\d+)\\s+)?(" + REPORTER_RE_PART + ")\\.?\\s+(I-)?(\\d+)",
);

export interface ReportCitation {
	year: string;
	bracket: "square" | "round";
	volume?: string;
	reporter: string;
	page: string;
	text: string;
}

export function parseReportCitation(s: string | undefined): ReportCitation | null {
	if (!s) return null;
	const m = REPORT_RE.exec(s);
	if (!m) return null;
	const raw = m[4].replace(/\./g, "").replace(/\s+/g, " ").replace(/’/g, "'").trim();
	const reporter = Object.keys(REPORTERS).find((r) => r.toLowerCase() === raw.toLowerCase()) ?? raw;
	return {
		year: m[2],
		bracket: m[1] === "[" ? "square" : "round",
		volume: m[3],
		reporter,
		page: (m[5] ?? "") + m[6],
		text: m[0],
	};
}

// ---------------------------------------------------------------- EU

export interface EUCase {
	court: "C" | "T" | "F";
	number: string;
	year: string;
	/** "C-176/03" */
	caseNumber: string;
	/** CELEX of the judgment, e.g. "62003CJ0176" */
	celex: string;
}

export function fullYear(twoOrFour: string): string {
	if (twoOrFour.length === 4) return twoOrFour;
	const n = parseInt(twoOrFour, 10);
	return String(n >= 50 ? 1900 + n : 2000 + n);
}

export function parseEUCase(s: string | undefined): EUCase | null {
	if (!s) return null;
	const m = /\b(?:Case\s+|Sak\s+)?([CTF])\s*[-‑–]\s*(\d{1,4})\s*\/\s*(\d{2})\b/.exec(s);
	if (!m) return null;
	const court = m[1] as "C" | "T" | "F";
	const year = fullYear(m[3]);
	const celexType = court === "C" ? "CJ" : court === "T" ? "TJ" : "FJ";
	return {
		court,
		number: m[2],
		year,
		caseNumber: `${court}-${m[2]}/${m[3]}`,
		celex: `6${year}${celexType}${m[2].padStart(4, "0")}`,
	};
}

export function parseECLI(s: string | undefined): string | null {
	if (!s) return null;
	const m = /\bECLI:[A-Z]{2}:[A-Z0-9]+:\d{4}:[A-Z0-9.]+[A-Z0-9]/i.exec(s);
	return m ? m[0].toUpperCase() : null;
}

export interface EULegislation {
	kind: "R" | "L" | "D";
	year: string;
	number: string;
	celex: string;
}

/** Regulation (EU) 2016/679, Regulation (EC) No 139/2004, Directive 2000/78/EC, CELEX 32016R0679 */
export function parseEULegislation(s: string | undefined): EULegislation | null {
	if (!s) return null;
	const celex = /\b3(\d{4})([RLD])(\d{4})\b/.exec(s);
	if (celex) {
		return { kind: celex[2] as "R" | "L" | "D", year: celex[1], number: String(parseInt(celex[3], 10)), celex: celex[0] };
	}
	const m =
		/\b(Regulation|Directive|Decision|Forordning|Direktiv|Beslutning)\s*(?:\((?:EU|EC|EEC|EF|EØF|Euratom)(?:,\s*Euratom)?\))?\s*(?:No\.?\s*|nr\.?\s*)?(\d{1,4})\s*\/\s*(\d{1,4})/i.exec(
			s,
		);
	if (!m) return null;
	const word = m[1].toLowerCase();
	const kind: "R" | "L" | "D" = /^(regulation|forordning)$/.test(word) ? "R" : /^(directive|direktiv)$/.test(word) ? "L" : "D";
	let [a, b] = [m[2], m[3]];
	let year: string;
	let number: string;
	const isYear = (x: string) => /^(19[5-9]\d|20\d\d)$/.test(x);
	if (kind === "L") {
		// Directives have always been year/number
		year = fullYear(a);
		number = b;
	} else if (isYear(a) && !isYear(b)) {
		year = a;
		number = b;
	} else if (isYear(b) || b.length === 2) {
		year = fullYear(b);
		number = a;
	} else {
		year = fullYear(a);
		number = b;
	}
	return { kind, year, number: String(parseInt(number, 10)), celex: `3${year}${kind}${number.padStart(4, "0")}` };
}

// ---------------------------------------------------------------- ECHR

export function parseECHRAppNo(s: string | undefined, allowBare = false): string | null {
	if (!s) return null;
	const m = /\b(?:App(?:lication)?s?\.?\s*(?:no|nos|nr)\.?\s*|Klage\s*nr\.?\s*)(\d{1,6}\/\d{2})\b/i.exec(s);
	if (m) return m[1];
	if (allowBare) {
		const b = /\b(\d{1,6}\/\d{2})\b/.exec(s);
		if (b) return b[1];
	}
	return null;
}

// ---------------------------------------------------------------- Norway

export interface NorwegianCase {
	kind: "HR" | "Rt" | "lagmannsrett";
	/** "HR-2020-1234-A", "Rt. 2005 s. 1234", "LB-2019-12345" */
	canonical: string;
	year: string;
	page?: string;
}

export function parseNorwegianCase(s: string | undefined): NorwegianCase | null {
	if (!s) return null;
	let m = /\bHR-(\d{4})-(\d{1,5})-([AUP])\b/.exec(s);
	if (m) return { kind: "HR", canonical: `HR-${m[1]}-${m[2]}-${m[3]}`, year: m[1] };
	m = /\bRt\.?\s*-?\s*(\d{4})\s*[-.]?\s*(?:s\.\s*|s\s+)?(\d+)\b/.exec(s);
	if (m) return { kind: "Rt", canonical: `Rt. ${m[1]} s. ${m[2]}`, year: m[1], page: m[2] };
	m = /\b(L[ABEFGH])-(\d{4})-(\d+)(?:-\d+)?\b/.exec(s);
	if (m) return { kind: "lagmannsrett", canonical: m[0], year: m[2] };
	return null;
}

const NO_MONTHS = [
	"januar",
	"februar",
	"mars",
	"april",
	"mai",
	"juni",
	"juli",
	"august",
	"september",
	"oktober",
	"november",
	"desember",
];

export interface NorwegianAct {
	kind: "lov" | "forskrift";
	/** ISO date */
	date: string;
	number: string;
	/** Lovdata ID, e.g. "LOV-2005-06-17-62" */
	id: string;
}

export function parseNorwegianAct(s: string | undefined): NorwegianAct | null {
	if (!s) return null;
	const mk = (kind: "lov" | "forskrift", y: string, mo: string, d: string, n: string): NorwegianAct => {
		const date = `${y}-${mo.padStart(2, "0")}-${d.padStart(2, "0")}`;
		return { kind, date, number: n, id: `${kind === "lov" ? "LOV" : "FOR"}-${date}-${n}` };
	};
	let m = /\b(LOV|FOR)-(\d{4})-(\d{2})-(\d{2})-(\d+)\b/i.exec(s);
	if (m) return mk(m[1].toUpperCase() === "LOV" ? "lov" : "forskrift", m[2], m[3], m[4], m[5]);
	m = /lovdata\.no\/(?:dokument\/(?:NL|SF)\/)?(lov|forskrift)\/(\d{4})-(\d{2})-(\d{2})-(\d+)/i.exec(s);
	if (m) return mk(m[1].toLowerCase() as "lov" | "forskrift", m[2], m[3], m[4], m[5]);
	m = new RegExp(
		"\\b(lov|forskrift)\\s+(?:av\\s+)?(\\d{1,2})\\.\\s*(" + NO_MONTHS.join("|") + ")\\s+(\\d{4})\\s+nr\\.?\\s*(\\d+)",
		"i",
	).exec(s);
	if (m) {
		const month = String(NO_MONTHS.indexOf(m[3].toLowerCase()) + 1);
		return mk(m[1].toLowerCase() as "lov" | "forskrift", m[4], month, m[2], m[5]);
	}
	return null;
}

/** "2005-06-17" -> "17. juni 2005" */
export function norwegianDate(iso: string): string {
	const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(iso);
	if (!m) return iso;
	return `${parseInt(m[3], 10)}. ${NO_MONTHS[parseInt(m[2], 10) - 1]} ${m[1]}`;
}

// ---------------------------------------------------------------- UK legislation

export interface UKLegislationRef {
	/** legislation.gov.uk type, e.g. "ukpga", "uksi" */
	type: string;
	year: string;
	number: string;
}

const UK_LEG_TYPES = "ukpga|ukla|uksi|asp|ssi|nia|nisr|asc|anaw|wsi|mwa|ukcm|aep|apgb|gbla|nisi|ukmo";

export function parseUKLegislationRef(s: string | undefined): UKLegislationRef | null {
	if (!s) return null;
	let m = new RegExp("legislation\\.gov\\.uk\\/(?:id\\/)?(" + UK_LEG_TYPES + ")\\/(\\d{4})\\/(\\d+)", "i").exec(s);
	if (m) return { type: m[1].toLowerCase(), year: m[2], number: m[3] };
	m = /\bS\.?\s?I\.?\s+(\d{4})\s*\/\s*(\d+)\b/.exec(s);
	if (m) return { type: "uksi", year: m[1], number: m[2] };
	m = /\bS\.?\s?S\.?\s?I\.?\s+(\d{4})\s*\/\s*(\d+)\b/.exec(s);
	if (m) return { type: "ssi", year: m[1], number: m[2] };
	return null;
}

// ---------------------------------------------------------------- Generic identifiers

export function normalizeDOI(s: string | undefined): string | null {
	if (!s) return null;
	const m = /\b(10\.\d{4,9}\/[^\s"<>]+)/.exec(s);
	if (!m) return null;
	return m[1].replace(/[.,;)\]]+$/, "");
}

export function normalizeISBN(s: string | undefined): string | null {
	if (!s) return null;
	for (const token of s.split(/[\s,;]+/)) {
		const digits = token.replace(/[-‐‑]/g, "").toUpperCase();
		if (/^\d{13}$/.test(digits) || /^\d{9}[\dX]$/.test(digits)) return digits;
	}
	return null;
}

/** Year in a date, or null (text.yearOf returns "" instead) */
export function yearOf(date: string | undefined): string | null {
	return firstYear(date) || null;
}

// ---------------------------------------------------------------- United Nations documents

/**
 * Issuing body by symbol prefix, in OSCOLA's abbreviated form. Longest
 * prefix wins, so "A/HRC/" beats "A/".
 */
const UN_BODIES: [string, string][] = [
	["A/HRC/", "UNHRC"],
	["A/CN.4/", "ILC"],
	["A/", "UNGA"],
	["S/", "UNSC"],
	["E/CN.4/", "UNCHR"],
	["E/C.12/", "UN Committee on Economic, Social and Cultural Rights"],
	["E/", "ECOSOC"],
	["CCPR/", "UN Human Rights Committee"],
	["CRC/", "UN Committee on the Rights of the Child"],
	["CEDAW/", "UN Committee on the Elimination of Discrimination against Women"],
	["CERD/", "UN Committee on the Elimination of Racial Discrimination"],
	["CAT/", "UN Committee against Torture"],
	["CRPD/", "UN Committee on the Rights of Persons with Disabilities"],
	["CMW/", "UN Committee on Migrant Workers"],
	["CED/", "UN Committee on Enforced Disappearances"],
	["HRI/", "UN International Human Rights Instruments"],
	["ST/", "UN Secretariat"],
];

const UN_PREFIX_RE = "(?:A|S|E|ST|CCPR|CRC|CEDAW|CERD|CAT|CRPD|CMW|CED|HRI|TD|UNEP|FCCC|DP|ICEF)";

export interface UNSymbol {
	/** As found, tidied: "A/RES/70/1", "S/RES/2334 (2016)" */
	symbol: string;
	/** OSCOLA body abbreviation, e.g. "UNGA" */
	body: string;
	/** For resolutions: the number OSCOLA prints after "Res", e.g. "70/1", "2334", "2625 (XXV)" */
	resolution?: string;
	/** Key used by the UN Digital Library's 191__q index: "ARES701" */
	key: string;
}

export function parseUNSymbol(s: string | undefined): UNSymbol | null {
	if (!s) return null;
	const re = new RegExp(
		"(?:^|[\\s(\\[,;:]|UN\\s*Doc\\.?\\s*)(" + UN_PREFIX_RE + "\\/[A-Za-z0-9.\\-]+(?:\\/[A-Za-z0-9.\\-]+){0,6}(?:\\s?\\((?:19|20)\\d{2}\\)|\\s?\\([IVXLC]+\\))?)",
	);
	const m = re.exec(s);
	if (!m) return null;
	const symbol = m[1].replace(/[.,;:]+$/, "").replace(/\s?\(/, " (");
	if (!/\d/.test(symbol)) return null; // real symbols always contain a number
	const body = UN_BODIES.find(([prefix]) => symbol.startsWith(prefix))?.[1] ?? "UN";
	let resolution: string | undefined;
	const r =
		/^(?:A|E)(?:\/HRC)?\/RES\/(\d+)\/(\d+)(?:\s[A-Z])?$/.exec(symbol) ?? // A/RES/70/1, A/HRC/RES/31/32
		/^E\/RES\/(\d{4})\/(\d+)$/.exec(symbol);
	if (r) resolution = `${r[1]}/${r[2]}`;
	const sc = /^S\/RES\/(\d+)(?: \((\d{4})\))?$/.exec(symbol);
	if (sc) resolution = sc[1];
	const old = /^A\/RES\/(\d+) \(([IVXLC]+)\)$/.exec(symbol) ?? /^A\/RES\/(\d+)\(([IVXLC]+)\)$/.exec(m[1]);
	if (old) resolution = `${old[1]} (${old[2]})`;
	return { symbol, body, resolution, key: symbol.replace(/[^A-Za-z0-9]/g, "").toUpperCase() };
}

// ---------------------------------------------------------------- Treaties

export interface TreatySeriesRef {
	/** "UNTS", "ETS", "CETS", "LNTS" */
	series: string;
	volume?: string;
	page?: string;
	/** For ETS/CETS: the treaty number */
	number?: string;
	text: string;
}

export function parseTreatySeries(s: string | undefined): TreatySeriesRef | null {
	if (!s) return null;
	let m = /\b(\d{1,4})\s+(UNTS|LNTS)\s+(\d{1,5})\b/.exec(s);
	if (m) return { series: m[2], volume: m[1], page: m[3], text: m[0] };
	m = /United Nations,?\s*Treaty Series,?\s*vol\.?\s*(\d+),?\s*p\.?\s*(\d+)/i.exec(s);
	if (m) return { series: "UNTS", volume: m[1], page: m[2], text: m[0] };
	m = /\b(C?ETS)\s*(?:No\.?|n°|nr\.?)?\s*(\d{1,3})\b/.exec(s);
	if (m) return { series: m[1], number: String(parseInt(m[2], 10)), text: m[0] };
	return null;
}

const TREATY_TITLE_RE =
	/^(?:(?:International|European|American|African|Inter-American|Framework|Optional|Additional|Second Optional)\s+)*(Convention|Covenant|Protocol|Treaty|Charter|Agreement|Statute of|Vienna Convention|Rome Statute|Constitution of the)\b/i;

export function looksLikeTreatyTitle(title: string | undefined): boolean {
	return !!title && TREATY_TITLE_RE.test(title.trim());
}

// ---------------------------------------------------------------- ICJ

export function parseICJReport(s: string | undefined): { year: string; page: string; text: string } | null {
	if (!s) return null;
	let m = /\[(\d{4})\]\s*I\.?\s?C\.?\s?J\.?\s*Rep(?:orts)?\.?\s+(\d+)/.exec(s);
	if (m) return { year: m[1], page: m[2], text: m[0] };
	m = /I\.\s?C\.\s?J\.\s*Reports\s+(\d{4}),?\s*p\.?\s*(\d+)/.exec(s);
	if (m) return { year: m[1], page: m[2], text: m[0] };
	return null;
}

// ---------------------------------------------------------------- UN documents without a symbol

/** UN treaty bodies: id used in the general-comment list, OSCOLA name, name patterns. */
export const UN_COMMITTEES: { id: string; body: string; re: RegExp }[] = [
	{ id: "CCPR", body: "UN Human Rights Committee", re: /\bHuman Rights Committee\b|\bCCPR\b/i },
	{ id: "CESCR", body: "UN Committee on Economic, Social and Cultural Rights", re: /Committee on Economic,? Social and Cultural Rights|\bCESCR\b/i },
	{ id: "CERD", body: "UN Committee on the Elimination of Racial Discrimination", re: /Committee on the Elimination of Racial Discrimination|\bCERD\b/i },
	{ id: "CEDAW", body: "UN Committee on the Elimination of Discrimination against Women", re: /Committee on the Elimination of Discrimination against Women|\bCEDAW\b/i },
	{ id: "CRC", body: "UN Committee on the Rights of the Child", re: /Committee on the Rights of the Child|\bCRC\b/i },
	{ id: "CAT", body: "UN Committee against Torture", re: /Committee against Torture|\bCAT\b/ },
	{ id: "CMW", body: "UN Committee on Migrant Workers", re: /Committee on (?:the Protection of the Rights of All )?Migrant Workers|\bCMW\b/i },
	{ id: "CRPD", body: "UN Committee on the Rights of Persons with Disabilities", re: /Committee on the Rights of Persons with Disabilities|\bCRPD\b/i },
	{ id: "CED", body: "UN Committee on Enforced Disappearances", re: /Committee on Enforced Disappearances|\bCED\b/ },
];

const UN_ORGANS: [RegExp, string][] = [
	[/\bHuman Rights Council\b|\bUNHRC\b/i, "UNHRC"],
	[/\bGeneral Assembly\b|\bUNGA\b/i, "UNGA"],
	[/\bSecurity Council\b|\bUNSC\b/i, "UNSC"],
	[/\bCommission on Human Rights\b|\bUNCHR\b/i, "UNCHR"],
	[/\bEconomic and Social Council\b|\bECOSOC\b/i, "ECOSOC"],
	[/\bInternational Law Commission\b|\bILC\b/, "ILC"],
	[/\bSecretary-General\b/i, "UN Secretary-General"],
];

/** The UN body named in a text, in OSCOLA form; treaty bodies are checked first. */
export function unBodyFromText(s: string | undefined): { body: string; committee?: string } | null {
	if (!s) return null;
	for (const c of UN_COMMITTEES) if (c.re.test(s)) return { body: c.body, committee: c.id };
	for (const [re, body] of UN_ORGANS) if (re.test(s)) return { body };
	return null;
}

/** "General Comment No 22", "general recommendation no. 35" */
export function parseGeneralComment(s: string | undefined): { kind: "comment" | "recommendation"; number: number } | null {
	if (!s) return null;
	const m = /\bgeneral\s+(comment|recommendation)\s*(?:no\.?|number|nr\.?)?\s*(\d{1,3})\b/i.exec(s);
	return m ? { kind: m[1].toLowerCase() as "comment" | "recommendation", number: Number(m[2]) } : null;
}

export interface TitleCitation {
	/** Author as written, e.g. "UN Human Rights Committee (HRC)" */
	author: string;
	/** Title without quotation marks; for resolutions "" */
	title: string;
	/** Resolution number for "UNGA Res 70/1 (…)" */
	resolution?: string;
	/** Date as written, e.g. "30 July 1993" */
	date: string;
	symbol?: string;
}

/**
 * A complete OSCOLA citation typed into the Title field, e.g.
 *   UN Human Rights Committee (HRC), 'General Comment No 22' (30 July 1993)
 *   UNGA Res 70/1 (25 September 2015) UN Doc A/RES/70/1
 */
export function parseCitationInTitle(s: string | undefined): TitleCitation | null {
	if (!s) return null;
	const t = s.trim().replace(/\.$/, "");
	const doc = /\s*UN\s*Doc\.?\s*(.+)$/i;
	let m = /^(UNGA|UNSC|UNHRC|UNCHR|ECOSOC|HRC)\s+Res(?:olution)?\.?\s+([0-9]+(?:\/[0-9]+)?(?:\s?\([IVXLC]+\))?)\s*\(([^()]*\d{4})\)(.*)$/i.exec(t);
	if (m) {
		const rest = m[4].trim();
		return { author: m[1].toUpperCase().replace(/^HRC$/, "UNHRC"), title: "", resolution: m[2], date: m[3].trim(), symbol: doc.exec(rest)?.[1]?.trim() };
	}
	m = /^(.+?),?\s*['‘"“](.+?)['’"”],?\s*\(([^()]*\d{4})\)(.*)$/.exec(t);
	if (m) {
		const rest = m[4].trim();
		return { author: m[1].trim(), title: m[2].trim(), date: m[3].trim(), symbol: doc.exec(rest)?.[1]?.trim() };
	}
	return null;
}
