import { describe, expect, it } from "vitest";
import { checkItem } from "../src/core/check";
import { checkIdentifiers, isbn13, labelledISBN, validISBN, validISSN } from "../src/core/identifiers";
import { findBook } from "../src/resolvers/catalogues";
import { fakeEnv, fixture, item, rulesOnly } from "./helpers";

const by = (r: Awaited<ReturnType<typeof checkItem>>) => {
	const o: Record<string, (typeof r.suggestions)[number]> = {};
	for (const s of r.suggestions) if (!(s.field in o)) o[s.field] = s;
	return o;
};

const NB_LEMKIN = JSON.stringify({
	_embedded: {
		items: [
			{ metadata: { title: "Axis rule in occupied Europe : laws of occupation", creators: ["Lemkin, Raphael"], originInfo: { issued: "2008", publisher: "The Lawbook Exchange" }, identifiers: { isbn13: ["9781584779018"] } } },
		],
	},
});
const GOOGLE_HART = JSON.stringify({
	items: [
		{
			volumeInfo: {
				title: "The Concept of Law",
				authors: ["H. L. A. Hart"],
				publisher: "Oxford University Press",
				publishedDate: "2012-09-27",
				pageCount: 333,
				industryIdentifiers: [
					{ type: "ISBN_10", identifier: "0199644705" },
					{ type: "ISBN_13", identifier: "9780199644704" },
				],
			},
		},
	],
});

describe("validating identifiers", () => {
	it("ISBN, ISSN", () => {
		expect(validISBN("978-0-19-964470-4")).toBe(true);
		expect(validISBN("978-0-19-964470-5")).toBe(false);
		expect(validISBN("0199644705")).toBe(true);
		expect(isbn13("0199644705")).toBe("9780199644704");
		expect(validISSN("0143-6503")).toBe(true);
		expect(validISSN("0143-6504")).toBe(false);
	});

	it("flags invalid identifiers in an item", () => {
		expect(checkIdentifiers({ ISBN: "978-0-19-964470-5", ISSN: "0143-6503", DOI: "doi.org/abc" }).map((p) => p.id)).toEqual(["oc-issue-isbn-invalid", "oc-issue-doi-invalid"]);
		expect(checkIdentifiers({ ISBN: "978-0-19-964470-4 978-0-19-826859-8" })).toEqual([]);
	});

	it("finds labelled ISBNs in text", () => {
		expect(labelledISBN("Printed in Great Britain. ISBN 978-0-19-964470-4 (pbk.)")).toBe("9780199644704");
		expect(labelledISBN("ISBN 978-0-19-964470-5")).toBeNull();
	});
});

describe("identifiers written elsewhere", () => {
	it("an ISBN in Extra moves into the ISBN field", async () => {
		const r = await rulesOnly(item("book", { title: "The Concept of Law", extra: "ISBN: 978-0-19-964470-4" }));
		expect(r.by.ISBN).toMatchObject({ suggested: "9780199644704", preselect: true });
	});

	it("a wrong ISBN is replaced by a valid one from a note or the PDF, once its record matches the item", async () => {
		const ol = JSON.stringify({ "ISBN:9780199644704": { title: "The concept of law", authors: [{ name: "H. L. A. Hart" }], publishers: [{ name: "OUP" }], publish_date: "2012" } });
		const env = fakeEnv({ "openlibrary.org/api/books": ol });
		const it0 = { ...item("book", { title: "The Concept of Law", ISBN: "978-0-19-964470-5" }, [{ creatorType: "author", firstName: "H. L. A.", lastName: "Hart" }]), hints: "ISBN 978-0-19-964470-4" };
		const res = await checkItem(it0, env);
		expect(by(res).ISBN).toMatchObject({ suggested: "9780199644704", reason: { id: "oc-reason-isbn-replaced" } });
		expect(res.issues.map((i) => i.message.id)).toContain("oc-issue-isbn-invalid");
	});

	it("an ISBN from a note that belongs to another book is not used", async () => {
		const ol = JSON.stringify({ "ISBN:9780199644704": { title: "The concept of law", authors: [{ name: "H. L. A. Hart" }], publish_date: "2012" } });
		const res = await checkItem({ ...item("book", { title: "Axis Rule in Occupied Europe" }, [{ creatorType: "author", firstName: "R", lastName: "Lemkin" }]), hints: "cf. ISBN 978-0-19-964470-4" }, fakeEnv({ "openlibrary.org/api/books": ol }));
		expect(by(res).ISBN).toBeUndefined();
		expect(res.issues.map((i) => i.message.id)).toContain("oc-issue-id-mismatch");
	});

	it("a DOI on the first page of a paper's PDF is used", async () => {
		const env = fakeEnv({ "api.crossref.org/works/10.1093": fixture("crossref-work.json") });
		const res = await checkItem({ ...item("journalArticle", { title: "The Rule of Law and Its Virtue" }), hints: "Oxford Journal of Legal Studies\nhttps://doi.org/10.1093/ojls/gqi001" }, env);
		expect(by(res).DOI.suggested).toBe("10.1093/ojls/gqi001");
		expect(by(res).publicationTitle.suggested).toBe("Oxford Journal of Legal Studies");
	});
});

describe("books by ISBN", () => {
	it("not in Open Library: the National Library has it, and the item is checked against it", async () => {
		const env = fakeEnv({ "openlibrary.org/api/books": "{}", "api.nb.no": NB_LEMKIN });
		const res = await checkItem(item("book", { title: "Axis Rule in Occupied Europe", ISBN: "9781584779018", date: "2009" }, [{ creatorType: "author", firstName: "R", lastName: "Lempkin" }]), env);
		const s = by(res);
		expect(s.date).toMatchObject({ suggested: "2008", preselect: true, reason: { id: "oc-reason-verified-differs" } });
		expect(s.creators).toMatchObject({ suggested: "Lemkin, Raphael", preselect: true });
	});

	it("Google Books is only asked when switched on", async () => {
		const routes = { "openlibrary.org/api/books": "{}", "api.nb.no": JSON.stringify({ _embedded: { items: [] } }), "googleapis.com": GOOGLE_HART };
		const off = fakeEnv(routes);
		await checkItem(item("book", { title: "The Concept of Law", ISBN: "9780199644704" }), off);
		expect(off.requested.some((u) => u.includes("googleapis"))).toBe(false);
		const on = { ...fakeEnv(routes), enabledSources: { "google-books": true } };
		const res = await checkItem(item("book", { title: "The Concept of Law", ISBN: "9780199644704" }), on);
		expect(by(res).publisher).toMatchObject({ suggested: "Oxford University Press", source: "google-books" });
		expect(by(res).creators.suggested).toBe("Hart, H. L. A.");
	});

	it("a missing ISBN is found from a catalogue record of the same edition", async () => {
		const env = { ...fakeEnv({ "openlibrary.org": JSON.stringify({ docs: [] }), "api.nb.no": JSON.stringify({ _embedded: { items: [] } }), "api.openalex.org": JSON.stringify({ results: [] }), "googleapis.com": GOOGLE_HART }), enabledSources: { "google-books": true } };
		const c = await findBook(env, "The Concept of Law", [{ creatorType: "author", firstName: "H. L. A.", lastName: "Hart" }], "2012");
		expect(c?.fields.ISBN).toBe("9780199644704");
		const other = await findBook(env, "The Concept of Law", [{ creatorType: "author", firstName: "H. L. A.", lastName: "Hart" }], "1961");
		expect(other?.fields.ISBN).toBeUndefined();
	});
});
