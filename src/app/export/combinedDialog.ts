import type { StoreApi } from "zustand/vanilla";
import type { CombinedSettings } from "../../core/combinedExport";
import type { SpriteDoc } from "../../core/model";
import { commandDialogs, createDialogRequests, dialogView } from "@ngne/editor-ui/messages";
import type { DialogRequestBase, DialogRequests, DialogView } from "@ngne/editor-ui/messages";
import type { CombinedSettingsPatch } from "./combinedSettings";
import type { ExportDestination } from "./dialogs";

/**
 * The Export Combined Atlas dialog (SPEC §9.8, DESIGN §7): the sprites to combine, the
 * bundle's name and options, the files and the destination. The command asks and waits; the
 * dialog host shows the dialog registered for the kind (ui/export/combined.dialog.tsx). The
 * dialog changes no document: it calls the functions of the request, which the command made.
 */

/** One sprite of the list: a project file as it was read, or an open document. */
export type CombinedSource =
    | {
          kind: "file";
          /** Unique within the list. */
          key: string;
          /** The file's name, "hero.ngsprite". */
          fileName: string;
          /** The document as the file holds it. */
          doc: SpriteDoc;
      }
    | {
          kind: "open";
          key: string;
          /** The open document's id; it exports as it is open, unsaved edits included. */
          documentId: string;
      };

export interface CombinedDialogState {
    /** The sprites, in the order they were added: the order of the atlas. */
    sources: CombinedSource[];
    /** One line per chosen file that could not be read: its name and why. */
    unreadable: string[];
    /** True while chosen files are being read. */
    reading: boolean;
    /** Where the bundle goes. */
    destination: ExportDestination;
}

export interface CombinedExportRequest {
    kind: "export-combined";
    /** The list and the destination, kept up to date while the dialog is open. */
    state: StoreApi<CombinedDialogState>;
    /** The combined export's settings (the app's, `combinedSettings`). */
    settings: StoreApi<CombinedSettings>;
    /** Changes the settings; false, changing nothing, for a value out of range. */
    setSettings(patch: CombinedSettingsPatch): boolean;
    /** Asks for `.ngsprite` files and adds each one that can be read. */
    addFiles(): void;
    /** Adds an open document. */
    addOpenDocument(documentId: string): void;
    /** Takes a sprite out of the list. */
    remove(key: string): void;
    /** Asks for the folder (the folder picker); with File System Access. */
    chooseFolder(): void;
    /** True to export now; null closes the dialog without exporting. */
    answer(values: true | null): void;
}

function isCombinedRequest(request: DialogRequestBase): request is CombinedExportRequest {
    return request.kind === "export-combined";
}

export interface CombinedDialogs {
    /** The open request when it is this dialog, otherwise null. */
    readonly store: DialogView<CombinedExportRequest>;
    /** Attaches a host; until one is, every request is answered with null at once. */
    attachHost(): () => void;
    /** Shows the dialog; resolves true when the user exports, null when not. */
    combined(options: Omit<CombinedExportRequest, "kind" | "answer">): Promise<true | null>;
}

/** The dialog over `requests`: by default requests of its own, for a test to host. */
export function createCombinedDialogs(
    requests: DialogRequests = createDialogRequests(),
): CombinedDialogs {
    return {
        store: dialogView(requests.store, isCombinedRequest),
        attachHost: () => requests.attachHost(),
        combined: (options) =>
            requests.open<true>((answer): CombinedExportRequest => ({
                kind: "export-combined",
                ...options,
                answer,
            })),
    };
}

/** The dialog of the app, shown by the app's one dialog host. */
export const combinedDialogs = createCombinedDialogs(commandDialogs);
