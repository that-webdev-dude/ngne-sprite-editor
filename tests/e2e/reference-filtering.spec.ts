import { expect, test } from "@playwright/test";
import type { Page } from "@playwright/test";
import type { CaseResult, CaseSpec, PathName, PathResult } from "./harness/reference-filtering";
import { collectErrors } from "./se-006-support";

// Issue #14: reference images drawn with NGNE's linear filtering against the CPU resample of
// SE-045, on a bare renderer (harness `reference-filtering.ts`). Every case reports each
// path's error against the exact premultiplied result (bilinear when magnified, the area
// average when minified) and attaches each path's pixels: a PNG and the middle row. The
// `editor` path is the one the viewport takes since issue #14 (SPEC §7.6); `cpu` is the one it
// took before. The tolerances hold on SwiftShader, Intel UHD and the RTX 4060.

async function open(page: Page) {
    await page.goto("/tests/e2e/harness/reference-filtering.html");
    // Hardware locally, SwiftShader with CI=1: recorded with the results.
    await expect(page.locator("#adapter")).toHaveText(/./);
    const adapter = (await page.locator("#adapter").textContent()) ?? "";
    test.info().annotations.push({ type: "adapter", description: adapter });
}

type Measured = Record<PathName, PathResult>;

async function measure(page: Page, spec: CaseSpec): Promise<Measured> {
    const result = (await page.evaluate(
        (s) =>
            (
                window as unknown as {
                    referenceFiltering: { run(spec: unknown): Promise<unknown> };
                }
            ).referenceFiltering.run(s),
        spec,
    )) as CaseResult;
    const label = `${spec.content} ${spec.source}→${spec.rect}`;
    for (const path of result.paths) {
        test.info().annotations.push({
            type: `${label} ${path.path}`,
            description: `mean ${path.mean}, bias ${path.bias}, worst ${path.worst}, beyond ±4 ${path.beyond} of ${result.pixels}`,
        });
        await test.info().attach(`${label} ${path.path}.png`, {
            body: Buffer.from(path.png.split(",")[1]!, "base64"),
            contentType: "image/png",
        });
    }
    await test.info().attach(`${label} exact.png`, {
        body: Buffer.from(result.truth.png.split(",")[1]!, "base64"),
        contentType: "image/png",
    });
    await test.info().attach(`${label}.json`, {
        body: JSON.stringify({
            spec,
            pixels: result.pixels,
            exactRow: result.truth.row,
            paths: result.paths.map((path) => ({ ...path, png: undefined })),
        }),
        contentType: "application/json",
    });
    expect(result.errors).toEqual([]);
    return Object.fromEntries(result.paths.map((path) => [path.path, path])) as Measured;
}

test("at magnification the display source drawn linear is within 1.5 of bilinear; nearest is not", async ({
    page,
}) => {
    const errors = collectErrors(page);
    await open(page);
    for (const spec of [
        { content: "gradient", source: 24, rect: 96 },
        { content: "gradient", source: 24, rect: 60 },
        { content: "zone", source: 64, rect: 160 },
    ] satisfies CaseSpec[]) {
        const { cpu, editor } = await measure(page, spec);
        // Worst 0.88 on Intel UHD, 1.15 on the RTX 4060 (zone plate 64 → 160), 0.5 on SwiftShader.
        expect(editor.worst, `${spec.content} → ${spec.rect}`).toBeLessThanOrEqual(1.5);
        expect(editor.mean).toBeLessThanOrEqual(0.5);
        // The path before issue #14 magnified with nearest sampling.
        expect(cpu.beyond).toBeGreaterThan(0);
    }
    expect(errors).toEqual([]);
});

test("down to half size linear matches the CPU resample; below half the CPU resample stays, as linear aliases", async ({
    page,
}) => {
    test.setTimeout(300_000);
    const errors = collectErrors(page);
    await open(page);
    for (const spec of [
        { content: "gradient", source: 256, rect: 192 },
        { content: "zone", source: 256, rect: 192 },
        { content: "zone", source: 256, rect: 128 },
    ] satisfies CaseSpec[]) {
        const { cpu, editor } = await measure(page, spec);
        // Drawn from the display source, linear: no worse than the CPU resample it replaces.
        expect(editor.mean, `${spec.content} → ${spec.rect}`).toBeLessThanOrEqual(cpu.mean + 0.1);
        expect(editor.beyond).toBeLessThanOrEqual(cpu.beyond);
    }
    for (const spec of [
        { content: "zone", source: 256, rect: 96 },
        { content: "zone", source: 1024, rect: 200 },
        { content: "gradient", source: 4096, rect: 500 },
        { content: "zone", source: 4096, rect: 500 },
        { content: "zone", source: 4096, rect: 128 },
    ] satisfies CaseSpec[]) {
        const { cpu, linear, editor } = await measure(page, spec);
        // The CPU resample to the size on screen, as before.
        expect(editor.mean, `${spec.content} ${spec.source} → ${spec.rect}`).toBe(cpu.mean);
        expect(editor.worst).toBe(cpu.worst);
        // Linear filtering of the display source would alias the zone plate.
        if (spec.content === "zone") expect(linear.mean).toBeGreaterThan(2 * cpu.mean);
    }
    expect(errors).toEqual([]);
});

test("translucent references drawn linear do not darken: transparent texels take their neighbours' colour", async ({
    page,
}) => {
    test.setTimeout(300_000);
    const errors = collectErrors(page);
    await open(page);
    for (const spec of [
        { content: "translucent", source: 32, rect: 128 },
        { content: "translucent", source: 32, rect: 80 },
        { content: "translucent", source: 256, rect: 192 },
    ] satisfies CaseSpec[]) {
        const { linear, editor } = await measure(page, spec);
        const label = `${spec.content} ${spec.source} → ${spec.rect}`;
        // The black of transparent texels pulls linear filtering's mean below the exact result.
        expect(linear.bias, label).toBeLessThan(-0.1);
        expect(Math.abs(editor.bias), label).toBeLessThanOrEqual(0.05);
        expect(editor.beyond, label).toBeLessThanOrEqual(linear.beyond / 2);
    }
    const { cpu, editor } = await measure(page, { content: "translucent", source: 256, rect: 64 });
    expect(editor.mean).toBe(cpu.mean);
    expect(errors).toEqual([]);
});

test("a display source made from an image over 4096 px is read back and bled before linear filtering", async ({
    page,
}) => {
    const errors = collectErrors(page);
    await open(page);
    for (const width of [4096, 4400]) {
        const result = await page.evaluate(
            (w) =>
                (
                    window as unknown as {
                        referenceFiltering: {
                            displayBleed(width: number): Promise<{
                                plain: { mean: number; bias: number; worst: number };
                                bled: { mean: number; bias: number; worst: number };
                                errors: string[];
                            }>;
                        };
                    }
                ).referenceFiltering.displayBleed(w),
            width,
        );
        for (const key of ["plain", "bled"] as const) {
            const r = result[key];
            test.info().annotations.push({
                type: `stripes ${width} × 64 display, ${key}`,
                description: `mean ${r.mean}, bias ${r.bias}, worst ${r.worst}`,
            });
        }
        // Against the display source's own texels: bled, no darkening at the stripes' edges.
        expect(result.plain.bias, `${width}`).toBeLessThan(-1);
        expect(Math.abs(result.bled.bias), `${width}`).toBeLessThanOrEqual(0.1);
        expect(result.errors).toEqual([]);
    }
    expect(errors).toEqual([]);
});

test("a display source over 4096 px is downscaled in premultiplied alpha: its transparent edges do not darken", async ({
    page,
}) => {
    const errors = collectErrors(page);
    await open(page);
    const result = await page.evaluate(() =>
        (
            window as unknown as {
                referenceFiltering: {
                    displayDownscale(
                        width: number,
                    ): Promise<{ mean: number; bias: number; worst: number }>;
                };
            }
        ).referenceFiltering.displayDownscale(4400),
    );
    test.info().annotations.push({
        type: "stripes 4400 × 64 → display source, premultiplied",
        description: `mean ${result.mean}, bias ${result.bias}, worst ${result.worst}`,
    });
    // Resampled in straight alpha, the transparent texels' black pulls the edges down.
    expect(Math.abs(result.bias)).toBeLessThanOrEqual(0.5);
    expect(errors).toEqual([]);
});
