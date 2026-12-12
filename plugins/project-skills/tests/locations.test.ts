import { describe, expect, it } from "vitest";
import {
  matchConfiguredLocation,
  parseLocationList,
  resolveLocationPath,
} from "../src/locations.ts";

const home = "/Users/me";

describe("parseLocationList", () => {
  it("splits on newlines and commas, skipping blanks, comments, and duplicates", () => {
    expect(parseLocationList("~/a\n\n# note\n/abs/b, c\r\n~/a")).toEqual(["~/a", "/abs/b", "c"]);
  });

  it("returns nothing for an empty setting", () => {
    expect(parseLocationList("  \n ")).toEqual([]);
  });
});

describe("resolveLocationPath", () => {
  it("expands ~ and treats bare relative paths as home-relative", () => {
    expect(resolveLocationPath("~", home)).toBe(home);
    expect(resolveLocationPath("~/skills", home)).toBe("/Users/me/skills");
    expect(resolveLocationPath("Projects/skills", home)).toBe("/Users/me/Projects/skills");
    expect(resolveLocationPath("/opt/skills/../shared", home)).toBe("/opt/shared");
  });
});

describe("matchConfiguredLocation", () => {
  const configured = ["~/skills/ios", "/opt/shared"];

  it("matches the written entry, an equivalent path, or a 1-based number", () => {
    expect(matchConfiguredLocation("~/skills/ios", configured, home)).toBe("~/skills/ios");
    expect(matchConfiguredLocation("/Users/me/skills/ios", configured, home)).toBe("~/skills/ios");
    expect(matchConfiguredLocation("2", configured, home)).toBe("/opt/shared");
  });

  it("returns null for anything else", () => {
    expect(matchConfiguredLocation("3", configured, home)).toBeNull();
    expect(matchConfiguredLocation("~/other", configured, home)).toBeNull();
  });
});
