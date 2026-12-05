// The combined export of SPEC §9.8: one atlas bundle from several sprites of different sizes,
// packed with the packed layout of §9.4.

export {
    combinedAtlas,
    combinedBundle,
    combinedSpriteSlugs,
    defaultCombinedSettings,
    planCombined,
    shortenedAnimationIds,
} from "./combinedExport";
export type {
    CombinedAnimation,
    CombinedBundle,
    CombinedPlan,
    CombinedSettings,
    CombinedSprite,
} from "./combinedExport";
export { packSkyline } from "./skylinePack";
export type { PackedLayoutOptions } from "./skylinePack";
