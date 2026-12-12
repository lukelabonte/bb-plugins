import { execFile } from "node:child_process";

export type FolderPickResult =
  | { status: "picked"; path: string }
  | { status: "cancelled" }
  | { status: "unavailable"; reason: string };

export interface PickerCommand {
  file: string;
  args: string[];
  /** Exit codes that mean the user closed the dialog without choosing. */
  cancelExitCodes: number[];
}

export interface CommandOutcome {
  /** null when the process was killed (for example on timeout). */
  exitCode: number | null;
  stdout: string;
  /** Set when the program could not be started, such as ENOENT. */
  spawnError: string | null;
  timedOut: boolean;
}

export type RunCommand = (command: PickerCommand, timeoutMs: number) => Promise<CommandOutcome>;

const PROMPT = "Choose a skill location";

/** Dialog commands to try, in order, on each platform. */
export function pickerCommands(platform: NodeJS.Platform, homeDir: string): PickerCommand[] {
  switch (platform) {
    case "darwin":
      return [
        {
          file: "osascript",
          // -128 is "User canceled"; return "" so cancel exits 0 with no path.
          args: ["-e", `try\nPOSIX path of (choose folder with prompt "${PROMPT}")\non error number -128\nreturn ""\nend try`],
          cancelExitCodes: [],
        },
      ];
    case "linux":
      return [
        { file: "zenity", args: ["--file-selection", "--directory", `--title=${PROMPT}`], cancelExitCodes: [1] },
        { file: "kdialog", args: ["--getexistingdirectory", homeDir, "--title", PROMPT], cancelExitCodes: [1] },
      ];
    case "win32":
      return [
        {
          file: "powershell.exe",
          args: [
            "-NoProfile",
            "-STA",
            "-Command",
            `Add-Type -AssemblyName System.Windows.Forms; $dialog = New-Object System.Windows.Forms.FolderBrowserDialog; $dialog.Description = '${PROMPT}'; if ($dialog.ShowDialog() -eq 'OK') { $dialog.SelectedPath }`,
          ],
          cancelExitCodes: [],
        },
      ];
    default:
      return [];
  }
}

/**
 * Opens the system folder dialog on the machine running the bb server and
 * returns the chosen folder. Tries each command for the platform until one
 * starts; a missing tool moves on to the next.
 */
export async function pickFolderNatively(options: {
  platform: NodeJS.Platform;
  homeDir: string;
  timeoutMs: number;
  run?: RunCommand;
}): Promise<FolderPickResult> {
  const run = options.run ?? runCommand;
  const commands = pickerCommands(options.platform, options.homeDir);
  if (commands.length === 0) {
    return { status: "unavailable", reason: `No folder dialog on ${options.platform}.` };
  }
  const missing: string[] = [];
  for (const command of commands) {
    const outcome = await run(command, options.timeoutMs);
    if (outcome.spawnError !== null) {
      missing.push(command.file);
      continue;
    }
    if (outcome.timedOut) {
      return { status: "unavailable", reason: "The folder dialog was open too long and was closed." };
    }
    if (outcome.exitCode !== null && command.cancelExitCodes.includes(outcome.exitCode)) {
      return { status: "cancelled" };
    }
    if (outcome.exitCode !== 0) {
      return { status: "unavailable", reason: `${command.file} failed (exit ${outcome.exitCode ?? "killed"}).` };
    }
    const chosen = outcome.stdout.trim();
    if (chosen === "") return { status: "cancelled" };
    return { status: "picked", path: chosen.length > 1 ? chosen.replace(/[\\/]+$/u, "") : chosen };
  }
  return { status: "unavailable", reason: `No folder dialog tool found (tried ${missing.join(", ")}).` };
}

function runCommand(command: PickerCommand, timeoutMs: number): Promise<CommandOutcome> {
  return new Promise((resolve) => {
    execFile(
      command.file,
      command.args,
      { timeout: timeoutMs, windowsHide: false, encoding: "utf8" },
      (error, stdout) => {
        if (error === null) {
          resolve({ exitCode: 0, stdout, spawnError: null, timedOut: false });
          return;
        }
        const code = (error as NodeJS.ErrnoException).code;
        if (typeof code === "string") {
          resolve({ exitCode: null, stdout: "", spawnError: code, timedOut: false });
          return;
        }
        resolve({
          exitCode: typeof code === "number" ? code : null,
          stdout,
          spawnError: null,
          timedOut: error.killed === true,
        });
      },
    );
  });
}
