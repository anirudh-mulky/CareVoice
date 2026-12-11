import { useSyncExternalStore } from "react";

const REDUCED = "(prefers-reduced-motion: reduce)";
/** True when the device asks for less motion. */
export function useReducedMotion() {
  return useSyncExternalStore(
    (onChange) => {
      const query = window.matchMedia?.(REDUCED);
      query?.addEventListener?.("change", onChange);
      return () => query?.removeEventListener?.("change", onChange);
    },
    () => window.matchMedia?.(REDUCED).matches ?? false,
    () => false,
  );
}
