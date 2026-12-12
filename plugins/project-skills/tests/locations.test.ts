import { describe, expect, it } from "vitest";
import {
  normalizeLocation,
  normalizeLocations,
  parseLocationList,
  resolveLocationPath,
} from "../src/locations.ts";

const home = "/Users/me";

describe("parseLocationList", () => {
  it("splits on newlines and commas, skipping blanks and comments", () => {
    expect(parseLocationList("~/a\n\n# note\n/abs/b, c\r\n")).toEqual(["~/a", "/abs/b", "c"]);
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

describe("normalizeLocation", () => {
  it("writes folders inside home as ~/… and others as absolute paths", () => {
    expect(normalizeLocation("/Users/me/skills/", home)).toBe("~/skills");
    expect(normalizeLocation("~/skills//ios/./", home)).toBe("~/skills/ios");
    expect(normalizeLocation("Projects/skills", home)).toBe("~/Projects/skills");
    expect(normalizeLocation("/Users/me", home)).toBe("~");
    expect(normalizeLocation("/opt/skills/", home)).toBe("/opt/skills");
    expect(normalizeLocation("/Users/meow/skills", home)).toBe("/Users/meow/skills");
    expect(normalizeLocation("  ", home)).toBeNull();
  });

  it("dedupes spellings of the same folder, keeping the first position", () => {
    expect(normalizeLocations(["~/b", "/Users/me/a/", "~/a", "", "/Users/me/b"], home)).toEqual(["~/b", "~/a"]);
  });
});
