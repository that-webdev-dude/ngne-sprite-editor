import { compositeFrame } from "../composite";
import { defaultExportSettings } from "../model";
import type { ExportSettings, SpriteDoc } from "../model";
import type { PixelBuffer } from "../pixels";
import { animationMember, checkedAtlas, frameMember, rectsByFrame } from "../export/atlasFor";
import type { AtlasResult } from "../export/atlasFor";
import { MAX_ATLAS_ENTRIES, MAX_ATLAS_FRAMES, MAX_ATLAS_ID_LENGTH } from "../export/atlasFormat";
import { assertAsepriteForm, bundleFiles } from "../export/bundle";
import type { Bundle } from "../export/bundle";
import { ExportError } from "../export/errors";
import { planExport } from "../export/exportPlan";
import type { PlannedAnimation } from "../export/exportPlan";
import { animationIds, exportName, frameId } from "../export/names";
import type { PackLimits } from "../export/pack";
import { asepriteSheetText } from "../export/writers";
import type { AsepriteFrame, AsepriteTag } from "../export/writers";
import { packSkyline } from "./skylinePack";

// The combined export of SPEC §9.8: one `ngne-sprite-atlas` bundle from several sprites, each
// with its own size, pivot, frames and animations, packed with the packed layout (§9.4).
// The sprites are documents as they were read or are open; nothing here changes one.

/**
 * The settings of a combined export. They are the app's, never a document's: a document's
 * `ExportSettings` keeps its three layouts, and the combined export always packs.
 */
export interface CombinedSettings {
    /** The bundle's name as typed; `<name>` of SPEC §9.1 is its slug (`exportName`). */
    name: string;
    padding: number;
    extrude: number;
    trim: boolean;
    mergeDuplicates: boolean;
    files: ExportSettings["files"];
}

/** The settings of a first combined export: the bundle defaults of SPEC §9.4, named "atlas". */
export function defaultCombinedSettings(): CombinedSettings {
    const { padding, extrude, trim, mergeDuplicates, files } = defaultExportSettings();
    return { name: "atlas", padding, extrude, trim, mergeDuplicates, files: { ...files } };
}

/** One animation of a sprite in a combined atlas. */
export interface CombinedAnimation extends PlannedAnimation {
    /** The ID before shortening: `<sprite slug>_<tag ID>`, or `<sprite slug>`. */
    fullId: string;
    /** Index of the tag it is made from, or null for a tagless sprite's animation. */
    tagIndex: number | null;
}

/** One sprite of a combined export. */
export interface CombinedSprite {
    doc: SpriteDoc;
    /** The slug of the document's name (`exportName`), before a clash suffix. */
    baseSlug: string;
    /** Its slug in the atlas: `baseSlug`, or `baseSlug-<n>` when another sprite has it. */
    slug: string;
    /** The atlas ID of each of its frames, in frame order. */
    frameIds: string[];
    animations: CombinedAnimation[];
}

export interface CombinedPlan {
    /** `<name>` of SPEC §9.1, from the bundle's name. */
    name: string;
    sprites: CombinedSprite[];
}

/**
 * The sprite slug of each document name, in order (SPEC §9.8): the slug of the name
 * (`exportName`). Every sprite's own slug is reserved first; a later sprite whose slug an
 * earlier one has taken gets `-2`, `-3`, … with the lowest number that gives a slug no
 * sprite has. So a sprite named `hero-2` keeps `hero-2`, and [hero, hero, hero-2] gives
 * hero, hero-3, hero-2.
 */
export function combinedSpriteSlugs(documentNames: readonly string[]): string[] {
    const own = documentNames.map((name) => exportName(name));
    const taken = new Set(own);
    const assigned = new Set<string>();
    return own.map((slug) => {
        if (!assigned.has(slug)) {
            assigned.add(slug);
            return slug;
        }
        let suffix = 2;
        while (taken.has(`${slug}-${suffix}`)) suffix++;
        const renamed = `${slug}-${suffix}`;
        taken.add(renamed);
        assigned.add(renamed);
        return renamed;
    });
}

/** An animation ID before shortening: the part kept whole and the part that may be cut. */
interface IdParts {
    prefix: string;
    rest: string;
}

/**
 * The animation IDs of a combined atlas, each at most `MAX_ATLAS_ID_LENGTH` characters
 * (SPEC §9.8). An ID that fits is kept. A longer one, `<sprite slug>_<tag ID>`, keeps
 * `<sprite slug>_` whole and the start of its tag ID, cut so that with `-<n>` it is 80
 * characters at most, with a `-` the cut leaves at its end dropped; `n` is the lowest number
 * from 2 that gives an ID no other animation has. IDs that fit are reserved first, then the
 * long ones are shortened in atlas order, so every ID is unique and depends only on the
 * sprites, their order and their tags.
 *
 * A sprite slug has at most 70 characters (64 and a clash suffix of at most `-65536`), and
 * there are at most 65 536 animations, so `<sprite slug>_`, one character of the tag and
 * `-65536` always fit.
 */
export function shortenedAnimationIds(parts: readonly IdParts[]): string[] {
    const full = parts.map(({ prefix, rest }) => prefix + rest);
    const taken = new Set(full.filter((id) => id.length <= MAX_ATLAS_ID_LENGTH));
    return parts.map(({ prefix, rest }, index) => {
        if (full[index].length <= MAX_ATLAS_ID_LENGTH) return full[index];
        for (let n = 2; ; n++) {
            const suffix = `-${n}`;
            const room = MAX_ATLAS_ID_LENGTH - prefix.length - suffix.length;
            let cut = rest.slice(0, room);
            while (cut.endsWith("-")) cut = cut.slice(0, -1);
            const id = `${prefix}${cut}${suffix}`;
            if (!taken.has(id)) {
                taken.add(id);
                return id;
            }
        }
    });
}

/** A sprite by its document's name, for an error that names it. */
function spriteLabel(doc: SpriteDoc): string {
    return `Sprite “${doc.name}”`;
}

/**
 * The plan of a combined export (SPEC §9.8): every frame of every sprite, in the order of
 * the sprites, and their animations, under their final IDs. Nothing is composited.
 *
 * - Frame IDs: `<sprite slug>-<index>`, the index in the sprite.
 * - Animation IDs: `<sprite slug>_<tag ID>` for each tag (the tag IDs of SPEC §9.3, made
 *   unique within the sprite), `<sprite slug>` for the one animation of a tagless sprite with
 *   several frames; shortened by `shortenedAnimationIds` past 80 characters.
 *
 * Throws `ExportError`: "settings" without a sprite; "document" (naming the sprite) for a
 * sprite without frames or with a tag that cannot be played; "too-many-frames" and
 * "too-many-entries" when all sprites together exceed the format's limits.
 */
export function planCombined(docs: readonly SpriteDoc[], bundleName: string): CombinedPlan {
    if (docs.length === 0) throw new ExportError("settings", "There is no sprite to export.");
    const slugs = combinedSpriteSlugs(docs.map((doc) => doc.name));
    const all: ExportSettings = { ...defaultExportSettings(), frames: "all" };

    let frames = 0;
    let entries = 0;
    const planned = docs.map((doc, index) => {
        const slug = slugs[index];
        let plan;
        try {
            plan = planExport(doc, all);
        } catch (error) {
            if (!(error instanceof ExportError)) throw error;
            const { code, count, limit } = error;
            const message = `${spriteLabel(doc)}: ${error.message}`;
            throw new ExportError(code, message, {
                cause: error,
                ...(count === undefined ? {} : { count }),
                ...(limit === undefined ? {} : { limit }),
            });
        }
        frames += plan.frameIndices.length;
        const tagIds = animationIds(doc);
        const animations = plan.animations.map((animation, order) => {
            const tagIndex = doc.tags.length > 0 ? order : null;
            const parts: IdParts =
                tagIndex === null
                    ? { prefix: slug, rest: "" }
                    : { prefix: `${slug}_`, rest: tagIds[tagIndex].id };
            entries += animation.entries;
            return { animation, tagIndex, parts };
        });
        return { doc, slug, animations, frameCount: plan.frameIndices.length };
    });

    if (frames > MAX_ATLAS_FRAMES) {
        throw new ExportError(
            "too-many-frames",
            `The sprites have ${frames} frames together; an atlas holds at most ` +
                `${MAX_ATLAS_FRAMES}.`,
            { count: frames, limit: MAX_ATLAS_FRAMES },
        );
    }
    if (entries > MAX_ATLAS_ENTRIES) {
        throw new ExportError(
            "too-many-entries",
            `The animations of the sprites have ${entries} entries together when every ` +
                `repeat is written out; an atlas holds at most ${MAX_ATLAS_ENTRIES}. Lower a ` +
                `repeat count, shorten a tag, or leave a sprite out.`,
            { count: entries, limit: MAX_ATLAS_ENTRIES },
        );
    }

    const ids = shortenedAnimationIds(
        planned.flatMap((sprite) => sprite.animations.map(({ parts }) => parts)),
    );
    let next = 0;
    const sprites = planned.map(({ doc, slug, animations, frameCount }): CombinedSprite => ({
        doc,
        baseSlug: exportName(doc.name),
        slug,
        frameIds: Array.from({ length: frameCount }, (_, index) => frameId(slug, index)),
        animations: animations.map(({ animation, tagIndex, parts }) => ({
            ...animation,
            id: ids[next++],
            fullId: parts.prefix + parts.rest,
            tagIndex,
        })),
    }));
    return { name: exportName(bundleName), sprites };
}

/**
 * Packs the composites of a combined export and describes the atlas (SPEC §9.2, §9.8).
 * `frames` holds, for each sprite of the plan, one composite per frame in frame order.
 * Every frame keeps its own sprite's source size and pivot; frames merged into one
 * rectangle, from one sprite or several, keep their own IDs. Throws `ExportError` ("frames"
 * when the composites do not match the plan, "document" for a value outside the format) and
 * the `PackError` of `packSkyline`.
 */
export function combinedAtlas(
    frames: readonly (readonly PixelBuffer[])[],
    plan: CombinedPlan,
    settings: CombinedSettings,
    limits: PackLimits = {},
): AtlasResult {
    const matches =
        frames.length === plan.sprites.length &&
        plan.sprites.every((sprite, index) => frames[index].length === sprite.frameIds.length);
    if (!matches) {
        throw new ExportError(
            "frames",
            "The composites do not match the sprites: one is needed for each frame of each " +
                "sprite, in order.",
        );
    }
    const { padding, extrude, trim, mergeDuplicates } = settings;
    const { atlas, rects } = packSkyline(
        frames.flat(),
        { padding, extrude, trim, mergeDuplicates },
        limits,
    );
    const rectOf = rectsByFrame(rects, frames.flat().length);

    let packed = 0;
    const frameMembers = [];
    const animationMembers = [];
    for (const { doc, frameIds, animations } of plan.sprites) {
        const atlasIds = new Map<string, string>();
        for (const [index, id] of frameIds.entries()) {
            atlasIds.set(doc.frames[index].id, id);
            frameMembers.push(frameMember(id, rectOf[packed++], doc));
        }
        for (const { id, playback } of animations) {
            animationMembers.push(animationMember(id, doc, playback, atlasIds));
        }
    }
    return checkedAtlas(
        plan.name,
        atlas,
        frameMembers,
        animationMembers,
        "The sprites cannot be exported as one atlas",
    );
}

/** A combined bundle, with the plan it was made from. */
export interface CombinedBundle extends Bundle {
    plan: CombinedPlan;
}

/**
 * The bundle of a combined export (SPEC §9.1, §9.8): `<name>.png` and `<name>.atlas.json` of
 * every frame of every sprite, and the optional files the settings switch on: one
 * `<name>.sprites.ts` with one copy of the runtime, one `<name>.preview.config.mjs`, and a
 * `<name>.aseprite.json` with one frame tag per animation. Deterministic: the same sprites,
 * in the same order, and settings give the same bytes. The documents are only read.
 *
 * Throws `ExportError` and `PackError` before anything is written; a sprite list beyond the
 * frame or entry limits is refused before any frame is composited.
 */
export function combinedBundle(
    docs: readonly SpriteDoc[],
    settings: CombinedSettings,
    limits: PackLimits = {},
): CombinedBundle {
    const plan = planCombined(docs, settings.name);
    assertAsepriteForm(settings.files.asepriteJson);
    const frames = plan.sprites.map(({ doc }) =>
        doc.frames.map((frame) => compositeFrame(doc, frame.id)),
    );
    const { atlas, meta } = combinedAtlas(frames, plan, settings, limits);

    let offset = 0;
    const asepriteFrames: AsepriteFrame[] = [];
    const asepriteTags: AsepriteTag[] = [];
    for (const { doc, frameIds, animations } of plan.sprites) {
        for (const [index, id] of frameIds.entries()) {
            asepriteFrames.push({ id, durationMs: doc.frames[index].durationMs });
        }
        for (const animation of animations) {
            asepriteTags.push({
                ...animation,
                from: offset + animation.from,
                to: offset + animation.to,
            });
        }
        offset += frameIds.length;
    }
    const files = bundleFiles(plan.name, atlas, meta, settings.files, (form) =>
        asepriteSheetText(meta, asepriteFrames, asepriteTags, form),
    );
    return { files, atlas, meta, plan };
}
