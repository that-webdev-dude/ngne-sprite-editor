import { X } from "lucide-react";
import { useEffect, useId, useMemo, useState } from "react";
import { useStore } from "zustand";
import type { CombinedExportRequest, CombinedSource } from "../../app/export/combinedDialog";
import { combinedPreview } from "../../app/export/combinedPreview";
import { fileWorkflows } from "../../app/file/workflows";
import { useSessions } from "../../app/state/sessions";
import { documentTabs } from "../../app/tabs/tabLabel";
import { MAX_COMBINED_NAME_LENGTH } from "../../app/export/combinedSettings";
import type { SpriteDoc } from "../../core/model";
import { Button, Dialog, Icon, IconButton, Select } from "@ngne/editor-ui/primitives";
import type { SelectOption } from "@ngne/editor-ui/primitives";
import { DestinationRow, ExportResult, FileSwitches, PackOptionRows, Section } from "./exportParts";
import "./export.css";
import "./combined.css";

/** One row of the sprite list, as the dialog shows it. */
interface SpriteRow {
    key: string;
    /** The file's name, or the open document's tab label. */
    label: string;
    /** "Open document", with "unsaved edits" when it has some; null for a file. */
    marker: string | null;
    /** The document, or null for an open document closed meanwhile. */
    doc: SpriteDoc | null;
}

/**
 * The Export Combined Atlas dialog (DESIGN §7; SPEC §9.8): on the left the bundle's name, the
 * sprites (project files read as saved, open documents as they are open), the packing
 * options, the files and where the bundle goes; on the right what they make, as the export
 * makes it: the atlas, the files with their sizes, the final frame and animation IDs,
 * warnings, or the error that keeps the sprites from being exported. Settings apply at once
 * and are the app's; the list is not kept. Close exports nothing, Export writes the bundle.
 */
export function CombinedExportDialog({ request }: { request: CombinedExportRequest }) {
    const state = useStore(request.state);
    const settings = useStore(request.settings);
    const documents = useSessions((sessions) => sessions.documents);
    // The tabs' labels and unsaved markers, made again only when the documents change.
    const tabs = useMemo(() => documentTabs({ documents }, fileWorkflows), [documents]);
    const nameId = useId();

    const rows = useMemo(
        () =>
            state.sources.map((source: CombinedSource): SpriteRow => {
                if (source.kind === "file") {
                    return {
                        key: source.key,
                        label: source.fileName,
                        marker: null,
                        doc: source.doc,
                    };
                }
                const open = documents.find((entry) => entry.id === source.documentId);
                const tab = tabs.find((entry) => entry.id === source.documentId);
                const marker = tab?.dirty ? "Open document · unsaved edits" : "Open document";
                return {
                    key: source.key,
                    label: tab?.label ?? "Closed document",
                    marker,
                    doc: open?.session.doc ?? null,
                };
            }),
        [state.sources, documents, tabs],
    );
    const docs = useMemo(() => rows.map((row) => row.doc), [rows]);
    const preview = useMemo(() => {
        const present = docs.filter((doc): doc is SpriteDoc => doc !== null);
        if (present.length < docs.length) return null;
        return combinedPreview(present, settings);
    }, [docs, settings]);
    const slugs = preview?.bundle?.plan.sprites.map((sprite) => sprite.slug) ?? [];

    const addable: SelectOption<string>[] = tabs
        .filter(
            (tab) =>
                !state.sources.some(
                    (source) => source.kind === "open" && source.documentId === tab.id,
                ),
        )
        .map((tab) => ({ value: tab.id, label: tab.label }));
    const [picked, setPicked] = useState<string>("");
    const chosen = addable.some((option) => option.value === picked)
        ? picked
        : (addable[0]?.value ?? "");

    // An open document of the list was closed: it leaves the list.
    useEffect(() => {
        for (const row of rows) if (!row.doc) request.remove(row.key);
    }, [rows, request]);

    const result = preview ?? {
        made: null,
        error: "A document of the list was closed.",
        files: [],
        frameIds: [],
        animationIds: [],
        warnings: [],
    };
    const name = preview?.name ?? "";

    return (
        <Dialog
            open
            size="large"
            onOpenChange={(open) => {
                if (!open) request.answer(null);
            }}
            title="Export combined atlas"
            className="export-dialog"
            actions={
                <>
                    <Button onClick={() => request.answer(null)}>Close</Button>
                    <Button
                        variant="primary"
                        disabled={!preview?.bundle || state.destination.choosing || state.reading}
                        onClick={() => request.answer(true)}
                    >
                        Export
                    </Button>
                </>
            }
        >
            <div className="export-dialog__columns">
                <div className="export-dialog__form">
                    <label className="ui-field__label export-dialog__label" htmlFor={nameId}>
                        Name
                    </label>
                    <input
                        id={nameId}
                        className="combined-export__name"
                        type="text"
                        autoComplete="off"
                        spellCheck={false}
                        maxLength={MAX_COMBINED_NAME_LENGTH}
                        value={settings.name}
                        onChange={(event) => request.setSettings({ name: event.target.value })}
                        data-combined-name=""
                    />
                    <Section label="Sprites">
                        {rows.length > 0 ? (
                            <ul
                                className="combined-export__sprites"
                                aria-label="Sprites"
                                data-combined-sprites=""
                            >
                                {rows.map((row, index) => (
                                    <li key={row.key} data-combined-sprite={row.key}>
                                        <span className="combined-export__sprite-name">
                                            {row.label}
                                        </span>
                                        {row.marker ? (
                                            <span className="combined-export__marker">
                                                {row.marker}
                                            </span>
                                        ) : null}
                                        <span className="combined-export__detail">
                                            {row.doc
                                                ? `${row.doc.width} × ${row.doc.height} · ` +
                                                  `${row.doc.frames.length} ` +
                                                  (row.doc.frames.length === 1 ? "frame" : "frames")
                                                : ""}
                                            {slugs[index] ? ` · ${slugs[index]}` : ""}
                                        </span>
                                        <IconButton
                                            label={`Remove ${row.label}`}
                                            onClick={() => request.remove(row.key)}
                                        >
                                            <Icon icon={X} />
                                        </IconButton>
                                    </li>
                                ))}
                            </ul>
                        ) : (
                            <span className="combined-export__empty">No sprites yet</span>
                        )}
                        <div className="export-dialog__row">
                            <Button disabled={state.reading} onClick={() => request.addFiles()}>
                                {state.reading ? "Reading…" : "Add files…"}
                            </Button>
                        </div>
                        <div className="export-dialog__row">
                            <Select
                                label="Open document"
                                hideLabel
                                value={chosen}
                                onChange={setPicked}
                                options={addable}
                                disabled={addable.length === 0}
                            />
                            <Button
                                disabled={chosen === ""}
                                onClick={() => request.addOpenDocument(chosen)}
                            >
                                Add open document
                            </Button>
                        </div>
                        {state.unreadable.length > 0 ? (
                            <ul className="combined-export__unreadable" data-combined-unreadable="">
                                {state.unreadable.map((line) => (
                                    <li key={line}>{line}</li>
                                ))}
                            </ul>
                        ) : null}
                    </Section>
                    <Section label="Atlas">
                        <span className="combined-export__layout">Layout: packed</span>
                        <PackOptionRows values={settings} set={request.setSettings} />
                    </Section>
                    <Section label="Files">
                        <FileSwitches
                            name={name}
                            files={settings.files}
                            set={(files) => request.setSettings({ files })}
                        />
                    </Section>
                    <Section label="Destination">
                        <DestinationRow
                            destination={state.destination}
                            name={name}
                            chooseFolder={() => request.chooseFolder()}
                        />
                    </Section>
                </div>
                <ExportResult result={{ ...result, made: preview?.bundle ?? null }} />
            </div>
        </Dialog>
    );
}
