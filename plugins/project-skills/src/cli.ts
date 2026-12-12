import {
  cliCommand,
  defineCli,
  PluginCliError,
  type PluginCliContext,
  type PluginCliRegistration,
} from "@get-bb/plugin-sdk";
import {
  formatLocationList,
  matchConfiguredLocation,
} from "./locations.ts";
import {
  addProjectLocation,
  forgetLocation,
  formatProjectPicks,
  removeProjectLocation,
} from "./project-picks.ts";
import type {
  ProjectSkillsService,
  ProjectSkillsSettings,
} from "./project-skills-service.ts";

export const CLI_NAME = "project-skills";

export interface ProjectSummary {
  id: string;
  name: string;
}

export interface CliDeps {
  service: ProjectSkillsService;
  homeDir: string;
  writeSettings: (patch: Partial<ProjectSkillsSettings>) => Promise<void>;
  listProjects: () => Promise<ProjectSummary[]>;
}

const projectOption = {
  type: "string",
  aliases: ["project-id"],
  description:
    "Project id (proj_…) or exact project name. Defaults to the project of the thread running the command.",
} as const;

const jsonOption = {
  type: "boolean",
  description: "Print machine-readable JSON",
} as const;

export function createProjectSkillsCli(deps: CliDeps): PluginCliRegistration {
  const { service } = deps;

  async function requireProject(
    value: string | undefined,
    ctx: PluginCliContext,
  ): Promise<ProjectSummary> {
    const wanted = value ?? ctx.projectId;
    if (wanted === undefined) {
      throw new PluginCliError("no project given", {
        code: "project_required",
        hint: "Add --project <proj_id or name>. Run `bb project list` to see projects.",
      });
    }
    const projects = await deps.listProjects().catch(() => []);
    const match =
      projects.find((project) => project.id === wanted) ??
      projects.find(
        (project) => project.name.toLowerCase() === wanted.toLowerCase(),
      );
    if (match !== undefined) return match;
    if (projects.length === 0 && wanted.startsWith("proj_")) {
      return { id: wanted, name: wanted };
    }
    throw new PluginCliError(`unknown project "${wanted}"`, {
      code: "project_not_found",
      hint: "Run `bb project list` to see project ids and names.",
    });
  }

  function requireLocation(query: string): string {
    const match = matchConfiguredLocation(
      query,
      service.settings.locations,
      deps.homeDir,
    );
    if (match === null) {
      throw new PluginCliError(`"${query}" is not a configured location`, {
        code: "location_not_found",
        hint: "Run `bb project-skills locations list`, or add it with `bb project-skills locations add <path>`.",
      });
    }
    return match;
  }

  function describeProject(project: ProjectSummary): string {
    const choice = service.locationsFor(project.id);
    const skills = service.skillNamesFor(project.id);
    const source = choice.source === "project" ? "its own pick" : "the default";
    return [
      `${project.name} (${project.id}) uses ${source}:`,
      ...listOrNone(choice.locations.map((location) => `  ${location}`)),
      `Skills (${skills.length}):`,
      ...listOrNone(skills.map((name) => `  ${name}`)),
    ].join("\n");
  }

  return defineCli({
    name: CLI_NAME,
    summary: "Choose which skill locations each BB project's agents get",
    commands: {
      status: cliCommand({
        summary: "Show locations, their skills, and what each project uses",
        options: { project: projectOption, json: jsonOption },
        async run(input, ctx) {
          const project =
            input.options.project !== undefined || ctx.projectId !== undefined
              ? await requireProject(input.options.project, ctx)
              : null;
          const projects = await deps.listProjects().catch(() => []);
          if (input.options.json === true) {
            return {
              exitCode: 0,
              stdout: `${JSON.stringify(statusJson(service, project, projects), null, 2)}\n`,
            };
          }
          const text = [
            statusText(service, projects, deps.homeDir),
            ...(project === null ? [] : ["", describeProject(project)]),
          ].join("\n");
          return { exitCode: 0, stdout: `${text}\n` };
        },
      }),
      sync: cliCommand({
        summary: "Rescan every location now and refresh the skill links",
        async run() {
          const report = await service.sync("cli");
          const lines = [
            `Found ${countSkills(report.index.skills.length)} in ${report.index.locations.length} locations.`,
            `Linked ${report.links.added.length}, unlinked ${report.links.removed.length}.`,
          ];
          if (!report.verifiedByBb) {
            lines.push("bb could not confirm the skill list; used the plugin's own checks.");
          }
          return { exitCode: 0, stdout: `${lines.join("\n")}\n` };
        },
      }),
      "locations list": cliCommand({
        summary: "List configured skill locations with their numbers",
        async run() {
          const lines = service.settings.locations.map(
            (location, index) => `${index + 1}. ${location}`,
          );
          return { exitCode: 0, stdout: `${listOrNone(lines).join("\n")}\n` };
        },
      }),
      "locations add": cliCommand({
        summary: "Add a folder of skills (absolute, ~/…, or relative to ~)",
        positionals: [
          {
            name: "path",
            description: "Folder that holds <skill>/SKILL.md folders, or category folders of them",
            required: true,
          },
        ],
        async run(input) {
          const location = input.positionals.path.trim();
          const existing = matchConfiguredLocation(
            location,
            service.settings.locations,
            deps.homeDir,
          );
          if (existing !== null) {
            return { exitCode: 0, stdout: `Already configured as ${existing}.\n` };
          }
          await deps.writeSettings({
            locations: formatLocationList([...service.settings.locations, location]),
          });
          const report = await service.sync("cli");
          const scan = report.index.locations.find((entry) => entry.location === location);
          const found = report.index.skills.filter((skill) => skill.location === location);
          const lines = [
            `Added ${location} (${scan?.state ?? "unknown"}, ${countSkills(found.length)}).`,
            "No project uses it yet. Run `bb project-skills use <location> --project <id>`.",
          ];
          return { exitCode: 0, stdout: `${lines.join("\n")}\n` };
        },
      }),
      "locations remove": cliCommand({
        summary: "Remove a location and drop it from every project's pick",
        positionals: [
          { name: "location", description: "Location as listed, or its number", required: true },
        ],
        async run(input) {
          const location = requireLocation(input.positionals.location);
          const { settings } = service;
          await deps.writeSettings({
            locations: formatLocationList(settings.locations.filter((entry) => entry !== location)),
            defaultLocations: formatLocationList(
              settings.defaultLocations.filter((entry) => entry !== location),
            ),
            projectLocations: formatProjectPicks(forgetLocation(settings.picks, location)),
          });
          await service.sync("cli");
          return { exitCode: 0, stdout: `Removed ${location}.\n` };
        },
      }),
      use: cliCommand({
        summary: "Give a project the skills from a location",
        positionals: [
          { name: "location", description: "Location as listed, or its number", required: true },
        ],
        options: { project: projectOption },
        async run(input, ctx) {
          const project = await requireProject(input.options.project, ctx);
          const location = requireLocation(input.positionals.location);
          const { settings } = service;
          await deps.writeSettings({
            projectLocations: formatProjectPicks(
              addProjectLocation({
                picks: settings.picks,
                projectId: project.id,
                location,
                defaultLocations: settings.defaultLocations,
              }),
            ),
          });
          await service.sync("cli");
          return { exitCode: 0, stdout: `${describeProject(project)}\n${NEW_THREAD_NOTE}\n` };
        },
      }),
      unuse: cliCommand({
        summary: "Stop giving a project the skills from a location",
        positionals: [
          { name: "location", description: "Location as listed, or its number", required: true },
        ],
        options: { project: projectOption },
        async run(input, ctx) {
          const project = await requireProject(input.options.project, ctx);
          const location = requireLocation(input.positionals.location);
          const { settings } = service;
          await deps.writeSettings({
            projectLocations: formatProjectPicks(
              removeProjectLocation({
                picks: settings.picks,
                projectId: project.id,
                location,
                defaultLocations: settings.defaultLocations,
              }),
            ),
          });
          await service.sync("cli");
          return { exitCode: 0, stdout: `${describeProject(project)}\n${NEW_THREAD_NOTE}\n` };
        },
      }),
    },
  });
}

const NEW_THREAD_NOTE =
  "Takes effect when a thread's agent session next starts (new threads, or after a restart).";

function countSkills(count: number): string {
  return count === 1 ? "1 skill" : `${count} skills`;
}

function listOrNone(lines: readonly string[]): string[] {
  return lines.length > 0 ? [...lines] : ["  (none)"];
}

function statusText(
  service: ProjectSkillsService,
  projects: readonly ProjectSummary[],
  homeDir: string,
): string {
  const { index, settings } = service;
  const nameById = new Map(projects.map((project) => [project.id, project.name]));
  const lines: string[] = ["Project Skills", "", `Locations (${settings.locations.length}):`];

  const locationLines = settings.locations.map((location, position) => {
    const scan = index.locations.find((entry) => entry.location === location);
    const count = index.skills.filter((skill) => skill.location === location).length;
    const state = scan === undefined ? "not scanned yet" : scan.state === "ok" ? countSkills(count) : scan.state;
    return `  ${position + 1}. ${location} — ${state}`;
  });
  lines.push(...listOrNone(locationLines));
  lines.push(
    `Auto-discover category folders: ${settings.autoDiscover ? "on" : "off"}`,
    "",
    "Default for projects without a pick:",
    ...listOrNone(settings.defaultLocations.map((location) => `  ${location}`)),
    "",
    "Project picks:",
    ...listOrNone(
      Object.entries(settings.picks).map(([projectId, locations]) => {
        const label = nameById.has(projectId) ? `${nameById.get(projectId)} (${projectId})` : projectId;
        return `  ${label}: ${locations.length > 0 ? locations.join(", ") : "(none)"}`;
      }),
    ),
    "",
    `Skills (${index.skills.length}):`,
    ...listOrNone(index.skills.map((skill) => `  ${skill.name} — ${skill.location}`)),
  );
  if (index.shadowed.length > 0) {
    lines.push(
      "",
      "Hidden by a same-named skill in an earlier location:",
      ...index.shadowed.map((skill) => `  ${skill.name} — ${skill.location}`),
    );
  }
  if (index.rejected.length > 0) {
    lines.push(
      "",
      "Skipped:",
      ...index.rejected.map((entry) => `  ${shortenHome(entry.folderPath, homeDir)} — ${entry.reason}`),
    );
  }
  return lines.join("\n");
}

function statusJson(
  service: ProjectSkillsService,
  project: ProjectSummary | null,
  projects: readonly ProjectSummary[],
) {
  const { index, settings } = service;
  const nameById = new Map(projects.map((entry) => [entry.id, entry.name]));
  return {
    locations: index.locations.map((scan) => ({
      location: scan.location,
      path: scan.absolutePath,
      state: scan.state,
      skills: index.skills.filter((skill) => skill.location === scan.location).map((skill) => skill.name),
    })),
    autoDiscover: settings.autoDiscover,
    defaultLocations: settings.defaultLocations,
    projectPicks: Object.entries(settings.picks).map(([projectId, locations]) => ({
      projectId,
      projectName: nameById.get(projectId) ?? null,
      locations,
    })),
    shadowed: index.shadowed,
    skipped: index.rejected,
    project:
      project === null
        ? null
        : {
            id: project.id,
            name: project.name,
            ...service.locationsFor(project.id),
            skills: service.skillNamesFor(project.id),
          },
  };
}

function shortenHome(filePath: string, homeDir: string): string {
  return filePath.startsWith(`${homeDir}/`) ? `~${filePath.slice(homeDir.length)}` : filePath;
}
