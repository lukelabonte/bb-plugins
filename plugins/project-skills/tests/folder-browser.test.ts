import fs from "node:fs/promises";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { listFolder } from "../src/folder-browser.ts";
import { makeTempDir, writeSkill } from "./skill-fixtures.ts";

describe("listFolder", () => {
  it("lists subfolders with skill counts and breadcrumbs from home", async () => {
    const home = await makeTempDir();
    await writeSkill(path.join(home, "skills"), "alpha");
    await writeSkill(path.join(home, "skills", "category"), "beta");
    await writeSkill(path.join(home, ".agents", "skills"), "gamma");
    await fs.mkdir(path.join(home, "empty"));

    const top = await listFolder(null, { homeDir: home, showHidden: false });
    expect(top.location).toBe("~");
    expect(top.entries.map((entry) => [entry.name, entry.skillCount])).toEqual([
      ["empty", 0],
      ["skills", 2],
    ]);

    const withHidden = await listFolder("~", { homeDir: home, showHidden: true });
    expect(withHidden.entries.map((entry) => entry.name)).toContain(".agents");

    const nested = await listFolder("~/skills", { homeDir: home, showHidden: false });
    expect(nested.breadcrumbs).toEqual([
      { name: "~", location: "~" },
      { name: "skills", location: "~/skills" },
    ]);
    expect(nested.parent).toBe("~");
    expect(nested.entries.find((entry) => entry.name === "alpha")?.isSkill).toBe(true);
  });

  it("refuses missing folders and files", async () => {
    const home = await makeTempDir();
    await fs.writeFile(path.join(home, "file.txt"), "x");
    await expect(listFolder("~/nope", { homeDir: home, showHidden: false })).rejects.toThrow(/does not exist/);
    await expect(listFolder("~/file.txt", { homeDir: home, showHidden: false })).rejects.toThrow(/not a folder/);
  });
});
