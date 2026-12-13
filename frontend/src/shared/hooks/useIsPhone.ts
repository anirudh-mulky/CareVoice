import { useEffect, useState } from "react";

const PHONE = "(max-width: 767px)";

/** True while the media query matches. Follows the screen as it turns or resizes. */
export function useMediaQuery(media: string): boolean {
  const [matches, setMatches] = useState(
    () =>
      typeof window !== "undefined" &&
      Boolean(window.matchMedia?.(media).matches),
  );
  useEffect(() => {
    const query = window.matchMedia?.(media);
    if (!query) return;
    const update = () => setMatches(query.matches);
    update();
    query.addEventListener?.("change", update);
    return () => query.removeEventListener?.("change", update);
  }, [media]);
  return matches;
}

/** True on a phone-sized screen. */
export function useIsPhone(): boolean {
  return useMediaQuery(PHONE);
}
