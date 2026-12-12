import { describe, expect, it } from "vitest";
import {
  addProjectLocation,
  allLocations,
  EMPTY_LOCATION_STATE,
  forgetLocation,
  hasLegacySettings,
  locationsForProject,
  migrateLegacySettings,
  parseLocationState,
  removeProjectLocation,
  setProjectLocations,
} from "../src/location-state.ts";

const home = "/Users/me";
const state = { defaultLocations: ["~/b"], projects: { proj_2: ["~/c", "~/a"], proj_1: ["~/a"] }, lastProjectId: null };

describe("locationsForProject", () => {
  it("uses a project's own list, even when empty, and the default otherwise", () => {
    expect(locationsForProject(state, "proj_1")).toEqual({ locations: ["~/a"], source: "project" });
    expect(locationsForProject({ ...state, projects: { proj_1: [] } }, "proj_1")).toEqual({ locations: [], source: "project" });
    expect(locationsForProject(state, "proj_9")).toEqual({ locations: ["~/b"], source: "default" });
  });
});

describe("allLocations", () => {
  it("lists defaults first, then projects by id, without repeats", () => {
    expect(allLocations(state)).toEqual(["~/b", "~/a", "~/c"]);
  });
});

describe("editing", () => {
  it("starts from the default list when a project has none of its own", () => {
    expect(addProjectLocation(EMPTY_LOCATION_STATE, "p", "/Users/me/x/", home).projects).toEqual({ p: ["~/x"] });
    expect(addProjectLocation({ ...state }, "proj_9", "~/b", home).projects.proj_9).toEqual(["~/b"]);
    expect(removeProjectLocation(state, "proj_9", "~/b").projects.proj_9).toEqual([]);
  });

  it("sets and clears a project's list", () => {
    expect(setProjectLocations(state, "proj_1", ["~/z/", "/Users/me/z"], home).projects.proj_1).toEqual(["~/z"]);
    expect(setProjectLocations(state, "proj_1", null, home).projects).not.toHaveProperty("proj_1");
  });

  it("forgets a location everywhere", () => {
    expect(forgetLocation(state, "~/a")).toMatchObject({ defaultLocations: ["~/b"], projects: { proj_1: [], proj_2: ["~/c"] } });
  });
});

describe("parseLocationState", () => {
  it("reads malformed storage as empty", () => {
    expect(parseLocationState(undefined)).toEqual(EMPTY_LOCATION_STATE);
    expect(parseLocationState({ projects: "nope" })).toEqual(EMPTY_LOCATION_STATE);
    expect(parseLocationState(state)).toEqual(state);
  });
});

describe("migrateLegacySettings", () => {
  it("keeps only picks that were in the old list, normalized", () => {
    const migrated = migrateLegacySettings(
      {
        locations: "/Users/me/tmp/a\n~/tmp/b",
        defaultLocations: "~/tmp/b\n~/unlisted",
        projectLocations: JSON.stringify({ proj_1: ["/Users/me/tmp/a"], proj_2: ["~/tmp/b", "~/unlisted"], bad: "x" }),
      },
      home,
    );

    expect(migrated).toEqual({
      defaultLocations: ["~/tmp/b"],
      projects: { proj_1: ["~/tmp/a"], proj_2: ["~/tmp/b"] },
      lastProjectId: null,
    });
  });

  it("survives broken JSON and detects empty settings", () => {
    expect(migrateLegacySettings({ locations: "~/a", defaultLocations: "", projectLocations: "{" }, home).projects).toEqual({});
    expect(hasLegacySettings({ locations: "", defaultLocations: " ", projectLocations: "{}" })).toBe(false);
    expect(hasLegacySettings({ locations: "~/a", defaultLocations: "", projectLocations: "{}" })).toBe(true);
  });
});
