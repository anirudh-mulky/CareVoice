import { useEffect, useState } from "react";

const PHONE = "(max-width: 767px)";

/** True on a phone-sized screen. Follows the screen as it turns or resizes. */
export function useIsPhone(): boolean {
  const [phone, setPhone] = useState(
    () =>
      typeof window !== "undefined" &&
      Boolean(window.matchMedia?.(PHONE).matches),
  );
  useEffect(() => {
    const query = window.matchMedia?.(PHONE);
    if (!query) return;
    const update = () => setPhone(query.matches);
    update();
    query.addEventListener?.("change", update);
    return () => query.removeEventListener?.("change", update);
  }, []);
  return phone;
}
