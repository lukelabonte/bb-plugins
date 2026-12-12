import { useCallback, useEffect, useRef, useState } from "react";
import { useRealtime, useRpc, type PluginRpcClient } from "@get-bb/plugin-sdk/app";
import type { Overview, rpcContract } from "../src/rpc-contract.ts";
import { errorMessage } from "./format.ts";

export type ProjectSkillsRpc = PluginRpcClient<typeof rpcContract>;

/**
 * Loads the settings overview and keeps it current: refetches when the
 * server publishes a change (another window, the CLI, the minute rescan).
 * `mutate` applies an optimistic value, then the server's answer, and puts
 * the old value back if the call fails.
 */
export function useOverview() {
  const rpc = useRpc<typeof rpcContract>();
  const [overview, setOverview] = useState<Overview | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const pending = useRef(0);

  const refetch = useCallback(() => {
    if (pending.current > 0) return;
    rpc.call("overview").then(
      (next) => {
        setOverview(next);
        setLoadError(null);
      },
      (cause: unknown) => setLoadError(errorMessage(cause)),
    );
  }, [rpc]);

  useEffect(refetch, [refetch]);
  useRealtime("changed", refetch);

  const mutate = useCallback(
    async (optimistic: (current: Overview) => Overview, call: () => Promise<Overview>) => {
      const before = overview;
      if (before !== null) setOverview(optimistic(before));
      pending.current += 1;
      try {
        setOverview(await call());
      } catch (cause) {
        if (before !== null) setOverview(before);
        throw cause;
      } finally {
        pending.current -= 1;
      }
    },
    [overview],
  );

  return { rpc, overview, loadError, refetch, mutate };
}
