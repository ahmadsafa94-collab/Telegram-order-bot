/* 🩺 The admin panel's Toolkit tab (G17, owner 23 Dec 2026): everything about medicaltoolkit.app and @Medicaltoolkit_bot in one
   place, opened by the button with its logo in the top bar. Overview (the card that was on the Dashboard), Statistics (its card
   of 📊 Statistics), Customers (every registered account: search, details, usage, access; create one) and Payments (the
   checkout's own payment methods, payments.js on the toolkit/pay routes). Uses panel.js's helpers (window.MAPanel); everything
   from the server goes in with textContent / DOM nodes, never as HTML. */
(function () {
  "use strict";
  var P = window.MAPanel;
  if (!P) return;
  var h = P.h, api = P.api, msg = P.msg, setMsg = P.setMsg, busy = P.busy, num = P.num, money = P.money;
  var K = P.tkTab = { seg: "over", period: "7", range: { mode: "period", period: "30", day: "", from: "", to: "", max: "", metric: {} },
    q: "", filter: "all", user: null, shown: 50, seq: 0, flash: null, undo: null };
  var SEGS = [["over", "Overview"], ["stats", "Statistics"], ["users", "Customers"], ["pay", "Payments"]];
  P.tabs.toolkit = screen;
  function live(seg) { return P.st.tab === "toolkit" && K.seg === seg; }

  function screen() {
    var seg = h("div", { class: "seg tkseg", role: "tablist" });
    SEGS.forEach(function (p) {
      var b = h("button", { type: "button", class: K.seg === p[0] ? "on" : "", text: p[1], "data-tkseg": p[0] });
      b.addEventListener("click", function () { K.seg = p[0]; K.user = null; screen(); });
      seg.appendChild(b);
    });
    var box = h("div", { id: "tkMsg" }), body = h("div", { id: "tkBody", class: "shopbody" }, [h("div", { class: "skel" })]);
    P.show([h("div", { class: "bar" }, [h("h1", { text: "Medical Toolkit" }), seg]), box, body]);
    if (K.flash) { setMsg(box, K.flash[0], K.flash[1]); K.flash = null; }
    if (K.seg === "stats") return stats(body);
    if (K.seg === "users") return K.user ? page(body) : list(body);
    if (K.seg === "pay") return P.toolkitPay(body, box, screen);
    return overview(body);
  }

  // --- Overview and Statistics ---------------------------------------------------------------------------------------
  function overview(body) {
    var seg = h("div", { class: "seg" });
    [["today", "Today"], ["7", "7 days"], ["30", "30 days"], ["all", "Overall"]].forEach(function (p) {
      var b = h("button", { type: "button", class: K.period === p[0] ? "on" : "", text: p[1] });
      b.addEventListener("click", function () { K.period = p[0]; screen(); });
      seg.appendChild(b);
    });
    var card = h("section", { class: "card dcard", id: "card-toolkit" }, [h("div", { class: "skel" })]);
    function go(label, fn) { var b = h("button", { type: "button", class: "btn line small", text: label }); b.addEventListener("click", fn); return b; }
    body.textContent = "";
    body.appendChild(seg);
    body.appendChild(card);
    body.appendChild(h("div", { class: "row" }, [
      go("➕ Create an account", function () { K.seg = "users"; screen(); createForm(); }),
      go("💲 Plan prices", function () { if (P.shopUi) { P.shopUi.S.seg = "editor"; P.shopUi.S.q = "toolkit"; P.shopUi.S.filter = "all"; } P.st.tab = "shop"; P.screenReady(); }),
      go("📥 Messages from its bot", function () { P.st.inbox.bot = "toolkit"; P.st.tab = "inbox"; P.screenReady(); })]));
    var period = K.period;
    api("GET", "dash/toolkit?period=" + period).then(function (d) {
      if (!live("over") || period !== K.period) return;
      card.textContent = "";
      P.dashAnswer(card, "toolkit", d);
    });
  }
  function stats(body) {
    var rb = P.rangeBar(K.range, screen, { idp: "tk" }), out = h("div", { class: "statbody" }, [h("div", { class: "skel" })]), seq = ++K.seq;
    body.textContent = "";
    body.appendChild(h("div", { class: "statbar card" }, [rb.presets, rb.pick, rb.err]));
    body.appendChild(out);
    api("GET", "stats/toolkit?" + rb.query()).then(function (d) {
      if (seq !== K.seq || !live("stats")) return;
      out.textContent = "";
      if (!d.ok && d.status >= 400) { setMsg(rb.err, "err", d.error || "Couldn't load these numbers."); return; }
      rb.seen(d);
      P.statsAnswer(out, "toolkit", d);
    });
  }

  // --- Customers -----------------------------------------------------------------------------------------------------
  var DAY = 86400;
  function date(ts) { return ts ? new Date(ts * 1000).toLocaleDateString(undefined, { day: "numeric", month: "short", year: "numeric" }) : "–"; }
  function ago(ts) {
    if (!ts) return "never";
    var d = Math.floor((Date.now() / 1000 - ts) / DAY);
    return d < 1 ? "today" : d === 1 ? "yesterday" : d < 60 ? d + " days ago" : date(ts);
  }
  function usd(v) { return v > 0 && v < 0.01 ? "<$0.01" : money(v || 0); }
  function state(a) {   // [kind, words, pill class]
    if (a.disabled) return ["off", "Disabled", " red"];
    if (a.access === "free") return ["free", "Free, no plan", ""];
    if (a.access === "paid") return ["active", "Premium (paid in Telegram)", " gold"];
    var left = a.expires_at ? a.expires_at - Date.now() / 1000 : null;
    if (left !== null && left <= 0) return ["ended", "Ended " + date(a.expires_at), " red"];
    if (left === null) return ["active", "No end date", " gold"];
    return ["active", "Until " + date(a.expires_at) + (left < 7 * DAY ? " (" + Math.ceil(left / DAY) + " days left)" : ""), left < 7 * DAY ? " warn" : " gold"];
  }
  function tier(a) { return a.access === "free" || a.access === "paid" ? "" : String(a.tier || "").replace(/^./, function (c) { return c.toUpperCase(); }); }
  function meter(c) {
    if (!c) return null;
    var bar = h("i"); bar.style.width = Math.max(0, Math.min(100, c.total > 0 ? 100 * c.remaining / c.total : 0)) + "%";
    return h("div", null, [h("div", { class: "tkmeter" }, [bar]), h("span", { class: "muted small", text: num(Math.round(c.remaining)) + " of " + num(Math.round(c.total)) + " credits left" + (c.extra ? " (" + num(Math.round(c.extra)) + " extra)" : "") })]);
  }
  var FILTERS = [["all", "All"], ["active", "Active plan"], ["ending", "Ending in 7 days"], ["ended", "Ended"], ["free", "Free"], ["off", "Disabled"]];
  function match(a) {
    var q = K.q.toLowerCase(), k = state(a)[0];
    if (q && [a.username, a.email, a.note, a.telegram_id].every(function (v) { return !v || String(v).toLowerCase().indexOf(q) < 0; })) return false;
    if (K.filter === "ending") return k === "active" && a.expires_at && a.expires_at - Date.now() / 1000 < 7 * DAY;
    return K.filter === "all" || k === K.filter;
  }
  async function list(body) {
    var d = await api("GET", "toolkit/accounts");
    if (!live("users") || K.user) return;
    body.textContent = "";
    if (!d.ok) { body.appendChild(msg("err", d.error || "The customers couldn't be loaded.")); return; }
    K.data = d;
    d.accounts.sort(function (a, b) { return (b.created || 0) - (a.created || 0); });   // newest first
    var search = h("input", { type: "text", placeholder: "Search a username, email or note", value: K.q, "aria-label": "Search the customers", id: "tkSearch" });
    var add = h("button", { type: "button", class: "btn em small", id: "tkAdd", text: "➕ Create an account" });
    add.addEventListener("click", createForm);
    var chips = h("div", { class: "chips" }), count = h("p", { class: "muted small" }), out = h("div", { class: "inbox", id: "tkUsers" });
    FILTERS.forEach(function (f) {
      var b = h("button", { type: "button", class: K.filter === f[0] ? "on" : "", text: f[1], "data-tkf": f[0] });
      b.addEventListener("click", function () { K.filter = f[0]; K.shown = 50; Array.prototype.forEach.call(chips.children, function (c) { c.classList.toggle("on", c === b); }); draw(); });
      chips.appendChild(b);
    });
    search.addEventListener("input", function () { K.q = search.value.trim(); K.shown = 50; draw(); });
    function draw() {
      var hits = d.accounts.filter(match);
      count.textContent = num(hits.length) + (hits.length === d.accounts.length ? " registered accounts" : " of " + num(d.accounts.length) + " accounts");
      out.textContent = "";
      hits.slice(0, K.shown).forEach(function (a) { out.appendChild(row(a)); });
      if (!hits.length) out.appendChild(h("div", { class: "card empty" }, [h("p", { class: "muted", text: "No account matches." })]));
      if (hits.length > K.shown) {
        var more = h("button", { type: "button", class: "btn line wide", text: "Show more" });
        more.addEventListener("click", function () { K.shown += 100; draw(); });
        out.appendChild(more);
      }
    }
    [h("div", { class: "row shoptools" }, [search, d.can.edit ? add : null]), chips, count, out].forEach(function (e) { body.appendChild(e); });
    if (!d.can.edit) body.insertBefore(msg("warn", "Changing accounts is switched off (ADMIN_PANEL_ACTIONS has no toolkit): read only."), body.firstChild);
    draw();
  }
  function row(a) {
    var s = state(a);
    var b = h("button", { type: "button", class: "ihead", "data-user": a.username }, [h("span", { class: "imain" }, [h("b", { text: a.username }),
      h("span", { class: "muted small", text: [a.email, a.note].filter(Boolean).join(" · ") || "no email" }),
      h("span", { class: "muted small", text: "Active " + ago(a.last_active) + " · AI cost 30 days " + usd(a.cost_30d_usd) }),
      h("span", { class: "sbadges" }, [tier(a) ? h("span", { class: "pill", text: tier(a) }) : null, h("span", { class: "pill" + s[2], text: s[1] })])])]);
    b.addEventListener("click", function () { K.user = a.username; screen(); window.scrollTo(0, 0); });
    return h("div", { class: "card irow srow" }, [b]);
  }

  // --- one customer --------------------------------------------------------------------------------------------------
  function rows(title, pairs) {
    pairs = pairs.filter(function (p) { return p[1] !== null && p[1] !== undefined && p[1] !== ""; });
    if (!pairs.length) return null;
    return h("div", null, [h("h3", { text: title }), h("ul", { class: "mini" }, pairs.map(function (p) { return h("li", null, [h("span", { text: p[0] }), h("span", { text: String(p[1]) })]); }))]);
  }
  var EVENTS = { login: "Logged in", login_failed: "Wrong password", login_refused: "Login refused", created: "Account created", access_changed: "Access changed",
    tier_changed: "Plan changed", password_reset: "New password", unlinked: "Unlinked from Telegram", credits: "Credits" };
  async function page(body) {
    var name = K.user, d = await api("GET", "toolkit/account?u=" + encodeURIComponent(name));
    if (!live("users") || K.user !== name) return;
    body.textContent = "";
    var back = h("button", { type: "button", class: "btn line small", text: "‹ All customers" });
    back.addEventListener("click", function () { K.user = null; screen(); });
    body.appendChild(back);
    if (!d.ok) { body.appendChild(msg("err", d.error || "This account couldn't be loaded.")); return; }
    var a = Object.assign({ username: name }, d.account), s = state(a), u = d.stats || {}, c = d.costs || {};
    body.appendChild(h("section", { class: "card stack", id: "tkUser" }, [
      h("div", { class: "row" }, [h("h2", { text: name }), h("span", { class: "sbadges" }, [tier(a) ? h("span", { class: "pill", text: tier(a) }) : null, h("span", { class: "pill" + s[2], text: s[1] })])]),
      meter(d.credits),
      rows("Details", [["Email", a.email], ["Note", a.note], ["Registered", date(a.created)], ["Access from", date(a.access_start || a.created)], ["Days given", a.access_days],
        ["Telegram", a.telegram_id ? "linked (" + a.telegram_id + ")" : "not linked"], ["Devices at once", a.devices], ["Last login", ago(a.last_login)], ["Last active", ago(a.last_active)]])]));
    if (d.can.edit) body.appendChild(actions(a));
    body.appendChild(h("section", { class: "card stack", id: "tkUsage" }, [h("h2", { text: "Usage" }),
      h("div", { class: "kpis" }, [[num(u.ai_calls_total || 0), "AI answers"], [num(u.requests_7d || 0), "Actions in 7 days"], [usd(c.last_30d_usd), "AI cost, 30 days"], [usd(c.total_usd), "AI cost, total"]].map(function (k) {
        return h("div", { class: "kpi" }, [h("b", { text: k[0] }), h("span", { text: k[1] })]); })),
      rows("Used", Object.keys(u.ai_calls || {}).map(function (k) { return [k, num(u.ai_calls[k])]; })),
      rows("AI cost by feature", Object.keys(c.by_feature || {}).sort(function (x, y) { return c.by_feature[y].usd - c.by_feature[x].usd; }).map(function (k) { return [k, usd(c.by_feature[k].usd) + " · " + num(c.by_feature[k].calls) + " calls"]; })),
      rows("Actions per day (last 14 days)", (u.per_day || []).slice().reverse()),
      rows("Logins", [["Logins", num(u.logins || 0)], ["Failed logins", num(u.failed_logins || 0)], ["Errors in 7 days", num(u.errors_7d || 0)]])]));
    var ev = (d.events || []).filter(function (e) { return e.kind !== "api"; }).slice(0, 30);
    var hist = rows("Account history", ev.map(function (e) { return [(EVENTS[e.kind] || String(e.kind).replace(/_/g, " ")) + (e.detail ? ": " + e.detail : ""), P.when(e.ts)]; }));
    if (hist) body.appendChild(h("section", { class: "card stack" }, [hist]));
  }

  function field(label, input) { return h("label", { class: "stack small" }, [h("span", { text: label }), input]); }
  function select(label, opts, value) {
    var e = h("select", { "aria-label": label }, opts.map(function (o) { return h("option", { value: String(o[0]), text: o[1] }); }));
    if (value !== undefined && value !== null) e.value = String(value);
    return e;
  }
  function input(label, attrs) { return h("input", Object.assign({ type: "text", autocomplete: "off", spellcheck: "false", "aria-label": label }, attrs || {})); }
  var TIERS = [["basic", "Basic"], ["pro", "Pro"], ["max", "Max"]];

  // a sheet with a form: Save asks for the passkey when needed, one idem for every retry of the same values
  function sheet(title, parts, saveText, action, collect, after) {
    var box = h("div"), save = h("button", { type: "button", class: "btn gold wide", text: saveText }), cancel = h("button", { type: "button", class: "btn line wide", text: "Cancel" });
    var close = P.shopUi.overlay([h("h2", { text: title }), h("div", { class: "tkform" }, parts), box, save, cancel]), key = P.idem(), sent = "";
    cancel.addEventListener("click", close);
    save.addEventListener("click", async function () {
      var b = collect();
      if (typeof b === "string") { setMsg(box, "err", b); return; }
      if (JSON.stringify(b) !== sent) { sent = JSON.stringify(b); key = P.idem(); }
      busy(save, true);
      var r = await P.withStepUp(function () { return api("POST", "toolkit/account/" + action, Object.assign({}, b, { idem: key })); });
      busy(save, false);
      if (r && r.code === "stepup") return;
      if (!r || !r.ok) { setMsg(box, "err", (r && r.error) || "That didn't work."); return; }
      close();
      K.flash = ["ok", r.note || "Saved."];
      if (after) after(r);
      screen();
      if (r.password) showLogin(r.username, r.password);
    });
  }
  function showLogin(user, password) {
    var text = "Medical Toolkit login\nUsername: " + user + "\nPassword: " + password + "\nhttps://medicaltoolkit.app", pre = h("pre", { class: "itext", id: "tkLogin", text: text });
    var ok = h("button", { type: "button", class: "btn line wide", text: "Done" });
    var close = P.shopUi.overlay([h("h2", { text: "Send this login to the customer" }), h("p", { class: "muted small", text: "The password isn't shown again." }), pre, P.copyButton(text, pre, "📋 Copy"), ok]);
    ok.addEventListener("click", close);
  }
  function whole(v) { return /^\d{1,6}$/.test(v.trim()) ? Number(v) : null; }

  function createForm() {
    var d = K.data || {}, plans = d.plans && d.plans.length ? d.plans : null, packs = d.credit_packs || [];
    var user = input("Username", { maxlength: "32", placeholder: "3 to 32 letters or digits", autocapitalize: "off" }), pass = input("Password", { maxlength: "128", placeholder: "Empty: one is made for you" });
    var mail = input("Email", { type: "email", maxlength: "200" }), note = input("Note", { maxlength: "200", placeholder: "Only you see it" });
    var plan = select("Plan", plans ? plans.map(function (p) { return [p.tier, p.label + (p.monthly_credits ? " · " + p.monthly_credits + " credits a month" : "")]; }) : TIERS, "pro");
    var len = select("Length", [["30", "1 month"], ["90", "3 months"], ["other", "Another number of days"], ["none", "No end date"]], "30"), days = input("Days", { inputmode: "numeric", maxlength: "4" });
    var extra = select("Extra credits", [["0", "None"]].concat(packs.map(function (k) { return [k.credits, "+" + k.credits + " ($" + k.price_usd + ")"]; })), "0");
    var daysF = field("Days", days), price = h("p", { class: "small", id: "tkPrice" });
    function redraw() {
      daysF.hidden = len.value !== "other";
      var p = plans && plans.filter(function (x) { return x.tier === plan.value; })[0], v = p && p.prices_usd[len.value], k = packs.filter(function (x) { return String(x.credits) === extra.value; })[0];
      price.textContent = v === undefined || v === null || !p ? "No listed price for this length." : "Listed price: $" + (Number(v) + (k ? k.price_usd : 0));
    }
    [plan, len, extra].forEach(function (e) { e.addEventListener("change", redraw); }); redraw();
    sheet("➕ Create a Toolkit account", [h("div", { class: "two" }, [field("Username", user), field("Password", pass)]), h("div", { class: "two" }, [field("Email (optional)", mail), field("Note (optional)", note)]),
      h("div", { class: "two" }, [field("Plan", plan), field("Length", len), daysF, field("Extra credits", extra)]), price], "Create the account", "create", function () {
      var n = len.value === "none" ? null : len.value === "other" ? whole(days.value) : Number(len.value);
      if (!user.value.trim()) return "Type a username.";
      if (len.value === "other" && !n) return "Type the number of days.";
      return { username: user.value.trim(), password: pass.value, email: mail.value.trim(), note: note.value.trim(), tier: plan.value, days: n, extra_credits: Number(extra.value) };
    }, function (r) { K.user = r.username; });
    user.focus();
  }

  function actions(a) {
    var who = { username: a.username };
    function btn(text, fn, id) { var b = h("button", { type: "button", class: "btn line small", text: text, "data-act": id }); b.addEventListener("click", fn); return b; }
    var acts = [
      btn("🔑 Change access", function () {
        var mode = select("Change", [["extend", "Add days to what they have"], ["set", "Give this many days from today"], ["unlimited", "No end date"]], "extend"), days = input("Days", { inputmode: "numeric", maxlength: "4", value: "30" }), f = field("Days", days);
        mode.addEventListener("change", function () { f.hidden = mode.value === "unlimited"; });
        sheet("Access of " + a.username, [h("p", { class: "muted small", text: "Now: " + state(a)[1] }), field("Change", mode), f], "Save", "access", function () {
          var n = whole(days.value);
          return mode.value !== "unlimited" && !n ? "Type the number of days." : Object.assign({ mode: mode.value, days: mode.value === "unlimited" ? null : n }, who);
        });
      }, "access"),
      btn("⬆️ Change plan", function () {
        var t = select("Plan", TIERS, a.tier);
        sheet("Plan of " + a.username, [field("Plan", t), h("p", { class: "muted small", text: "The end date stays. A smaller plan signs out devices past its limit." })], "Save", "tier", function () { return Object.assign({ tier: t.value }, who); });
      }, "tier"),
      btn("✨ Add credits", function () {
        var n = input("Credits", { maxlength: "7", value: "100" });
        sheet("Extra credits for " + a.username, [field("Credits (a minus takes them back)", n)], "Save", "credits", function () {
          return /^-?\d{1,6}$/.test(n.value.trim()) && Number(n.value) ? Object.assign({ credits: Number(n.value) }, who) : "Type a number of credits.";
        });
      }, "credits"),
      btn("✉️ Email", function () {
        var m = input("Email", { type: "email", maxlength: "200" }); m.value = a.email || "";
        sheet("Email of " + a.username, [field("Email (empty removes it)", m)], "Save", "email", function () { return Object.assign({ email: m.value.trim() }, who); });
      }, "email"),
      btn("🔒 New password", function () {
        var p = input("Password", { maxlength: "128", placeholder: "Empty: one is made for you" });
        sheet("New password for " + a.username, [field("Password", p), h("p", { class: "muted small", text: "Signs them out of the website and app everywhere." })], "Set it", "password", function () { return Object.assign({ password: p.value }, who); });
      }, "password")];
    if (a.telegram_id) acts.push(btn("Unlink Telegram", function () { sheet("Unlink " + a.username + " from Telegram", [h("p", { text: "They can log in again in the bot with their username and password." })], "Unlink", "unlink", function () { return who; }); }, "unlink"));
    acts.push(btn(a.disabled ? "Enable" : "Disable", function () {
      sheet((a.disabled ? "Enable " : "Disable ") + a.username, [h("p", { text: a.disabled ? "They can log in again." : "They can't log in or use the app until you enable it. Nothing is deleted." })], a.disabled ? "Enable" : "Disable", "disable", function () { return Object.assign({ disabled: !a.disabled }, who); });
    }, "disable"));
    acts.push(btn("🗑 Delete", function () {
      var c = input("Username", { maxlength: "64", autocapitalize: "off" });
      sheet("Delete " + a.username, [h("div", { class: "msg warn", role: "alert", text: "⚠️ The account goes for good: this can't be undone. To stop someone for now, use Disable." }), field("Type " + a.username + " to delete it", c)], "Delete the account", "delete",
        function () { return c.value.trim() === a.username ? Object.assign({ confirm: a.username }, who) : "That isn't the username."; }, function () { K.user = null; });
    }, "delete"));
    return h("section", { class: "card stack" }, [h("h2", { text: "Change this account" }), h("div", { class: "wacts" }, acts)]);
  }
})();
