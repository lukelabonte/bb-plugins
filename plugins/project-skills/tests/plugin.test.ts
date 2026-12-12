import fs from "node:fs/promises";
import path from "node:path";
import {
  createFakePluginHost,
  makePluginAgentConfigurationContext,
} from "@get-bb/plugin-sdk/testing";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import plugin from "../server.ts";
import { makeTempDir, writeSkill } from "./skill-fixtures.ts";

const PLUGIN_ID = "project-skills";
const SKILL_NAMES = ["project-skills", "ios-build", "ios-test", "web-lint", "extra-one"];

let pluginRoot: string;
let locationA: string;
let locationB: string;
let disposers: Array<() => Promise<void>> = [];

beforeEach(async () => {
  const temp = await makeTempDir();
  pluginRoot = path.join(temp, "plugin");
  locationA = path.join(temp, "ios-skills");
  locationB = path.join(temp, "web-skills");
  await writeSkill(locationA, "ios-build");
  await writeSkill(path.join(locationA, "testing"), "ios-test");
  await writeSkill(locationB, "web-lint");
});

afterEach(async () => {
  for (const dispose of disposers) await dispose();
  disposers = [];
});

interface StartOptions {
  state?: { defaultLocations?: string[]; projects?: Record<string, string[]>; lastProjectId?: string | null };
  legacySettings?: Record<string, string>;
  bbIndexedNames?: string[] | "unavailable";
}

async function startPlugin(options: StartOptions = {}) {
  const { bb, harness } = createFakePluginHost({
    pluginId: PLUGIN_ID,
    agentSkillIds: SKILL_NAMES,
    settings: options.legacySettings ?? {},
    sdk: {
      plugins: {
        list: async () => ({ plugins: [{ id: PLUGIN_ID, rootDir: pluginRoot }] }) as never,
        reload: async () => ({}) as never,
      },
      projects: {
        list: async () =>
          [
            { id: "proj_ios", name: "iOS App" },
            { id: "proj_web", name: "Web App" },
          ] as never,
      },
      skills: {
        list: async () => {
          if (options.bbIndexedNames === "unavailable") throw new Error("host offline");
          const names = options.bbIndexedNames ?? SKILL_NAMES;
          return { skills: names.map((name) => ({ name, scope: "plugin", pluginId: PLUGIN_ID })) } as never;
        },
      },
    },
  });
  if (options.legacySettings === undefined) {
    await bb.storage.kv.set("migrated-from-settings-form", true);
  }
  if (options.state !== undefined) {
    await bb.storage.kv.set("location-state", {
      defaultLocations: options.state.defaultLocations ?? [],
      projects: options.state.projects ?? {},
      lastProjectId: options.state.lastProjectId ?? null,
    });
  }
  await plugin(bb);
  disposers.push(() => harness.lifecycle.dispose());
  expect((await harness.behavior.runCli(["sync"])).exitCode).toBe(0);

  const skillsFor = async (projectId: string) =>
    (
      await harness.behavior.resolveAgentConfiguration(
        makePluginAgentConfigurationContext({ project: { id: projectId } }),
      )
    ).skills.sort();
  return { bb, harness, skillsFor };
}

describe("per-project skill selection", () => {
  it("gives each project only the skills from its own locations", async () => {
    const { skillsFor } = await startPlugin({
      state: { projects: { proj_ios: [locationA], proj_web: [locationB] } },
    });

    expect(await skillsFor("proj_ios")).toEqual(["ios-build", "ios-test", "project-skills"]);
    expect(await skillsFor("proj_web")).toEqual(["project-skills", "web-lint"]);
    expect(await skillsFor("proj_other")).toEqual(["project-skills"]);
  });

  it("links every skill in use into the generated skills folder", async () => {
    await startPlugin({ state: { projects: { proj_ios: [locationA] }, defaultLocations: [locationB] } });

    const linkRoot = path.join(pluginRoot, "generated-skills");
    expect((await fs.readdir(linkRoot)).sort()).toEqual(["ios-build", "ios-test", "web-lint"]);
    expect(await fs.readlink(path.join(linkRoot, "web-lint"))).toBe(path.join(locationB, "web-lint"));
  });

  it("uses the default locations for projects without their own list", async () => {
    const { skillsFor } = await startPlugin({ state: { defaultLocations: [locationB], projects: { proj_ios: [] } } });

    expect(await skillsFor("proj_web")).toEqual(["project-skills", "web-lint"]);
    expect(await skillsFor("proj_ios")).toEqual(["project-skills"]);
  });

  it("never selects a skill bb did not index", async () => {
    const { skillsFor } = await startPlugin({
      state: { projects: { proj_ios: [locationA] } },
      bbIndexedNames: ["project-skills", "ios-build"],
    });

    expect(await skillsFor("proj_ios")).toEqual(["ios-build", "project-skills"]);
  });

  it("falls back to its own checks when bb cannot list skills", async () => {
    const { skillsFor } = await startPlugin({
      state: { projects: { proj_web: [locationB] } },
      bbIndexedNames: "unavailable",
    });

    expect(await skillsFor("proj_web")).toEqual(["project-skills", "web-lint"]);
  });
});

describe("migration from the 0.1.0 settings form", () => {
  it("keeps each project's picks and clears the old fields", async () => {
    const { bb, skillsFor } = await startPlugin({
      legacySettings: {
        locations: `${locationA}\n${locationB}/\n/not/used`,
        defaultLocations: "",
        projectLocations: JSON.stringify({ proj_ios: [locationA], proj_web: [`${locationB}/`, "/not/listed"] }),
      },
    });

    expect(await skillsFor("proj_ios")).toEqual(["ios-build", "ios-test", "project-skills"]);
    expect(await skillsFor("proj_web")).toEqual(["project-skills", "web-lint"]);
    expect(await bb.storage.kv.get("location-state")).toEqual({
      defaultLocations: [],
      projects: { proj_ios: [locationA], proj_web: [locationB] },
      lastProjectId: null,
    });
    expect(await bb.storage.kv.get("migrated-from-settings-form")).toBe(true);
  });

  it("does nothing on a fresh install", async () => {
    const { bb } = await startPlugin({ legacySettings: {} });

    expect(await bb.storage.kv.get("location-state")).toBeUndefined();
    expect(await bb.storage.kv.get("migrated-from-settings-form")).toBe(true);
  });
});

describe("RPC", () => {
  it("returns an overview with projects, locations, and their skills", async () => {
    const { harness } = await startPlugin({
      state: { projects: { proj_ios: [locationA] }, defaultLocations: [locationB], lastProjectId: "proj_ios" },
    });

    const overview = (await harness.behavior.callRpc("overview", null)) as {
      projects: Array<{ id: string; source: string; skills: string[] }>;
      locations: Array<{ location: string; skills: string[]; state: string }>;
      lastProjectId: string;
      lastSync: { error: string | null };
    };

    expect(overview.lastProjectId).toBe("proj_ios");
    expect(overview.lastSync.error).toBeNull();
    expect(overview.projects).toMatchObject([
      { id: "proj_ios", source: "project", skills: ["ios-build", "ios-test"] },
      { id: "proj_web", source: "default", skills: ["web-lint"] },
    ]);
    expect(overview.locations.map((info) => [info.location, info.state, info.skills.length])).toEqual([
      [locationB, "ok", 1],
      [locationA, "ok", 2],
    ]);
  });

  it("saves a project's list from the text box, normalized and deduped", async () => {
    const { harness, skillsFor } = await startPlugin();

    await harness.behavior.callRpc("setProjectLocations", {
      projectId: "proj_web",
      locations: [`${locationB}/`, locationB, `${locationA}/./`],
    });

    expect(await skillsFor("proj_web")).toEqual(["ios-build", "ios-test", "project-skills", "web-lint"]);
    await harness.behavior.callRpc("setProjectLocations", { projectId: "proj_web", locations: null });
    expect(await skillsFor("proj_web")).toEqual(["project-skills"]);
  });

  it("adds one location and refuses a duplicate", async () => {
    const { harness, skillsFor } = await startPlugin();

    await harness.behavior.callRpc("addProjectLocation", { projectId: "proj_ios", location: locationA });
    expect(await skillsFor("proj_ios")).toEqual(["ios-build", "ios-test", "project-skills"]);
    await expect(
      harness.behavior.callRpc("addProjectLocation", { projectId: "proj_ios", location: `${locationA}/` }),
    ).rejects.toThrow(/already/);
  });

  it("checks a path before it is added", async () => {
    const { harness } = await startPlugin();

    expect(await harness.behavior.callRpc("checkLocation", { location: locationA })).toMatchObject({
      state: "ok",
      skills: ["ios-build", "ios-test"],
    });
    expect(await harness.behavior.callRpc("checkLocation", { location: `${locationA}-nope` })).toMatchObject({
      state: "missing",
    });
  });

  it("browses folders with their skill counts", async () => {
    const { harness } = await startPlugin();

    const listing = (await harness.behavior.callRpc("browseFolder", {
      location: path.dirname(locationA),
      showHidden: false,
    })) as { entries: Array<{ name: string; skillCount: number }> };

    expect(listing.entries.filter((entry) => entry.name !== "plugin")).toEqual([
      expect.objectContaining({ name: "ios-skills", skillCount: 2 }),
      expect.objectContaining({ name: "web-skills", skillCount: 1 }),
    ]);
  });

  it("remembers the last project chosen on the settings page", async () => {
    const { harness } = await startPlugin();

    await harness.behavior.callRpc("rememberProject", { projectId: "proj_web" });

    expect(await harness.behavior.callRpc("overview", null)).toMatchObject({ lastProjectId: "proj_web" });
  });
});

describe("CLI", () => {
  it("use, unuse, and reset change one project's skills", async () => {
    const { harness, skillsFor } = await startPlugin({ state: { defaultLocations: [locationB] } });

    const use = await harness.behavior.runCli(["use", locationA, "--project", "iOS App"]);
    expect(use.exitCode).toBe(0);
    expect(await skillsFor("proj_ios")).toEqual(["ios-build", "ios-test", "project-skills", "web-lint"]);
    expect(await skillsFor("proj_web")).toEqual(["project-skills", "web-lint"]);

    await harness.behavior.runCli(["unuse", `${locationB}/`, "--project", "proj_ios"]);
    expect(await skillsFor("proj_ios")).toEqual(["ios-build", "ios-test", "project-skills"]);

    await harness.behavior.runCli(["reset", "--project", "proj_ios"]);
    expect(await skillsFor("proj_ios")).toEqual(["project-skills", "web-lint"]);
  });

  it("asks for --project when the command runs outside a project", async () => {
    const { harness } = await startPlugin();

    const result = await harness.behavior.runCli(["use", locationA]);

    expect(result.exitCode).not.toBe(0);
    expect(result.stderr).toContain("--project");
  });

  it("locations add and remove edit the defaults and every project", async () => {
    const { harness, skillsFor } = await startPlugin({ state: { projects: { proj_ios: [locationA, locationB] } } });

    await harness.behavior.runCli(["locations", "add", locationB]);
    expect(await skillsFor("proj_web")).toEqual(["project-skills", "web-lint"]);
    expect((await harness.behavior.runCli(["locations", "list"])).stdout).toContain("used by default, iOS App");

    await harness.behavior.runCli(["locations", "remove", locationB]);
    expect(await skillsFor("proj_web")).toEqual(["project-skills"]);
    expect(await skillsFor("proj_ios")).toEqual(["ios-build", "ios-test", "project-skills"]);
  });
});
