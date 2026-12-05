import type { CombinedExportRequest } from "../../app/export/combinedDialog";
import { commandDialog } from "@ngne/editor-ui/messages";
import { CombinedExportDialog } from "./CombinedExportDialog";

/** The dialog of Export Combined Atlas… (SPEC §9.8), shown by the dialog host. */
export const commandDialogs = [
    commandDialog<CombinedExportRequest>(
        "export-combined",
        "Export combined atlas",
        CombinedExportDialog,
    ),
];
