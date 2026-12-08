import { readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { ABOUT_COMMAND } from "@ngne/editor-ui/about";
import { appInfo } from "../../src/app/about/appInfo";
import { editorUi } from "../../src/app/editorUi";
import { paletteEntries } from "@ngne/editor-ui/commands";
import { appCommands } from "../../src/app/testing/pageModules";
import { buildMenu } from "@ngne/editor-ui/commands";
import type { MenuNode } from "@ngne/editor-ui/commands";

// Help → About NGNE Sprite Editor… (src/app/about): where it is, the facts it shows, which
// package.json gives at build time.

const ROOT = fileURLToPath(new URL("../../", import.meta.url));
const pkg = JSON.parse(readFileSync(join(ROOT, "package.json"), "utf8")) as {
    name: string;
    version: string;
    license: string;
    dependencies: Record<string, string>;
};

/** The ids of a menu's commands, with "---" for a separator. */
function outline(nodes: readonly MenuNode[]): string[] {
    return nodes.map((node) => (node.kind === "command" ? node.command.id : "---"));
}

describe("the app's facts", () => {
    it("are package.json's name, version, licence and engine version, put in at build time", () => {
        expect(editorUi.config.productName).toBe("NGNE Sprite Editor");
        expect(appInfo).toMatchObject({
            packageName: pkg.name,
            version: pkg.version,
            licence: pkg.license,
            engine: { packageName: "@ngne/core", version: pkg.dependencies["@ngne/core"] },
            repositoryUrl: "https://github.com/that-webdev-dude/ngne-sprite-editor",
            changelogUrl:
                "https://github.com/that-webdev-dude/ngne-sprite-editor/blob/main/CHANGELOG.md",
        });
        expect(pkg.license).toBe("MIT");
    });

    it("are not written into the sources: no file under src has either version as a literal", () => {
        const files: string[] = [];
        const walk = (dir: string) => {
            for (const name of readdirSync(dir)) {
                const path = join(dir, name);
                if (statSync(path).isDirectory()) walk(path);
                else files.push(path);
            }
        };
        walk(join(ROOT, "src"));
        // A version alone between quotes of any kind: "1.0.2", '1.0.2', `1.0.2`.
        const literals = [pkg.version, pkg.dependencies["@ngne/core"]!].map(
            (version) => new RegExp(`(["'\`])${version.replaceAll(".", "\\.")}\\1`),
        );
        const holding = files.filter((file) => {
            const text = readFileSync(file, "utf8");
            return literals.some((literal) => literal.test(text));
        });
        // The check finds such a literal.
        expect(literals[0]!.test(`x = '${pkg.version}';`)).toBe(true);
        expect(holding).toEqual([]);
    });
});

describe("the About command", () => {
    it("is the last item of the Help menu, below Keyboard Shortcuts…", () => {
        const command = appCommands.get(ABOUT_COMMAND);
        expect(command).toMatchObject({
            planned: false,
            menuPath: ["Help"],
            shortcuts: [],
            source: "@ngne/editor-ui/about/about.commands.ts",
        });
        expect(ABOUT_COMMAND).toBe("help.about");
        expect(command?.title()).toBe("About NGNE Sprite Editor…");
        // Always available: it needs no document.
        expect(command?.enabled()).toBe(true);
        expect(outline(buildMenu(appCommands.list(), ["Help"]))).toEqual([
            "edit.shortcuts",
            "---",
            ABOUT_COMMAND,
        ]);
    });

    it("is listed by the command palette, under Help", () => {
        const entries = paletteEntries(appCommands.list(), appCommands.menus, [], "about");
        expect(entries[0]).toMatchObject({
            title: "About NGNE Sprite Editor…",
            group: "Help",
        });
        expect(entries[0]?.command).toBe(appCommands.get(ABOUT_COMMAND));
    });

    it("lists Keyboard Shortcuts… in the command palette, under Help", () => {
        const entries = paletteEntries(
            appCommands.list(),
            appCommands.menus,
            [],
            "keyboard shortcuts",
        );
        expect(entries[0]).toMatchObject({ title: "Keyboard Shortcuts…", group: "Help" });
        expect(entries[0]?.command).toBe(appCommands.get("edit.shortcuts"));
    });
});
