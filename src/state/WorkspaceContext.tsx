/**
 * App-wide state: the demo workspace (persisted to localStorage), toasts,
 * live-mode status and the in-memory live access token.
 * Business rules live in src/lib; this file only wires them to React.
 */
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { fetchLiveStatus, type LiveStatus } from "../lib/api";
import { loadWorkspace, resetWorkspace, saveWorkspace } from "../lib/storage";
import type { ActionResult } from "../lib/workflow";
import type { MaintenanceRequest, Workspace } from "../types";

export interface Toast {
  id: number;
  message: string;
  tone: "success" | "error" | "info";
}

interface WorkspaceContextValue {
  workspace: Workspace;
  requests: MaintenanceRequest[];
  getRequest: (id: string) => MaintenanceRequest | undefined;
  /** Apply a workflow action to one request; shows a toast and returns success. */
  runAction: (requestId: string, action: (request: MaintenanceRequest) => ActionResult, successMessage: string) => boolean;
  addRequest: (request: MaintenanceRequest) => void;
  nextRequestId: () => string;
  nextWorkOrderId: () => string;
  resetDemo: () => void;
  toasts: Toast[];
  notify: (message: string, tone?: Toast["tone"]) => void;
  dismissToast: (id: number) => void;
  liveStatus: LiveStatus | null;
  accessToken: string;
  setAccessToken: (token: string) => void;
  storageNotice: string | null;
  dismissStorageNotice: () => void;
}

const WorkspaceContext = createContext<WorkspaceContextValue | null>(null);

export function WorkspaceProvider({ children }: { children: ReactNode }) {
  const [initial] = useState(() => loadWorkspace());
  const [workspace, setWorkspace] = useState<Workspace>(initial.workspace);
  const [storageNotice, setStorageNotice] = useState<string | null>(
    initial.status === "recovered" ? `Saved demo data could not be used (${initial.reason}) and was reset.` : null,
  );
  const [toasts, setToasts] = useState<Toast[]>([]);
  const [liveStatus, setLiveStatus] = useState<LiveStatus | null>(null);
  // Kept only in memory: never written to localStorage.
  const [accessToken, setAccessToken] = useState("");
  const toastId = useRef(0);
  // Counters are read synchronously when creating IDs, so keep a ref in sync.
  const workspaceRef = useRef(workspace);
  workspaceRef.current = workspace;

  useEffect(() => {
    saveWorkspace(workspace);
  }, [workspace]);

  useEffect(() => {
    const controller = new AbortController();
    fetchLiveStatus(controller.signal).then(setLiveStatus);
    return () => controller.abort();
  }, []);

  const notify = useCallback((message: string, tone: Toast["tone"] = "success") => {
    const id = ++toastId.current;
    setToasts((t) => [...t.slice(-2), { id, message, tone }]);
    window.setTimeout(() => setToasts((t) => t.filter((x) => x.id !== id)), 4500);
  }, []);

  const dismissToast = useCallback((id: number) => setToasts((t) => t.filter((x) => x.id !== id)), []);

  const runAction = useCallback<WorkspaceContextValue["runAction"]>(
    (requestId, action, successMessage) => {
      const current = workspaceRef.current.requests.find((r) => r.id === requestId);
      if (!current) {
        notify(`Request ${requestId} was not found.`, "error");
        return false;
      }
      const result = action(current);
      if (!result.ok) {
        notify(result.error, "error");
        return false;
      }
      const next = { ...workspaceRef.current, requests: workspaceRef.current.requests.map((r) => (r.id === requestId ? result.request : r)) };
      workspaceRef.current = next;
      setWorkspace(next);
      notify(successMessage);
      return true;
    },
    [notify],
  );

  const nextRequestId = useCallback(() => {
    const n = workspaceRef.current.counters.request + 1;
    const next = { ...workspaceRef.current, counters: { ...workspaceRef.current.counters, request: n } };
    workspaceRef.current = next;
    setWorkspace(next);
    return `REQ-${n}`;
  }, []);

  const nextWorkOrderId = useCallback(() => {
    const n = workspaceRef.current.counters.workOrder + 1;
    const next = { ...workspaceRef.current, counters: { ...workspaceRef.current.counters, workOrder: n } };
    workspaceRef.current = next;
    setWorkspace(next);
    return `WO-${n}`;
  }, []);

  const addRequest = useCallback((request: MaintenanceRequest) => {
    const next = { ...workspaceRef.current, requests: [...workspaceRef.current.requests, request] };
    workspaceRef.current = next;
    setWorkspace(next);
  }, []);

  const resetDemo = useCallback(() => {
    const fresh = resetWorkspace();
    workspaceRef.current = fresh;
    setWorkspace(fresh);
    setStorageNotice(null);
    notify("Demo data reset to its original state.", "info");
  }, [notify]);

  const value = useMemo<WorkspaceContextValue>(
    () => ({
      workspace,
      requests: workspace.requests,
      getRequest: (id) => workspace.requests.find((r) => r.id === id),
      runAction,
      addRequest,
      nextRequestId,
      nextWorkOrderId,
      resetDemo,
      toasts,
      notify,
      dismissToast,
      liveStatus,
      accessToken,
      setAccessToken,
      storageNotice,
      dismissStorageNotice: () => setStorageNotice(null),
    }),
    [workspace, runAction, addRequest, nextRequestId, nextWorkOrderId, resetDemo, toasts, notify, dismissToast, liveStatus, accessToken, storageNotice],
  );

  return <WorkspaceContext.Provider value={value}>{children}</WorkspaceContext.Provider>;
}

export function useWorkspace(): WorkspaceContextValue {
  const ctx = useContext(WorkspaceContext);
  if (!ctx) throw new Error("useWorkspace must be used inside WorkspaceProvider");
  return ctx;
}
