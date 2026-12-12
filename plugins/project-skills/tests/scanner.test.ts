import fs from "node:fs/promises";
import path from "node:path";
import { beforeEach, describe, expect, it } from "vitest";
import { scanLocation } from "../src/scanner.ts";
import { readFrontmatter } from "../src/skill-folder-check.ts";
import { makeTempDir, writeSkill } from "./skill-fixtures.ts";

let home: string;

beforeEach(async () => {
  home = await makeTempDir();
});

describe("scanLocation", () => {
  it("finds skill folders directly inside a location", async () => {
    await writeSkill(path.join(home, "skills"), "alpha");
    await writeSkill(path.join(home, "skills"), "beta");
    await fs.mkdir(path.join(home, "skills", "not-a-skill"));

    const scan = await scanLocation("~/skills", { homeDir: home, autoDiscover: false });

    expect(scan.state).toBe("ok");
    expect(scan.skills.map((skill) => skill.name)).toEqual(["alpha", "beta"]);
    expect(scan.skills[0]?.location).toBe("~/skills");
  });

  it("looks inside category folders only with autoDiscover", async () => {
    await writeSkill(path.join(home, "skills", "research"), "gamma");

    const off = await scanLocation("skills", { homeDir: home, autoDiscover: false });
    const on = await scanLocation("skills", { homeDir: home, autoDiscover: true });

    expect(off.skills).toEqual([]);
    expect(on.skills.map((skill) => skill.folderPath)).toEqual([
      path.join(home, "skills", "research", "gamma"),
    ]);
  });

  it("skips hidden folders and follows symlinked skill folders", async () => {
    await writeSkill(path.join(home, "skills", ".hidden"), "secret");
    const elsewhere = await writeSkill(path.join(home, "elsewhere"), "linked");
    await fs.mkdir(path.join(home, "skills"), { recursive: true });
    await fs.symlink(elsewhere, path.join(home, "skills", "linked"));

    const scan = await scanLocation("~/skills", { homeDir: home, autoDiscover: true });

    expect(scan.skills.map((skill) => skill.name)).toEqual(["linked"]);
  });

  it("reports missing locations and files used as locations", async () => {
    await fs.writeFile(path.join(home, "file.txt"), "x");

    expect((await scanLocation("~/nope", { homeDir: home, autoDiscover: true })).state).toBe("missing");
    expect((await scanLocation("~/file.txt", { homeDir: home, autoDiscover: true })).state).toBe(
      "not-a-directory",
    );
  });

  it("rejects skills bb would refuse, with a reason", async () => {
    const root = path.join(home, "skills");
    await writeSkill(root, "mismatch", "name: other\ndescription: Wrong name.");
    await writeSkill(root, "Bad_Name", "name: Bad_Name\ndescription: Bad.");
    await writeSkill(root, "no-description", "name: no-description");
    const withLink = await writeSkill(root, "with-link");
    await fs.symlink(path.join(withLink, "SKILL.md"), path.join(withLink, "copy.md"));

    const scan = await scanLocation("~/skills", { homeDir: home, autoDiscover: false });

    expect(scan.skills).toEqual([]);
    const reasons = Object.fromEntries(
      scan.rejected.map((entry) => [path.basename(entry.folderPath), entry.reason]),
    );
    expect(reasons["mismatch"]).toMatch(/must match the folder name/);
    expect(reasons["Bad_Name"]).toMatch(/lowercase/);
    expect(reasons["no-description"]).toMatch(/description is missing/);
    expect(reasons["with-link"]).toMatch(/symlink/);
  });
});

describe("readFrontmatter", () => {
  it("reads plain, quoted, and block scalars", () => {
    expect(readFrontmatter("---\nname: 'a-b'\ndescription: \"Hi\"\n---\n")).toEqual({
      name: "a-b",
      description: "Hi",
    });
    expect(
      readFrontmatter("---\nname: a # comment\ndescription: >-\n  Line one\n  line two\nother: x\n---\n"),
    ).toEqual({ name: "a", description: "Line one line two" });
  });

  it("returns null without a frontmatter block", () => {
    expect(readFrontmatter("# Title\nname: a\n")).toBeNull();
  });
});
