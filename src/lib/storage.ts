/**
 * localStorage persistence for the demo workspace and UI preferences.
 *
 * - Everything read back is validated with Zod; invalid or corrupted data is
 *   discarded and the demo workspace is rebuilt (the caller is told why).
 * - No secrets are ever stored here. The optional live-mode access token lives
 *   only in React state for the current tab.
 */
import { z } from "zod";
import { buildDemoWorkspace } from "../data/demoWorkspace.js";
import { type Workspace, WorkspaceSchema } from "../types/index.js";

export const WORKSPACE_KEY = "boroughtriage:v1:workspace";
export const PREFERENCES_KEY = "boroughtriage:v1:preferences";

/** The subset of the Web Storage API we use; lets tests pass an in-memory fake. */
export type KeyValueStorage = Pick<Storage, "getItem" | "setItem" | "removeItem">;

export type LoadResult =
  | { workspace: Workspace; status: "loaded" }
  | { workspace: Workspace; status: "seeded" }
  | { workspace: Workspace; status: "recovered"; reason: string };

function browserStorage(): KeyValueStorage | null {
  try {
    return typeof window !== "undefined" ? window.localStorage : null;
  } catch {
    // Some privacy modes throw on access.
    return null;
  }
}

export function loadWorkspace(storage: KeyValueStorage | null = browserStorage()): LoadResult {
  if (!storage) return { workspace: buildDemoWorkspace(), status: "seeded" };
  let raw: string | null = null;
  try {
    raw = storage.getItem(WORKSPACE_KEY);
  } catch {
    return { workspace: buildDemoWorkspace(), status: "recovered", reason: "Browser storage could not be read." };
  }
  if (raw === null) {
    const workspace = buildDemoWorkspace();
    saveWorkspace(workspace, storage);
    return { workspace, status: "seeded" };
  }
  let json: unknown;
  try {
    json = JSON.parse(raw);
  } catch {
    return recover(storage, "Saved data was not valid JSON.");
  }
  const parsed = WorkspaceSchema.safeParse(json);
  if (!parsed.success) {
    return recover(storage, "Saved data did not match the expected format.");
  }
  return { workspace: parsed.data, status: "loaded" };
}

function recover(storage: KeyValueStorage, reason: string): LoadResult {
  const workspace = buildDemoWorkspace();
  saveWorkspace(workspace, storage);
  return { workspace, status: "recovered", reason };
}

export function saveWorkspace(workspace: Workspace, storage: KeyValueStorage | null = browserStorage()): boolean {
  if (!storage) return false;
  try {
    storage.setItem(WORKSPACE_KEY, JSON.stringify(workspace));
    return true;
  } catch {
    // Quota exceeded or storage disabled: the app keeps working in memory.
    return false;
  }
}

export function resetWorkspace(storage: KeyValueStorage | null = browserStorage()): Workspace {
  const workspace = buildDemoWorkspace();
  try {
    storage?.removeItem(WORKSPACE_KEY);
  } catch {
    /* ignore */
  }
  saveWorkspace(workspace, storage);
  return workspace;
}

export const PreferencesSchema = z.object({
  inboxSort: z.enum(["priority", "newest", "oldest"]).default("priority"),
  workOrderSort: z.string().default("updated-desc"),
  theme: z.enum(["system", "light", "dark"]).default("system"),
});
export type Preferences = z.infer<typeof PreferencesSchema>;
export type ThemePreference = Preferences["theme"];
export const DEFAULT_PREFERENCES: Preferences = { inboxSort: "priority", workOrderSort: "updated-desc", theme: "system" };

export function loadPreferences(storage: KeyValueStorage | null = browserStorage()): Preferences {
  try {
    const raw = storage?.getItem(PREFERENCES_KEY);
    if (!raw) return DEFAULT_PREFERENCES;
    const parsed = PreferencesSchema.safeParse(JSON.parse(raw));
    return parsed.success ? parsed.data : DEFAULT_PREFERENCES;
  } catch {
    return DEFAULT_PREFERENCES;
  }
}

/**
 * Saves only the fields given, merged over what is stored now, so a page
 * holding an older copy of the preferences cannot undo another page's change
 * (for example, the theme chosen in the sidebar).
 */
export function savePreferences(changes: Partial<Preferences>, storage: KeyValueStorage | null = browserStorage()): void {
  try {
    storage?.setItem(PREFERENCES_KEY, JSON.stringify({ ...loadPreferences(storage), ...changes }));
  } catch {
    /* ignore */
  }
}
