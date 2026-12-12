import { useCallback, useEffect, useState } from "react";
import type { FolderListing } from "../src/rpc-contract.ts";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Icon } from "@/components/ui/icon";
import { countLabel, errorMessage } from "./format.ts";
import type { ProjectSkillsRpc } from "./use-overview.ts";

/**
 * Browses folders on the bb server machine, for when no system folder
 * dialog can be shown (a remote browser, or a machine without one). Each
 * folder shows how many skills it would give as a location.
 */
export function FolderBrowserDialog({
  open,
  rpc,
  hostname,
  startAt,
  onOpenChange,
  onChoose,
}: {
  open: boolean;
  rpc: ProjectSkillsRpc;
  hostname: string;
  startAt: string | null;
  onOpenChange: (open: boolean) => void;
  onChoose: (location: string) => void;
}) {
  const [listing, setListing] = useState<FolderListing | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [showHidden, setShowHidden] = useState(true);

  const load = useCallback(
    (location: string | null, hidden: boolean) => {
      setLoading(true);
      rpc.call("browseFolder", { location, showHidden: hidden }).then(
        (next) => {
          setListing(next);
          setError(null);
          setLoading(false);
        },
        (cause: unknown) => {
          setError(errorMessage(cause));
          setLoading(false);
        },
      );
    },
    [rpc],
  );

  useEffect(() => {
    if (open) load(startAt, showHidden);
    // Only reload when the dialog opens; navigation calls load itself.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-xl">
        <DialogHeader>
          <DialogTitle>Choose a skill location</DialogTitle>
          <DialogDescription>
            Folders on {hostname}, the machine running the bb server. Pick a folder that holds skill folders.
          </DialogDescription>
        </DialogHeader>

        <nav aria-label="Folder path" className="flex flex-wrap items-center gap-1 text-xs">
          {listing?.breadcrumbs.map((crumb, index) => (
            <span key={crumb.location} className="flex items-center gap-1">
              {index > 0 ? <Icon name="ChevronRight" className="size-3 text-subtle-foreground" aria-hidden /> : null}
              <button
                type="button"
                className="rounded-sm px-1 text-muted-foreground hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring"
                onClick={() => load(crumb.location, showHidden)}
              >
                {crumb.name}
              </button>
            </span>
          ))}
        </nav>

        <div className="h-72 overflow-y-auto rounded-md border border-border" role="list" aria-busy={loading}>
          {error !== null ? (
            <p role="alert" className="p-3 text-sm text-destructive-text">{error}</p>
          ) : listing === null ? (
            <p className="p-3 text-sm text-subtle-foreground">Loading…</p>
          ) : listing.entries.length === 0 ? (
            <p className="p-3 text-sm text-subtle-foreground">No folders here.</p>
          ) : (
            listing.entries.map((entry) => (
              <div role="listitem" key={entry.location}>
                <button
                  type="button"
                  className="flex w-full items-center gap-2 px-3 py-1.5 text-left text-sm hover:bg-state-hover focus-visible:bg-state-hover focus-visible:outline-none"
                  onClick={() => load(entry.location, showHidden)}
                >
                  <Icon name={entry.isSkill ? "Sparkles" : "Folder"} className="size-4 shrink-0 text-subtle-foreground" aria-hidden />
                  <span className="min-w-0 flex-1 truncate">{entry.name}</span>
                  {entry.isSkill ? (
                    <span className="text-xs text-subtle-foreground">skill</span>
                  ) : entry.skillCount > 0 ? (
                    <span className="rounded-full bg-secondary px-2 text-xs text-secondary-foreground">
                      {countLabel(entry.skillCount, "skill")}
                    </span>
                  ) : null}
                </button>
              </div>
            ))
          )}
          {listing?.truncated ? (
            <p className="p-3 text-xs text-subtle-foreground">Showing the first 500 folders.</p>
          ) : null}
        </div>

        <label className="flex items-center gap-2 text-xs text-muted-foreground">
          <Checkbox
            checked={showHidden}
            onCheckedChange={(checked) => {
              const next = checked === true;
              setShowHidden(next);
              load(listing?.location ?? startAt, next);
            }}
          />
          Show hidden folders (such as ~/.agents)
        </label>

        <DialogFooter className="items-center gap-2 sm:justify-between">
          <code className="min-w-0 truncate text-xs text-muted-foreground">{listing?.location ?? ""}</code>
          <div className="flex gap-2">
            <Button variant="outline" size="sm" onClick={() => onOpenChange(false)}>
              Cancel
            </Button>
            <Button
              size="sm"
              disabled={listing === null}
              onClick={() => {
                if (listing === null) return;
                onChoose(listing.location);
                onOpenChange(false);
              }}
            >
              Use this folder
            </Button>
          </div>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
