/** Which of the doctor's posts this phone has already shown, for the dot on "My records". */
const key = (token: string) => `carevoice.records.seen:${token}`;

export function seenPost(token: string): string | null {
  try {
    return localStorage.getItem(key(token));
  } catch {
    return null; // storage blocked: the dot just stays
  }
}

export function markSeen(token: string, postId: string): void {
  try {
    localStorage.setItem(key(token), postId);
  } catch {
    // ignore
  }
}
