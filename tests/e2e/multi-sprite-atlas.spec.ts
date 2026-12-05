import { readFileSync } from "node:fs";
import { join } from "node:path";
import { expect, test } from "@playwright/test";
import type { Locator, Page } from "@playwright/test";
import { compositeFrame } from "../../src/core/composite";
import type { PixelBuffer, SpriteDoc } from "../../src/core/model";
// The page imports these modules from the dev server; here they are needed for their types.
import type * as SerializeModule from "../../src/core/project/serialize";
import type * as DocumentsModule from "./se-053-documents";
import { FIXTURES } from "./se-053-documents";
import type { FileBytes, Fixture } from "./se-053-documents";
import { ANCHOR, compareCanvas, expectedCanvas, frameDraws } from "./se-053-expected";
import type { DrawCommand } from "./se-053-expected";
import { runningPreviews, startPreview } from "./se-053-preview-process";
import { draw, expectHealthy, openConsumer, readAtlas } from "./se-053-support";
import { arrangeFolders, folderFiles, openFixture, stubExportFolders } from "./se-052-support";
import { openEditor, rename } from "./se-007-support";
import { settleTimers } from "./se-006-support";

// Issue #22, Export Combined Atlas… (SPEC §9.8): two `.ngsprite` files and an open document
// with unsaved edits, of three sizes, chosen in the dialog; the IDs it shows are the final
// ones; the export writes one bundle into a folder, and that bundle meets the conformance
// checks of SPEC §9.7:
// 1. `game-sprites.atlas.json` validates against the PNG, and the PNG holds every frame's
//    composite in its rectangle;
// 2. `ngne-preview`, started on `game-sprites.preview.config.mjs`, reports Ready for every
//    frame and animation;
// 3. an NGNE game that imports `game-sprites.sprites.ts` draws every frame of every sprite
//    as its composite, about that sprite's pivot.

const NAME = "game-sprites";
const FOLDER = "combined";

/** The project files the open picker offers, and the files each next picker returns. */
interface ProjectPicker {
    files: Record<string, number[]>;
    next: string[][];
}

declare global {
    interface Window {
        __combinedPicker?: ProjectPicker;
    }
}

/** Replaces `showOpenFilePicker` before the app loads with one over files in memory. */
async function stubProjectPicker(page: Page): Promise<void> {
    await page.addInitScript(() => {
        const stub: ProjectPicker = { files: {}, next: [] };
        window.__combinedPicker = stub;
        const handle = (name: string) => ({
            kind: "file",
            name,
            async getFile() {
                return new File([Uint8Array.from(stub.files[name] ?? [])], name);
            },
            queryPermission: async () => "granted",
            requestPermission: async () => "granted",
        });
        Object.assign(window, {
            async showOpenFilePicker() {
                const names = stub.next.shift();
                if (!names) throw new DOMException("The user aborted a request.", "AbortError");
                return names.map(handle);
            },
        });
    });
}

/** Saves fixtures as `.ngsprite` files in the picker's memory, made by `serialize` in the page. */
function putProjects(page: Page, projects: Record<string, "a" | "e">): Promise<void> {
    return page.evaluate(async (list) => {
        const documents = "/tests/e2e/se-053-documents.ts";
        const writer = "/src/core/project/serialize.ts";
        const { FIXTURES } = (await import(/* @vite-ignore */ documents)) as typeof DocumentsModule;
        const { serialize } = (await import(/* @vite-ignore */ writer)) as typeof SerializeModule;
        for (const [file, id] of Object.entries(list)) {
            window.__combinedPicker!.files[file] = Array.from(
                serialize(FIXTURES[id].build(), new Map()),
            );
        }
    }, projects);
}

/** Opens File › Export Combined Atlas… and waits until the dialog holds the focus. */
async function openCombinedDialog(page: Page): Promise<Locator> {
    await page.getByRole("menuitem", { name: "File", exact: true }).click();
    await page.getByRole("menuitem", { name: "Export Combined Atlas…" }).click();
    const dialog = page.getByRole("dialog", { name: "Export combined atlas" });
    await expect(dialog).toBeVisible();
    await expect
        .poll(() => dialog.evaluate((element) => element.contains(document.activeElement)))
        .toBe(true);
    await settleTimers(page);
    return dialog;
}

/** The IDs a list of the result column shows. */
function shownIds(dialog: Locator, label: string): Locator {
    return dialog.getByRole("list", { name: new RegExp(`^${label} \\(\\d+\\)$`) }).locator("li");
}

/** The sprites of the export, in their order, as the test builds them in Node. */
function sprites(): { slug: string; doc: SpriteDoc }[] {
    const bird = FIXTURES.b.build();
    bird.name = "Bird Two";
    return [
        { slug: "walker", doc: FIXTURES.a.build() },
        { slug: "lean", doc: FIXTURES.e.build() },
        { slug: "bird-two", doc: bird },
    ];
}

test.afterAll(async () => {
    for (const preview of runningPreviews()) await preview.stop().catch(() => undefined);
});

test("two .ngsprite files and an open document export as one atlas that passes the checks of SPEC §9.7", async ({
    page,
}, testInfo) => {
    await stubProjectPicker(page);
    await stubExportFolders(page);
    await openEditor(page);
    await putProjects(page, { "walker.ngsprite": "a", "lean.ngsprite": "e" });

    // An open document with an unsaved edit: its new name is what the export uses.
    const bird = await openFixture(page, "b");
    await rename(page, bird, "Bird Two", "Rename");

    const dialog = await openCombinedDialog(page);
    await expect(dialog.getByText("No sprites yet")).toBeVisible();
    await page.evaluate(() =>
        window.__combinedPicker!.next.push(["walker.ngsprite", "lean.ngsprite"]),
    );
    await dialog.getByRole("button", { name: "Add files…" }).click();
    await expect(dialog.getByRole("combobox", { name: "Open document" })).toHaveText(/Bird Two/);
    await dialog.getByRole("button", { name: "Add open document" }).click();
    await dialog.getByLabel("Name", { exact: true }).fill(NAME);

    const rows = dialog.getByRole("list", { name: "Sprites" }).locator("li");
    await expect(rows).toHaveCount(3);
    await expect(rows.nth(0)).toContainText("walker.ngsprite");
    await expect(rows.nth(0)).toContainText("32 × 32 · 4 frames · walker");
    await expect(rows.nth(1)).toContainText("lean.ngsprite");
    await expect(rows.nth(2)).toContainText("Bird Two");
    await expect(rows.nth(2)).toContainText("Open document · unsaved edits");

    // The IDs shown are those of the atlas the export writes.
    const expected = sprites();
    const frameIds = expected.flatMap(({ slug, doc }) =>
        doc.frames.map((_, index) => `${slug}-${index}`),
    );
    const animationIds = [
        "walker_walk",
        "walker_blink",
        "walker_turn",
        "lean_sway",
        "bird-two_flap",
    ];
    await expect(shownIds(dialog, "Frame IDs")).toHaveText(frameIds);
    await expect(shownIds(dialog, "Animation IDs")).toHaveText(animationIds);
    await expect(dialog.locator("[data-export-files] li > span:first-child")).toHaveText([
        `${NAME}.png`,
        `${NAME}.atlas.json`,
        `${NAME}.sprites.ts`,
        `${NAME}.preview.config.mjs`,
    ]);

    await arrangeFolders(page, { nextFolder: [FOLDER] });
    await dialog.getByRole("button", { name: "Choose folder…" }).click();
    await expect(dialog.locator("[data-export-folder]")).toHaveText(FOLDER);
    await dialog.getByRole("button", { name: "Export", exact: true }).click();
    await expect(dialog).toBeHidden();
    await expect.poll(async () => (await folderFiles(page, FOLDER)).size).toBe(4);
    const files: FileBytes[] = [...(await folderFiles(page, FOLDER))].map(([name, bytes]) => ({
        name,
        bytes,
    }));
    // The open document keeps its unsaved edit.
    expect(
        await page.evaluate(
            (id) =>
                window.__ngneTest!.sessions.getState().documents.find((entry) => entry.id === id)
                    ?.session.doc.name,
            bird,
        ),
    ).toBe("Bird Two");

    // Condition 3 first: the consumer page writes the bundle into the test's output folder.
    const game: Fixture = {
        ...FIXTURES.a,
        name: NAME,
        camel: "gameSprites",
        pascal: "GameSprites",
    };
    await openConsumer(page, testInfo, game, files);
    const directory = testInfo.outputPath("bundle");

    // Condition 1, on the files as they lie in the folder.
    const { meta, image } = await readAtlas(directory, NAME);
    expect(Object.keys(meta.frames)).toEqual(frameIds);
    expect(Object.keys(meta.animations)).toEqual(animationIds);
    const composites = new Map<string, { composite: PixelBuffer; doc: SpriteDoc }>();
    for (const { slug, doc } of expected) {
        for (const [index, frame] of doc.frames.entries()) {
            const id = `${slug}-${index}`;
            const { x, y, w, h, sourceW, sourceH } = meta.frames[id]!;
            expect([sourceW, sourceH], id).toEqual([doc.width, doc.height]);
            expect(x >= 0 && y >= 0 && x + w <= image.width && y + h <= image.height, id).toBe(
                true,
            );
            composites.set(id, { composite: compositeFrame(doc, frame.id), doc });
        }
    }
    const carried = await page.evaluate(() => window.__se053!.atlas);
    expect(`${JSON.stringify(carried, null, 4)}\n`).toBe(
        readFileSync(join(directory, `${NAME}.atlas.json`), "utf8"),
    );

    // Every frame of every sprite, drawn at its anchor, turned and mirrored, about its pivot.
    for (const [id, { composite, doc }] of composites) {
        const draws = frameDraws(id);
        const commands: DrawCommand[] = [
            ...draws.anchored,
            draws.turned[0]!,
            draws.mirrored[0]!,
            { frame: id, x: ANCHOR[0], y: ANCHOR[1], scale: 2 },
        ];
        for (const command of commands) {
            const canvas = await draw(page, [command]);
            const wanted = expectedCanvas(composite, doc.pivot, command);
            expect(compareCanvas(canvas, wanted), JSON.stringify(command)).toEqual([]);
        }
    }
    await expectHealthy(page);

    // Condition 2.
    const preview = await startPreview(join(directory, `${NAME}.preview.config.mjs`));
    try {
        await page.goto(preview.url);
        await page.bringToFront();
        const ready = async (label: string) => {
            await expect(page.locator("#status"), label).toHaveText(/^Ready/);
            await expect(page.locator("#error"), label).toHaveText("");
        };
        await ready("on load");
        for (const id of frameIds) {
            await page.locator("#frames").selectOption(id);
            await expect
                .poll(
                    async () =>
                        ((await page.locator("#details").textContent()) ?? "").split("\n")[0],
                )
                .toBe(`Frame ${id}`);
            await ready(id);
        }
        for (const id of animationIds) {
            await page.locator("#animations").selectOption(id);
            await expect(page.locator("#entry")).toContainText(`${id}: entry 1/`);
            await ready(id);
        }
    } finally {
        await preview.stop();
    }
});
