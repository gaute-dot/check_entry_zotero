/**
 * A small simulated Zotero, enough to run the plugin's Zotero code
 * (src/zotero/*) in tests. Item types and fields come from Zotero's real
 * schema (src/core/schema.ts), so invalid fields are rejected as in Zotero.
 */
import { DOMParser } from "@xmldom/xmldom";
import { ITEM_TYPES } from "../src/core/schema";

const TYPES = Object.keys(ITEM_TYPES);
const FIELDS = [...new Set(Object.values(ITEM_TYPES).flatMap((t) => [...t.fields, ...Object.values(t.base)]))];
const CREATOR_TYPES = [...new Set(Object.values(ITEM_TYPES).flatMap((t) => t.creators))];
const typeID = (n: string) => TYPES.indexOf(n) + 1 || false;
const fieldID = (n: string) => FIELDS.indexOf(n) + 1 || false;

export interface FakeCreator {
	creatorType: string;
	firstName?: string;
	lastName?: string;
	name?: string;
}

export class FakeItem {
	static nextID = 100;
	id: number;
	itemTypeID: number;
	fields: Record<string, string> = {};
	creators: FakeCreator[] = [];
	collections: number[] = [];
	libraryID = 1;
	saves = 0;
	failOnSave = false;
	notes: number[] = [];
	bestAttachment: FakeAttachment | null = null;
	bestAttachmentCalls = 0;

	constructor(type: string, fields: Record<string, string> = {}, creators: FakeCreator[] = []) {
		this.id = FakeItem.nextID++;
		this.itemTypeID = typeID(type) as number;
		for (const [k, v] of Object.entries(fields)) this.setField(k, v);
		this.creators = creators;
		registry.set(this.id, this);
	}
	get type() {
		return TYPES[this.itemTypeID - 1];
	}
	isRegularItem() {
		return true;
	}
	isAttachment() {
		return false;
	}
	isTopLevelItem() {
		return true;
	}
	getDisplayTitle() {
		return this.fields.title ?? this.fields.caseName ?? this.fields.nameOfAct ?? "";
	}
	getField(name: string) {
		return this.fields[name] ?? "";
	}
	setField(name: string, value: string) {
		if (!ITEM_TYPES[this.type].fields.includes(name)) throw new Error(`'${name}' is not a valid field for type '${this.type}'`);
		this.fields[name] = value;
	}
	getCreators() {
		return this.creators.map((c) => ({
			creatorTypeID: CREATOR_TYPES.indexOf(c.creatorType) + 1,
			firstName: c.firstName ?? "",
			lastName: c.lastName ?? c.name ?? "",
			fieldMode: c.name ? 1 : 0,
		}));
	}
	setCreators(c: FakeCreator[]) {
		this.creators = c;
	}
	setType(id: number) {
		this.itemTypeID = id;
	}
	getNotes() {
		return this.notes;
	}
	async getBestAttachment() {
		this.bestAttachmentCalls++;
		return this.bestAttachment;
	}
	addToCollection(id: number) {
		this.collections.push(id);
	}
	async saveTx() {
		if (this.failOnSave) throw new Error("database is locked");
		this.saves++;
	}
	async save() {
		return this.saveTx();
	}
}

export class FakeAttachment {
	id: number;
	libraryID = 1;
	parentItemID: number | null = null;
	attachmentLinkMode = 1;
	collections = [7];
	constructor(
		public attachmentFilename: string,
		public text: string,
	) {
		this.id = FakeItem.nextID++;
		registry.set(this.id, this);
	}
	set parentID(v: number) {
		this.parentItemID = v;
	}
	isRegularItem() {
		return false;
	}
	isAttachment() {
		return true;
	}
	isTopLevelItem() {
		return !this.parentItemID;
	}
	isPDFAttachment() {
		return true;
	}
	isFileAttachment() {
		return true;
	}
	getField(n: string) {
		return n === "title" ? "Full Text PDF" : "";
	}
	getDisplayTitle() {
		return this.attachmentFilename;
	}
	getCollections() {
		return this.collections;
	}
	async getFilePathAsync() {
		return "/tmp/" + this.attachmentFilename;
	}
	async save() {}
}

const registry = new Map<number, any>();

export interface Fake {
	Zotero: any;
	requests: { url: string; headers: Record<string, string> }[];
	progress: string[];
	errors: unknown[];
	recognizerCalls: number;
	menu: any;
	dialog: () => Promise<any>;
}

/** Build a simulated Zotero. `routes` maps URL substrings to response bodies. */
export function fakeZotero(routes: Record<string, string>, prefs: Record<string, unknown> = {}): Fake {
	const f: Fake = { Zotero: null, requests: [], progress: [], errors: [], recognizerCalls: 0, menu: null, dialog: null as any };
	let resolveDialog: (io: any) => void;
	const opened = new Promise<any>((r) => (resolveDialog = r));
	f.dialog = () => opened;
	f.Zotero = {
		Item: class extends FakeItem {},
		Items: { get: (id: number) => registry.get(id), getAsync: async (id: number) => registry.get(id) },
		ItemTypes: { getID: typeID, getName: (id: number) => TYPES[id - 1], getLocalizedString: (n: string) => n },
		ItemFields: {
			getID: fieldID,
			getName: (id: number) => FIELDS[id - 1],
			getItemTypeFields: (tid: number) => ITEM_TYPES[TYPES[tid - 1]].fields.map((n) => fieldID(n)),
			isValidForType: (fid: number, tid: number) => ITEM_TYPES[TYPES[tid - 1]].fields.includes(FIELDS[fid - 1]),
			getBaseIDFromTypeAndField: (tid: number, fid: number) => fieldID(ITEM_TYPES[TYPES[tid - 1]].base[FIELDS[fid - 1]] ?? "") || false,
			getFieldIDFromTypeAndBase: (tid: number, bid: number) => {
				const base = ITEM_TYPES[TYPES[tid - 1]].base;
				const name = Object.keys(base).find((k) => base[k] === FIELDS[bid - 1]);
				return name ? fieldID(name) : false;
			},
			getLocalizedString: (n: string) => n,
		},
		CreatorTypes: { getName: (id: number) => CREATOR_TYPES[id - 1], getLocalizedString: (n: string) => n },
		Prefs: { get: (k: string) => prefs[k.replace("extensions.oscola-check.", "")] },
		HTTP: {
			request: async (_m: string, url: string, opts: any) => {
				f.requests.push({ url, headers: opts?.headers ?? {} });
				const hit = Object.entries(routes).find(([needle]) => url.includes(needle));
				if (!hit) throw new Error("HTTP 404 " + url);
				return { responseText: hit[1] };
			},
		},
		PDFWorker: {
			getFullText: async (id: number) => ({ text: registry.get(id)?.text ?? "" }),
			getRecognizerData: async () => ({}),
		},
		Sync: {
			Runner: {
				getAPIClient: () => {
					f.recognizerCalls++;
					return { makeRequest: async () => ({ responseText: "{}" }) };
				},
			},
		},
		Translate: { Search: class {} },
		Attachments: { LINK_MODE_LINKED_URL: 3, getFileBaseNameFromItem: () => "" },
		DB: { executeTransaction: async (fn: () => Promise<void>) => fn() },
		MenuManager: { registerMenu: (o: any) => (f.menu = o), unregisterMenu: () => {} },
		PreferencePanes: { register: async () => "pane", unregister: () => {} },
		ProgressWindow: class {
			ItemProgress = class {
				setText() {}
				setProgress() {}
			};
			changeHeadline() {}
			addDescription(d: string) {
				f.progress.push(d);
			}
			show() {}
			close() {}
			startCloseTimer() {}
		},
		getMainWindow: () => ({
			Localization: class {
				formatValueSync(id: string, a?: object) {
					return id + (a ? " " + JSON.stringify(a) : "");
				}
			},
			DOMParser,
			openDialog: (_u: string, _n: string, _f: string, io: any) => resolveDialog(io),
		}),
		getMainWindows: () => [],
		getTempDirectory: () => ({ path: "/tmp" }),
		logError: (e: unknown) => f.errors.push(e),
		debug: () => {},
	};
	(globalThis as any).Zotero = f.Zotero;
	return f;
}

/** Run the plugin's menu command on the given items and return what the review window receives. */
export async function runMenu(f: Fake, items: unknown[]): Promise<any> {
	f.menu.menus[0].onCommand(null, { items });
	return f.dialog();
}
