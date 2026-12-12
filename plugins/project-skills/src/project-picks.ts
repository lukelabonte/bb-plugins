import { z } from "zod";

/**
 * Which locations each project uses, keyed by project id (`proj_…`). A
 * project with an entry uses exactly those locations, even when the list is
 * empty. A project without an entry uses the default locations.
 */
export type ProjectPicks = Record<string, string[]>;

export const projectPicksSchema = z.record(
  z.string().min(1),
  z.array(z.string().min(1)),
);

/** Validates the raw `projectLocations` setting for the settings page and CLI. */
export const projectPicksSettingSchema = z.string().refine((value) => {
  try {
    return projectPicksSchema.safeParse(JSON.parse(value)).success;
  } catch {
    return false;
  }
}, 'Must be a JSON object like {"proj_abc123": ["~/skills/ios"]}');

/** Parses the stored setting; an invalid value reads as no picks. */
export function parseProjectPicks(rawValue: string): ProjectPicks {
  try {
    const parsed = projectPicksSchema.safeParse(JSON.parse(rawValue));
    return parsed.success ? parsed.data : {};
  } catch {
    return {};
  }
}

export function formatProjectPicks(picks: ProjectPicks): string {
  const sorted = Object.fromEntries(
    Object.entries(picks).sort(([a], [b]) => a.localeCompare(b)),
  );
  return JSON.stringify(sorted, null, 2);
}

export interface ProjectLocationChoice {
  /** Configured locations this project uses, in configured order. */
  locations: string[];
  /** `project` when the project has its own pick, else `default`. */
  source: "project" | "default";
}

/**
 * Resolves the locations a project uses. Entries that are no longer in the
 * configured `locations` list are ignored.
 */
export function locationsForProject(args: {
  projectId: string;
  picks: ProjectPicks;
  defaultLocations: readonly string[];
  configuredLocations: readonly string[];
}): ProjectLocationChoice {
  const own = Object.hasOwn(args.picks, args.projectId)
    ? args.picks[args.projectId]
    : undefined;
  const chosen = new Set(own ?? args.defaultLocations);
  return {
    locations: args.configuredLocations.filter((location) => chosen.has(location)),
    source: own === undefined ? "default" : "project",
  };
}

/**
 * Adds a location to a project's pick. A project still on the default starts
 * from the default locations, so `use` never silently drops them.
 */
export function addProjectLocation(args: {
  picks: ProjectPicks;
  projectId: string;
  location: string;
  defaultLocations: readonly string[];
}): ProjectPicks {
  const current = args.picks[args.projectId] ?? [...args.defaultLocations];
  if (current.includes(args.location)) {
    return { ...args.picks, [args.projectId]: current };
  }
  return { ...args.picks, [args.projectId]: [...current, args.location] };
}

/** Removes a location from a project's pick, starting from the default if needed. */
export function removeProjectLocation(args: {
  picks: ProjectPicks;
  projectId: string;
  location: string;
  defaultLocations: readonly string[];
}): ProjectPicks {
  const current = args.picks[args.projectId] ?? [...args.defaultLocations];
  return {
    ...args.picks,
    [args.projectId]: current.filter((entry) => entry !== args.location),
  };
}

/** Drops a location from every project's pick, for `locations remove`. */
export function forgetLocation(picks: ProjectPicks, location: string): ProjectPicks {
  return Object.fromEntries(
    Object.entries(picks).map(([projectId, locations]) => [
      projectId,
      locations.filter((entry) => entry !== location),
    ]),
  );
}
