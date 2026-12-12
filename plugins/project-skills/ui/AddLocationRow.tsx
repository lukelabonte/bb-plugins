import { useEffect, useState } from "react";
import type { LocationCheck } from "../src/rpc-contract.ts";
import { Button } from "@/components/ui/button";
import { Icon } from "@/components/ui/icon";
import { Input } from "@/components/ui/input";
import { FolderBrowserDialog } from "./FolderBrowserDialog.tsx";
import { countLabel, errorMessage, isLocalClient } from "./format.ts";
import type { ProjectSkillsRpc } from "./use-overview.ts";

type Check =
  | { kind: "idle" }
  | { kind: "checking" }
  | { kind: "done"; result: LocationCheck }
  | { kind: "failed"; message: string };

/**
 * Type a folder or pick one, see what it holds, then add it. Blocks folders
 * that don't exist and ones already in the list; warns about folders with
 * no skills.
 */
export function AddLocationRow({
  rpc,
  hostname,
  existing,
  addLabel,
  onAdd,
}: {
  rpc: ProjectSkillsRpc;
  hostname: string;
  existing: readonly string[];
  addLabel: string;
  onAdd: (location: string) => Promise<void>;
}) {
  const [value, setValue] = useState("");
  const [check, setCheck] = useState<Check>({ kind: "idle" });
  const [browserOpen, setBrowserOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<string | null>(null);

  useEffect(() => {
    const location = value.trim();
    if (location === "") {
      setCheck({ kind: "idle" });
      return;
    }
    setCheck({ kind: "checking" });
    let cancelled = false;
    const timer = setTimeout(() => {
      rpc.call("checkLocation", { location }).then(
        (result) => !cancelled && setCheck({ kind: "done", result }),
        (cause: unknown) => !cancelled && setCheck({ kind: "failed", message: errorMessage(cause) }),
      );
    }, 300);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [rpc, value]);

  const duplicate = check.kind === "done" && existing.includes(check.result.location);
  const canAdd = check.kind === "done" && check.result.state === "ok" && !duplicate && !busy;

  async function browse() {
    setNote(null);
    if (!isLocalClient(window.location.hostname)) {
      setBrowserOpen(true);
      return;
    }
    try {
      const picked = await rpc.call("pickFolder");
      if (picked.status === "picked") setValue(picked.path);
      if (picked.status === "unavailable") {
        setNote(`${picked.reason} Browse the folders here instead.`);
        setBrowserOpen(true);
      }
    } catch (cause) {
      setNote(errorMessage(cause));
      setBrowserOpen(true);
    }
  }

  async function add() {
    if (!canAdd || check.kind !== "done") return;
    setBusy(true);
    setNote(null);
    try {
      await onAdd(check.result.location);
      setValue("");
    } catch (cause) {
      setNote(errorMessage(cause));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div role="listitem" className="space-y-1.5 py-2.5 last:pb-0">
      <form
        className="flex flex-wrap items-center gap-2"
        onSubmit={(event) => {
          event.preventDefault();
          void add();
        }}
      >
        <Input
          aria-label="Folder path"
          placeholder="~/skills/ios or /path/to/skills"
          value={value}
          onChange={(event) => setValue(event.target.value)}
          className="h-8 min-w-48 flex-1 font-mono text-xs"
          spellCheck={false}
          autoCapitalize="off"
          autoCorrect="off"
        />
        <Button type="button" variant="outline" size="sm" onClick={() => void browse()}>
          <Icon name="FolderOpen" className="size-3.5" aria-hidden />
          Browse…
        </Button>
        <Button
          type="button"
          variant="ghost"
          size="sm"
          onClick={() => setBrowserOpen(true)}
        >
          Browse in bb
        </Button>
        <Button type="submit" size="sm" disabled={!canAdd}>
          {busy ? "Adding…" : addLabel}
        </Button>
      </form>
      <CheckLine check={check} duplicate={duplicate} />
      {note === null ? null : <p className="text-xs text-subtle-foreground">{note}</p>}
      <FolderBrowserDialog
        open={browserOpen}
        rpc={rpc}
        hostname={hostname}
        startAt={check.kind === "done" && check.result.state === "ok" ? check.result.location : null}
        onOpenChange={setBrowserOpen}
        onChoose={setValue}
      />
    </div>
  );
}

function CheckLine({ check, duplicate }: { check: Check; duplicate: boolean }) {
  if (check.kind === "idle") return null;
  if (check.kind === "checking") return <p className="text-xs text-subtle-foreground">Checking…</p>;
  if (check.kind === "failed") return <p role="alert" className="text-xs text-destructive-text">{check.message}</p>;
  const { result } = check;
  if (result.state === "missing") {
    return <p role="alert" className="text-xs text-destructive-text">{result.location} doesn't exist.</p>;
  }
  if (result.state === "not-a-directory") {
    return <p role="alert" className="text-xs text-destructive-text">{result.location} is a file, not a folder.</p>;
  }
  if (duplicate) {
    return <p role="alert" className="text-xs text-destructive-text">{result.location} is already in this list.</p>;
  }
  if (result.skills.length === 0) {
    return (
      <p className="text-xs text-warning-text">
        No skills found in {result.location}. You can still add it; skills added there later are picked up automatically.
      </p>
    );
  }
  const shown = result.skills.slice(0, 6).join(", ");
  const more = result.skills.length > 6 ? `, and ${result.skills.length - 6} more` : "";
  return (
    <p className="text-xs text-subtle-foreground">
      {countLabel(result.skills.length, "skill")}: {shown}
      {more}
      {result.skippedCount > 0 ? ` (${result.skippedCount} skipped, see the list after adding)` : ""}
    </p>
  );
}
