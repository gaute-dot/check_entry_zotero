/** Data passed from the main window to the review dialog. */
import type { Severity, Suggestion } from "../core/types";

export interface ShownMessage {
	id: string;
	args: Record<string, string | number>;
}

export interface ShownSuggestion extends Suggestion {
	fieldLabel: string;
	suggestedLabel: string;
	sourceLabel: string;
	shownReason: ShownMessage;
	/** Only applies together with the item-type row (a field of the new type, or a new item's field) */
	needsType?: boolean;
}

export interface DialogItem {
	itemID: number;
	title: string;
	itemTypeLabel: string;
	issues: { severity: Severity; fieldLabel: string; message: ShownMessage }[];
	suggestions: ShownSuggestion[];
	/** Set for a file without an item: the rows describe a new parent item */
	newForFile?: string;
}

export interface DialogIO {
	items: DialogItem[];
	apply(selection: { itemID: number; suggestions: Suggestion[] }[]): Promise<void>;
}
