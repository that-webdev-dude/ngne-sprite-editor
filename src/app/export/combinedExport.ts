import { createStore } from "zustand/vanilla";
import type { StoreApi } from "zustand/vanilla";
import type { CombinedBundle } from "../../core/combinedExport";
import { zipFiles } from "../../core/imageExports";
import type { SpriteDoc } from "../../core/model";
import { deserialize } from "../../core/project";
import { fileWorkflows as appFileWorkflows } from "../file/workflows";
import type { FileWorkflows } from "../file/workflows";
import { notices as appNotices } from "@ngne/editor-ui/messages";
import type { Notices } from "@ngne/editor-ui/messages";
import { ZIP_FILE, browserExportFiles } from "../platform/exportFiles";
import type { ExportFolderHandle, ExportPlatform } from "../platform/exportFiles";
import { chooseProjectFiles } from "../platform/projectFiles";
import type { ChosenFile } from "../platform/projectFiles";
import { applyFloating as applyAppFloating } from "../selection/floating";
import { sessionsStore } from "../state/sessions";
import type { SessionsState } from "../state/sessions";
import { combinedDialogs as appCombinedDialogs } from "./combinedDialog";
import type { CombinedDialogState, CombinedDialogs, CombinedSource } from "./combinedDialog";
import { combinedPreview } from "./combinedPreview";
import { combinedSettings as appCombinedSettings } from "./combinedSettings";
import type { CombinedSettingsStore } from "./combinedSettings";
import { exportDialogs as appExportDialogs } from "./dialogs";
import type { ExportDialogs } from "./dialogs";
import { FOLDER_LOAD_TIMEOUT_MS, indexedDbExportFolders } from "./exportFolders";
import type { ExportFolderStorage } from "./exportFolders";
import { exportFailure } from "./exportPreview";

// Export Combined Atlas… (SPEC §9.8): one bundle from several sprites. The dialog collects
// the sprites (project files, read as saved; open documents, as they are open) and the
// bundle's name and options, which are the app's (`combinedSettings`), never a document's.
// The list is not kept: each export chooses again. A file operation (`FileWorkflows.run`):
// one at a time, not during a stroke, a floating selection applied first.
//
// The bundle goes into a folder (File System Access; the folder is kept in the export
// folders' database under `COMBINED_FOLDER_KEY`) or downloads as `<name>.zip`. Before it
// replaces files a folder holds, it asks Replace or Cancel, unless this session has written
// that bundle into that folder before. No file is written when the bundle cannot be made.

/** The record of the combined export's folder in the export folders' database. */
export const COMBINED_FOLDER_KEY = "combined-atlas";

export interface CombinedExportOptions {
    sessions?: StoreApi<SessionsState>;
    platform?: ExportPlatform;
    storage?: ExportFolderStorage;
    dialogs?: CombinedDialogs;
    /** Where the overwrite question is asked; the default is the app's. */
    exportDialogs?: Pick<ExportDialogs, "confirmOverwrite">;
    notices?: Pick<Notices, "info" | "error">;
    files?: Pick<FileWorkflows, "run" | "busy">;
    settings?: CombinedSettingsStore;
    /** Asks for project files; the default is the page's open picker. */
    chooseFiles?(): Promise<ChosenFile[]>;
    /** Applies the floating selection; throws when it cannot. The default is the app's. */
    applyFloating?(): void;
}

export interface CombinedExport {
    /** Whether the export can start: no file operation runs. */
    canExport(): boolean;
    /** Export Combined Atlas…: the dialog, then the bundle. */
    exportCombined(): Promise<boolean>;
}

/** "1 file", "4 files". */
function filesCount(count: number): string {
    return count === 1 ? "1 file" : `${count} files`;
}

/** The folder kept in storage, or null; null too when storage does not answer in time. */
async function storedFolder(
    storage: ExportFolderStorage,
    platform: ExportPlatform,
): Promise<ExportFolderHandle | null> {
    let timer: ReturnType<typeof setTimeout> | undefined;
    const late = new Promise<null>((resolve) => {
        timer = setTimeout(() => resolve(null), FOLDER_LOAD_TIMEOUT_MS);
    });
    try {
        const stored = await Promise.race([storage.load(COMBINED_FOLDER_KEY), late]);
        return stored ? platform.folderFrom(stored.folder) : null;
    } catch {
        return null;
    } finally {
        clearTimeout(timer);
    }
}

export function createCombinedExport(options: CombinedExportOptions = {}): CombinedExport {
    const sessions = options.sessions ?? sessionsStore;
    const platform = options.platform ?? browserExportFiles();
    const storage = options.storage ?? indexedDbExportFolders();
    const dialogs = options.dialogs ?? appCombinedDialogs;
    const overwrite = options.exportDialogs ?? appExportDialogs;
    const notices = options.notices ?? appNotices;
    const files = options.files ?? appFileWorkflows;
    const settings = options.settings ?? appCombinedSettings;
    const chooseFiles = options.chooseFiles ?? chooseProjectFiles;
    const applyFloating = options.applyFloating ?? (() => applyAppFloating());

    /** The folder of this session, once known; `undefined` until storage was read. */
    let folder: ExportFolderHandle | null | undefined;
    /** The bundle names this session has written, by folder. */
    const written: { folder: ExportFolderHandle; names: Set<string> }[] = [];
    let nextKey = 1;

    const failed = (name: string, why: string): false => {
        notices.error(`Could not export “${name}”. ${why}`);
        return false;
    };

    const knownFolder = async (): Promise<ExportFolderHandle | null> => {
        if (folder === undefined) folder = await storedFolder(storage, platform);
        return folder;
    };
    const keep = (chosen: ExportFolderHandle) => {
        folder = chosen;
        void storage
            .save(COMBINED_FOLDER_KEY, { folder: chosen.stored, confirmed: false })
            .catch(() => {});
    };
    const wroteBefore = async (target: ExportFolderHandle, name: string) => {
        for (const entry of written) {
            if (entry.names.has(name) && (await entry.folder.isSame(target))) return true;
        }
        return false;
    };
    const markWritten = async (target: ExportFolderHandle, name: string) => {
        for (const entry of written) {
            if (await entry.folder.isSame(target)) {
                entry.names.add(name);
                return;
            }
        }
        written.push({ folder: target, names: new Set([name]) });
    };

    /**
     * The documents of the list as they are now, or why the export cannot use them: an open
     * document closed meanwhile, or one with a stroke in progress.
     */
    const docsOf = (sources: readonly CombinedSource[]): SpriteDoc[] | string => {
        const docs: SpriteDoc[] = [];
        for (const source of sources) {
            if (source.kind === "file") {
                docs.push(source.doc);
                continue;
            }
            const open = sessions.getState().documents.find((d) => d.id === source.documentId);
            if (!open) return "A document of the list was closed meanwhile.";
            if (open.history.transaction) return "A stroke is in progress.";
            docs.push(open.session.doc);
        }
        return docs;
    };

    /** Reads the chosen files into the list; the ones that cannot be read are named. */
    const addFiles = async (state: StoreApi<CombinedDialogState>) => {
        if (state.getState().reading) return;
        state.setState({ reading: true, unreadable: [] });
        try {
            const chosen = await chooseFiles();
            const added: CombinedSource[] = [];
            const unreadable: string[] = [];
            for (const file of chosen) {
                try {
                    const { doc } = await deserialize(await file.read());
                    added.push({
                        kind: "file",
                        key: `file-${nextKey++}`,
                        fileName: file.name,
                        doc,
                    });
                } catch (error) {
                    unreadable.push(`${file.name}: ${exportFailure(error)}`);
                }
            }
            state.setState({ sources: [...state.getState().sources, ...added], unreadable });
        } catch (error) {
            state.setState({ unreadable: [exportFailure(error)] });
        } finally {
            state.setState({ reading: false });
        }
    };

    /** Writes the bundle into the folder, or downloads it; reports the result in one toast. */
    const deliver = async (state: StoreApi<CombinedDialogState>): Promise<boolean> => {
        const values = settings.values.getState();
        const bundleOf = (): CombinedBundle | string => {
            const docs = docsOf(state.getState().sources);
            if (typeof docs === "string") return docs;
            const preview = combinedPreview(docs, values);
            return preview.bundle ?? preview.error ?? "The sprites cannot be exported.";
        };

        if (!platform.canChooseFolder()) {
            const made = bundleOf();
            if (typeof made === "string") return failed(values.name, made);
            const zipName = `${made.plan.name}.zip`;
            platform.download(zipName, zipFiles(made.files), ZIP_FILE);
            notices.info(`Exported ${filesCount(made.files.length)} to “${zipName}”`);
            return true;
        }

        let target: ExportFolderHandle | null;
        try {
            target = await knownFolder();
            if (!target) {
                target = await platform.chooseFolder();
                if (!target) return false;
                keep(target);
            }
            if (!(await target.exists())) {
                return failed(
                    values.name,
                    `The folder “${target.name}” no longer exists. Choose another.`,
                );
            }
            const allowed =
                (await target.canWrite()) ||
                (platform.hasUserActivation() && (await target.requestWrite()));
            if (!allowed) {
                return failed(
                    values.name,
                    `No permission to write to the folder “${target.name}”.`,
                );
            }
        } catch (error) {
            return failed(values.name, exportFailure(error));
        }

        // The sprites as they are now: a prompt may have been open for a while.
        const made = bundleOf();
        if (typeof made === "string") return failed(values.name, made);
        const { name } = made.plan;
        try {
            const existing = await target.existing(made.files.map((file) => file.name));
            if (existing.length > 0 && !(await wroteBefore(target, name))) {
                const replace = await overwrite.confirmOverwrite({
                    document: name,
                    folder: target.name,
                    files: existing,
                });
                if (!replace) return false;
            }
        } catch (error) {
            return failed(name, exportFailure(error));
        }

        const done: string[] = [];
        for (const file of made.files) {
            try {
                await target.write(file.name, file.bytes);
            } catch (error) {
                const before = done.length > 0 ? ` Written: ${done.join(", ")}.` : "";
                const reason = exportFailure(error).replace(/\.$/, "");
                notices.error(
                    `Could not write “${file.name}” to “${target.name}”: ${reason}.${before}`,
                );
                return false;
            }
            done.push(file.name);
        }
        await markWritten(target, name);
        notices.info(`Exported ${filesCount(done.length)} to “${target.name}”`);
        return true;
    };

    const exportCombined = () =>
        files.run(async () => {
            try {
                applyFloating();
            } catch {
                // `applyFloating` has reported why.
                return false;
            }
            const known = platform.canChooseFolder() ? await knownFolder() : null;
            const state = createStore<CombinedDialogState>(() => ({
                sources: [],
                unreadable: [],
                reading: false,
                destination: {
                    mode: platform.canChooseFolder() ? "folder" : "download",
                    folder: known?.name ?? null,
                    choosing: false,
                },
            }));
            const setDestination = (patch: Partial<CombinedDialogState["destination"]>) =>
                state.setState({ destination: { ...state.getState().destination, ...patch } });

            const answer = await dialogs.combined({
                state,
                settings: settings.values,
                setSettings: (patch) => settings.set(patch),
                addFiles: () => void addFiles(state),
                addOpenDocument(documentId) {
                    const { sources } = state.getState();
                    const present = sources.some(
                        (source) => source.kind === "open" && source.documentId === documentId,
                    );
                    const open = sessions.getState().documents.some((d) => d.id === documentId);
                    if (present || !open) return;
                    const key = `open-${nextKey++}`;
                    state.setState({ sources: [...sources, { kind: "open", key, documentId }] });
                },
                remove(key) {
                    const sources = state.getState().sources.filter((source) => source.key !== key);
                    state.setState({ sources });
                },
                chooseFolder() {
                    if (state.getState().destination.choosing) return;
                    setDestination({ choosing: true });
                    void (async () => {
                        try {
                            const chosen = await platform.chooseFolder();
                            if (chosen) {
                                keep(chosen);
                                setDestination({ folder: chosen.name });
                            }
                        } catch (error) {
                            failed(settings.values.getState().name, exportFailure(error));
                        } finally {
                            setDestination({ choosing: false });
                        }
                    })();
                },
            });
            if (!answer) return false;
            try {
                return await deliver(state);
            } catch (error) {
                return failed(settings.values.getState().name, exportFailure(error));
            }
        });

    return { canExport: () => !files.busy, exportCombined };
}

/** The combined export of the app. */
export const combinedExport = createCombinedExport();
