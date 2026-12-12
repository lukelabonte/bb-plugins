import { describe, expect, it } from "vitest";
import { pickFolderNatively, type CommandOutcome, type PickerCommand } from "../src/native-folder-picker.ts";

function runner(outcomes: Record<string, Partial<CommandOutcome>>) {
  const calls: string[] = [];
  const run = async (command: PickerCommand) => {
    calls.push(command.file);
    return { exitCode: 0, stdout: "", spawnError: null, timedOut: false, ...outcomes[command.file] };
  };
  return { run, calls };
}

const base = { homeDir: "/home/me", timeoutMs: 1000 };

describe("pickFolderNatively", () => {
  it("returns the chosen folder without a trailing slash", async () => {
    const { run } = runner({ osascript: { stdout: "/Users/me/skills/\n" } });
    expect(await pickFolderNatively({ ...base, platform: "darwin", run })).toEqual({ status: "picked", path: "/Users/me/skills" });
  });

  it("treats an empty answer or a cancel exit code as cancelled", async () => {
    expect(await pickFolderNatively({ ...base, platform: "darwin", run: runner({}).run })).toEqual({ status: "cancelled" });
    const { run } = runner({ zenity: { exitCode: 1 } });
    expect(await pickFolderNatively({ ...base, platform: "linux", run })).toEqual({ status: "cancelled" });
  });

  it("moves on to the next tool when one is missing", async () => {
    const { run, calls } = runner({ zenity: { spawnError: "ENOENT" }, kdialog: { stdout: "/home/me/skills\n" } });
    expect(await pickFolderNatively({ ...base, platform: "linux", run })).toEqual({ status: "picked", path: "/home/me/skills" });
    expect(calls).toEqual(["zenity", "kdialog"]);
  });

  it("reports missing tools, timeouts, failures, and unknown platforms", async () => {
    const missing = runner({ zenity: { spawnError: "ENOENT" }, kdialog: { spawnError: "ENOENT" } });
    expect(await pickFolderNatively({ ...base, platform: "linux", run: missing.run })).toMatchObject({
      status: "unavailable",
      reason: expect.stringContaining("zenity, kdialog"),
    });
    const timedOut = runner({ osascript: { timedOut: true, exitCode: null } });
    expect(await pickFolderNatively({ ...base, platform: "darwin", run: timedOut.run })).toMatchObject({ status: "unavailable" });
    const failed = runner({ "powershell.exe": { exitCode: 5 } });
    expect(await pickFolderNatively({ ...base, platform: "win32", run: failed.run })).toMatchObject({ status: "unavailable" });
    expect(await pickFolderNatively({ ...base, platform: "aix", run: runner({}).run })).toMatchObject({ status: "unavailable" });
  });
});
