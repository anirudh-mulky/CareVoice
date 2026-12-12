/// <reference lib="webworker" />
/**
 * CareVoice service worker.
 *
 * - The app shell is precached, so a patient's link opens with no signal.
 * - The care card, chat and today's reminders are fetched fresh when there is signal and
 *   the last copy is shown when there is none (network first).
 * - Spoken lines (POST .../speak) and voice notes are kept, so the card can still be heard.
 * - Push: a reminder shows as a phone notification; tapping it opens the patient's link.
 */
import { cleanupOutdatedCaches, createHandlerBoundToURL, precacheAndRoute } from "workbox-precaching";
import { NavigationRoute, registerRoute } from "workbox-routing";
import { CacheFirst, NetworkFirst } from "workbox-strategies";
import { ExpirationPlugin } from "workbox-expiration";

declare const self: ServiceWorkerGlobalScope & { __WB_MANIFEST: Array<{ url: string; revision: string | null }> };

precacheAndRoute(self.__WB_MANIFEST);
cleanupOutdatedCaches();
self.addEventListener("install", () => void self.skipWaiting());
self.addEventListener("activate", (event) => event.waitUntil(self.clients.claim()));

// Every page is the React app: open index.html for any non-API navigation, offline too.
registerRoute(new NavigationRoute(createHandlerBoundToURL("/index.html"), { denylist: [/^\/api\//] }));

const PATIENT_DATA = /^\/api\/v1\/patient\/[^/]+(\/messages|\/reminders\/today)?$/;
registerRoute(
  ({ url, request }) => request.method === "GET" && PATIENT_DATA.test(url.pathname),
  new NetworkFirst({
    cacheName: "patient-card",
    networkTimeoutSeconds: 4,
    plugins: [new ExpirationPlugin({ maxEntries: 30, maxAgeSeconds: 45 * 24 * 3600 })],
  }),
);
registerRoute(
  ({ url, request }) => request.method === "GET" && /^\/api\/v1\/reports\/[^/]+\/audio$/.test(url.pathname),
  new CacheFirst({ cacheName: "voice-notes", plugins: [new ExpirationPlugin({ maxEntries: 60 })] }),
);

// Spoken lines are POSTs, which the Cache API cannot key on: key them by their text instead.
const SPEAK = /^\/api\/v1\/patient\/[^/]+\/speak$/;
async function hashOf(text: string): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
  return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, "0")).join("");
}
self.addEventListener("fetch", (event) => {
  const url = new URL(event.request.url);
  if (event.request.method !== "POST" || !SPEAK.test(url.pathname)) return;
  event.respondWith(
    (async () => {
      const body = await event.request.clone().text();
      const key = new Request(`${url.origin}${url.pathname}?line=${await hashOf(body)}`);
      const cache = await caches.open("spoken-lines");
      try {
        const response = await fetch(event.request);
        if (response.ok) await cache.put(key, response.clone());
        return response;
      } catch (error) {
        const kept = await cache.match(key);
        if (kept) return kept;
        throw error;
      }
    })(),
  );
});

// The patient's link, sent by the page (never in a push message), so a tap can open it.
const LINK_KEY = "/__carevoice/patient-link";
self.addEventListener("message", (event) => {
  const data = event.data as { type?: string; url?: string } | null;
  if (data?.type === "patient-link" && typeof data.url === "string" && data.url.startsWith("/p/")) {
    event.waitUntil(caches.open("carevoice-meta").then((c) => c.put(LINK_KEY, new Response(data.url))));
  }
});

self.addEventListener("push", (event) => {
  const data = (event.data?.json() ?? {}) as { title?: string; body?: string; tag?: string; url?: string };
  event.waitUntil(
    self.registration.showNotification(data.title ?? "CareVoice", {
      body: data.body ?? "",
      tag: data.tag,
      icon: "/icons/icon-192.png",
      badge: "/icons/icon-192.png",
      // Staff alert pushes carry "/doctor"; patient reminders carry no link (it is kept here).
      data: { url: data.url === "/doctor" ? "/doctor" : null },
    }),
  );
});

self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  event.waitUntil(
    (async () => {
      const target = (event.notification.data as { url?: string | null } | null)?.url;
      const kept = target ? null : await (await caches.open("carevoice-meta")).match(LINK_KEY);
      const url = target ?? (kept ? await kept.text() : "/");
      const prefix = target ? "/doctor" : "/p/";
      const open = (await self.clients.matchAll({ type: "window", includeUncontrolled: true })) as WindowClient[];
      const tab = open.find((c) => new URL(c.url).pathname.startsWith(prefix));
      if (tab) {
        await tab.focus();
        return tab.navigate(url);
      }
      return self.clients.openWindow(url);
    })(),
  );
});
