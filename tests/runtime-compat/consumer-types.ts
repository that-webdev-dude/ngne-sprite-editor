import { readFileSync } from "node:fs";
import { dirname, join, sep } from "node:path";
import { fileURLToPath } from "node:url";
import ts from "typescript";
import { bundle } from "../../src/core/export";
import { FIXTURES, FIXTURE_IDS, textOf } from "../e2e/se-053-documents";
import type { Sheet } from "../fixtures/ngne-consumer/game";
import { CONSUMER_OPTIONS, compile } from "../unit/se-051-support";

// Issue #35: the type check of `npm run compat` (scripts/runtime-compat.ts) for one folder of
// tests/runtime-compat/. The consumer fixture of SPEC §9.7 (tests/fixtures/ngne-consumer/
// game.ts) and the generated `<name>.sprites.ts` of every SE-053 fixture, each handed to the
// game as its `Sheet`, are compiled as files of the folder, so `@ngne/core` resolves to the
// engine installed there, under the settings of a generated module (SPEC §9.5). Two controls
// then break the game and a hand-over on purpose: each must fail the compile.

const GAME = fileURLToPath(new URL("../fixtures/ngne-consumer/game.ts", import.meta.url));
const ENGINE = "@ngne/core";

/** The hand-over of one generated module to the game, by the game's names for its exports. */
function sheetModule(name: string, camel: string, pascal: string): string {
    const exports: [keyof Sheet, string][] = [
        ["image", `${camel}Image`],
        ["draw", `draw${pascal}`],
        ["drawTopLeft", `draw${pascal}TopLeft`],
        ["animationFrame", `${camel}AnimationFrame`],
        ["animationDone", `${camel}AnimationDone`],
    ];
    const names = exports.map(([, exported]) => exported);
    const fields = exports.map(([field, exported]) => `    ${field}: ${exported},\n`).join("");
    return (
        `import type { Sheet } from "./game";\n` +
        `import { ${names.join(", ")} } from "./${name}.sprites";\n\n` +
        `export const sheet: Sheet = {\n${fields}};\n`
    );
}

/** The sources the check compiles, by file name in the folder. */
export function consumerSources(): Record<string, string> {
    const sources: Record<string, string> = { "game.ts": readFileSync(GAME, "utf8") };
    for (const id of FIXTURE_IDS) {
        const { name, camel, pascal, build } = FIXTURES[id];
        sources[`${name}.sprites.ts`] = textOf(bundle(build()).files, ".sprites.ts");
        sources[`sheet-${id}.ts`] = sheetModule(name, camel, pascal);
    }
    return sources;
}

/** A change to one source that the compiler must reject. */
export interface Control {
    label: string;
    file: string;
    from: string;
    to: string;
    /** A diagnostic the change must cause. */
    expected: RegExp;
}

const { camel: walker } = FIXTURES.a;

export const CONTROLS: readonly Control[] = [
    {
        label: "the game reads a camera field the engine does not have",
        file: "game.ts",
        from: "stage.pixelSnap = scene.camera.pixelSnap;",
        to: "stage.pixelSnap = scene.camera.pixelSnapped;",
        expected: /^game\.ts\(\d+\): TS(2339|2551) /,
    },
    {
        label: "the game takes a frame ID where it asks for whether an animation is done",
        file: "sheet-a.ts",
        from: `animationDone: ${walker}AnimationDone,`,
        to: `animationDone: ${walker}AnimationFrame,`,
        expected: /^sheet-a\.ts\(\d+\): TS2322 /,
    },
];

/** The engine package a file of `directory` resolves `@ngne/core` to: its folder and version. */
export function engineOf(directory: string): { directory: string; version: string } {
    const { resolvedModule } = ts.resolveModuleName(
        ENGINE,
        join(directory, "game.ts"),
        CONSUMER_OPTIONS,
        ts.sys,
    );
    if (!resolvedModule) throw new Error(`${ENGINE} does not resolve from ${directory}.`);
    // The declarations lie under the package's folder, which is named by the package.
    const marker = `${sep}node_modules${sep}${ENGINE.replace("/", sep)}${sep}`;
    const file = resolvedModule.resolvedFileName.replaceAll("/", sep);
    const at = file.lastIndexOf(marker);
    if (at < 0) throw new Error(`${ENGINE} resolves outside a package: ${file}`);
    const root = file.slice(0, at + marker.length - 1);
    const manifest = JSON.parse(readFileSync(join(root, "package.json"), "utf8")) as {
        version: string;
    };
    return { directory: root, version: manifest.version };
}

/**
 * Checks the folder `directory`: the engine resolves from its own `node_modules`, the sources
 * compile against it without a diagnostic, and each control fails as expected. Returns the
 * engine's version and the failures, one line each.
 */
export function checkConsumerTypes(directory: string): { version: string; failures: string[] } {
    const engine = engineOf(directory);
    const own = join(directory, "node_modules", ...ENGINE.split("/"));
    if (engine.directory !== own) {
        return {
            version: engine.version,
            failures: [`${ENGINE} resolves to ${engine.directory}, not to ${own}.`],
        };
    }
    const sources = consumerSources();
    const failures = compile(directory, sources);
    for (const control of CONTROLS) {
        const text = sources[control.file];
        if (!text.includes(control.from)) {
            failures.push(`Control "${control.label}" no longer applies to ${control.file}.`);
            continue;
        }
        const broken = { ...sources, [control.file]: text.replace(control.from, control.to) };
        const diagnostics = compile(directory, broken);
        if (!diagnostics.some((line) => control.expected.test(line))) {
            failures.push(
                `Control "${control.label}" compiled: ${diagnostics.join(" | ") || "no diagnostic"}`,
            );
        }
    }
    return { version: engine.version, failures };
}

/** The folder of the check's engines. */
export const COMPAT_ROOT = dirname(fileURLToPath(import.meta.url));
