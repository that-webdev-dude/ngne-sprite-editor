import { useEffect, useMemo } from "react";
import { useStore } from "zustand";
import type { ExportDialogRequest } from "../../app/export/dialogs";
import { previewOf } from "../../app/export/exportPreview";
import type { ExportSettingsPatch } from "../../app/export/settingsPatch";
import { useSessions } from "../../app/state/sessions";
import type { ExportSettings } from "../../core/model";
import type { Pivot } from "../../core/sprite";
import { Button, Dialog, NumberField, Select, Toggle } from "@ngne/editor-ui/primitives";
import type { SegmentedOption, SelectOption } from "@ngne/editor-ui/primitives";
import { PivotGrid } from "../sprite/PivotGrid";
import {
    DestinationRow,
    ExportResult,
    FileSwitches,
    PackOptionRows,
    Section,
    Segments,
} from "./exportParts";
import "./export.css";

const LAYOUTS: readonly SegmentedOption<ExportSettings["layout"]>[] = [
    { value: "grid", label: "Grid" },
    { value: "row", label: "Row" },
    { value: "column", label: "Column" },
];
/** As in Sprite properties: hundredths by arrow key, four decimals typed (SE-034). */
const PIVOT_RANGE = { min: 0, max: 1, step: 0.01, precision: 4 };
/** The value of the Frames select for "all frames"; a tag is `tag:<id>`. */
const ALL_FRAMES = "all";

/**
 * The Export dialog (DESIGN §7; SE-052): the bundle options of SPEC §9.4, the optional files,
 * the frames (all or one tag), the pivot, where the bundle goes and "Export on save" on the
 * left; on the right the result of these settings, made as the export makes it: the atlas
 * with its rectangles, the files with their sizes, the frame and animation IDs, warnings, or
 * the message of the error that keeps the document from being exported. A change applies at
 * once (the settings are saved with the document; the pivot is an undo step); Close keeps
 * them, Export writes the bundle.
 */
export function ExportDialog({ request }: { request: ExportDialogRequest }) {
    const document = useSessions(
        (state) => state.documents.find((entry) => entry.id === request.documentId) ?? null,
    );
    const destination = useStore(request.destination);
    const preview = useMemo(() => (document ? previewOf(document) : null), [document]);

    // The document was closed under the dialog: nothing is left to export.
    useEffect(() => {
        if (!document) request.answer(null);
    }, [document, request]);
    if (!document || !preview) return null;

    const { doc } = document.session;
    const settings = doc.exportSettings;
    const set = (patch: ExportSettingsPatch) => void request.setSettings(patch);
    const setPivot = (patch: Partial<Pivot>) => request.setPivot({ ...doc.pivot, ...patch });

    const frameOptions: SelectOption<string>[] = [
        { value: ALL_FRAMES, label: "All frames" },
        ...doc.tags.map((tag) => {
            const from = doc.frames.findIndex((frame) => frame.id === tag.fromFrameId) + 1;
            const to = doc.frames.findIndex((frame) => frame.id === tag.toFrameId) + 1;
            return { value: `tag:${tag.id}`, label: `${tag.name} (${from}–${to})` };
        }),
    ];
    const frames = settings.frames === "all" ? ALL_FRAMES : `tag:${settings.frames.tagId}`;
    const choosing = destination.choosing;

    return (
        <Dialog
            open
            size="large"
            onOpenChange={(open) => {
                if (!open) request.answer(null);
            }}
            title="Export"
            className="export-dialog"
            actions={
                <>
                    <Button onClick={() => request.answer(null)}>Close</Button>
                    <Button
                        variant="primary"
                        disabled={preview.error !== null || choosing}
                        onClick={() => request.answer(true)}
                    >
                        Export
                    </Button>
                </>
            }
        >
            <div className="export-dialog__columns">
                <div className="export-dialog__form">
                    <Section label="Frames">
                        <Select
                            label="Frames"
                            hideLabel
                            value={frames}
                            onChange={(value) =>
                                set({
                                    frames:
                                        value === ALL_FRAMES
                                            ? "all"
                                            : { tagId: value.slice("tag:".length) },
                                })
                            }
                            options={frameOptions}
                        />
                    </Section>
                    <Section label="Atlas">
                        <div className="export-dialog__row">
                            <Segments
                                label="Layout"
                                value={settings.layout}
                                onChange={(layout) => set({ layout })}
                                options={LAYOUTS}
                            />
                        </div>
                        <PackOptionRows values={settings} set={set} />
                    </Section>
                    <Section label="Pivot">
                        <div className="export-dialog__row">
                            <PivotGrid
                                label="Pivot presets"
                                value={doc.pivot}
                                onChange={(pivot) => request.setPivot(pivot)}
                            />
                            <NumberField
                                label="X"
                                value={doc.pivot.x}
                                onChange={(x) => setPivot({ x })}
                                {...PIVOT_RANGE}
                            />
                            <NumberField
                                label="Y"
                                value={doc.pivot.y}
                                onChange={(y) => setPivot({ y })}
                                {...PIVOT_RANGE}
                            />
                        </div>
                    </Section>
                    <Section label="Files">
                        <FileSwitches
                            name={preview.name}
                            files={settings.files}
                            set={(files) => set({ files })}
                        />
                    </Section>
                    <Section label="Destination">
                        <DestinationRow
                            destination={destination}
                            name={preview.name}
                            chooseFolder={() => request.chooseFolder()}
                        />
                        <div className="export-dialog__row">
                            <Toggle
                                label="Export on save"
                                showLabel
                                pressed={settings.exportOnSave}
                                onPressedChange={(on) => set({ exportOnSave: on })}
                            />
                        </div>
                    </Section>
                </div>

                <ExportResult
                    result={{
                        ...preview,
                        made: preview.bundle,
                    }}
                />
            </div>
        </Dialog>
    );
}
