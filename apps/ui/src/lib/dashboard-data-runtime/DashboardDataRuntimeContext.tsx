import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  useSyncExternalStore,
  type ReactNode,
} from "react";
import { api, connectLiveSocket } from "../../api";
import { canonicalCapabilityIds } from "./capability-store";
import {
  DashboardDataRuntime,
  type LiveConnectionFactory,
} from "./runtime";
import type { PanelResolveBatchFetch } from "./panel-resolver-batcher";
import type {
  CapabilityStateSnapshot,
  PanelActivity,
} from "./types";
import { panelActivityIsActive } from "./types";
import type { CapabilityStatus } from "./status-store";
import type { ItemTimer } from "./timer-store";

const DashboardDataRuntimeContext =
  createContext<DashboardDataRuntime | null>(null);

type Props = {
  children: ReactNode;
  connectLive?: LiveConnectionFactory;
  /** Where panels learn what they show (default: the server). The Appearance preview answers itself. */
  resolvePanels?: PanelResolveBatchFetch;
  /** Status lights to start with (the Appearance preview's sample readings). */
  statuses?: readonly CapabilityStatus[];
};

const resolveOnServer: PanelResolveBatchFetch = async (requests, signal) =>
  (await api.resolvePanelsBatch([...requests], { signal })).results;

export function DashboardDataRuntimeProvider({
  children,
  connectLive = connectLiveSocket,
  resolvePanels = resolveOnServer,
  statuses,
}: Props) {
  const [runtime] = useState(() => {
    const next = new DashboardDataRuntime(connectLive, resolvePanels);
    if (statuses) next.statuses.setMany(statuses);
    return next;
  });

  useEffect(() => {
    runtime.start();
    return () => runtime.stop();
  }, [runtime]);

  return (
    <DashboardDataRuntimeContext.Provider value={runtime}>
      {children}
    </DashboardDataRuntimeContext.Provider>
  );
}

/** The runtime when inside a dashboard, else null (previews, editors). */
export function useOptionalDashboardDataRuntime(): DashboardDataRuntime | null {
  return useContext(DashboardDataRuntimeContext);
}

/** One reading's status light, kept live; null outside a dashboard or for readings without a light. */
export function useCapabilityStatus(capabilityId: string | null | undefined): CapabilityStatus | null {
  const runtime = useContext(DashboardDataRuntimeContext);
  const subscribe = useCallback(
    (listener: () => void) =>
      runtime && capabilityId ? runtime.statuses.subscribe(capabilityId, listener) : () => undefined,
    [runtime, capabilityId]
  );
  const get = useCallback(
    () => (runtime && capabilityId ? runtime.statuses.get(capabilityId) : null),
    [runtime, capabilityId]
  );
  return useSyncExternalStore(subscribe, get, get);
}

/** This item's timer, kept live, and how long is left on the server's clock. */
export function useItemTimer(itemId: string | null | undefined): { timer: ItemTimer | null; msLeft: () => number } {
  const runtime = useContext(DashboardDataRuntimeContext);
  const subscribe = useCallback((listener: () => void) => (runtime ? runtime.timers.subscribe(listener) : () => undefined), [runtime]);
  const get = useCallback(() => (runtime && itemId ? runtime.timers.get(itemId) : null), [runtime, itemId]);
  const timer = useSyncExternalStore(subscribe, get, get);
  const msLeft = useCallback(() => (runtime && timer ? runtime.timers.msLeft(timer) : 0), [runtime, timer]);
  return { timer, msLeft };
}

export function useDashboardDataRuntime(): DashboardDataRuntime {
  const runtime = useContext(DashboardDataRuntimeContext);
  if (!runtime) {
    throw new Error(
      "Dashboard data consumers must be inside DashboardDataRuntimeProvider"
    );
  }
  return runtime;
}

type CapabilityWithState = {
  id: string;
  state: CapabilityStateSnapshot | null;
};

/**
 * Merge live state into a stable metadata/result array. The external-store
 * subscription only listens to requested ids.
 */
export function useCapabilitiesWithLiveState<T extends CapabilityWithState>(
  capabilities: readonly T[],
  capabilityIds: readonly string[],
  activity: PanelActivity = "visible"
): T[] {
  const runtime = useDashboardDataRuntime();
  const idsKey = canonicalCapabilityIds(capabilityIds).join("|");
  const ids = useMemo(
    () => (idsKey ? idsKey.split("|") : []),
    [idsKey]
  );
  const active = panelActivityIsActive(activity);

  const subscribe = useCallback(
    (listener: () => void) =>
      active
        ? runtime.capabilities.subscribe(ids, listener)
        : () => undefined,
    [active, idsKey, runtime]
  );
  const getSnapshot = useCallback(
    () => (active ? runtime.capabilities.revision(ids) : "inactive"),
    [active, idsKey, runtime]
  );
  const revision = useSyncExternalStore(
    subscribe,
    getSnapshot,
    getSnapshot
  );

  return useMemo(() => {
    if (!active || ids.length === 0) return [...capabilities];
    const selected = new Set(ids);
    return capabilities.map((capability) => {
      if (!selected.has(capability.id)) return capability;
      const state = runtime.capabilities.get(capability.id);
      return state ? { ...capability, state } : capability;
    });
  }, [active, capabilities, idsKey, revision, runtime]);
}
