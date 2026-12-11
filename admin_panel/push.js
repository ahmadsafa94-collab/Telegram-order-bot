/* 🔔 Security → Notifications (owner, 11 Dec 2026; MAP G1): phone notifications from the panel (Web Push). Registers the
   service worker (/admin/sw.js, scope /admin), turns notifications on for this device (a fresh passkey / authenticator
   check), lists the devices with Remove, sends a test, and keeps the per-kind switches. panel_push.py on the server. */
(function () {
  "use strict";
  var P = window.MAPanel;
  if (!P) return;
  var h = P.h, api = P.api, setMsg = P.setMsg, when = P.when, busy = P.busy;
  var swReady = null;

  function supported() { return "serviceWorker" in navigator && "PushManager" in window && "Notification" in window; }
  function register() {
    if (!("serviceWorker" in navigator)) return Promise.resolve(null);
    if (!swReady) swReady = navigator.serviceWorker.register("/admin/sw.js", { scope: "/admin" })
      .then(function () { return navigator.serviceWorker.ready; })
      .catch(function () { swReady = null; return null; });
    return swReady;
  }
  register();

  function keyBytes(b64) {
    var s = b64.replace(/-/g, "+").replace(/_/g, "/"); while (s.length % 4) s += "=";
    var raw = atob(s), out = new Uint8Array(raw.length);
    for (var i = 0; i < raw.length; i++) out[i] = raw.charCodeAt(i);
    return out;
  }
  async function hashOf(text) {
    var d = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
    return Array.prototype.map.call(new Uint8Array(d), function (b) { return ("0" + b.toString(16)).slice(-2); }).join("");
  }
  async function currentSub() {
    var reg = await register();
    if (!reg || !reg.pushManager) return null;
    try { return await reg.pushManager.getSubscription(); } catch (e) { return null; }
  }
  function isIos() { return /iPhone|iPad/.test(navigator.userAgent); }
  function standalone() { return (window.matchMedia && matchMedia("(display-mode: standalone)").matches) || navigator.standalone === true; }

  P.pushCard = function () {
    var card = h("section", { class: "card stack", id: "pushCard" }, [h("h2", { text: "🔔 Notifications" }),
      h("p", { class: "muted small", text: "Loading…" })]);
    fill(card);
    return card;
  };

  async function fill(card) {
    var r = await api("GET", "push/state");
    var box = h("div");
    var parts = [h("h2", { text: "🔔 Notifications" }), box];
    if (!r.ok) {
      if (r.status === 404) { card.hidden = true; return; }   // switched off (ADMIN_PANEL_ACTIONS without push)
      setMsg(box, "err", r.error || "Couldn't load."); card.replaceChildren.apply(card, parts); return;
    }
    var sub = await currentSub(), mine = null;
    if (sub) { var hx = await hashOf(sub.endpoint); mine = (r.subs || []).filter(function (s) { return s.hash === hx; })[0] || null; }
    parts.push(h("p", { class: "muted small", text: "Get a notification on this phone when a payment needs approving, a customer is " +
      "waiting for a reply, or another item below needs you. Tapping it opens the panel on that item. No passwords, payment " +
      "details or message texts are in a notification." }));
    if (!supported()) {
      parts.push(h("p", { class: "msg warn small", text: isIos() && !standalone()
        ? "On iPhone: tap Share → Add to Home Screen, open the panel from the Home Screen icon (iOS 16.4 or newer), then turn notifications on there."
        : "This browser can't show notifications from websites." }));
    } else if (mine) {
      var off = h("button", { class: "btn line", type: "button", text: "Turn off on this device" });
      off.addEventListener("click", async function () {
        busy(off, true);
        try { if (sub) await sub.unsubscribe(); } catch (e) { /* gone already */ }
        await api("POST", "push/remove", { id: mine.id });
        busy(off, false); fill(card);
      });
      parts.push(h("div", { class: "switch" }, [h("span", { class: "state on", text: "🔔 On for this device" }), off]));
    } else {
      var on = h("button", { class: "btn gold", type: "button", text: "Turn on notifications on this device", id: "pushOn" });
      on.addEventListener("click", async function () {
        busy(on, true); setMsg(box, "", "");
        try {
          var perm = await Notification.requestPermission();
          if (perm !== "granted") { setMsg(box, "err", "Notifications are blocked for this site. Allow them in the browser's site settings, then try again."); return; }
          var reg = await register();
          if (!reg) { setMsg(box, "err", "The notification service couldn't start. Reload and try again."); return; }
          var s = await reg.pushManager.getSubscription();
          if (s && s.options && s.options.applicationServerKey) {   // made for another key: start again
            var k = new Uint8Array(s.options.applicationServerKey), want = keyBytes(r.vapid);
            if (k.length !== want.length || k.some(function (b, i) { return b !== want[i]; })) { await s.unsubscribe(); s = null; }
          }
          if (!s) s = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: keyBytes(r.vapid) });
          var body = { subscription: s.toJSON(), label: P.guessDevice() };
          var res = await P.withStepUp(function () { return api("POST", "push/subscribe", body); });
          if (!res || !res.ok) { if (res && res.code !== "stepup") setMsg(box, "err", res.error); return; }
          setMsg(box, "ok", "🔔 Notifications are on for this device.");
          fill(card);
        } catch (e) {
          setMsg(box, "err", "Couldn't turn notifications on (" + (e && e.name || "error") + ").");
        } finally { busy(on, false); }
      });
      parts.push(on, h("p", { class: "muted small", text: "Asks for your passkey or authenticator code." }));
    }
    // the devices
    var list = h("ul", { class: "list" });
    (r.subs || []).forEach(function (s) {
      var rm = h("button", { class: "btn red small", type: "button", text: "Remove" });
      rm.addEventListener("click", async function () {
        if (!confirm("Stop notifications on “" + (s.label || s.device) + "”?")) return;
        if (mine && mine.id === s.id && sub) { try { await sub.unsubscribe(); } catch (e) { /* gone */ } }
        await api("POST", "push/remove", { id: s.id }); fill(card);
      });
      list.appendChild(h("li", null, [h("div", { class: "t" }, [h("b", null, ["🔔 " + (s.label || s.device || "Device"),
        mine && mine.id === s.id ? " " : "", mine && mine.id === s.id ? h("span", { class: "pill", text: "this device" }) : null]),
        h("span", { text: (s.device || "") + (s.trusted ? " · trusted device" : "") + " · since " + when(s.created_at) +
          (s.last_ok ? " · last delivered " + when(s.last_ok) : "") })]), rm]));
    });
    parts.push(h("h3", { text: "Devices" }), list);
    if (!(r.subs || []).length) parts.push(h("p", { class: "muted small", text: "None yet." }));
    else {
      var test = h("button", { class: "btn line", type: "button", text: "Send a test notification", id: "pushTest" });
      test.addEventListener("click", async function () {
        busy(test, true);
        var t = await api("POST", "push/test", {});
        busy(test, false);
        if (!t.ok) { setMsg(box, "err", t.error); return; }
        setMsg(box, t.ok && t.failed === 0 && t.gone === 0 ? "ok" : "warn", "Sent to " + t.ok + " device" + (t.ok === 1 ? "" : "s") +
          (t.gone ? " · " + t.gone + " removed (no longer subscribed)" : "") + (t.failed ? " · " + t.failed + " failed" : "") + ".");
        if (t.gone) fill(card);
      });
      parts.push(test);
    }
    // what to be told about
    var kinds = h("div", { class: "stack" });
    (r.kind_labels || []).forEach(function (k) {
      var cb = h("input", { type: "checkbox", "data-kind": k.key });
      cb.checked = r.kinds[k.key] !== false;
      cb.addEventListener("change", async function () {
        var o = {}; o[k.key] = cb.checked;
        var res = await api("POST", "push/kinds", { kinds: o });
        if (!res.ok) { cb.checked = !cb.checked; setMsg(box, "err", res.error); }
      });
      kinds.appendChild(h("label", { class: "check" }, [cb, " " + k.label]));
    });
    parts.push(h("h3", { text: "Notify me about" }), kinds,
      h("p", { class: "muted small", text: "Up to " + r.max + " devices. Removing a trusted device, “Sign out everywhere”, 🚫 Not me or " +
        "removing a passkey / the authenticator also removes its notifications." }));
    card.replaceChildren.apply(card, parts);
  }
})();
