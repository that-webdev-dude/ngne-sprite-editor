import { describe, expect, it, vi } from "vitest";
import type * as NoticesModule from "@ngne/editor-ui/messages";
import type * as StorageModule from "@ngne/editor-ui/platform";
import type { KeyValueStorage } from "@ngne/editor-ui/platform";

// SE-071 (from the SE-064 review): a write to storage that fails — the store is full or the
// browser blocks it — is reported once, as an error notice (a toast in the interface), instead
// of being lost silently; for the preferences, the theme, the layout and the recent commands.

function memoryStorage(): KeyValueStorage {
    const items = new Map<string, string>();
    return {
        getItem: (key) => items.get(key) ?? null,
        setItem: (key, value) => void items.set(key, value),
        removeItem: (key) => void items.delete(key),
    };
}

/** A store that holds what it has and refuses every write, as a full one does. */
function fullStorage(): KeyValueStorage {
    const storage = memoryStorage();
    storage.setItem = () => {
        throw new DOMException("The quota has been exceeded.", "QuotaExceededError");
    };
    return storage;
}

/** Fresh modules (one report per page is module state) and the notices they send. */
async function fresh() {
    vi.resetModules();
    const notices = (await import("@ngne/editor-ui/messages")) as typeof NoticesModule;
    const storage = (await import("@ngne/editor-ui/platform")) as typeof StorageModule;
    const sent: [string, string][] = [];
    notices.notices.attachSink((kind, message) => sent.push([kind, message]));
    return { storage, sent };
}

describe("every store kept in localStorage reports a failed write once, and keeps the value", () => {
    it("the preferences", async () => {
        const { storage, sent } = await fresh();
        const { createPreferenceStore } = await import("../../src/app/preferences/preferences");
        const store = createPreferenceStore(fullStorage());
        store.set("autosave", { enabled: false });
        expect(store.get("autosave")).toEqual({ enabled: false });
        store.set("grid", { ...store.get("grid"), width: 8 });
        expect(sent).toEqual([["error", storage.STORAGE_WRITE_FAILED_MESSAGE]]);
    });

    it("the layout", async () => {
        const { storage, sent } = await fresh();
        const { createLayoutStore } = await import("../../src/app/testing/persistedNames");
        const store = createLayoutStore(fullStorage());
        store.getState().setDockWidth(300);
        expect(store.getState().dockWidth).toBe(300);
        store.getState().setBottomHeight(250);
        expect(sent).toEqual([["error", storage.STORAGE_WRITE_FAILED_MESSAGE]]);
    });

    it("one report for the page, whichever stores fail", async () => {
        const { storage, sent } = await fresh();
        const { createThemeStore } = await import("../../src/app/testing/persistedNames");
        const { createLayoutStore } = await import("../../src/app/testing/persistedNames");
        const { createRecentCommandsStore } = await import("../../src/app/testing/persistedNames");
        createThemeStore(fullStorage()).getState().setTheme("light");
        createLayoutStore(fullStorage()).getState().setDockWidth(300);
        createRecentCommandsStore(fullStorage()).getState().record("edit.undo");
        expect(sent).toEqual([["error", storage.STORAGE_WRITE_FAILED_MESSAGE]]);
    });
});
