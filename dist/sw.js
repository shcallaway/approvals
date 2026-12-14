/* Approvals service worker: Web Push only (no caching, so deploys are never stale). */
self.addEventListener("install", () => self.skipWaiting());
self.addEventListener("activate", (event) => event.waitUntil(self.clients.claim()));

self.addEventListener("push", (event) => {
  let data = {};
  try {
    data = event.data ? event.data.json() : {};
  } catch {
    // Not JSON: fall through to the generic text below.
  }
  // iOS drops the subscription after pushes that show nothing, so always show one.
  event.waitUntil(
    self.registration.showNotification(data.title || "Approval needed", {
      body: data.body || "An agent is waiting for you.",
      tag: data.tag || undefined,
      icon: "/icons/icon-192.png",
      data: { url: typeof data.url === "string" ? data.url : "/" },
    }),
  );
});

self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  let target = self.location.origin + "/";
  try {
    const url = new URL(event.notification.data?.url ?? "/", target);
    if (url.origin === self.location.origin) target = url.href;
  } catch {
    // A malformed old notification opens the inbox instead.
  }
  event.waitUntil(
    (async () => {
      const windows = await self.clients.matchAll({ type: "window", includeUncontrolled: true });
      const exact = windows.find((client) => client.url === target);
      if (exact) {
        await exact.focus();
        return;
      }
      const open = windows.find((client) => new URL(client.url).origin === self.location.origin);
      if (open) {
        try {
          const navigated = await open.navigate(target);
          if (navigated) {
            await navigated.focus();
            return;
          }
        } catch {
          // The tab may have closed while we were navigating it.
        }
      }
      await self.clients.openWindow(target);
    })(),
  );
});
