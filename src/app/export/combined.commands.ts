import type { CommandSpec } from "@ngne/editor-ui/commands";
import { combinedExport } from "./combinedExport";

// Export Combined Atlas… (SPEC §9.8): a File menu item after Export GIF…, without a key. A
// file operation: enabled while no other one runs, with or without an open document, since
// its sprites can all be project files.

export const commands: CommandSpec[] = [
    {
        id: "file.exportCombinedAtlas",
        title: "Export Combined Atlas…",
        menuPath: ["File"],
        menuOrder: 460,
        enabled: () => combinedExport.canExport(),
        run: async () => void (await combinedExport.exportCombined()),
    },
];
