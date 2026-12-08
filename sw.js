// Duncan Jumps background script: shows Coach's announcements as phone notifications.
// It does not cache pages, so the app always loads the newest version.
self.addEventListener("install", () => self.skipWaiting());
self.addEventListener("activate", e => e.waitUntil(self.clients.claim()));

self.addEventListener("push", e => {
  let data = {};
  try { data = e.data ? e.data.json() : {}; } catch (x) { data = { body: e.data && e.data.text() }; }
  const title = data.title || "Duncan Jumps";
  e.waitUntil(self.registration.showNotification(title, {
    body: data.body || "New announcement from Coach",
    icon: "icon-192.png",
    badge: "favicon-48.png",
    tag: "announcement",
    renotify: true,
    data: { url: data.url || "./" }
  }));
});

self.addEventListener("notificationclick", e => {
  e.notification.close();
  const url = new URL((e.notification.data && e.notification.data.url) || "./", self.registration.scope).href;
  e.waitUntil(self.clients.matchAll({ type: "window", includeUncontrolled: true }).then(list => {
    for (const c of list) if (c.url.startsWith(self.registration.scope) && "focus" in c) { c.navigate(url).catch(() => {}); return c.focus(); }
    return self.clients.openWindow(url);
  }));
});
