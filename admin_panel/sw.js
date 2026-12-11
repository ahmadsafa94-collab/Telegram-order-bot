/* 🔔 The admin panel's service worker (owner, 11 Dec 2026; MAP G1 Security → Notifications): shows the Web Push
   notifications the shop bot sends (panel_push.py) and opens the panel on the item when one is tapped. Served only on
   the admin host at /admin/sw.js with Service-Worker-Allowed: /admin (scope /admin). It caches nothing and fetches
   nothing: the panel stays no-store. */
"use strict";
var ROUTE = /^\/admin(#[a-z]+(\/[A-Za-z0-9:_-]{1,40}){0,3})?$/;

self.addEventListener("install", function () { self.skipWaiting(); });
self.addEventListener("activate", function (e) { e.waitUntil(self.clients.claim()); });

self.addEventListener("push", function (e) {
  var d = {};
  try { d = e.data ? e.data.json() : {}; } catch (err) { d = {}; }
  var title = String(d.title || "Medic Accounts Admin").slice(0, 120);
  var url = ROUTE.test(String(d.url || "")) ? d.url : "/admin";
  e.waitUntil(self.registration.showNotification(title, {
    body: String(d.body || "").slice(0, 200),
    tag: String(d.tag || "panel").slice(0, 60),
    renotify: true,
    icon: "/admin/static/icon-192.png",
    badge: "/admin/static/icon-192.png",
    data: { url: url }
  }));
});

self.addEventListener("notificationclick", function (e) {
  e.notification.close();
  var url = (e.notification.data && ROUTE.test(e.notification.data.url || "")) ? e.notification.data.url : "/admin";
  e.waitUntil(self.clients.matchAll({ type: "window", includeUncontrolled: true }).then(function (list) {
    for (var i = 0; i < list.length; i++) {
      var c = list[i];
      if (new URL(c.url).pathname === "/admin") {
        c.postMessage({ deep: url.split("#")[1] || "" });
        return c.focus();
      }
    }
    return self.clients.openWindow(url);
  }));
});
