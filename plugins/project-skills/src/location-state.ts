import { z } from "zod";
import { normalizeLocations, parseLocationList } from "./locations.ts";

/**
 * Which skill locations each project uses. Locations are normalized paths
 * (see `normalizeLocation`). A project listed in `projects` uses exactly its
 * list, even when empty; any other project uses `defaultLocations`.
 */
export interface LocationState {
  defaultLocations: string[];
  projects: Record<string, string[]>;
  /** Project last chosen on the settings page, so it opens there next time. */
  lastProjectId: string | null;
}

export const EMPTY_LOCATION_STATE: LocationState = {
  defaultLocations: [],
  projects: {},
  lastProjectId: null,
};

export const locationStateSchema = z.object({
  defaultLocations: z.array(z.string()),
  projects: z.record(z.string().min(1), z.array(z.string())),
  lastProjectId: z.string().nullable(),
});

/** Reads stored state; anything malformed reads as empty. */
export function parseLocationState(value: unknown): LocationState {
  const parsed = locationStateSchema.safeParse(value);
  return parsed.success ? parsed.data : EMPTY_LOCATION_STATE;
}

export interface ProjectLocationChoice {
  locations: string[];
  /** `project` when the project has its own list, else `default`. */
  source: "project" | "default";
}

export function locationsForProject(state: LocationState, projectId: string): ProjectLocationChoice {
  const own = Object.hasOwn(state.projects, projectId) ? state.projects[projectId] : undefined;
  return own === undefined
    ? { locations: [...state.defaultLocations], source: "default" }
    : { locations: [...own], source: "project" };
}

/**
 * Every location any project or the default uses, in priority order: the
 * defaults first, then each project's list (projects by id). When two
 * locations hold a skill with the same name, the earlier one wins.
 */
export function allLocations(state: LocationState): string[] {
  const ordered = [...state.defaultLocations];
  for (const projectId of Object.keys(state.projects).sort()) {
    for (const location of state.projects[projectId] ?? []) {
      if (!ordered.includes(location)) ordered.push(location);
    }
  }
  return ordered;
}

/** Sets a project's own list, or with `null` returns it to the default. */
export function setProjectLocations(
  state: LocationState,
  projectId: string,
  locations: readonly string[] | null,
  homeDir: string,
): LocationState {
  const projects = { ...state.projects };
  if (locations === null) {
    delete projects[projectId];
  } else {
    projects[projectId] = normalizeLocations(locations, homeDir);
  }
  return { ...state, projects };
}

export function setDefaultLocations(
  state: LocationState,
  locations: readonly string[],
  homeDir: string,
): LocationState {
  return { ...state, defaultLocations: normalizeLocations(locations, homeDir) };
}

/** Adds a location to a project. A project on the default starts from the default list. */
export function addProjectLocation(
  state: LocationState,
  projectId: string,
  location: string,
  homeDir: string,
): LocationState {
  const current = locationsForProject(state, projectId).locations;
  return setProjectLocations(state, projectId, [...current, location], homeDir);
}

/** Removes a location from a project. A project on the default starts from the default list. */
export function removeProjectLocation(
  state: LocationState,
  projectId: string,
  location: string,
): LocationState {
  const current = locationsForProject(state, projectId).locations;
  return {
    ...state,
    projects: { ...state.projects, [projectId]: current.filter((entry) => entry !== location) },
  };
}

/** Drops a location from the default list and from every project. */
export function forgetLocation(state: LocationState, location: string): LocationState {
  return {
    ...state,
    defaultLocations: state.defaultLocations.filter((entry) => entry !== location),
    projects: Object.fromEntries(
      Object.entries(state.projects).map(([projectId, locations]) => [
        projectId,
        locations.filter((entry) => entry !== location),
      ]),
    ),
  };
}

/** Settings stored by version 0.1.0, before locations moved out of the settings form. */
export interface LegacySettings {
  locations: string;
  defaultLocations: string;
  projectLocations: string;
}

export function hasLegacySettings(legacy: LegacySettings): boolean {
  return (
    legacy.locations.trim() !== "" ||
    legacy.defaultLocations.trim() !== "" ||
    !["", "{}"].includes(legacy.projectLocations.trim())
  );
}

/**
 * Converts 0.1.0 settings. Back then a project's picks named entries of the
 * global `locations` list, and picks outside that list were ignored; this
 * keeps exactly the locations each project was using, as normalized paths.
 */
export function migrateLegacySettings(legacy: LegacySettings, homeDir: string): LocationState {
  const configured = new Set(parseLocationList(legacy.locations));
  const known = (locations: readonly string[]) =>
    normalizeLocations(locations.filter((location) => configured.has(location)), homeDir);

  let picks: Record<string, unknown> = {};
  try {
    const parsed: unknown = JSON.parse(legacy.projectLocations);
    if (parsed !== null && typeof parsed === "object" && !Array.isArray(parsed)) {
      picks = parsed as Record<string, unknown>;
    }
  } catch {
    picks = {};
  }

  const projects: Record<string, string[]> = {};
  for (const [projectId, locations] of Object.entries(picks)) {
    if (!Array.isArray(locations)) continue;
    projects[projectId] = known(locations.filter((entry): entry is string => typeof entry === "string"));
  }
  return {
    defaultLocations: known(parseLocationList(legacy.defaultLocations)),
    projects,
    lastProjectId: null,
  };
}
