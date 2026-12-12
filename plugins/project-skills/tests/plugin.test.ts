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

async function startPlugin(options: {
  projectLocations?: Record<string, string[]>;
  defaultLocations?: string[];
  bbIndexedNames?: string[] | "unavailable";
}) {
  const { bb, harness } = createFakePluginHost({
    pluginId: PLUGIN_ID,
    agentSkillIds: SKILL_NAMES,
    settings: {
      locations: `${locationA}\n${locationB}`,
      defaultLocations: (options.defaultLocations ?? []).join("\n"),
      projectLocations: JSON.stringify(options.projectLocations ?? {}),
    },
    sdk: {
      plugins: {
        list: async () => ({ plugins: [{ id: PLUGIN_ID, rootDir: pluginRoot }] }) as never,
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
          return {
            skills: names.map((name) => ({ name, scope: "plugin", pluginId: PLUGIN_ID })),
          } as never;
        },
      },
    },
  });
  await plugin(bb);
  disposers.push(() => harness.lifecycle.dispose());
  const sync = await harness.behavior.runCli(["sync"]);
  expect(sync.exitCode).toBe(0);

  const skillsFor = async (projectId: string) =>
    (
      await harness.behavior.resolveAgentConfiguration(
        makePluginAgentConfigurationContext({ project: { id: projectId } }),
      )
    ).skills.sort();
  return { harness, skillsFor };
}

describe("per-project skill selection", () => {
  it("gives each project only the skills from its picked locations", async () => {
    const { skillsFor } = await startPlugin({
      projectLocations: { proj_ios: [locationA], proj_web: [locationB] },
    });

    expect(await skillsFor("proj_ios")).toEqual(["ios-build", "ios-test", "project-skills"]);
    expect(await skillsFor("proj_web")).toEqual(["project-skills", "web-lint"]);
    expect(await skillsFor("proj_other")).toEqual(["project-skills"]);
  });

  it("links every discovered skill into the generated skills folder", async () => {
    await startPlugin({});

    const linkRoot = path.join(pluginRoot, "generated-skills");
    expect((await fs.readdir(linkRoot)).sort()).toEqual(["ios-build", "ios-test", "web-lint"]);
    expect(await fs.readlink(path.join(linkRoot, "web-lint"))).toBe(path.join(locationB, "web-lint"));
  });

  it("uses the default locations for projects without a pick", async () => {
    const { skillsFor } = await startPlugin({
      defaultLocations: [locationB],
      projectLocations: { proj_ios: [] },
    });

    expect(await skillsFor("proj_web")).toEqual(["project-skills", "web-lint"]);
    expect(await skillsFor("proj_ios")).toEqual(["project-skills"]);
  });

  it("never selects a skill bb did not index", async () => {
    const { skillsFor } = await startPlugin({
      projectLocations: { proj_ios: [locationA] },
      bbIndexedNames: ["project-skills", "ios-build"],
    });

    expect(await skillsFor("proj_ios")).toEqual(["ios-build", "project-skills"]);
  });

  it("falls back to its own checks when bb cannot list skills", async () => {
    const { skillsFor } = await startPlugin({
      projectLocations: { proj_web: [locationB] },
      bbIndexedNames: "unavailable",
    });

    expect(await skillsFor("proj_web")).toEqual(["project-skills", "web-lint"]);
  });
});

describe("CLI", () => {
  it("use and unuse change one project's skills", async () => {
    const { harness, skillsFor } = await startPlugin({});

    const use = await harness.behavior.runCli(["use", "1", "--project", "iOS App"]);
    expect(use.exitCode).toBe(0);
    expect(use.stdout).toContain("ios-build");
    expect(await skillsFor("proj_ios")).toEqual(["ios-build", "ios-test", "project-skills"]);
    expect(await skillsFor("proj_web")).toEqual(["project-skills"]);

    const unuse = await harness.behavior.runCli(["unuse", locationA, "--project", "proj_ios"]);
    expect(unuse.exitCode).toBe(0);
    expect(await skillsFor("proj_ios")).toEqual(["project-skills"]);
  });

  it("asks for --project when the command runs outside a project", async () => {
    const { harness } = await startPlugin({});

    const result = await harness.behavior.runCli(["use", "1"]);

    expect(result.exitCode).not.toBe(0);
    expect(result.stderr).toContain("--project");
  });

  it("locations add and remove update settings and every pick", async () => {
    const extra = path.join(path.dirname(locationA), "extra-skills");
    await writeSkill(extra, "extra-one");
    const { harness } = await startPlugin({ projectLocations: { proj_web: [locationB] } });

    const add = await harness.behavior.runCli(["locations", "add", extra]);
    expect(add.stdout).toContain("1 skill)");
    expect((await harness.behavior.runCli(["locations", "list"])).stdout).toContain(`3. ${extra}`);

    await harness.behavior.runCli(["locations", "remove", locationB]);
    const status = await harness.behavior.runCli(["status", "--project", "proj_web", "--json"]);
    const parsed = JSON.parse(status.stdout);
    expect(parsed.locations.map((entry: { location: string }) => entry.location)).toEqual([locationA, extra]);
    expect(parsed.project).toMatchObject({ id: "proj_web", locations: [], source: "project", skills: [] });
  });
});
