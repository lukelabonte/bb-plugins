import type { PluginRpcHandlers } from "@get-bb/plugin-sdk";
import { listFolder } from "./folder-browser.ts";
import {
  addProjectLocation,
  setDefaultLocations,
  setProjectLocations,
} from "./location-state.ts";
import { normalizeLocation } from "./locations.ts";
import type { FolderPickResult } from "./native-folder-picker.ts";
import { buildOverview, type ProjectSummary } from "./overview.ts";
import type { ProjectSkillsService } from "./project-skills-service.ts";
import type { Overview, rpcContract } from "./rpc-contract.ts";
import { scanLocation } from "./scanner.ts";

export interface RpcHandlerDeps {
  service: ProjectSkillsService;
  homeDir: string;
  listProjects: () => Promise<ProjectSummary[]>;
  pickFolder: () => Promise<FolderPickResult>;
  server: { hostname: string; platform: string };
}

export function createRpcHandlers(deps: RpcHandlerDeps): PluginRpcHandlers<typeof rpcContract> {
  const { service, homeDir } = deps;

  async function overview(): Promise<Overview> {
    return buildOverview({
      state: service.state,
      index: service.index,
      projects: await deps.listProjects(),
      lastSync: service.lastSync,
      autoDiscover: service.autoDiscover,
      server: deps.server,
    });
  }

  function requireLocation(location: string): string {
    const normalized = normalizeLocation(location, homeDir);
    if (normalized === null) throw new Error("Enter a folder path.");
    return normalized;
  }

  return {
    overview,
    async setProjectLocations({ projectId, locations }) {
      await service.update(
        (state) => setProjectLocations(state, projectId, locations, homeDir),
        "settings-page",
      );
      return overview();
    },
    async addProjectLocation({ projectId, location }) {
      const normalized = requireLocation(location);
      if (service.locationsFor(projectId).locations.includes(normalized)) {
        throw new Error(`${normalized} is already in this project's list.`);
      }
      await service.update(
        (state) => addProjectLocation(state, projectId, normalized, homeDir),
        "settings-page",
      );
      return overview();
    },
    async setDefaultLocations({ locations }) {
      await service.update((state) => setDefaultLocations(state, locations, homeDir), "settings-page");
      return overview();
    },
    async checkLocation({ location }) {
      const normalized = requireLocation(location);
      const scan = await scanLocation(normalized, { homeDir, autoDiscover: service.autoDiscover });
      return {
        location: normalized,
        absolutePath: scan.absolutePath,
        state: scan.state,
        skills: scan.skills.map((skill) => skill.name).sort(),
        skippedCount: scan.rejected.length,
      };
    },
    async browseFolder({ location, showHidden }) {
      return listFolder(location, { homeDir, showHidden });
    },
    async pickFolder() {
      const result = await deps.pickFolder();
      if (result.status !== "picked") return result;
      return { status: "picked", path: normalizeLocation(result.path, homeDir) ?? result.path };
    },
    async rescan() {
      await service.sync("settings-page");
      return overview();
    },
    async rememberProject({ projectId }) {
      await service.rememberProject(projectId);
      return { ok: true };
    },
  };
}
