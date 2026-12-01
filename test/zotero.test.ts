/**
 * The plugin's Zotero code (menu, reading and saving items, new items for
 * files, the apply step) run against a simulated Zotero.
 */
import { beforeEach, describe, expect, it } from "vitest";
import { FakeAttachment, FakeItem, fakeZotero, runMenu } from "./fake-zotero";
import { fixture } from "./helpers";

let main: typeof import("../src/zotero/main");

beforeEach(async () => {
	main = await import("../src/zotero/main");
});

const start = async (routes: Record<string, string>, prefs: Record<string, unknown> = {}) => {
	const f = fakeZotero(routes, prefs);
	await main.startup({ id: "meta-checker@test", rootURI: "jar:test/" });
	return f;
};
const apply = (io: any, pick: (s: any) => boolean = (s) => s.preselect) =>
	io.apply(io.items.map((it: any) => ({ itemID: it.itemID, suggestions: it.suggestions.filter(pick) })));

describe("Zotero integration", () => {
	it("checks a case and saves the ticked changes", async () => {
		const f = await start({ "uksc/2015/11/data.xml": fixture("fcl-uksc-2015-11.xml") });
		const item = new FakeItem("case", { caseName: "Montgomery v. Lanarkshire Health Board [2015] UKSC 11, [2015] AC 1430" });
		const io = await runMenu(f, [item]);
		await apply(io);
		expect(item.fields).toMatchObject({ caseName: "Montgomery v Lanarkshire Health Board", court: "UKSC", docketNumber: "11", reporter: "AC", reporterVolume: "[2015]", firstPage: "1430", dateDecided: "2015-03-11" });
		expect(item.saves).toBe(1);
	});

	it("one item that cannot be saved does not stop the others", async () => {
		const f = await start({});
		const bad = new FakeItem("book", { title: "  Spaced   title " });
		bad.failOnSave = true;
		const good = new FakeItem("book", { title: "  Another   title " });
		const io = await runMenu(f, [bad, good]);
		await apply(io);
		expect(good.saves).toBe(1);
		expect(good.fields.title).toBe("Another title");
		expect(f.progress.some((p) => p.startsWith("oc-progress-apply-failed"))).toBe(true);
	});

	it("creates an item for a file without one, in the file's collections, and puts the file under it", async () => {
		const f = await start({ AHRC4352: fixture("undl-ahrc4352.xml") });
		const att = new FakeAttachment("download.pdf", fixture("files/A_HRC_43_52-EN.txt"));
		const io = await runMenu(f, [att]);
		expect(io.items[0].newForFile).toBe("download.pdf");
		await apply(io);
		const parent = [...Array(FakeItem.nextID).keys()].map((id) => f.Zotero.Items.get(id)).find((x) => x instanceof FakeItem && x.fields.reportNumber === "A/HRC/43/52");
		expect(parent).toBeTruthy();
		expect(parent.type).toBe("report");
		expect(parent.collections).toEqual([7]);
		expect(att.parentItemID).toBe(parent.id);
	});

	it("Zotero's recognition service is not used when switched off", async () => {
		const f = await start({}, { zoteroRecognizer: false });
		await runMenu(f, [new FakeAttachment("x.pdf", "")]);
		expect(f.recognizerCalls).toBe(0);
	});

	it("rows for fields of a new item type are marked as depending on the type change", async () => {
		const f = await start({});
		const io = await runMenu(f, [new FakeItem("document", { title: "UNGA Res 70/1 (25 September 2015) UN Doc A/RES/70/1" })]);
		const s = io.items[0].suggestions;
		expect(s.find((x: any) => x.field === "itemType")).toBeTruthy();
		expect(s.find((x: any) => x.field === "reportNumber")?.needsType).toBe(true);
		expect(s.find((x: any) => x.field === "date")?.needsType).toBe(false);
	});

	it("an unticked type change does not silently drop fields: they are applied only with it", async () => {
		const f = await start({});
		const item = new FakeItem("document", { title: "UNGA Res 70/1 (25 September 2015) UN Doc A/RES/70/1" });
		const io = await runMenu(f, [item]);
		// what the review window sends when the type row is unticked: no dependent rows
		await apply(io, (s) => s.preselect && s.field !== "itemType" && !s.needsType);
		expect(item.type).toBe("document");
		expect(f.errors).toEqual([]);
	});

	it("does not read the PDF of legal items", async () => {
		const f = await start({});
		const c = new FakeItem("case", { caseName: "Donoghue v Stevenson", court: "HL", reporter: "AC", firstPage: "562", dateDecided: "1932" });
		await runMenu(f, [c]);
		expect(c.bestAttachmentCalls).toBe(0);
	});

	it("a URL with a stray % does not make the check fail", async () => {
		const f = await start({});
		const io = await runMenu(f, [new FakeItem("webpage", { title: "Sale", url: "https://example.com/50%off" })]);
		expect(io.items[0].issues.map((i: any) => i.message.id)).not.toContain("oc-issue-check-failed");
	});

	it("API keys are sent in headers, not in the URL", async () => {
		const f = await start({ "api.crossref.org": '{"message":{"items":[]}}', "api.openalex.org": '{"results":[]}' }, { openalexKey: "SECRET" });
		await runMenu(f, [new FakeItem("journalArticle", { title: "A Rare Title About Torts", date: "2010" })]);
		const oa = f.requests.filter((r) => r.url.includes("openalex"));
		expect(oa.length).toBeGreaterThan(0);
		expect(oa.every((r) => !r.url.includes("SECRET") && r.headers.Authorization === "Bearer SECRET")).toBe(true);
	});
});
