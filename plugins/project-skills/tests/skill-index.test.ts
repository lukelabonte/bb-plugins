import { describe, expect, it } from "vitest";
import type { LocationScan } from "../src/scanner.ts";
import {
  buildSkillIndex,
  restrictToIndexedNames,
  skillNamesForLocations,
} from "../src/skill-index.ts";

function scan(location: string, names: string[]): LocationScan {
  return {
    location,
    absolutePath: `/abs/${location}`,
    state: "ok",
    skills: names.map((name) => ({ name, folderPath: `/abs/${location}/${name}`, location })),
    rejected: [],
  };
}

describe("buildSkillIndex", () => {
  it("keeps the first location's skill when names collide", () => {
    const index = buildSkillIndex([scan("a", ["shared", "only-a"]), scan("b", ["shared", "only-b"])]);

    expect(index.skills.map((skill) => `${skill.location}/${skill.name}`)).toEqual([
      "a/shared",
      "a/only-a",
      "b/only-b",
    ]);
    expect(index.shadowed.map((skill) => `${skill.location}/${skill.name}`)).toEqual(["b/shared"]);
  });

  it("rejects a skill using the plugin's own skill name", () => {
    const index = buildSkillIndex([scan("a", ["project-skills"])]);

    expect(index.skills).toEqual([]);
    expect(index.rejected[0]?.reason).toMatch(/reserved/);
  });
});

describe("restrictToIndexedNames", () => {
  it("drops skills bb did not index and leaves the index alone for null", () => {
    const index = buildSkillIndex([scan("a", ["kept", "dropped"])]);

    expect(restrictToIndexedNames(index, null)).toBe(index);
    const restricted = restrictToIndexedNames(index, new Set(["kept"]));
    expect(restricted.skills.map((skill) => skill.name)).toEqual(["kept"]);
    expect(restricted.rejected.map((entry) => entry.folderPath)).toEqual(["/abs/a/dropped"]);
  });
});

describe("skillNamesForLocations", () => {
  it("returns sorted names from the given locations only", () => {
    const index = buildSkillIndex([scan("a", ["zeta", "alpha"]), scan("b", ["beta"])]);

    expect(skillNamesForLocations(index, ["a"])).toEqual(["alpha", "zeta"]);
    expect(skillNamesForLocations(index, [])).toEqual([]);
  });
});
