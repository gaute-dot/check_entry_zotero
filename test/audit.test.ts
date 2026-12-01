/** Regression tests for the bugs found in the code audit of version 0.8.0 */
import { describe, expect, it } from "vitest";
import { checkItem } from "../src/core/check";
import { fakeEnv, item } from "./helpers";

const work = (title: string, issued: number, print?: number, authors = [{ given: "A", family: "Smith" }]) =>
	JSON.stringify({
		message: { DOI: "10.1000/x", title: [title], author: authors, "container-title": ["J"], issued: { "date-parts": [[issued]] }, ...(print ? { "published-print": { "date-parts": [[print]] } } : {}) },
	});
const rows = (r: Awaited<ReturnType<typeof checkItem>>, f: string) => r.suggestions.filter((s) => s.field === f);

describe("audit regressions", () => {
	it("1. a URL with a stray % does not make the check fail", async () => {
		await expect(checkItem(item("webpage", { title: "Sale", url: "https://example.com/50%off" }), fakeEnv({}), { online: false })).resolves.toBeTruthy();
	});

	it("2. a DOI from a note that belongs to another work changes nothing", async () => {
		const res = await checkItem(
			{ ...item("journalArticle", { title: "The Rule of Law" }, [{ creatorType: "author", firstName: "T", lastName: "Bingham" }]), hints: "see doi: 10.1000/x" },
			fakeEnv({ "api.crossref.org/works/": work("The Rule of Law and Its Virtue", 1977) }),
		);
		expect(res.suggestions).toEqual([]);
		expect(res.issues.map((i) => i.message.id)).toContain("oc-issue-id-mismatch");
	});

	it("2b. even the item's own DOI is not trusted when the record is clearly another work", async () => {
		const res = await checkItem(
			item("journalArticle", { title: "The Rule of Law", DOI: "10.1000/x" }, [{ creatorType: "author", firstName: "T", lastName: "Bingham" }]),
			fakeEnv({ "api.crossref.org/works/": work("The Rule of Law and Its Virtue", 1977) }),
		);
		expect(rows(res, "title")).toEqual([]);
		expect(res.issues.map((i) => i.message.id)).toContain("oc-issue-id-mismatch");
	});

	it("2c. a DOI from a note for the same work fills empty fields, without correcting anything", async () => {
		const res = await checkItem(
			{ ...item("journalArticle", { title: "Some Title", date: "2003" }, [{ creatorType: "author", firstName: "A", lastName: "Smith" }]), hints: "doi: 10.1000/x" },
			fakeEnv({ "api.crossref.org/works/": work("Some Title", 2005) }),
		);
		expect(rows(res, "DOI")[0]).toMatchObject({ suggested: "10.1000/x", preselect: true });
		expect(rows(res, "date")[0]?.preselect ?? false).toBe(false);
	});

	it("3. the print year is used, not the online-first year", async () => {
		const res = await checkItem(
			item("journalArticle", { title: "Some Title", DOI: "10.1000/x", date: "2005" }, [{ creatorType: "author", firstName: "A", lastName: "Smith" }]),
			fakeEnv({ "api.crossref.org/works/": work("Some Title", 2004, 2005) }),
		);
		expect(rows(res, "date")).toEqual([]);
	});

	it("4. correcting the authors keeps translators and editors", async () => {
		const res = await checkItem(
			item("journalArticle", { title: "Some Title", DOI: "10.1000/x" }, [
				{ creatorType: "author", firstName: "A", lastName: "Smyth" },
				{ creatorType: "translator", firstName: "C", lastName: "Trans" },
			]),
			fakeEnv({ "api.crossref.org/works/": work("Some Title", 2005) }),
		);
		expect(rows(res, "creators")[0].creators).toEqual([
			{ creatorType: "author", firstName: "A", lastName: "Smith" },
			{ creatorType: "translator", firstName: "C", lastName: "Trans" },
		]);
	});

	it("5. an article without author or year is not matched to a book review with the same title", async () => {
		const review = JSON.stringify({ message: { items: [{ DOI: "10.1000/rev", title: ["The Concept of Law"], author: [{ given: "B", family: "Reviewer" }], "container-title": ["Some Review"], issued: { "date-parts": [[1962]] } }] } });
		const res = await checkItem(item("journalArticle", { title: "The Concept of Law" }), fakeEnv({ "query.bibliographic": review, "api.openalex.org": '{"results":[]}' }));
		expect(res.suggestions).toEqual([]);
	});

	it("5b. with a year that agrees, a title-only match is accepted", async () => {
		const hit = JSON.stringify({ message: { items: [{ DOI: "10.1000/a", title: ["A Rare Title About Torts"], author: [{ given: "B", family: "Author" }], "container-title": ["J"], issued: { "date-parts": [[2010]] } }] } });
		const res = await checkItem(item("journalArticle", { title: "A Rare Title About Torts", date: "2010" }), fakeEnv({ "query.bibliographic": hit }));
		expect(rows(res, "DOI")[0]).toMatchObject({ suggested: "10.1000/a" });
	});

	it("10. a record creator without a surname does not match every author", async () => {
		const hit = JSON.stringify({ message: { items: [{ DOI: "10.1000/a", title: ["Some Article"], author: [{ name: "" }], "container-title": ["J"], issued: { "date-parts": [[2010]] } }] } });
		const res = await checkItem(item("journalArticle", { title: "Some Article" }, [{ creatorType: "author", firstName: "A", lastName: "Li" }]), fakeEnv({ "query.bibliographic": hit, "api.openalex.org": '{"results":[]}' }));
		expect(rows(res, "DOI")).toEqual([]);
	});
});
