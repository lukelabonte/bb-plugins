import {
  cliCommand,
  defineCli,
  PluginCliError,
  type PluginCliContext,
  type PluginCliRegistration,
} from "@get-bb/plugin-sdk";
import {
  addProjectLocation,
  allLocations,
  forgetLocation,
  removeProjectLocation,
  setDefaultLocations,
  setProjectLocations,
} from "./location-state.ts";
import { normalizeLocation } from "./locations.ts";
import { buildOverview, type ProjectSummary } from "./overview.ts";
import type { ProjectSkillsService } from "./project-skills-service.ts";

export const CLI_NAME = "project-skills";

export interface CliDeps {
  service: ProjectSkillsService;
  homeDir: string;
  listProjects: () => Promise<ProjectSummary[]>;
  server: { hostname: string; platform: string };
}

const projectOption = {
  type: "string",
  aliases: ["project-id"],
  description:
    "Project id (proj_…) or exact project name. Defaults to the project of the thread running the command.",
} as const;

const jsonOption = { type: "boolean", description: "Print machine-readable JSON" } as const;

const locationPositional = [
  {
    name: "location",
    description: "Folder path: absolute, ~/…, or relative to your home folder, on the bb server machine",
    required: true,
  },
] as const;

const NEW_THREAD_NOTE =
  "Takes effect when a thread's agent session next starts (new threads, or after a restart).";

export function createProjectSkillsCli(deps: CliDeps): PluginCliRegistration {
  const { service, homeDir } = deps;

  async function requireProject(value: string | undefined, ctx: PluginCliContext): Promise<ProjectSummary> {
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
      projects.find((project) => project.name.toLowerCase() === wanted.toLowerCase());
    if (match !== undefined) return match;
    if (projects.length === 0 && wanted.startsWith("proj_")) return { id: wanted, name: wanted };
    throw new PluginCliError(`unknown project "${wanted}"`, {
      code: "project_not_found",
      hint: "Run `bb project list` to see project ids and names.",
    });
  }

  function requireLocation(value: string): string {
    const normalized = normalizeLocation(value, homeDir);
    if (normalized === null) {
      throw new PluginCliError("empty location", { code: "location_required" });
    }
    return normalized;
  }

  function describeProject(project: ProjectSummary): string {
    const choice = service.locationsFor(project.id);
    const skills = service.skillNamesFor(project.id);
    const source = choice.source === "project" ? "its own locations" : "the default locations";
    return [
      `${project.name} (${project.id}) uses ${source}:`,
      ...listOrNone(choice.locations.map((location) => `  ${location}`)),
      `Skills (${skills.length}):`,
      ...listOrNone(skills.map((name) => `  ${name}`)),
    ].join("\n");
  }

  async function overview() {
    return buildOverview({
      state: service.state,
      index: service.index,
      projects: await deps.listProjects().catch(() => []),
      lastSync: service.lastSync,
      autoDiscover: service.autoDiscover,
      server: deps.server,
    });
  }

  return defineCli({
    name: CLI_NAME,
    summary: "Choose which skill folders each BB project's agents get",
    commands: {
      status: cliCommand({
        summary: "Show locations, their skills, and what each project uses",
        options: { project: projectOption, json: jsonOption },
        async run(input, ctx) {
          const project =
            input.options.project !== undefined || ctx.projectId !== undefined
              ? await requireProject(input.options.project, ctx)
              : null;
          const view = await overview();
          if (input.options.json === true) {
            const selected = project === null ? null : view.projects.find((entry) => entry.id === project.id) ?? null;
            return { exitCode: 0, stdout: `${JSON.stringify({ ...view, project: selected }, null, 2)}\n` };
          }
          const lines = [
            "Project Skills",
            "",
            `Locations in use (${view.locations.length}):`,
            ...listOrNone(view.locations.map((info) => `  ${info.location} — ${describeLocationState(info.state, info.skills.length)}`)),
            `Look inside category folders: ${view.autoDiscover ? "on" : "off"}`,
            "",
            "Default for projects without their own list:",
            ...listOrNone(view.defaultLocations.map((location) => `  ${location}`)),
            "",
            "Projects with their own list:",
            ...listOrNone(
              view.projects
                .filter((entry) => entry.source === "project")
                .map((entry) => `  ${entry.name} (${entry.id}): ${entry.locations.join(", ") || "(none)"}`),
            ),
          ];
          for (const info of view.locations) {
            for (const hidden of info.hidden) lines.push(`  ! ${hidden.name} in ${info.location} is hidden by ${hidden.by}`);
            for (const skipped of info.skipped) lines.push(`  ! ${info.location}/${skipped.name} skipped: ${skipped.reason}`);
          }
          if (project !== null) lines.push("", describeProject(project));
          return { exitCode: 0, stdout: `${lines.join("\n")}\n` };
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
          if (!report.verifiedByBb) lines.push("bb could not confirm the skill list; used the plugin's own checks.");
          return { exitCode: 0, stdout: `${lines.join("\n")}\n` };
        },
      }),
      "locations list": cliCommand({
        summary: "List every location in use and who uses it",
        async run() {
          const view = await overview();
          const lines = view.locations.map((info) => {
            const users = [
              ...(view.defaultLocations.includes(info.location) ? ["default"] : []),
              ...view.projects
                .filter((entry) => entry.source === "project" && entry.locations.includes(info.location))
                .map((entry) => entry.name),
            ];
            return `${info.location} — ${describeLocationState(info.state, info.skills.length)} — used by ${users.join(", ")}`;
          });
          return { exitCode: 0, stdout: `${listOrNone(lines).join("\n")}\n` };
        },
      }),
      "locations add": cliCommand({
        summary: "Add a location to the default list (projects without their own list)",
        positionals: locationPositional,
        async run(input) {
          const location = requireLocation(input.positionals.location);
          await service.update(
            (state) => setDefaultLocations(state, [...state.defaultLocations, location], homeDir),
            "cli",
          );
          return { exitCode: 0, stdout: `Added ${location} to the default locations.\n${NEW_THREAD_NOTE}\n` };
        },
      }),
      "locations remove": cliCommand({
        summary: "Remove a location from the default list and from every project",
        positionals: locationPositional,
        async run(input) {
          const location = requireLocation(input.positionals.location);
          if (!allLocations(service.state).includes(location)) {
            throw new PluginCliError(`${location} is not in use`, {
              code: "location_not_found",
              hint: "Run `bb project-skills locations list`.",
            });
          }
          await service.update((state) => forgetLocation(state, location), "cli");
          return { exitCode: 0, stdout: `Removed ${location} everywhere.\n` };
        },
      }),
      use: cliCommand({
        summary: "Give a project the skills from a location",
        positionals: locationPositional,
        options: { project: projectOption },
        async run(input, ctx) {
          const project = await requireProject(input.options.project, ctx);
          const location = requireLocation(input.positionals.location);
          await service.update((state) => addProjectLocation(state, project.id, location, homeDir), "cli");
          return { exitCode: 0, stdout: `${describeProject(project)}\n${NEW_THREAD_NOTE}\n` };
        },
      }),
      unuse: cliCommand({
        summary: "Stop giving a project the skills from a location",
        positionals: locationPositional,
        options: { project: projectOption },
        async run(input, ctx) {
          const project = await requireProject(input.options.project, ctx);
          const location = requireLocation(input.positionals.location);
          await service.update((state) => removeProjectLocation(state, project.id, location), "cli");
          return { exitCode: 0, stdout: `${describeProject(project)}\n${NEW_THREAD_NOTE}\n` };
        },
      }),
      reset: cliCommand({
        summary: "Return a project to the default locations",
        options: { project: projectOption },
        async run(input, ctx) {
          const project = await requireProject(input.options.project, ctx);
          await service.update((state) => setProjectLocations(state, project.id, null, homeDir), "cli");
          return { exitCode: 0, stdout: `${describeProject(project)}\n${NEW_THREAD_NOTE}\n` };
        },
      }),
    },
  });
}

function describeLocationState(state: string, skillCount: number): string {
  return state === "ok" ? countSkills(skillCount) : state;
}

function countSkills(count: number): string {
  return count === 1 ? "1 skill" : `${count} skills`;
}

function listOrNone(lines: readonly string[]): string[] {
  return lines.length > 0 ? [...lines] : ["  (none)"];
}
