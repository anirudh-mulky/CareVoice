import type { ComponentType } from "react";

const RELOAD_KEY = "carevoice.reloaded-for-update";

/**
 * After an update, a page left open still points at the previous build's screen files, which
 * no longer exist. Load the new app once instead of failing (at most once every 30 s, so a
 * real outage still shows the error screen rather than reloading forever).
 */
function reloadForUpdate(): boolean {
  try {
    const last = Number(sessionStorage.getItem(RELOAD_KEY) ?? 0);
    if (Date.now() - last < 30_000) return false;
    sessionStorage.setItem(RELOAD_KEY, String(Date.now()));
  } catch {
    return false; // storage blocked: don't risk a reload loop
  }
  window.location.reload();
  return true;
}

/**
 * Route-level code splitting. Each screen is downloaded only when it is opened, so a patient on
 * a low-end phone never loads the doctor's screens.
 *
 *   { path: "chat", lazy: page(() => import("./ChatPage"), (m) => m.ChatPage) }
 */
export function page<M>(load: () => Promise<M>, pick: (module: M) => ComponentType) {
  return async () => {
    try {
      return { Component: pick(await load()) };
    } catch (err) {
      if (reloadForUpdate()) return new Promise<never>(() => {}); // the page is reloading
      throw err;
    }
  };
}
