import { expect, test } from "@playwright/test";
import type { Page } from "@playwright/test";
// The page imports these modules from the dev server; here they are needed for their types.
import type * as EditorModule from "../../src/app/state/editor";
import type * as ToolRegistryModule from "../../src/app/tools/toolRegistry";
import {
    boxOf,
    contains,
    openShell,
    overlap,
    region,
    regionBoxes,
    REGIONS,
    tabTo,
} from "./se-006-support";
import type { Box, Region } from "./se-006-support";

// SE-006: app shell — regions, overflow rules and resizing (DESIGN §2).

const MOCKUP_URL = new URL("../../docs/design/mockup.html", import.meta.url).href;
const MOCKUP_SELECTORS: Record<Region, string> = {
    "menu-bar": ".menubar",
    "tool-rail": ".rail",
    "context-bar": ".context",
    viewport: ".viewport",
    dock: ".dock",
    timeline: ".timeline",
    "status-bar": ".status",
};

const toolButtons = (page: Page) => region(page, "tool-rail").locator("button[data-tool]");
const railButtons = (page: Page) => region(page, "tool-rail").getByRole("button");
const dockHeaders = (page: Page) => region(page, "dock").locator(".dock-section__toggle");
const timelineSplitter = (page: Page) => page.getByRole("separator", { name: "Resize timeline" });

/** No two regions share a pixel and every region lies inside the window. */
function expectSoundLayout(boxes: Record<Region, Box>, window: { width: number; height: number }) {
    for (const id of REGIONS) {
        expect(boxes[id].width, `${id} width`).toBeGreaterThan(0);
        expect(boxes[id].height, `${id} height`).toBeGreaterThan(0);
        expect(contains({ x: 0, y: 0, ...window }, boxes[id]), `${id} inside the window`).toBe(
            true,
        );
    }
    for (const [index, first] of REGIONS.entries()) {
        for (const second of REGIONS.slice(index + 1)) {
            expect(overlap(boxes[first], boxes[second]), `${first} overlaps ${second}`).toBe(0);
        }
    }
    // Together the regions cover the window: nothing is left over for a stray gap.
    const area = REGIONS.reduce((sum, id) => sum + boxes[id].width * boxes[id].height, 0);
    expect(area).toBeCloseTo(window.width * window.height, 0);
}

/**
 * The rail holds the 13 tool buttons (28 px) and, at its bottom, the colour chips (28 px) and
 * their reset button (24 px, DESIGN §4; SE-016) and nothing else; every one of them is
 * entirely inside the rail and no two overlap.
 */
async function expectToolsVisible(page: Page) {
    const rail = await boxOf(region(page, "tool-rail"));
    const tools = await toolButtons(page).all();
    expect(tools).toHaveLength(13);
    for (const button of tools) {
        const box = await boxOf(button);
        expect(box.width).toBe(28);
        expect(box.height).toBe(28);
    }
    const buttons = await railButtons(page).all();
    expect(buttons).toHaveLength(tools.length + 2);
    const chips = await boxOf(
        region(page, "tool-rail").getByRole("button", { name: "Swap colours" }),
    );
    expect([chips.width, chips.height]).toEqual([28, 28]);
    const reset = await boxOf(
        region(page, "tool-rail").getByRole("button", { name: "Reset colours" }),
    );
    expect([reset.width, reset.height]).toEqual([24, 24]);
    const boxes: Box[] = [];
    for (const button of buttons) {
        await expect(button).toBeVisible();
        const box = await boxOf(button);
        expect(contains(rail, box), `${await button.getAttribute("aria-label")} in rail`).toBe(
            true,
        );
        boxes.push(box);
    }
    for (const [index, first] of boxes.entries()) {
        for (const second of boxes.slice(index + 1)) expect(overlap(first, second)).toBe(0);
    }
}

test("the shell at 1440×900 matches the region sizes of the mockup within 1 px", async ({
    page,
}) => {
    await page.setViewportSize({ width: 1440, height: 900 });

    await page.goto(MOCKUP_URL);
    const mockup = {} as Record<Region, Box>;
    for (const id of REGIONS) mockup[id] = await boxOf(page.locator(MOCKUP_SELECTORS[id]));

    await openShell(page);
    const shell = await regionBoxes(page);

    // The canon layout (DESIGN §2 of @ngne/editor-ui) runs the tool rail the full height and
    // puts the timeline beside it; the mockup shows them as before, so those two are checked
    // against the canon's sizes below only.
    for (const id of REGIONS.filter((region) => region !== "tool-rail" && region !== "timeline")) {
        for (const side of ["x", "y", "width", "height"] as const) {
            expect(
                Math.abs(shell[id][side] - mockup[id][side]),
                `${id} ${side}: shell ${shell[id][side]}, mockup ${mockup[id][side]}`,
            ).toBeLessThanOrEqual(1);
        }
    }
    // The sizes of DESIGN §2, so the comparison cannot pass on two wrong layouts.
    expect(shell["menu-bar"]).toEqual({ x: 0, y: 0, width: 1440, height: 36 });
    expect(shell["tool-rail"]).toEqual({ x: 0, y: 36, width: 44, height: 840 });
    expect(shell["context-bar"]).toEqual({ x: 44, y: 36, width: 1132, height: 36 });
    expect(shell.viewport).toEqual({ x: 44, y: 72, width: 1132, height: 604 });
    expect(shell.dock).toEqual({ x: 1176, y: 36, width: 264, height: 640 });
    expect(shell.timeline).toEqual({ x: 44, y: 676, width: 1396, height: 200 });
    expect(shell["status-bar"]).toEqual({ x: 0, y: 876, width: 1440, height: 24 });
    expectSoundLayout(shell, { width: 1440, height: 900 });
});

test("at 1280×720 every tool button is visible, every dock header is reachable and no region overlaps", async ({
    page,
}) => {
    await openShell(page, { width: 1280, height: 720 });

    const boxes = await regionBoxes(page);
    expectSoundLayout(boxes, { width: 1280, height: 720 });
    // Default timeline height: min(200 px, 28% of 720).
    expect(boxes.timeline.height).toBe(200);
    expect(boxes.dock.width).toBe(264);

    await expectToolsVisible(page);

    // The dock is one scrolling column: its content is taller than the region here.
    const scroller = region(page, "dock").locator(".shell-dock__scroll");
    const scroll = await scroller.evaluate((element) => ({
        content: element.scrollHeight,
        visible: element.clientHeight,
        overflowY: getComputedStyle(element).overflowY,
    }));
    expect(scroll.overflowY).toBe("auto");
    expect(scroll.content).toBeGreaterThan(scroll.visible);

    // Expanding every section pushes headers further down; each stays reachable by scrolling.
    const headers = await dockHeaders(page).all();
    expect(headers).toHaveLength(3);
    for (const header of headers) {
        if ((await header.getAttribute("aria-expanded")) === "false") await header.click();
    }
    for (const header of headers) {
        await header.scrollIntoViewIfNeeded();
        const dock = await boxOf(region(page, "dock"));
        const box = await boxOf(header);
        expect(contains(dock, box), `${await header.textContent()} header inside the dock`).toBe(
            true,
        );
        // Not covered by anything: the header itself is what a click at its centre hits.
        const hit = await header.evaluate((element) => {
            const rect = element.getBoundingClientRect();
            const top = document.elementFromPoint(
                rect.x + rect.width / 2,
                rect.y + rect.height / 2,
            );
            return top !== null && element.contains(top);
        });
        expect(hit).toBe(true);
    }
    expectSoundLayout(await regionBoxes(page), { width: 1280, height: 720 });
});

test("the rail keeps one column at 1280×720 at any timeline height and never clips a tool", async ({
    page,
}) => {
    await openShell(page, { width: 1280, height: 720 });
    const rail = region(page, "tool-rail");
    // The rail runs the full height beside the timeline (the canon layout): 660 px at
    // 1280×720 hold the tools and the colour chips (SE-016) in one column, whatever the
    // timeline's height.
    await expect(rail).toHaveAttribute("data-columns", "1");
    expect((await boxOf(rail)).width).toBe(44);
    await expectToolsVisible(page);
    // The lowest timeline leaves the rail as it is.
    await timelineSplitter(page).focus();
    await page.keyboard.press("Home");
    await expect(rail).toHaveAttribute("data-columns", "1");
    expect((await boxOf(rail)).width).toBe(44);

    // The tallest timeline (50% of the window) leaves the rail as it is too.
    await page.keyboard.press("End");
    await expect(rail).toHaveAttribute("data-columns", "1");
    const boxes = await regionBoxes(page);
    expect(boxes.timeline.height).toBe(360);
    expect(boxes["tool-rail"]).toEqual({ x: 0, y: 36, width: 44, height: 660 });
    expect(boxes.viewport.x).toBe(44);
    expectSoundLayout(boxes, { width: 1280, height: 720 });
    await expectToolsVisible(page);
    const overflow = await rail.evaluate((element) => ({
        scrolls: element.scrollHeight > element.clientHeight,
        overflowY: getComputedStyle(element).overflowY,
    }));
    expect(overflow).toEqual({ scrolls: false, overflowY: "visible" });

    // Dock headers stay reachable in the shorter dock as well.
    for (const header of await dockHeaders(page).all()) {
        await header.scrollIntoViewIfNeeded();
        expect(contains(await boxOf(region(page, "dock")), await boxOf(header))).toBe(true);
    }

    await page.keyboard.press("Home");
    await expect(rail).toHaveAttribute("data-columns", "1");
    expect((await boxOf(rail)).width).toBe(44);
    await expectToolsVisible(page);
});

test("dock sections collapse from their headers; the palette starts collapsed under 800 px", async ({
    page,
}) => {
    await openShell(page, { width: 1440, height: 900 });
    const header = (name: string) => region(page, "dock").getByRole("button", { name });
    for (const name of ["Colour", "Palette", "Preview · NGNE"]) {
        await expect(header(name)).toHaveAttribute("aria-expanded", "true");
    }

    // The default follows the window height until the user chooses.
    await page.setViewportSize({ width: 1280, height: 720 });
    await expect(header("Palette")).toHaveAttribute("aria-expanded", "false");
    await expect(header("Colour")).toHaveAttribute("aria-expanded", "true");
    await expect(header("Preview · NGNE")).toHaveAttribute("aria-expanded", "true");
    await expect(region(page, "dock").locator('[data-dock-panel="palette"] > div')).toBeHidden();

    await header("Palette").click();
    await expect(header("Palette")).toHaveAttribute("aria-expanded", "true");
    await expect(region(page, "dock").locator('[data-dock-panel="palette"] > div')).toBeVisible();

    await tabTo(page, header("Colour"));
    const before = (await boxOf(header("Palette"))).y;
    await page.keyboard.press("Enter");
    await expect(header("Colour")).toHaveAttribute("aria-expanded", "false");
    expect((await boxOf(header("Palette"))).y).toBeLessThan(before);
    await page.keyboard.press("Space");
    await expect(header("Colour")).toHaveAttribute("aria-expanded", "true");

    // The user's choice now outlives the height rule.
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.setViewportSize({ width: 1280, height: 720 });
    await expect(header("Palette")).toHaveAttribute("aria-expanded", "true");
});

test("regions carry their landmarks; the context bar and status bar hold only the active tool's name, options and hint", async ({
    page,
}) => {
    await openShell(page);
    await expect(page.getByRole("banner")).toHaveAttribute("data-region", "menu-bar");
    await expect(page.getByRole("navigation", { name: "Tools" })).toHaveAttribute(
        "data-region",
        "tool-rail",
    );
    await expect(page.getByRole("region", { name: "Tool options" })).toHaveAttribute(
        "data-region",
        "context-bar",
    );
    await expect(page.getByRole("main")).toHaveAttribute("data-region", "viewport");
    await expect(page.getByRole("complementary", { name: "Panels" })).toHaveAttribute(
        "data-region",
        "dock",
    );
    await expect(page.getByRole("region", { name: "Timeline" })).toHaveAttribute(
        "data-region",
        "timeline",
    );
    await expect(page.getByRole("contentinfo")).toHaveAttribute("data-region", "status-bar");

    // With no document open, the context bar and the status bar hold only what the active
    // tool brings (SE-014; the default tool is registered since SE-015): its name and its
    // options, and the hint of its modifiers.
    const active = await page.evaluate(async () => {
        const registryPath = "/src/app/tools/toolRegistry.ts";
        const editorPath = "/src/app/state/editor.ts";
        const registry = (await import(
            /* @vite-ignore */ registryPath
        )) as typeof ToolRegistryModule;
        const editor = (await import(/* @vite-ignore */ editorPath)) as typeof EditorModule;
        const tool = registry.toolRegistry.get(editor.editorStore.getState().tool);
        if (!tool) return null;
        const options = tool.options.map((option) => option.key);
        return { label: tool.label, options, hint: tool.hint ?? null };
    });
    const contextBar = region(page, "context-bar");
    const statusBar = region(page, "status-bar");
    if (!active) {
        await expect(contextBar).toBeEmpty();
    } else {
        // The package's context bar holds them in its own element (`.context-bar`).
        const bar = contextBar.locator(":scope > .context-bar");
        await expect(bar.locator(":scope > *")).toHaveCount(1 + active.options.length);
        await expect(bar.locator(":scope > [data-context-tool]")).toHaveText(active.label);
        expect(
            await bar
                .locator(":scope > [data-tool-option]")
                .evaluateAll((items) => items.map((item) => item.getAttribute("data-tool-option"))),
        ).toEqual(active.options);
    }
    if (!active?.hint) {
        await expect(statusBar).toBeEmpty();
    } else {
        await expect(statusBar.locator(":scope > *")).toHaveCount(1);
        await expect(statusBar.locator(':scope > [data-status="message"]')).toHaveText(active.hint);
        await expect(statusBar.locator(':scope > [data-status="message"]')).toHaveAttribute(
            "data-kind",
            "hint",
        );
    }
    await expect(region(page, "timeline").locator(".shell-bottom__content")).toBeEmpty();
    // Rail tools are placeholders until their tickets register them (SE-014): a tool's button
    // is enabled exactly when the tool registry has a tool of its id.
    const toolSlots = region(page, "tool-rail").locator("[data-tool]");
    const tools = await toolSlots.evaluateAll((buttons) =>
        buttons.map((button) => button.getAttribute("data-tool") ?? ""),
    );
    const registered = await page.evaluate(async (ids) => {
        const path = "/src/app/tools/toolRegistry.ts";
        const module = (await import(/* @vite-ignore */ path)) as typeof ToolRegistryModule;
        return ids.map((id) => module.toolRegistry.get(id) !== undefined);
    }, tools);
    for (const [index, button] of (await toolSlots.all()).entries()) {
        if (registered[index]) await expect(button).toBeEnabled();
        else await expect(button).toBeDisabled();
    }
});
