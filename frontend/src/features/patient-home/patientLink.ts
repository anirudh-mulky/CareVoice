/** The token from a pasted patient link ("https://…/p/AbC…", "/p/AbC…") or a bare token. */
export function tokenFromLink(text: string): string | null {
  const value = text.trim();
  const match = value.match(/\/p\/([A-Za-z0-9_-]{10,})/) ?? value.match(/^([A-Za-z0-9_-]{10,})$/);
  return match?.[1] ?? null;
}
