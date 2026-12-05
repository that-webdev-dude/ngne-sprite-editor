import { combinedBundle } from "../../core/combinedExport";
import type { CombinedBundle, CombinedSettings } from "../../core/combinedExport";
import { animationIds, exportName } from "../../core/export";
import type { SpriteDoc } from "../../core/model";
import { atlasSizeWarnings, exportFailure, hasSlugCharacter } from "./exportPreview";

// What the Export Combined Atlas dialog shows before anything is written (DESIGN §7; SPEC
// §9.8): the files with their sizes, the final frame and animation IDs, the atlas, warnings,
// or the message of the error that keeps the sprites from being exported. It is the bundle
// itself, so the sizes are those of the files written.

export interface CombinedPreview {
    /** `<name>` of SPEC §9.1, from the bundle's name. */
    name: string;
    /** The bundle, or null when the sprites cannot be exported with these settings. */
    bundle: CombinedBundle | null;
    /** Why not, when `bundle` is null. */
    error: string | null;
    files: { name: string; size: number }[];
    frameIds: string[];
    animationIds: string[];
    /** Renamed sprite slugs and tags, shortened IDs, an atlas near the side limit. */
    warnings: string[];
}

/** The warnings of a combined bundle: each ID that is not what its name alone would give. */
export function combinedWarnings(made: CombinedBundle): string[] {
    const warnings: string[] = [];
    for (const { doc, baseSlug, slug, animations } of made.plan.sprites) {
        if (slug !== baseSlug) {
            warnings.push(
                `Sprite “${doc.name}” is exported as “${slug}”: another sprite has the slug ` +
                    `“${baseSlug}”.`,
            );
        }
        const tagIds = animationIds(doc);
        for (const { id, fullId, tagIndex } of animations) {
            if (tagIndex !== null) {
                const tag = doc.tags[tagIndex];
                if (!hasSlugCharacter(tag.name)) {
                    warnings.push(
                        `Tag “${tag.name}” of “${doc.name}” is exported as “${fullId}”: its ` +
                            `name has no letter or digit an ID can keep.`,
                    );
                } else if (tagIds[tagIndex].id !== tagIds[tagIndex].slug) {
                    warnings.push(
                        `Tag “${tag.name}” of “${doc.name}” is exported as “${fullId}”: an ` +
                            `earlier tag of the sprite has the same slug.`,
                    );
                }
            }
            if (id !== fullId) {
                warnings.push(
                    `Animation “${fullId}” is shortened to “${id}”: an ID has at most 80 ` +
                        `characters.`,
                );
            }
        }
    }
    return [...warnings, ...atlasSizeWarnings(made.meta)];
}

/** The preview of a combined export of these sprites, in this order, with these settings. */
export function combinedPreview(
    docs: readonly SpriteDoc[],
    settings: CombinedSettings,
): CombinedPreview {
    const name = exportName(settings.name);
    let made: CombinedBundle;
    try {
        made = combinedBundle(docs, settings);
    } catch (error) {
        return {
            name,
            bundle: null,
            error: exportFailure(error),
            files: [],
            frameIds: [],
            animationIds: [],
            warnings: [],
        };
    }
    return {
        name,
        bundle: made,
        error: null,
        files: made.files.map((file) => ({ name: file.name, size: file.bytes.length })),
        frameIds: Object.keys(made.meta.frames),
        animationIds: Object.keys(made.meta.animations),
        warnings: combinedWarnings(made),
    };
}
