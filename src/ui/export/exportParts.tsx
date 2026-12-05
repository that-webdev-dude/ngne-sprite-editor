import { useId } from "react";
import type { ReactNode } from "react";
import type { ExportDestination } from "../../app/export/dialogs";
import type { AtlasMeta } from "../../core/export/atlasFormat";
import { MAX_ATLAS_EXTRUDE, MAX_ATLAS_PADDING } from "../../core/export/packErrors";
import type { ExportSettings } from "../../core/model";
import type { PixelBuffer } from "../../core/pixels";
import { Button, NumberField, SegmentedControl, Toggle } from "@ngne/editor-ui/primitives";
import type { SegmentedOption } from "@ngne/editor-ui/primitives";
import { AtlasThumbnail } from "./AtlasThumbnail";

// The parts the Export dialog (SE-052) and the Export Combined Atlas dialog (SPEC §9.8) both
// show (DESIGN §7): a named group of controls, the packing options, the file switches, the
// destination, and the result column.

const ASEPRITE_FORMS: readonly SegmentedOption<ExportSettings["files"]["asepriteJson"]>[] = [
    { value: "none", label: "None" },
    { value: "array", label: "Array" },
    { value: "hash", label: "Hash" },
];

/** "512 B", "1.2 KB", "3.4 MB". */
export function formatSize(bytes: number): string {
    if (bytes < 1024) return `${bytes} B`;
    if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
    return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

/** One setting: its name in the label column, its controls as a named group. */
export function Section({ label, children }: { label: string; children: ReactNode }) {
    const labelId = useId();
    return (
        <>
            <span className="ui-field__label export-dialog__label" id={labelId}>
                {label}
            </span>
            <div className="export-dialog__group" role="group" aria-labelledby={labelId}>
                {children}
            </div>
        </>
    );
}

/** A segmented control with its name before it, as the fields show theirs. */
export function Segments<Value extends string>(props: {
    label: string;
    value: Value;
    onChange(value: NoInfer<Value>): void;
    options: readonly SegmentedOption<Value>[];
}) {
    return (
        <span className="ui-field">
            <span className="ui-field__label" aria-hidden="true">
                {props.label}
            </span>
            <SegmentedControl {...props} />
        </span>
    );
}

/** The packing options of SPEC §9.4 but the layout. */
export type PackValues = Pick<ExportSettings, "padding" | "extrude" | "trim" | "mergeDuplicates">;

/** Padding and Extrude, then Trim and Merge identical frames: two rows of the Atlas group. */
export function PackOptionRows({
    values,
    set,
}: {
    values: PackValues;
    set(patch: Partial<PackValues>): void;
}) {
    return (
        <>
            <div className="export-dialog__row">
                <NumberField
                    label="Padding"
                    value={values.padding}
                    onChange={(padding) => set({ padding })}
                    unit="px"
                    min={0}
                    max={MAX_ATLAS_PADDING}
                />
                <NumberField
                    label="Extrude"
                    value={values.extrude}
                    onChange={(extrude) => set({ extrude })}
                    unit="px"
                    min={0}
                    max={MAX_ATLAS_EXTRUDE}
                />
            </div>
            <div className="export-dialog__row">
                <Toggle
                    label="Trim"
                    showLabel
                    pressed={values.trim}
                    onPressedChange={(trim) => set({ trim })}
                />
                <Toggle
                    label="Merge identical frames"
                    showLabel
                    pressed={values.mergeDuplicates}
                    onPressedChange={(merge) => set({ mergeDuplicates: merge })}
                />
            </div>
        </>
    );
}

/** The switches of the optional files, each named by its file, and the Aseprite JSON form. */
export function FileSwitches({
    name,
    files,
    set,
}: {
    name: string;
    files: ExportSettings["files"];
    set(patch: Partial<ExportSettings["files"]>): void;
}) {
    return (
        <>
            <div className="export-dialog__row">
                <Toggle
                    label={`${name}.sprites.ts`}
                    showLabel
                    pressed={files.spritesTs}
                    onPressedChange={(on) => set({ spritesTs: on })}
                />
                <Toggle
                    label={`${name}.preview.config.mjs`}
                    showLabel
                    pressed={files.previewConfig}
                    onPressedChange={(on) => set({ previewConfig: on })}
                />
            </div>
            <div className="export-dialog__row">
                <Segments
                    label="Aseprite JSON"
                    value={files.asepriteJson}
                    onChange={(form) => set({ asepriteJson: form })}
                    options={ASEPRITE_FORMS}
                />
            </div>
        </>
    );
}

/** The folder and Choose folder…, or the zip that downloads without File System Access. */
export function DestinationRow({
    destination,
    name,
    chooseFolder,
}: {
    destination: ExportDestination;
    name: string;
    chooseFolder(): void;
}) {
    return destination.mode === "folder" ? (
        <div className="export-dialog__row">
            <span className="export-dialog__destination" data-export-folder="">
                {destination.folder ?? "No folder chosen"}
            </span>
            <Button disabled={destination.choosing} onClick={() => chooseFolder()}>
                Choose folder…
            </Button>
        </div>
    ) : (
        <span className="export-dialog__destination" data-export-folder="">
            Download {name}.zip
        </span>
    );
}

/** A list of IDs under a heading. */
function IdList({ label, ids }: { label: string; ids: readonly string[] }) {
    const labelId = useId();
    return (
        <div className="export-dialog__ids">
            <span className="ui-field__label" id={labelId}>
                {label} ({ids.length})
            </span>
            <ul aria-labelledby={labelId} className="export-dialog__list">
                {ids.map((id) => (
                    <li key={id}>{id}</li>
                ))}
            </ul>
        </div>
    );
}

/** What an export of the dialog's settings makes, or why it cannot be made. */
export interface ExportResultValues {
    /** The atlas and its JSON, or null when there is an error. */
    made: { atlas: PixelBuffer; meta: AtlasMeta } | null;
    error: string | null;
    files: readonly { name: string; size: number }[];
    frameIds: readonly string[];
    animationIds: readonly string[];
    warnings: readonly string[];
}

/**
 * The result column: the atlas with its rectangles, the files with their sizes, the frame and
 * animation IDs and the warnings; or, in place of all of them, the error.
 */
export function ExportResult({ result }: { result: ExportResultValues }) {
    const filesId = useId();
    return (
        <div className="export-dialog__result" aria-live="polite">
            {result.made ? (
                <>
                    <AtlasThumbnail atlas={result.made.atlas} meta={result.made.meta} />
                    <div className="export-dialog__files">
                        <span className="ui-field__label" id={filesId}>
                            Files
                        </span>
                        <ul
                            aria-labelledby={filesId}
                            className="export-dialog__list"
                            data-export-files=""
                        >
                            {result.files.map((file) => (
                                <li key={file.name}>
                                    <span>{file.name}</span>
                                    <span className="export-dialog__size">
                                        {formatSize(file.size)}
                                    </span>
                                </li>
                            ))}
                        </ul>
                    </div>
                    <IdList label="Frame IDs" ids={result.frameIds} />
                    <IdList label="Animation IDs" ids={result.animationIds} />
                    {result.warnings.length > 0 ? (
                        <ul className="export-dialog__warnings" data-export-warnings="">
                            {result.warnings.map((warning) => (
                                <li key={warning}>{warning}</li>
                            ))}
                        </ul>
                    ) : null}
                </>
            ) : (
                <p className="export-dialog__error" role="alert" data-export-error="">
                    {result.error}
                </p>
            )}
        </div>
    );
}
