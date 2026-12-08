import { readFileSync } from "node:fs";
import { describe, expect, it, vi } from "vitest";
import { ICONS, ICONS_DIR, drawIcon, iconPng, pwaColours } from "../../scripts/icons";
import { installLaunchQueue, launchedFile } from "../../src/app/pwa/launchQueue";
import type { LaunchTarget } from "../../src/app/pwa/launchQueue";
import type { ChosenFile } from "../../src/app/platform/projectFiles";

// SE-072: the parts of the installable app that run without a browser: the icons (the
// committed files are the generator's output) and the launch queue.

const flush = () => new Promise((resolve) => setTimeout(resolve, 0));

describe("icons (scripts/icons.ts)", () => {
    it("takes the manifest colours from the design tokens", () => {
        expect(pwaColours()).toEqual({
            theme: "#18181a",
            background: "#0f0f10",
            accent: "#83e8e1",
        });
    });

    it("commits exactly what the generator draws", () => {
        for (const spec of ICONS) {
            const committed = new Uint8Array(readFileSync(new URL(spec.file, ICONS_DIR)));
            expect(Buffer.from(committed).equals(Buffer.from(iconPng(spec))), spec.file).toBe(true);
        }
    });

    it("draws the maskable icons to every edge and the others with transparent corners", () => {
        for (const spec of ICONS) {
            const data = drawIcon(spec);
            const cornerAlpha = data[3];
            expect(cornerAlpha, spec.file).toBe(spec.purpose === "maskable" ? 255 : 0);
            const centre = ((spec.size / 2) * spec.size + spec.size / 2) * 4;
            expect(data[centre + 3], spec.file).toBe(255);
        }
    });
});

describe("launch queue (src/app/pwa/launchQueue.ts)", () => {
    const handle = (name: string, bytes: number[]) => ({
        kind: "file",
        name,
        getFile: async () => new File([Uint8Array.from(bytes)], name),
        createWritable: async () => ({}),
    });

    it("hands launched file handles to the open path as chosen files with their handle", async () => {
        const file = await launchedFile(handle("hero.ngsprite", [1, 2, 3]));
        expect(file).toMatchObject({ name: "hero.ngsprite", size: 3 });
        expect(Array.from(await file!.read())).toEqual([1, 2, 3]);
        expect((await file!.handle())?.name).toBe("hero.ngsprite");
        expect(await launchedFile({ kind: "directory", name: "x" })).toBeNull();
    });

    /** Opens what it is given, busy for each open until `finish` lets it end. */
    function fakeTarget() {
        const opened: string[][] = [];
        const errors: string[] = [];
        const listeners = new Set<() => void>();
        let busy = false;
        let hold = false;
        const finishers: (() => void)[] = [];
        const target: LaunchTarget = {
            canAct: () => !busy,
            subscribe(listener) {
                listeners.add(listener);
                return () => listeners.delete(listener);
            },
            async openFiles(files: readonly ChosenFile[]) {
                if (busy) return false;
                opened.push(files.map((file) => file.name));
                if (!hold) return true;
                setBusy(true);
                await new Promise<void>((resolve) => finishers.push(resolve));
                setBusy(false);
                return true;
            },
            error: (message) => void errors.push(message),
        };
        const setBusy = (value: boolean) => {
            busy = value;
            for (const listener of [...listeners]) listener();
        };
        return {
            target,
            opened,
            errors,
            setBusy,
            holdEachOpen: () => void (hold = true),
            finish: () => finishers.shift()?.(),
        };
    }

    function stubQueue() {
        let consumer: ((params: { files?: unknown[] }) => void) | null = null;
        const queue = { setConsumer: vi.fn((next: typeof consumer) => void (consumer = next)) };
        return { queue, launch: (files: unknown[]) => consumer!({ files }) };
    }

    it("sets the consumer once and keeps launches while no install is there", async () => {
        const { queue, launch } = stubQueue();
        const { target, opened } = fakeTarget();
        const stop = installLaunchQueue({ queue, target });
        launch([handle("a.ngsprite", [1])]);
        await flush();
        expect(opened).toEqual([["a.ngsprite"]]);
        stop();
        // While none is installed (React runs an effect's cleanup and the effect again).
        launch([handle("b.ngsprite", [1]), { kind: "directory", name: "d" }]);
        launch([]);
        await flush();
        expect(opened).toEqual([["a.ngsprite"]]);
        const again = installLaunchQueue({ queue, target });
        await flush();
        expect(opened).toEqual([["a.ngsprite"], ["b.ngsprite"]]);
        expect(queue.setConsumer).toHaveBeenCalledTimes(1);
        again();
    });

    it("opens back-to-back launches one after another, each once the workflows are idle", async () => {
        const { queue, launch } = stubQueue();
        const fake = fakeTarget();
        fake.holdEachOpen();
        const stop = installLaunchQueue({ queue, target: fake.target });
        // Two files opened from the desktop in quick succession.
        launch([handle("first.ngsprite", [1])]);
        launch([handle("second.ngsprite", [2])]);
        await flush();
        expect(fake.opened).toEqual([["first.ngsprite"]]);
        fake.finish();
        await flush();
        expect(fake.opened).toEqual([["first.ngsprite"], ["second.ngsprite"]]);
        fake.finish();
        await flush();

        // A launch while another operation runs (a Save picker, an export) waits for its end.
        fake.setBusy(true);
        launch([handle("third.ngsprite", [3])]);
        await flush();
        expect(fake.opened).toHaveLength(2);
        fake.setBusy(false);
        await flush();
        expect(fake.opened).toEqual([["first.ngsprite"], ["second.ngsprite"], ["third.ngsprite"]]);
        fake.finish();
        await flush();
        expect(fake.errors).toEqual([]);
        stop();
    });

    it("opens every file of one launch and reports one that cannot be read", async () => {
        const { queue, launch } = stubQueue();
        const fake = fakeTarget();
        const stop = installLaunchQueue({ queue, target: fake.target });
        const gone = {
            ...handle("gone.ngsprite", [1]),
            getFile: async () => {
                throw new DOMException("A requested file could not be found.", "NotFoundError");
            },
        };
        launch([handle("one.ngsprite", [1]), gone, handle("two.ngsprite", [2])]);
        await flush();
        await flush();
        expect(fake.opened).toEqual([["one.ngsprite"], ["two.ngsprite"]]);
        expect(fake.errors).toEqual([
            "Could not open “gone.ngsprite”. A requested file could not be found.",
        ]);
        stop();
    });
});
