import { useEffect, useMemo, useState } from "react";
import { useBbContext } from "@get-bb/plugin-sdk/app";
import type { Overview } from "../src/rpc-contract.ts";
import { Button } from "@/components/ui/button";
import { Icon } from "@/components/ui/icon";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  SETTINGS_INLINE_SELECT_CLASS,
  SettingsList,
  SettingsListItem,
  SettingsListMessage,
} from "@/components/ui/settings-section";
import { countLabel, errorMessage, timeAgo } from "./format.ts";
import { LocationsEditor } from "./LocationsEditor.tsx";
import { useOverview } from "./use-overview.ts";

export function ProjectSkillsSettings() {
  const { rpc, overview, loadError, refetch, mutate } = useOverview();
  const context = useBbContext();
  const [projectId, setProjectId] = useState<string | null>(null);
  const [rescanning, setRescanning] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);

  // Open on the project used last, else the one in view, else the first.
  useEffect(() => {
    if (overview === null || projectId !== null) return;
    const ids = overview.projects.map((project) => project.id);
    const preferred = [overview.lastProjectId, context.projectId].find(
      (id): id is string => id !== null && ids.includes(id),
    );
    setProjectId(preferred ?? ids[0] ?? null);
  }, [overview, projectId, context.projectId]);

  const infoByLocation = useMemo(
    () => new Map((overview?.locations ?? []).map((info) => [info.location, info])),
    [overview],
  );

  if (overview === null) {
    return (
      <SettingsList>
        {loadError === null ? (
          <SettingsListMessage>Loading skill locations…</SettingsListMessage>
        ) : (
          <SettingsListMessage tone="error">
            Couldn't load skill locations: {loadError}{" "}
            <button type="button" className="underline" onClick={refetch}>
              Try again
            </button>
          </SettingsListMessage>
        )}
      </SettingsList>
    );
  }

  const project = overview.projects.find((entry) => entry.id === projectId) ?? null;
  const ownListCount = overview.projects.filter((entry) => entry.source === "project").length;
  const skillCount = overview.locations.reduce((total, info) => total + info.skills.length, 0);

  async function run(action: () => Promise<void>) {
    setActionError(null);
    try {
      await action();
    } catch (cause) {
      setActionError(errorMessage(cause));
    }
  }

  const setOwnLocations = (id: string, locations: string[] | null) =>
    mutate(
      (current) => withProjectLocations(current, id, locations),
      () => rpc.call("setProjectLocations", { projectId: id, locations }),
    );

  return (
    <div className="space-y-6">
      <SettingsList title="Status">
        <SettingsListItem
          title="Last scan"
          meta={[
            overview.lastSync === null ? "not yet" : timeAgo(overview.lastSync.at),
            countLabel(overview.locations.length, "location"),
            countLabel(skillCount, "skill"),
            `${countLabel(ownListCount, "project")} with their own list`,
          ]}
          error={overview.lastSync?.error ?? actionError ?? undefined}
          description={
            <>
              Paths are folders on <strong>{overview.server.hostname}</strong>, the machine running the bb server. The
              plugin rescans every minute. Agents get the new skills when their session next starts.
            </>
          }
          control={
            <Button
              variant="outline"
              size="sm"
              disabled={rescanning}
              onClick={() => {
                setRescanning(true);
                void run(() => mutate((current) => current, () => rpc.call("rescan"))).finally(() =>
                  setRescanning(false),
                );
              }}
            >
              <Icon name="RefreshCw" className="size-3.5" aria-hidden />
              {rescanning ? "Scanning…" : "Rescan now"}
            </Button>
          }
        />
        <SettingsListMessage>
          Known limit: bb's / menu and Skills page list every skill from this plugin in every project. Agents only get
          the skills from their own project's locations.
        </SettingsListMessage>
      </SettingsList>

      <SettingsList
        title="Project"
        description="Pick a project, then choose the folders its agents get skills from."
      >
        {overview.projects.length === 0 ? (
          <SettingsListMessage>No projects yet. Add a project in bb, then come back here.</SettingsListMessage>
        ) : (
          <>
            <SettingsListItem
              title="Project"
              control={
                <Select
                  value={projectId ?? undefined}
                  onValueChange={(id) => {
                    setProjectId(id);
                    void rpc.call("rememberProject", { projectId: id }).catch(() => undefined);
                  }}
                >
                  <SelectTrigger className={SETTINGS_INLINE_SELECT_CLASS} aria-label="Project">
                    <SelectValue placeholder="Choose a project" />
                  </SelectTrigger>
                  <SelectContent align="end">
                    {overview.projects.map((entry) => (
                      <SelectItem key={entry.id} value={entry.id}>
                        {entry.name}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              }
            />
            {project === null ? null : (
              <>
                <SettingsListItem
                  title="Skills come from"
                  description={
                    project.source === "default"
                      ? "This project uses the default locations below. Choose its own list to pick folders just for it."
                      : "Switching to the default locations forgets this project's own list."
                  }
                  control={
                    <Select
                      value={project.source}
                      onValueChange={(source) =>
                        void run(() =>
                          setOwnLocations(project.id, source === "default" ? null : [...overview.defaultLocations]),
                        )
                      }
                    >
                      <SelectTrigger className={SETTINGS_INLINE_SELECT_CLASS} aria-label="Skills come from">
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent align="end">
                        <SelectItem value="project">Its own locations</SelectItem>
                        <SelectItem value="default">Default locations</SelectItem>
                      </SelectContent>
                    </Select>
                  }
                />
                <LocationsEditor
                  key={project.id}
                  locations={project.locations}
                  infoByLocation={infoByLocation}
                  editable={project.source === "project"}
                  emptyText={
                    project.source === "project"
                      ? "No locations yet. Add a folder below, so this project's agents get its skills."
                      : "The default list is empty, so this project gets no skills from this plugin."
                  }
                  addLabel="Add to Project"
                  rpc={rpc}
                  hostname={overview.server.hostname}
                  onSave={(locations) => setOwnLocations(project.id, locations)}
                  onAdd={(location) =>
                    mutate(
                      (current) => withProjectLocations(current, project.id, [...project.locations, location]),
                      () => rpc.call("addProjectLocation", { projectId: project.id, location }),
                    )
                  }
                />
                <SettingsListItem
                  title="Skills this project gets"
                  meta={[countLabel(project.skills.length, "skill")]}
                  description={
                    project.skills.length > 0 ? (
                      <span className="font-mono">{project.skills.join(", ")}</span>
                    ) : (
                      "None from this plugin."
                    )
                  }
                />
              </>
            )}
          </>
        )}
      </SettingsList>

      <SettingsList
        title="Default locations"
        description="For projects without their own list. Leave it empty so new projects get nothing until you choose."
      >
        <LocationsEditor
          key="default"
          locations={overview.defaultLocations}
          infoByLocation={infoByLocation}
          editable
          emptyText="No default locations. Projects without their own list get no skills from this plugin."
          addLabel="Add to Default"
          rpc={rpc}
          hostname={overview.server.hostname}
          onSave={(locations) =>
            mutate(
              (current) => ({ ...current, defaultLocations: locations }),
              () => rpc.call("setDefaultLocations", { locations }),
            )
          }
          onAdd={(location) =>
            mutate(
              (current) => ({ ...current, defaultLocations: [...current.defaultLocations, location] }),
              () => rpc.call("setDefaultLocations", { locations: [...overview.defaultLocations, location] }),
            )
          }
        />
      </SettingsList>
    </div>
  );
}

/** Optimistic copy of the overview with one project's list replaced. */
function withProjectLocations(overview: Overview, projectId: string, locations: string[] | null): Overview {
  return {
    ...overview,
    projects: overview.projects.map((entry) =>
      entry.id !== projectId
        ? entry
        : locations === null
          ? { ...entry, source: "default", locations: [...overview.defaultLocations] }
          : { ...entry, source: "project", locations },
    ),
  };
}
