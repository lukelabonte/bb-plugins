import os from "node:os";
import path from "node:path";
import type { BbPluginApi } from "@get-bb/plugin-sdk";
import { createProjectSkillsCli } from "./src/cli.ts";
import {
  hasLegacySettings,
  migrateLegacySettings,
  parseLocationState,
  type LocationState,
} from "./src/location-state.ts";
import { pickFolderNatively } from "./src/native-folder-picker.ts";
import type { ProjectSummary } from "./src/overview.ts";
import { ProjectSkillsService } from "./src/project-skills-service.ts";
import { CHANGED_CHANNEL, rpcContract } from "./src/rpc-contract.ts";
import { createRpcHandlers } from "./src/rpc-handlers.ts";
import { MANAGEMENT_SKILL_NAME } from "./src/skill-index.ts";

/** Must match the second entry of `bb.skills` in package.json. */
const GENERATED_SKILLS_FOLDER = "generated-skills";
const RESCAN_INTERVAL_MS = 60_000;
const FOLDER_DIALOG_TIMEOUT_MS = 5 * 60_000;
const STATE_KEY = "location-state";

export default async function plugin(bb: BbPluginApi) {
  const homeDir = os.homedir();
  const server = { hostname: os.hostname(), platform: process.platform };

  // Projects and their locations live in plugin storage and are edited on
  // the settings page below the form, so the form only holds this toggle.
  const settings = bb.settings.define({
    autoDiscover: {
      type: "boolean",
      label: "Look inside category folders",
      description: "Also find skills one level down, such as skills/research/<skill>/SKILL.md.",
      default: true,
    },
  });

  const needsReload = await migrateFromSettingsForm(bb, homeDir);

  const service = new ProjectSkillsService({
    homeDir,
    loadState: async () => parseLocationState(await bb.storage.kv.get(STATE_KEY)),
    saveState: (state) => bb.storage.kv.set(STATE_KEY, state),
    readAutoDiscover: async () => (await settings.get()).autoDiscover,
    resolveLinkRoot: async () => {
      const { plugins } = await bb.sdk.plugins.list();
      const self = plugins.find((entry) => entry.id === bb.pluginId);
      if (self === undefined) throw new Error("could not find this plugin's folder");
      return path.join(self.rootDir, GENERATED_SKILLS_FOLDER);
    },
    listIndexedSkillNames: () => listIndexedSkillNames(bb),
    onChanged: () => bb.realtime.publish(CHANGED_CHANNEL, null),
    now: () => new Date(),
    log: bb.log,
  });
  await service.load();

  const syncInBackground = (trigger: string) => {
    service.sync(trigger).catch((error: unknown) => {
      bb.log.error(`sync (${trigger}) failed: ${String(error)}`);
    });
  };
  settings.onChange(() => syncInBackground("settings"));

  bb.agents.configure((context) => ({
    tools: [],
    skills: [MANAGEMENT_SKILL_NAME, ...service.skillNamesFor(context.project.id)],
  }));

  const listProjects = async (): Promise<ProjectSummary[]> =>
    (await bb.sdk.projects.list()).map((project) => ({ id: project.id, name: project.name }));

  bb.rpc.register(
    rpcContract,
    createRpcHandlers({
      service,
      homeDir,
      listProjects,
      server,
      pickFolder: () =>
        pickFolderNatively({ platform: process.platform, homeDir, timeoutMs: FOLDER_DIALOG_TIMEOUT_MS }),
    }),
  );

  bb.cli.register(createProjectSkillsCli({ service, homeDir, listProjects, server }));

  // Picks up skills added to or removed from a location. Edits inside an
  // existing skill need no rescan: the links point at the live folders.
  bb.background.service("rescan", {
    async start(signal) {
      if (needsReload) {
        // The old settings fields are defined for this load only; reload so
        // the settings form drops them. Not awaited: the reload stops this
        // service first, which the loop below does on abort.
        void bb.sdk.plugins.reload({ pluginId: bb.pluginId }).catch((error: unknown) => {
          bb.log.warn(`reload after migration failed: ${String(error)}`);
        });
      }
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

const MIGRATED_KEY = "migrated-from-settings-form";

/**
 * Version 0.1.0 kept locations in three settings-form fields. Moves them into
 * plugin storage once, clears the old fields, and reports whether the plugin
 * should reload so the settings form stops showing them.
 */
async function migrateFromSettingsForm(bb: BbPluginApi, homeDir: string): Promise<boolean> {
  if ((await bb.storage.kv.get<boolean>(MIGRATED_KEY)) === true) return false;
  const legacy = bb.settings.define({
    locations: { type: "string", label: "Old: skill locations (moved below)", default: "" },
    defaultLocations: { type: "string", label: "Old: default locations (moved below)", default: "" },
    projectLocations: { type: "string", label: "Old: per-project locations (moved below)", default: "{}" },
  });
  const values = await legacy.get();
  if (hasLegacySettings(values)) {
    const existing = await bb.storage.kv.get(STATE_KEY);
    const state: LocationState =
      existing === undefined || existing === null
        ? migrateLegacySettings(values, homeDir)
        : parseLocationState(existing);
    await bb.storage.kv.set(STATE_KEY, state);
    await legacy.experimental_set({ locations: null, defaultLocations: null, projectLocations: null });
    bb.log.info("moved skill locations from the settings form into plugin storage");
  }
  await bb.storage.kv.set(MIGRATED_KEY, true);
  return true;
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
    const { skills } = await bb.sdk.skills.list({ projectId: project.id, environmentId: null });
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
