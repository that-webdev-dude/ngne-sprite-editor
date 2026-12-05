import { createStore } from "zustand/vanilla";
import type { StoreApi } from "zustand/vanilla";
import { defaultCombinedSettings } from "../../core/combinedExport";
import type { CombinedSettings } from "../../core/combinedExport";
import { MAX_ATLAS_EXTRUDE, MAX_ATLAS_PADDING } from "../../core/export";
import { browserStorage, readJson, writeItem } from "@ngne/editor-ui/platform";
import type { KeyValueStorage } from "@ngne/editor-ui/platform";

// The settings of the combined export (SPEC §9.8): the app's, kept in `localStorage` under a
// key of their own, never in a document. A document's `ExportSettings` keeps its layouts; the
// list of sprites is not kept at all and is chosen again for each export. Preferences →
// Restore defaults leaves these as they are.

export const COMBINED_SETTINGS_KEY = "ngne-sprite-editor.combined-export";
/** Raised when the meaning of a stored value changes; another version falls back to defaults. */
export const COMBINED_SETTINGS_VERSION = 1;
/** Longest bundle name kept, in characters; its slug is cut to 64 anyway (SPEC §9.1). */
export const MAX_COMBINED_NAME_LENGTH = 200;

/** A change of the settings: any of the values, and any of the file switches. */
export type CombinedSettingsPatch = Partial<Omit<CombinedSettings, "files">> & {
    files?: Partial<CombinedSettings["files"]>;
};

function isRecord(value: unknown): value is Record<string, unknown> {
    return typeof value === "object" && value !== null && !Array.isArray(value);
}

function inRange(value: unknown, max: number): value is number {
    return typeof value === "number" && Number.isInteger(value) && value >= 0 && value <= max;
}

const ASEPRITE_FORMS: ReadonlySet<unknown> = new Set(["none", "array", "hash"]);

/**
 * The settings in a stored value, `{ version, values }`: each valid field kept, each other
 * one the default. Anything else, or another version, gives the defaults.
 */
export function parseCombinedSettings(stored: unknown): CombinedSettings {
    const defaults = defaultCombinedSettings();
    if (!isRecord(stored) || stored.version !== COMBINED_SETTINGS_VERSION) return defaults;
    const values = isRecord(stored.values) ? stored.values : {};
    const files = isRecord(values.files) ? values.files : {};
    const name = values.name;
    const flag = (value: unknown, fallback: boolean) =>
        typeof value === "boolean" ? value : fallback;
    return {
        name:
            typeof name === "string" && name.length <= MAX_COMBINED_NAME_LENGTH
                ? name
                : defaults.name,
        padding: inRange(values.padding, MAX_ATLAS_PADDING) ? values.padding : defaults.padding,
        extrude: inRange(values.extrude, MAX_ATLAS_EXTRUDE) ? values.extrude : defaults.extrude,
        trim: flag(values.trim, defaults.trim),
        mergeDuplicates: flag(values.mergeDuplicates, defaults.mergeDuplicates),
        files: {
            spritesTs: flag(files.spritesTs, defaults.files.spritesTs),
            previewConfig: flag(files.previewConfig, defaults.files.previewConfig),
            asepriteJson: ASEPRITE_FORMS.has(files.asepriteJson)
                ? (files.asepriteJson as CombinedSettings["files"]["asepriteJson"])
                : defaults.files.asepriteJson,
        },
    };
}

/** The settings once `patch` is applied, or null when a value of it is out of range. */
export function patchedCombinedSettings(
    settings: CombinedSettings,
    patch: CombinedSettingsPatch,
): CombinedSettings | null {
    const next = { ...settings, ...patch, files: { ...settings.files, ...patch.files } };
    const valid = parseCombinedSettings({ version: COMBINED_SETTINGS_VERSION, values: next });
    return JSON.stringify(valid) === JSON.stringify(next) ? valid : null;
}

export interface CombinedSettingsStore {
    /** The settings as a store, for the dialog. */
    readonly values: StoreApi<CombinedSettings>;
    /** Applies a patch and keeps the result; false, changing nothing, when it is invalid. */
    set(patch: CombinedSettingsPatch): boolean;
}

/** The settings kept in `storage`; `null` keeps them in memory only. */
export function createCombinedSettingsStore(
    storage: KeyValueStorage | null,
): CombinedSettingsStore {
    const values = createStore<CombinedSettings>(() =>
        parseCombinedSettings(readJson(storage, COMBINED_SETTINGS_KEY)),
    );
    return {
        values,
        set(patch) {
            const next = patchedCombinedSettings(values.getState(), patch);
            if (!next) return false;
            values.setState(next, true);
            writeItem(
                storage,
                COMBINED_SETTINGS_KEY,
                JSON.stringify({ version: COMBINED_SETTINGS_VERSION, values: next }),
            );
            return true;
        },
    };
}

/** The app's combined export settings, in the page's `localStorage`. */
export const combinedSettings = createCombinedSettingsStore(browserStorage());
