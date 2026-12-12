import { useEffect, useId, useState, type ReactNode } from "react";
import type { LocationInfo } from "../src/rpc-contract.ts";
import { Button } from "@/components/ui/button";
import { Icon } from "@/components/ui/icon";
import {
  SettingsListItem,
  SettingsListMessage,
} from "@/components/ui/settings-section";
import { Textarea } from "@/components/ui/textarea";
import { AddLocationRow } from "./AddLocationRow.tsx";
import { countLabel, errorMessage, locationsToText, textToLocations } from "./format.ts";
import type { ProjectSkillsRpc } from "./use-overview.ts";

/**
 * One list of locations: a row per location with what it holds, a text box
 * with one location per line, and an add row. Read-only lists (a project on
 * the default) show the rows only.
 */
export function LocationsEditor({
  locations,
  infoByLocation,
  editable,
  emptyText,
  addLabel,
  rpc,
  hostname,
  onSave,
  onAdd,
}: {
  locations: readonly string[];
  infoByLocation: ReadonlyMap<string, LocationInfo>;
  editable: boolean;
  emptyText: ReactNode;
  addLabel: string;
  rpc: ProjectSkillsRpc;
  hostname: string;
  onSave: (locations: string[]) => Promise<void>;
  onAdd: (location: string) => Promise<void>;
}) {
  const savedText = locationsToText(locations);
  const textareaId = useId();
  const [text, setText] = useState(savedText);
  const [dirty, setDirty] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Follow changes from elsewhere (a remove, another window) unless the user is typing.
  useEffect(() => {
    if (!dirty) setText(savedText);
  }, [savedText, dirty]);

  async function save(next: string[]) {
    setSaving(true);
    setError(null);
    try {
      await onSave(next);
      setDirty(false);
    } catch (cause) {
      setError(errorMessage(cause));
    } finally {
      setSaving(false);
    }
  }

  return (
    <>
      {locations.length === 0 ? <SettingsListMessage>{emptyText}</SettingsListMessage> : null}
      {locations.map((location) => (
        <LocationRow
          key={location}
          location={location}
          info={infoByLocation.get(location)}
          onRemove={
            editable && !saving
              ? () => void save(locations.filter((entry) => entry !== location))
              : undefined
          }
        />
      ))}
      {editable ? (
        <>
          <div role="listitem" className="space-y-2 py-2.5">
            <label className="block text-xs font-medium text-foreground" htmlFor={textareaId}>
              Locations, one per line
            </label>
            <Textarea
              id={textareaId}
              value={text}
              rows={Math.max(3, textToLocations(text).length + 1)}
              spellCheck={false}
              className="font-mono text-xs"
              placeholder="No locations yet. Type one folder path per line."
              onChange={(event) => {
                setText(event.target.value);
                setDirty(event.target.value !== savedText);
              }}
            />
            <div className="flex items-center gap-2">
              <Button size="sm" disabled={!dirty || saving} onClick={() => void save(textToLocations(text))}>
                {saving ? "Saving…" : "Save"}
              </Button>
              <Button
                size="sm"
                variant="ghost"
                disabled={!dirty || saving}
                onClick={() => {
                  setText(savedText);
                  setDirty(false);
                  setError(null);
                }}
              >
                Revert
              </Button>
              <span className="text-xs text-subtle-foreground">
                Paths are cleaned up on save: ~ is kept, trailing slashes and duplicates are dropped.
              </span>
            </div>
            {error === null ? null : <p role="alert" className="text-xs text-destructive-text">{error}</p>}
          </div>
          <AddLocationRow rpc={rpc} hostname={hostname} existing={locations} addLabel={addLabel} onAdd={onAdd} />
        </>
      ) : null}
    </>
  );
}

function LocationRow({
  location,
  info,
  onRemove,
}: {
  location: string;
  info: LocationInfo | undefined;
  onRemove: (() => void) | undefined;
}) {
  const [expanded, setExpanded] = useState(false);
  const warnings = [
    ...(info?.hidden ?? []).map((hidden) => `${hidden.name} is hidden by the same-named skill in ${hidden.by}`),
    ...(info?.skipped ?? []).map((skipped) => `${skipped.name} skipped: ${skipped.reason}`),
  ];
  const stateText =
    info === undefined
      ? "Scanning…"
      : info.state === "missing"
        ? "Folder not found"
        : info.state === "not-a-directory"
          ? "Not a folder"
          : countLabel(info.skills.length, "skill");

  return (
    <SettingsListItem
      title={<code className="font-mono text-xs">{location}</code>}
      meta={[stateText]}
      badge={warnings.length > 0 ? countLabel(warnings.length, "warning") : undefined}
      error={info !== undefined && info.state !== "ok" ? `Nothing is loaded from ${info.absolutePath}.` : undefined}
      description={
        info !== undefined && (info.skills.length > 0 || warnings.length > 0) ? (
          <div className="space-y-1">
            <button
              type="button"
              className="text-xs text-muted-foreground underline-offset-2 hover:text-foreground hover:underline"
              aria-expanded={expanded}
              onClick={() => setExpanded(!expanded)}
            >
              {expanded ? "Hide details" : "Show skills"}
            </button>
            {expanded ? (
              <>
                {info.skills.length > 0 ? <p className="font-mono">{info.skills.join(", ")}</p> : null}
                {warnings.map((warning) => (
                  <p key={warning} className="text-warning-text">{warning}</p>
                ))}
              </>
            ) : null}
          </div>
        ) : undefined
      }
      control={
        onRemove === undefined ? undefined : (
          <Button variant="ghost" size="sm" aria-label={`Remove ${location}`} onClick={onRemove}>
            <Icon name="X" className="size-3.5" aria-hidden />
          </Button>
        )
      }
    />
  );
}
