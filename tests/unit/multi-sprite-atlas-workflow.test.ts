import { unzipSync } from "fflate";
import { afterEach, describe, expect, it, vi } from "vitest";
import { buildMenu, menuCommands } from "@ngne/editor-ui/commands";
import { createCombinedDialogs } from "../../src/app/export/combinedDialog";
import type { CombinedDialogs, CombinedExportRequest } from "../../src/app/export/combinedDialog";
import { COMBINED_FOLDER_KEY, createCombinedExport } from "../../src/app/export/combinedExport";
import type { CombinedExport } from "../../src/app/export/combinedExport";
import { combinedPreview } from "../../src/app/export/combinedPreview";
import {
    COMBINED_SETTINGS_KEY,
    createCombinedSettingsStore,
    parseCombinedSettings,
} from "../../src/app/export/combinedSettings";
import type { CombinedSettingsStore } from "../../src/app/export/combinedSettings";
import type { ChosenFile } from "../../src/app/platform/projectFiles";
import { isDirty, sessionsStore } from "../../src/app/state/sessions";
import { appCommands } from "../../src/app/testing/pageModules";
import { combinedBundle, defaultCombinedSettings } from "../../src/core/combinedExport";
import { compositeFrame } from "../../src/core/composite";
import { createDocument } from "../../src/core/model";
import type { PixelBuffer, SpriteDoc } from "../../src/core/model";
import { serialize } from "../../src/core/project";
import { coin, hero, slime } from "./multi-sprite-atlas-support";
import { chosen, errors, openNew, paint } from "./se-041-support";
import { exportHarness, fakeFolder, infos } from "./se-052-support";
import type { ExportHarness, FakeFolder } from "./se-052-support";
import { sprite } from "./se-051-support";

// Export Combined Atlas… (SPEC §9.8) over the SE-052 harness: the command, the dialog's list
// of sprites (project files read as saved, open documents as they are open), the bundle it
// writes, the overwrite question, the limits, and where its settings are kept.

/** A project file of `doc`, as the open picker hands it over. */
function projectFile(name: string, doc: SpriteDoc): ChosenFile {
    return chosen(name, serialize(doc, new Map()), null);
}

/** A storage of key and value in memory, as `localStorage` is. */
function memoryStorage(): Storage & { items: Map<string, string> } {
    const items = new Map<string, string>();
    return {
        items,
        getItem: (key: string) => items.get(key) ?? null,
        setItem: (key: string, value: string) => void items.set(key, value),
        removeItem: (key: string) => void items.delete(key),
    } as Storage & { items: Map<string, string> };
}

interface CombinedHarness {
    test: ExportHarness;
    dialogs: CombinedDialogs;
    settings: CombinedSettingsStore;
    combined: CombinedExport;
    /** What the open picker returns, first call to last. */
    toPick: ChosenFile[][];
}

function combinedHarness(): CombinedHarness {
    const test = exportHarness();
    const dialogs = createCombinedDialogs();
    dialogs.attachHost();
    const settings = createCombinedSettingsStore(null);
    const toPick: ChosenFile[][] = [];
    const combined = createCombinedExport({
        sessions: test.sessions,
        platform: test.exportPlatform,
        storage: test.storage,
        dialogs,
        exportDialogs: test.exportDialogs,
        notices: {
            info: (message) => void test.notices.push({ kind: "info", message }),
            error: (message) => void test.notices.push({ kind: "error", message }),
        },
        files: test.workflows,
        settings,
        chooseFiles: async () => toPick.shift() ?? [],
        applyFloating: () => void test.events.push("apply floating"),
    });
    return { test, dialogs, settings, combined, toPick };
}

function waitForCombined(h: CombinedHarness): Promise<CombinedExportRequest> {
    return vi.waitFor(() => {
        const open = h.dialogs.store.getState().request;
        if (!open) throw new Error("no combined dialog yet");
        return open;
    });
}

/** The documents of the dialog's list now, as the dialog shows them. */
function listedDocs(h: CombinedHarness, request: CombinedExportRequest): SpriteDoc[] {
    return request.state.getState().sources.map((source) => {
        if (source.kind === "file") return source.doc;
        const open = h.test.sessions.getState().documents.find((d) => d.id === source.documentId);
        if (!open) throw new Error("closed");
        return open.session.doc;
    });
}

async function addFiles(request: CombinedExportRequest) {
    request.addFiles();
    await vi.waitFor(() => {
        if (request.state.getState().reading) throw new Error("still reading");
    });
}

/** A folder for the export, chosen when the export asks for one. */
function folderToChoose(h: CombinedHarness, files: Record<string, Uint8Array> = {}): FakeFolder {
    const folder = fakeFolder("sprites", files);
    h.test.exportPlatform.toChoose.push(folder);
    return folder;
}

afterEach(() => {
    for (const document of sessionsStore.getState().documents) {
        sessionsStore.getState().close(document.id);
    }
});

describe("the Export Combined Atlas… command", () => {
    it("is a File menu item after Export GIF…, without a key, enabled with no document", () => {
        const command = appCommands.get("file.exportCombinedAtlas");
        if (!command) throw new Error("no command");
        expect(command.title()).toBe("Export Combined Atlas…");
        expect(command).toMatchObject({
            planned: false,
            source: "./export/combined.commands.ts",
            menuPath: ["File"],
        });
        expect(command.shortcuts).toEqual([]);
        const file = menuCommands(buildMenu(appCommands.list(), ["File"])).map((entry) => entry.id);
        expect(file.indexOf("file.exportCombinedAtlas")).toBe(file.indexOf("file.exportGif") + 1);
        expect(sessionsStore.getState().documents).toEqual([]);
        expect(command.enabled()).toBe(true);
    });
});

describe("Export Combined Atlas…", () => {
    it("exports project files of different sizes and an open document with its unsaved edits", async () => {
        const h = combinedHarness();
        const open = openNew(h.test, "Bat", 12, 6);
        paint(open, 5);
        const edited = h.test.sessions.getState().documents[0];
        expect(isDirty(edited)).toBe(true);
        h.toPick.push([
            projectFile("hero.ngsprite", hero()),
            projectFile("slime.ngsprite", slime()),
        ]);
        const folder = folderToChoose(h);

        const running = h.combined.exportCombined();
        const request = await waitForCombined(h);
        await addFiles(request);
        request.addOpenDocument(edited.id);
        const docs = listedDocs(h, request);
        expect(docs.map((doc) => [doc.name, doc.width, doc.height])).toEqual([
            ["Hero", 32, 32],
            ["Slime", 15, 9],
            ["Bat", 12, 6],
        ]);
        // What the dialog shows is made before anything is written.
        const preview = combinedPreview(docs, request.settings.getState());
        expect(preview.frameIds).toEqual([
            "hero-0",
            "hero-1",
            "hero-2",
            "slime-0",
            "slime-1",
            "bat-0",
        ]);
        expect(preview.animationIds).toEqual(["hero_walk", "hero_jump", "slime_walk"]);
        expect(folder.writes).toEqual([]);
        request.answer(true);
        expect(await running).toBe(true);

        expect(folder.writes).toEqual([
            "atlas.png",
            "atlas.atlas.json",
            "atlas.sprites.ts",
            "atlas.preview.config.mjs",
        ]);
        const expected = combinedBundle(docs, defaultCombinedSettings());
        for (const file of expected.files) {
            expect(folder.files.get(file.name), file.name).toEqual(file.bytes);
        }
        // The open document's frame is its edited pixels, and it is still as it was.
        const meta = expected.meta.frames["bat-0"];
        expect(meta).toMatchObject({ sourceW: 12, sourceH: 6 });
        expect(compositeFrame(edited.session.doc, edited.session.doc.frames[0].id).data).toEqual(
            compositeFrame(docs[2], docs[2].frames[0].id).data,
        );
        expect(isDirty(h.test.sessions.getState().documents[0])).toBe(true);
        expect(infos(h.test)).toEqual(["Exported 4 files to “sprites”"]);
        // The folder is kept for the next combined export, under its own key.
        expect(h.test.storage.records.get(COMBINED_FOLDER_KEY)?.folder).toBe(folder);
    });

    it("lists the files it cannot read and adds the others", async () => {
        const h = combinedHarness();
        h.toPick.push([
            projectFile("coin.ngsprite", coin()),
            chosen("broken.ngsprite", new Uint8Array([1, 2, 3]), null),
        ]);
        const running = h.combined.exportCombined();
        const request = await waitForCombined(h);
        await addFiles(request);

        expect(
            request.state.getState().sources.map((s) => s.kind === "file" && s.fileName),
        ).toEqual(["coin.ngsprite"]);
        expect(request.state.getState().unreadable).toHaveLength(1);
        expect(request.state.getState().unreadable[0]).toMatch(/^broken\.ngsprite: /);
        request.answer(null);
        expect(await running).toBe(false);
    });

    it("refuses an export over the entry limit with its error, and writes nothing", async () => {
        const h = combinedHarness();
        const repeated = (name: string) =>
            sprite({
                name,
                frames: new Array<PixelBuffer | null>(200).fill(null),
                size: [1, 1],
                tags: [{ name: "spin", from: 0, to: 199, repeat: 255 }],
            });
        h.toPick.push([
            projectFile("a.ngsprite", repeated("a")),
            projectFile("b.ngsprite", repeated("b")),
        ]);
        const folder = folderToChoose(h);
        const running = h.combined.exportCombined();
        const request = await waitForCombined(h);
        await addFiles(request);
        const preview = combinedPreview(listedDocs(h, request), request.settings.getState());
        expect(preview.error).toMatch(/at most 65536/);
        request.answer(true);
        expect(await running).toBe(false);

        expect(folder.writes).toEqual([]);
        expect(errors(h.test)).toHaveLength(1);
        expect(errors(h.test)[0]).toMatch(/^Could not export “atlas”\. .*at most 65536/);
    });

    it("asks before replacing files the folder holds, once per bundle and folder", async () => {
        const h = combinedHarness();
        const folder = folderToChoose(h, { "atlas.png": new Uint8Array([9]) });
        const exportOnce = async (answer: true | null) => {
            h.toPick.push([projectFile("coin.ngsprite", coin())]);
            const running = h.combined.exportCombined();
            const request = await waitForCombined(h);
            await addFiles(request);
            request.answer(true);
            const question = await vi.waitFor(() => {
                const open = h.test.exportDialogs.store.getState().request;
                if (open?.kind !== "export-overwrite") throw new Error("not asked yet");
                return open;
            });
            expect(question).toMatchObject({ folder: "sprites", files: ["atlas.png"] });
            question.answer(answer);
            return running;
        };

        expect(await exportOnce(null)).toBe(false);
        expect(folder.writes).toEqual([]);
        expect(await exportOnce(true)).toBe(true);
        expect(folder.writes).toContain("atlas.png");

        // Written by this session: the next export of that bundle there does not ask.
        h.toPick.push([projectFile("coin.ngsprite", coin())]);
        const running = h.combined.exportCombined();
        const request = await waitForCombined(h);
        await addFiles(request);
        request.answer(true);
        expect(await running).toBe(true);
        expect(h.test.shown.filter((shown) => shown.kind === "export-overwrite")).toHaveLength(2);
    });

    it("downloads <name>.zip without File System Access", async () => {
        const h = combinedHarness();
        h.test.exportPlatform.access = false;
        h.settings.set({ name: "Game Sprites" });
        h.toPick.push([projectFile("hero.ngsprite", hero()), projectFile("coin.ngsprite", coin())]);
        const running = h.combined.exportCombined();
        const request = await waitForCombined(h);
        expect(request.state.getState().destination.mode).toBe("download");
        await addFiles(request);
        request.answer(true);
        expect(await running).toBe(true);

        const [download] = h.test.exportPlatform.downloads;
        expect(download.name).toBe("game-sprites.zip");
        expect(Object.keys(unzipSync(download.bytes))).toEqual([
            "game-sprites.png",
            "game-sprites.atlas.json",
            "game-sprites.sprites.ts",
            "game-sprites.preview.config.mjs",
        ]);
    });

    it("stops when an open document of the list was closed", async () => {
        const h = combinedHarness();
        const open = openNew(h.test, "Bat", 4, 4);
        const folder = folderToChoose(h);
        const running = h.combined.exportCombined();
        const request = await waitForCombined(h);
        request.addOpenDocument(open.id);
        request.addOpenDocument(open.id);
        expect(request.state.getState().sources).toHaveLength(1);
        h.test.sessions.getState().close(open.id);
        request.answer(true);
        expect(await running).toBe(false);
        expect(folder.writes).toEqual([]);
        expect(errors(h.test)).toEqual([
            "Could not export “atlas”. A document of the list was closed meanwhile.",
        ]);
    });

    it("leaves a project saved afterwards byte-identical: no export setting is written", async () => {
        const h = combinedHarness();
        const session = createDocument({ name: "Bat", width: 8, height: 8 });
        const before = serialize(session.doc, new Map());
        const open = h.test.sessions.getState().open(session);
        h.settings.set({ padding: 4, trim: true, files: { asepriteJson: "hash" } });
        folderToChoose(h);
        const running = h.combined.exportCombined();
        const request = await waitForCombined(h);
        request.addOpenDocument(open.id);
        request.answer(true);
        expect(await running).toBe(true);

        const after = h.test.sessions.getState().documents[0].session.doc;
        expect(serialize(after, new Map())).toEqual(before);
        expect(after.exportSettings.layout).toBe("grid");
        expect(isDirty(h.test.sessions.getState().documents[0])).toBe(false);
    });
});

describe("combined export settings", () => {
    it("are kept under their own key, not in a document, and read back", () => {
        const storage = memoryStorage();
        const store = createCombinedSettingsStore(storage);
        expect(store.values.getState()).toEqual(defaultCombinedSettings());
        expect(store.set({ name: "Enemies", extrude: 2, files: { previewConfig: false } })).toBe(
            true,
        );

        expect([...storage.items.keys()]).toEqual([COMBINED_SETTINGS_KEY]);
        const reread = createCombinedSettingsStore(storage).values.getState();
        expect(reread).toMatchObject({ name: "Enemies", extrude: 2 });
        expect(reread.files.previewConfig).toBe(false);
    });

    it("refuse a value out of range, changing nothing", () => {
        const store = createCombinedSettingsStore(null);
        expect(store.set({ padding: 9 })).toBe(false);
        expect(store.set({ extrude: -1 })).toBe(false);
        expect(store.values.getState()).toEqual(defaultCombinedSettings());
    });

    it("fall back field by field to the defaults", () => {
        expect(parseCombinedSettings({ version: 1, values: { padding: 3, trim: "yes" } })).toEqual({
            ...defaultCombinedSettings(),
            padding: 3,
        });
        expect(parseCombinedSettings({ version: 2, values: { padding: 3 } })).toEqual(
            defaultCombinedSettings(),
        );
        expect(parseCombinedSettings(null)).toEqual(defaultCombinedSettings());
    });
});
