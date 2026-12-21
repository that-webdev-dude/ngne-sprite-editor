import { existsSync, readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { CONTROLS, consumerSources, engineOf } from "../runtime-compat/consumer-types";

// Issue #35: the engine versions the generated module is checked against beside the editor's
// own pin (SPEC §9.5). `npm run compat` (scripts/runtime-compat.ts) installs each folder of
// tests/runtime-compat/ and compiles the consumer fixture and the generated modules against
// its engine; these tests check the folders, the script's list, the CI job, and that the
// check's controls still apply to the sources it compiles.

const ROOT = fileURLToPath(new URL("../../", import.meta.url));
const COMPAT = join(ROOT, "tests/runtime-compat");
const ENGINE = "@ngne/core";
/** The engines checked beside the editor's own: SPEC §9.5. */
const CHECKED = ["0.4.0"];

const read = (path: string) => readFileSync(join(ROOT, path), "utf8");
const json = (path: string) => JSON.parse(read(path)) as Record<string, unknown>;

interface Lockfile {
    packages: Record<string, { version?: string; resolved?: string }>;
}

describe("runtime compat folders", () => {
    it("are the checked engines, and npm run compat checks each of them", () => {
        // A folder without a manifest is left over from another checkout: git ignores its
        // installed packages.
        const folders = readdirSync(COMPAT).filter((name) =>
            existsSync(join(COMPAT, name, "package.json")),
        );
        expect(folders.sort()).toEqual(CHECKED);
        const list = /^const CHECKED = (\[.*\]);$/m.exec(read("scripts/runtime-compat.ts"))?.[1];
        expect(JSON.parse(list ?? "null")).toEqual(CHECKED);
        expect((json("package.json").scripts as Record<string, string>).compat).toBe(
            "node scripts/runtime-compat.ts",
        );
    });

    it("pin each engine exactly, with a lockfile that holds that engine alone", () => {
        for (const version of CHECKED) {
            const folder = `tests/runtime-compat/${version}`;
            const manifest = json(`${folder}/package.json`);
            expect(manifest.dependencies, version).toEqual({ [ENGINE]: version });
            expect(manifest.devDependencies, version).toBeUndefined();
            const lock = json(`${folder}/package-lock.json`) as unknown as Lockfile;
            expect(Object.keys(lock.packages).sort(), version).toEqual([
                "",
                `node_modules/${ENGINE}`,
            ]);
            const engine = lock.packages[`node_modules/${ENGINE}`];
            expect(engine.version, version).toBe(version);
            expect(engine.resolved, version).toBe(
                `https://registry.npmjs.org/${ENGINE}/-/core-${version}.tgz`,
            );
        }
        // The editor itself stays on its own pin.
        expect((json("package.json").dependencies as Record<string, string>)[ENGINE]).toBe("0.5.0");
    });

    it("run in CI, in a job of their own", () => {
        const ci = read(".github/workflows/ci.yml");
        const job = /^ {4}runtime-compat:\n((?: {8}.*\n|\n)+)/m.exec(ci)?.[1] ?? "";
        expect(job).toMatch(/^ {12}- run: npm ci --ignore-scripts$/m);
        expect(job).toMatch(/^ {12}- run: npm run compat$/m);
    });
});

describe("the compat check", () => {
    it("compiles the consumer fixture and the generated module of every SE-053 fixture", () => {
        const sources = consumerSources();
        expect(Object.keys(sources).sort()).toEqual([
            "2d-feet.sprites.ts",
            "game.ts",
            "lean.sprites.ts",
            "odd-bird.sprites.ts",
            "sheet-a.ts",
            "sheet-b.ts",
            "sheet-c.ts",
            "sheet-d.ts",
            "sheet-e.ts",
            "twice.sprites.ts",
            "walker.sprites.ts",
        ]);
        expect(sources["game.ts"]).toBe(read("tests/fixtures/ngne-consumer/game.ts"));
        // Each generated module imports the engine and nothing else (SPEC §9.5).
        for (const [name, text] of Object.entries(sources)) {
            if (!name.endsWith(".sprites.ts")) continue;
            const imports = [...text.matchAll(/^import .* from "(.*)";$/gm)].map((m) => m[1]);
            expect(new Set(imports), name).toEqual(new Set([ENGINE]));
        }
    });

    it("has controls that still apply: each changes a source the check compiles", () => {
        const sources = consumerSources();
        expect(CONTROLS.map((control) => control.file).sort()).toEqual(["game.ts", "sheet-a.ts"]);
        for (const control of CONTROLS) {
            const text = sources[control.file];
            expect(text.split(control.from).length - 1, control.label).toBe(1);
        }
    });

    it("names the engine a folder resolves, so a folder without its own is caught", () => {
        // The consumer fixture has no engine of its own: it resolves the editor's.
        const engine = engineOf(join(ROOT, "tests/fixtures/ngne-consumer"));
        expect(engine.version).toBe("0.5.0");
        expect(engine.directory.replaceAll("\\", "/")).toBe(
            `${ROOT.replaceAll("\\", "/")}node_modules/${ENGINE}`,
        );
    });
});
