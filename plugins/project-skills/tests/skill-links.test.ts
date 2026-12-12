import fs from "node:fs/promises";
import path from "node:path";
import { beforeEach, describe, expect, it } from "vitest";
import { syncSkillLinks } from "../src/skill-links.ts";
import { makeTempDir } from "./skill-fixtures.ts";

let root: string;
let linkRoot: string;

beforeEach(async () => {
  root = await makeTempDir();
  linkRoot = path.join(root, "generated-skills");
});

describe("syncSkillLinks", () => {
  it("creates one link per skill and removes stale ones", async () => {
    const first = await syncSkillLinks(linkRoot, [
      { name: "alpha", folderPath: "/skills/alpha" },
      { name: "beta", folderPath: "/skills/beta" },
    ]);
    expect(first).toEqual({ added: ["alpha", "beta"], removed: [], ignored: [] });
    expect(await fs.readlink(path.join(linkRoot, "alpha"))).toBe("/skills/alpha");

    const second = await syncSkillLinks(linkRoot, [{ name: "beta", folderPath: "/other/beta" }]);
    expect(second).toEqual({ added: ["beta"], removed: ["alpha", "beta"], ignored: [] });
    expect(await fs.readdir(linkRoot)).toEqual(["beta"]);
    expect(await fs.readlink(path.join(linkRoot, "beta"))).toBe("/other/beta");
  });

  it("leaves unchanged links and real folders alone", async () => {
    await syncSkillLinks(linkRoot, [{ name: "alpha", folderPath: "/skills/alpha" }]);
    await fs.mkdir(path.join(linkRoot, "manual"));

    const result = await syncSkillLinks(linkRoot, [
      { name: "alpha", folderPath: "/skills/alpha" },
      { name: "manual", folderPath: "/skills/manual" },
    ]);

    expect(result).toEqual({ added: [], removed: [], ignored: ["manual"] });
    expect((await fs.lstat(path.join(linkRoot, "manual"))).isDirectory()).toBe(true);
  });
});
