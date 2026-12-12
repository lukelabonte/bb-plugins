import path from "node:path";
import { allLocations, locationsForProject, type LocationState } from "./location-state.ts";
import type { LastSync } from "./project-skills-service.ts";
import type { LocationInfo, Overview } from "./rpc-contract.ts";
import { skillNamesForLocations, type SkillIndex } from "./skill-index.ts";

export interface ProjectSummary {
  id: string;
  name: string;
}

/** Everything the settings page shows, from the current state and last scan. */
export function buildOverview(args: {
  state: LocationState;
  index: SkillIndex;
  projects: readonly ProjectSummary[];
  lastSync: LastSync | null;
  autoDiscover: boolean;
  server: { hostname: string; platform: string };
}): Overview {
  const { state, index } = args;
  const winnerByName = new Map(index.skills.map((skill) => [skill.name, skill.location]));

  const locations = allLocations(state).map((location): LocationInfo => {
    const scan = index.locations.find((entry) => entry.location === location);
    return {
      location,
      absolutePath: scan?.absolutePath ?? location,
      state: scan?.state ?? "missing",
      skills: index.skills.filter((skill) => skill.location === location).map((skill) => skill.name).sort(),
      hidden: index.shadowed
        .filter((skill) => skill.location === location)
        .map((skill) => ({ name: skill.name, by: winnerByName.get(skill.name) ?? "another location" })),
      skipped: index.rejected
        .filter((entry) => entry.location === location)
        .map((entry) => ({ name: path.basename(entry.folderPath), reason: entry.reason })),
    };
  });

  return {
    projects: args.projects.map((project) => {
      const choice = locationsForProject(state, project.id);
      return {
        id: project.id,
        name: project.name,
        source: choice.source,
        locations: choice.locations,
        skills: skillNamesForLocations(index, choice.locations),
      };
    }),
    defaultLocations: [...state.defaultLocations],
    locations,
    lastProjectId: state.lastProjectId,
    lastSync:
      args.lastSync === null
        ? null
        : { at: args.lastSync.at, error: args.lastSync.error, verifiedByBb: args.lastSync.verifiedByBb },
    autoDiscover: args.autoDiscover,
    server: args.server,
  };
}
