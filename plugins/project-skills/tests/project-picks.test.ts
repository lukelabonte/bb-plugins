import { describe, expect, it } from "vitest";
import {
  addProjectLocation,
  forgetLocation,
  formatProjectPicks,
  locationsForProject,
  parseProjectPicks,
  projectPicksSettingSchema,
  removeProjectLocation,
} from "../src/project-picks.ts";

const configured = ["~/a", "~/b", "~/c"];

describe("locationsForProject", () => {
  it("uses the project's own pick, in configured order", () => {
    expect(
      locationsForProject({
        projectId: "proj_1",
        picks: { proj_1: ["~/c", "~/a"] },
        defaultLocations: ["~/b"],
        configuredLocations: configured,
      }),
    ).toEqual({ locations: ["~/a", "~/c"], source: "project" });
  });

  it("falls back to the default only when the project has no entry", () => {
    const base = { defaultLocations: ["~/b"], configuredLocations: configured };

    expect(locationsForProject({ ...base, projectId: "proj_2", picks: {} })).toEqual({
      locations: ["~/b"],
      source: "default",
    });
    expect(locationsForProject({ ...base, projectId: "proj_2", picks: { proj_2: [] } })).toEqual({
      locations: [],
      source: "project",
    });
  });

  it("ignores picks for locations that are no longer configured", () => {
    expect(
      locationsForProject({
        projectId: "proj_1",
        picks: { proj_1: ["~/gone", "~/a"] },
        defaultLocations: [],
        configuredLocations: configured,
      }).locations,
    ).toEqual(["~/a"]);
  });
});

describe("editing picks", () => {
  it("starts from the default when a project has no pick yet", () => {
    const args = { picks: {}, projectId: "proj_1", defaultLocations: ["~/a"] };

    expect(addProjectLocation({ ...args, location: "~/b" })).toEqual({ proj_1: ["~/a", "~/b"] });
    expect(removeProjectLocation({ ...args, location: "~/a" })).toEqual({ proj_1: [] });
  });

  it("does not add a location twice", () => {
    expect(
      addProjectLocation({ picks: { proj_1: ["~/a"] }, projectId: "proj_1", location: "~/a", defaultLocations: [] }),
    ).toEqual({ proj_1: ["~/a"] });
  });

  it("forgets a removed location everywhere", () => {
    expect(forgetLocation({ proj_1: ["~/a", "~/b"], proj_2: ["~/a"] }, "~/a")).toEqual({
      proj_1: ["~/b"],
      proj_2: [],
    });
  });
});

describe("stored format", () => {
  it("round-trips and validates the setting", () => {
    const text = formatProjectPicks({ proj_2: ["~/b"], proj_1: ["~/a"] });

    expect(parseProjectPicks(text)).toEqual({ proj_1: ["~/a"], proj_2: ["~/b"] });
    expect(projectPicksSettingSchema.safeParse(text).success).toBe(true);
    expect(projectPicksSettingSchema.safeParse('{"proj_1": "~/a"}').success).toBe(false);
    expect(projectPicksSettingSchema.safeParse("not json").success).toBe(false);
    expect(parseProjectPicks("not json")).toEqual({});
  });
});
