import { expect, test } from "@playwright/test";
import { ZOOM_STEPS } from "../../src/app/view/zoom";
import { collectErrors } from "./se-006-support";
import type { Differing, ZoomCase, ZoomResult } from "./harness/camera-zoom";

// gh-15: what NGNE's `Camera.zoom` draws in place of the viewport's own scaling (SPEC §6.8, "No
// camera zoom"), at every zoom step and at the fractional scales `ngne-040-gaps` covers, which
// are no zoom step (harness `camera-zoom.ts`, which names the two variants).

const DOCUMENTS = [
    { width: 5, height: 3 },
    { width: 37, height: 23 },
    { width: 256, height: 256 },
];
const OTHER_SCALES = [1.1, 1.25, 1.5, 2.5, 3.75];

const name = (r: ZoomResult) => `${r.width}×${r.height} at ${r.scale}`;
const counts = (d: Differing) => `${d.plain}/${d.fitted}`;

test("camera zoom draws the viewport's pixels with document-sized quads only where the document's edges are whole, and everywhere with the rounded quads divided by the zoom", async ({
    page,
}) => {
    test.setTimeout(180_000);
    const errors = collectErrors(page);
    await page.goto("/tests/e2e/harness/camera-zoom.html");
    const adapter = page.locator("#adapter");
    await expect(adapter).not.toBeEmpty();
    test.info().annotations.push({
        type: "adapter",
        description: (await adapter.textContent()) ?? "",
    });

    const cases: ZoomCase[] = DOCUMENTS.flatMap((document) =>
        [...ZOOM_STEPS, ...OTHER_SCALES].map((scale) => ({ ...document, scale })),
    );
    const { results, errors: rendererErrors } = await page.evaluate(
        (list) =>
            (
                window as unknown as {
                    cameraZoom: {
                        compare(
                            cases: ZoomCase[],
                        ): Promise<{ results: ZoomResult[]; errors: string[] }>;
                    };
                }
            ).cameraZoom.compare(list),
        cases,
    );
    for (const r of results) {
        test.info().annotations.push({
            type: name(r),
            description:
                `plain/fitted pixels differing: document ${counts(r.document)} of ${r.covered} ` +
                `(${r.edge} at the edge), tiled ${counts(r.tiled)}, reference ${counts(r.reference)}`,
        });
    }

    expect(results).toHaveLength(cases.length);
    // Not vacuous: every drawing put the document on the canvas.
    expect(results.filter((r) => r.covered === 0).map(name)).toEqual([]);

    // The rounded quads divided by the zoom: the viewport's pixels at every scale.
    const fitted = (r: ZoomResult) => r.document.fitted + r.tiled.fitted + r.reference.fitted;
    expect(results.filter((r) => fitted(r) > 0).map(name)).toEqual([]);

    // Document-sized quads: the viewport's pixels for the document and its copies from 1× up,
    // where the pointer mapping names the texel every device pixel shows.
    const exact = results.filter((r) => r.scale >= 1 && ZOOM_STEPS.includes(r.scale));
    expect(exact).toHaveLength(DOCUMENTS.length * 15);
    expect(exact.filter((r) => r.document.plain + r.tiled.plain > 0).map(name)).toEqual([]);
    expect(exact.filter((r) => r.pointer.viewport + r.pointer.plain > 0).map(name)).toEqual([]);

    // Not at the overview steps for sides that are no multiple of them, and not for a reference
    // at a fractional position, which the viewport rounds to whole device pixels.
    const overview = results.filter((r) => r.width === 37 && r.scale < 1);
    expect(overview).toHaveLength(3);
    expect(overview.filter((r) => r.document.plain === 0).map(name)).toEqual([]);
    expect(exact.filter((r) => r.scale <= 8 && r.reference.plain === 0).map(name)).toEqual([]);

    expect(rendererErrors).toEqual([]);
    expect(errors).toEqual([]);
});
