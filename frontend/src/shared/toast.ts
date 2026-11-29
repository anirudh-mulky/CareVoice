type Tone = "success" | "info" | "error";
export type Toast = { id: number; text: string; tone: Tone };

export const listeners = new Set<(toast: Toast) => void>();
/** Messages waiting for the next screen (sent just before navigating), shown once there. */
export const carried: Toast[] = [];
let nextId = 1;

/**
 * Show a short pop-up message (e.g. "Demo data restored."). Needs a <Toaster /> on screen.
 * With `nextScreen`, it is held and shown by the screen being opened (e.g. "Welcome" after
 * signing in), so it is not lost when the current screen goes away.
 */
export function toast(text: string, tone: Tone = "success", options: { nextScreen?: boolean } = {}): void {
  const item = { id: nextId++, text, tone };
  if (options.nextScreen) carried.push(item);
  else listeners.forEach((listener) => listener(item));
}
