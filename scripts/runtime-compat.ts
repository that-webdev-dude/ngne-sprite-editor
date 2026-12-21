import { spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { createServer } from "vite";
import type * as Check from "../tests/runtime-compat/consumer-types.ts";

// Issue #35: the exported module against the engines it supports beside the editor's own pin
// (SPEC §9.5). For each folder of tests/runtime-compat/, installs its engine from its lockfile
// (`npm ci`) and runs the type check of tests/runtime-compat/consumer-types.ts: the consumer
// fixture and the generated module of every SE-053 fixture compile against that engine, and
// two changes made on purpose fail the compile. Exits 1 when a folder fails.
//
//     npm run compat
//
// The editor's own engine, 0.5.0, is checked by the unit tests (se-053-consumer-types). Vite
// loads the check, as the module writer reads the sprite runtime through a `?raw` import. The
// draw check on a folder's engine is the consumer spec with `NGNE_CORE_COMPAT` set
// (vite.config.ts; README, Verification).

const ROOT = fileURLToPath(new URL("../", import.meta.url));
const CHECKED = ["0.4.0"];

/** npm's own script, which `npm run` names: run by Node, it needs no shell on Windows. */
const NPM = process.env.npm_execpath;

/** Installs a folder's engine from its lockfile; returns npm's output when it fails. */
function install(folder: string): string | null {
    if (!NPM) return "Run this script with npm run compat.";
    const result = spawnSync(
        process.execPath,
        [NPM, "ci", "--no-audit", "--no-fund", "--ignore-scripts"],
        { cwd: folder, encoding: "utf8" },
    );
    if (result.status === 0) return null;
    return `${result.stdout ?? ""}${result.stderr ?? ""}${result.error?.message ?? ""}`;
}

const server = await createServer({
    configFile: false,
    root: ROOT,
    logLevel: "silent",
    appType: "custom",
    server: { middlewareMode: true, hmr: false, ws: false },
    optimizeDeps: { noDiscovery: true, include: [] },
});
let failed = false;
try {
    const check = (await server.ssrLoadModule(
        "/tests/runtime-compat/consumer-types.ts",
    )) as typeof Check;
    for (const version of CHECKED) {
        const folder = join(check.COMPAT_ROOT, version);
        const failures: string[] = [];
        const installError = install(folder);
        if (installError === null) {
            const manifest = JSON.parse(
                readFileSync(join(folder, "node_modules/@ngne/core/package.json"), "utf8"),
            ) as { version: string };
            console.log(`${version}: installed @ngne/core ${manifest.version}`);
            const result = check.checkConsumerTypes(folder);
            if (result.version !== version) {
                failures.push(`The folder resolves @ngne/core ${result.version}.`);
            }
            failures.push(...result.failures);
            if (failures.length === 0) {
                console.log(
                    `${version}: the consumer fixture and the generated modules compile; ` +
                        `${check.CONTROLS.length} controls fail as they must`,
                );
            }
        } else {
            failures.push(`npm ci failed:\n${installError}`);
        }
        for (const failure of failures) console.error(`${version}: ${failure}`);
        failed ||= failures.length > 0;
    }
} finally {
    await server.close();
}
process.exit(failed ? 1 : 0);
