import { readdirSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { dockPanels } from "../../src/app/testing/pageModules";

// A dock panel registers from its own module and the registry
// discovers it; no shared file is edited.

describe("dock panel registry", () => {
    it("discovers every *.dock.tsx module under src/ui", () => {
        const modules = readdirSync(new URL("../../src/ui/", import.meta.url), {
            recursive: true,
            encoding: "utf8",
        }).filter((path) => path.endsWith(".dock.tsx"));
        expect(modules.length).toBeGreaterThanOrEqual(3);
        expect(dockPanels).toHaveLength(modules.length);
    });

    it("holds the three sections of DESIGN §2 in dock order", () => {
        expect(dockPanels.map((entry) => [entry.id, entry.title])).toEqual([
            ["colour", "Colour"],
            ["palette", "Palette"],
            ["preview", "Preview · NGNE"],
        ]);
        for (const entry of dockPanels) expect(typeof entry.Body).toBe("function");
    });

    it("collapses the palette by default below 800 px of window height", () => {
        const byId = new Map(dockPanels.map((entry) => [entry.id, entry]));
        expect(byId.get("palette")?.collapseBelowHeight).toBe(800);
        expect(byId.get("colour")?.collapseBelowHeight).toBeUndefined();
        expect(byId.get("preview")?.collapseBelowHeight).toBeUndefined();
    });
});
