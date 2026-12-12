import os from "node:os";
import path from "node:path";
import type { BbPluginApi } from "@get-bb/plugin-sdk";
import { createProjectSkillsCli } from "./src/cli.ts";
import { projectPicksSettingSchema } from "./src/project-picks.ts";
import { ProjectSkillsService } from "./src/project-skills-service.ts";
import { MANAGEMENT_SKILL_NAME } from "./src/skill-index.ts";

/** Must match the second entry of `bb.skills` in package.json. */
const GENERATED_SKILLS_FOLDER = "generated-skills";
const RESCAN_INTERVAL_MS = 60_000;

export default async function plugin(bb: BbPluginApi) {
  const settings = bb.settings.define({
    locations: {
      type: "string",
      label: "Skill locations",
      description:
        "Folders that hold skills, one per line: absolute, ~/…, or relative to your home folder. Each folder holds <skill>/SKILL.md folders (or category folders of them). Paths are on the machine running the bb server.",
      default: "",
      experimental_multiline: true,
    },
    autoDiscover: {
      type: "boolean",
      label: "Look inside category folders",
      description:
        "Also find skills one level down, such as skills/research/<skill>/SKILL.md.",
      default: true,
    },
    defaultLocations: {
      type: "string",
      label: "Default locations",
      description:
        "Locations for projects without their own pick, one per line, written exactly as in Skill locations. Leave empty so new projects get none.",
      default: "",
      experimental_multiline: true,
    },
    projectLocations: {
      type: "string",
      label: "Per-project locations",
      description:
        'JSON object from project id to locations, such as {"proj_abc123": ["~/skills/ios"]}. Easier to change with `bb project-skills use` and `unuse`.',
      default: "{}",
      experimental_multiline: true,
      experimental_schema: projectPicksSettingSchema,
    },
  });

  const service = new ProjectSkillsService({
    homeDir: os.homedir(),
    readSettings: () => settings.get(),
    resolveLinkRoot: async () => {
      const { plugins } = await bb.sdk.plugins.list();
      const self = plugins.find((entry) => entry.id === bb.pluginId);
      if (self === undefined) throw new Error("could not find this plugin's folder");
      return path.join(self.rootDir, GENERATED_SKILLS_FOLDER);
    },
    listIndexedSkillNames: () => listIndexedSkillNames(bb),
    log: bb.log,
  });

  const syncInBackground = (trigger: string) => {
    service.sync(trigger).catch((error: unknown) => {
      bb.log.error(`sync (${trigger}) failed: ${String(error)}`);
    });
  };

  // Selection must work before the first sync finishes.
  service.updateSettings(await settings.get());

  settings.onChange((next) => {
    service.updateSettings(next);
    syncInBackground("settings");
  });

  bb.agents.configure((context) => ({
    tools: [],
    skills: [MANAGEMENT_SKILL_NAME, ...service.skillNamesFor(context.project.id)],
  }));

  bb.cli.register(
    createProjectSkillsCli({
      service,
      homeDir: os.homedir(),
      writeSettings: async (patch) => {
        await settings.experimental_set(patch);
      },
      listProjects: async () =>
        (await bb.sdk.projects.list()).map((project) => ({
          id: project.id,
          name: project.name,
        })),
    }),
  );

  // Picks up skills added to or removed from a location. Edits inside an
  // existing skill need no rescan: the links point at the live folders.
  bb.background.service("rescan", {
    async start(signal) {
      await service.sync("load").catch((error: unknown) => {
        bb.log.error(`initial sync failed: ${String(error)}`);
      });
      while (!signal.aborted) {
        await sleep(RESCAN_INTERVAL_MS, signal);
        if (!signal.aborted) syncInBackground("interval");
      }
    },
  });
}

/**
 * Asks bb which of this plugin's skills it indexed. bb lists plugin skills
 * the same way for every project, so any project will do. Returns null when
 * bb cannot be asked, and the plugin falls back to its own checks.
 */
async function listIndexedSkillNames(bb: BbPluginApi): Promise<ReadonlySet<string> | null> {
  try {
    const [project] = await bb.sdk.projects.list();
    if (project === undefined) return null;
    const { skills } = await bb.sdk.skills.list({
      projectId: project.id,
      environmentId: null,
    });
    return new Set(
      skills
        .filter((skill) => skill.scope === "plugin" && skill.pluginId === bb.pluginId)
        .map((skill) => skill.name),
    );
  } catch (error) {
    bb.log.warn(`could not read bb's skill list: ${String(error)}`);
    return null;
  }
}

function sleep(ms: number, signal: AbortSignal): Promise<void> {
  return new Promise((resolve) => {
    const timer = setTimeout(resolve, ms);
    signal.addEventListener(
      "abort",
      () => {
        clearTimeout(timer);
        resolve();
      },
      { once: true },
    );
  });
}
