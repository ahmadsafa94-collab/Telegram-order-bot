/* 🛍 The admin panel's Shop tab (G11): Editor (the Shop's subscriptions, prices, titles, costs, stock), Preview (the real
   website / Telegram Shop page, view only) and Bots (what /start, the chat menu, the payment instructions and the support
   chatbot show; customers' conversations). Uses panel.js's helpers (window.MAPanel). Everything from the server goes in
   with textContent / DOM nodes, never as HTML (the page's CSP has no 'unsafe-inline'). */
(function () {
  "use strict";
  var P = window.MAPanel;
  if (!P) return;
  var h = P.h, api = P.api, msg = P.msg, setMsg = P.setMsg, money = P.money, busy = P.busy;
  var S = { seg: "editor", q: "", filter: "all", open: null, cat: null, bots: "start", total: "30", conv: { q: "", uid: null, chan: "shop" } };
  P.tabs.shop = screenShop;

  var SEGS = [["editor", "Editor"], ["stock", "Stock"], ["cw", "👥 Coworker prices ↗"], ["pay", "💳 Payments"], ["preview", "Preview"], ["bots", "Bots"]];
  function screenShop() {
    var seg = h("div", { class: "seg shopseg", role: "tablist" });
    SEGS.forEach(function (p) {
      var b = h("button", { type: "button", class: S.seg === p[0] ? "on" : "", text: p[1], "data-sseg": p[0] });
      b.addEventListener("click", function () { S.seg = p[0]; screenShop(); });
      seg.appendChild(b);
    });
    // 👥 Coworker prices moved to 🤝 Coworkers → Prices (owner, 12 Dec 2026; G16): the old segment (and anything that
    // still opens it) goes there, the same editor
    if (S.seg === "cw" && P.openCoworkers) { S.seg = "editor"; return P.openCoworkers("prices"); }
    var box = h("div", { id: "shopMsg" }), body = h("div", { id: "shopBody", class: "shopbody" }, [h("p", { class: "muted", text: "Loading…" })]);
    P.show([h("div", { class: "bar" }, [h("h1", { text: "Shop" }), seg]), box, body]);
    if (S.flash) { setMsg(box, S.flash[0], S.flash[1]); S.flash = null; }
    if (S.seg === "stock" && P.shopStock) return P.shopStock(body, box, screenShop);   // stock.js (G12)
    if (S.seg === "cw" && P.shopCw) return P.shopCw(body, box, screenShop);         // cwprices.js (👥 Coworker prices)
    if (S.seg === "pay" && P.shopPay) return P.shopPay(body, box, screenShop);       // payments.js (💳 Payments)
    if (S.seg === "preview") return shopPreview(body, box);
    if (S.seg === "bots") return shopBots(body, box);
    return shopEditor(body, box);
  }
  function live() { return P.st.tab === "shop"; }
  // after a review sheet: the screen it was opened from (the Shop tab, or 🤝 Coworkers → Prices)
  function redraw() { if (P.st.tab === "shop") screenShop(); else P.screenReady(); }

  // --- Editor --------------------------------------------------------------------------------------------------------
  var FILTERS = [["all", "All"], ["edited", "Edited"], ["removed", "Removed"], ["oos", "Out of stock"], ["nocost", "No cost"]];
  function rowMatches(r, f, q) {
    f = f || S.filter; q = (q === undefined ? S.q : q).toLowerCase();
    if (q && (r.name + " " + r.title + " " + r.product + " " + r.group_name + " " + r.id).toLowerCase().indexOf(q) < 0) return false;
    if (f === "edited") return r.edited || !!r.title;
    if (f === "removed") return r.removed;
    if (f === "oos") return r.oos;
    if (f === "nocost") return !r.removed && (r.cost === null || r.cost === undefined);
    return !r.removed || !!q;   // All: what is on sale (a search also finds removed ones)
  }
  async function shopEditor(body, box) {
    var d = await api("GET", "shop/catalog");
    if (!live() || S.seg !== "editor") return;
    body.textContent = "";
    if (!d.ok) { body.appendChild(msg("err", d.error || "The catalogue couldn't be loaded.")); return; }
    S.cat = d;
    var search = h("input", { type: "text", placeholder: "Search a subscription", value: S.q, "aria-label": "Search a subscription", maxlength: "60" });
    var chips = h("div", { class: "chips" });
    FILTERS.forEach(function (f) {
      var n = d.rows.filter(function (r) { return rowMatches(r, f[0], ""); }).length;
      var b = h("button", { type: "button", class: S.filter === f[0] ? "on" : "", text: f[1] + " · " + n });
      b.addEventListener("click", function () { S.filter = f[0]; draw(); chips.querySelectorAll("button").forEach(function (x) { x.classList.toggle("on", x === b); }); });
      chips.appendChild(b);
    });
    var tools = h("div", { class: "row shoptools" }, [search]);
    var list = h("div", { class: "inbox", id: "shopList" });
    body.appendChild(h("p", { class: "muted small", text: d.can.edit ? "Changes are live at once, for everyone (as with ✏️ in Telegram). Each one is shown to you before it's saved, and can be undone."
      : "Editing is switched off (ADMIN_PANEL_ACTIONS): read only." }));
    body.appendChild(tools); body.appendChild(chips); body.appendChild(list);
    var timer;
    search.addEventListener("input", function () { clearTimeout(timer); timer = setTimeout(function () { S.q = search.value.trim(); draw(); }, 200); });
    if (P.shopEditorExtras) P.shopEditorExtras(body, box, d, tools);
    function draw() {
      list.textContent = "";
      var rows = d.rows.filter(function (r) { return rowMatches(r); }), shown = 0, lastGroup = null;
      rows.forEach(function (r) {
        if (shown >= 400) return;
        var g = r.group || ("p:" + r.product);
        if (r.group && g !== lastGroup) list.appendChild(groupHead(r, d, box));
        lastGroup = g;
        list.appendChild(itemRow(r, d, box));
        shown++;
      });
      if (!rows.length) list.appendChild(h("div", { class: "card empty" }, [h("p", { class: "muted", text: "Nothing matches." })]));
      else if (rows.length > shown) list.appendChild(h("p", { class: "muted small center", text: (rows.length - shown) + " more: search to narrow." }));
    }
    draw();
  }
  function groupHead(r, d, box) {
    var g = d.groups[r.group] || { name: r.group_name, title: "" };
    var head = h("div", { class: "sgroup", id: "grp-" + r.group.replace(/[^a-z0-9]/gi, "_") }, [h("b", { text: g.title || g.name }),
      g.title ? h("span", { class: "muted small", text: "was “" + g.name + "”" }) : null]);
    if (P.shopGroupActions) P.shopGroupActions(head, r.group, g, d, box);
    return head;
  }
  function badges(r) {
    var out = [];
    if (r.removed) out.push(["red", "Removed"]);
    if (r.oos) out.push(["warn", "Out of stock"]);
    if (r.edited) out.push(["", "Price edited"]);
    if (r.title) out.push(["", "Renamed"]);
    if (r.promo_price !== null && r.promo_price !== undefined) out.push(["gold", "Promo " + money(r.promo_price)]);
    if (r.promo_hidden) out.push(["warn", "Hidden by the promo"]);
    if (r.web_hidden) out.push(["", "Not on the website"]);
    return h("span", { class: "sbadges" }, out.map(function (b) { return h("span", { class: "pill " + b[0], text: b[1] }); }));
  }
  function itemRow(r, d, box) {
    var price = h("span", { class: "sprice" }, [r.edited && r.base !== r.price ? h("s", { class: "muted", text: money(r.base) }) : null, h("b", { text: money(r.price) })]);
    var title = r.title || r.product || r.name;
    var head = h("button", { type: "button", class: "ihead" }, [h("span", { class: "imain" }, [h("b", { text: title }),
      h("span", { class: "muted small", text: (r.duration || "") + (r.cost !== null && r.cost !== undefined ? " · cost " + money(r.cost) : " · no cost") }), badges(r)]), price]);
    var card = h("div", { class: "card irow srow" + (r.removed ? " gone" : ""), id: "item-" + r.id }, [head]);
    var bodyEl = h("div", { class: "ibody", hidden: S.open !== r.id });
    card.appendChild(bodyEl);
    function fill() {
      bodyEl.textContent = "";
      bodyEl.appendChild(P.kv([["Name in orders and the bot", r.name], ["Shown in the Shop as", title], ["Regular price", money(r.price)],
        ["Original price", money(r.base)], ["Cost", r.cost === null || r.cost === undefined ? "–" : money(r.cost)], ["Item id", r.id]]));
      if (r.kind === "toolkit") bodyEl.appendChild(msg("warn", "Medical Toolkit plan: also change it in the Toolkit's own config."));
      if (P.shopItemActions) P.shopItemActions(bodyEl, r, d, box);
    }
    head.addEventListener("click", function () {
      var open = bodyEl.hidden;
      S.open = open ? r.id : null;
      bodyEl.hidden = !open;
      if (open) fill();
    });
    if (S.open === r.id) fill();
    return card;
  }

  // --- Editor: the writes (S2). Every change: a review sheet (before → after, who is affected) → Save (a fresh check) →
  // live at once, with Undo for 10 minutes and History → Revert.
  function overlay(parts) {
    var ov = h("div", { class: "overlay review", role: "dialog", "aria-modal": "true" }, [h("div", { class: "card stack" }, parts)]);
    document.body.appendChild(ov);
    return function () { if (ov.parentNode) ov.parentNode.removeChild(ov); };
  }
  // the review sheet: title, before → after, notes; Save sends `route` with `body` (one idem for every retry)
  function review(o) {
    var box = h("div"), save = h("button", { class: "btn gold wide", type: "button", text: o.save || "Save: live now" });
    var cancel = h("button", { class: "btn line wide", type: "button", text: "Cancel" });
    var notes = h("ul", { class: "notes" }, (o.notes || []).map(function (n) { return h("li", { text: n }); }));
    var parts = [h("h2", { text: o.title }), o.what ? h("p", { class: "muted small", text: o.what }) : null,
      h("div", { class: "change" }, [h("s", { text: o.before }), h("span", { text: "→" }), h("b", { text: o.after })]),
      notes, box, save, cancel];
    var close = overlay(parts.filter(Boolean)), key = P.idem();
    if (o.more) o.more(notes);
    cancel.addEventListener("click", close);
    save.addEventListener("click", async function () {
      busy(save, true);
      var r = await P.withStepUp(function () { return api("POST", o.route, Object.assign({}, o.body, { idem: key })); });
      busy(save, false);
      if (r && r.code === "stepup") return;
      if (!r || !r.ok) {
        setMsg(box, "err", (r && r.error) || "That didn't work.");
        if (r && r.status === 409) { save.disabled = true; cancel.textContent = "Close and reload"; cancel.addEventListener("click", function () { redraw(); }); }
        return;
      }
      close();
      if (r.undo) S.undo = { route: r.undo.route, body: r.undo.body, until: Date.now() + 10 * 60 * 1000, label: r.note };
      S.flash = ["ok", r.note || "Saved."];
      if (r.row) S.open = r.row.id;
      redraw();
    });
    save.focus();
  }
  function numIn(v, label) {
    return h("input", { type: "text", inputmode: "decimal", value: v === null || v === undefined ? "" : String(v), "aria-label": label, maxlength: "9", autocomplete: "off" });
  }
  function readNum(input) { var t = input.value.trim().replace(/^\$/, "").replace(",", "."); return /^\d{1,5}(\.\d{1,2})?$/.test(t) ? Number(t) : null; }
  var PRICE_NOTES = ["Customers pay the new price from their next checkout. A Shop page or link opened before shows the old price until it is reopened; an order made from it is charged the new price.",
    "Unpaid orders keep the total they were made with.", "The support chatbot may quote the old price for up to 15 minutes.", "The website's cached page isn't affected: prices come with each visit."];
  function impactNotes(r, price) {
    return async function (ul) {
      var d = await api("GET", "shop/edit/impact?item_id=" + encodeURIComponent(r.id) + (price === null ? "" : "&price=" + price));
      if (!d || !d.ok) return;
      ul.appendChild(h("li", { text: d.unpaid_orders ? d.unpaid_orders + " unpaid order(s) with this item: their totals stay as they are." : "No unpaid order has this item." }));
      if (d.promo_price !== null && d.promo_price !== undefined) ul.appendChild(h("li", { text: "A promo runs: customers pay " + money(d.promo_price) + " (never above the regular price) until it ends." }));
      d.coworkers.forEach(function (c) {
        ul.appendChild(h("li", { text: "Coworker " + c.name + ": " + (c.fixed ? "own price " + money(c.now) + " (unchanged)" : money(c.now) + " → " + money(c.after)) }));
      });
      if (d.toolkit) ul.appendChild(h("li", { class: "warnli", text: "Medical Toolkit plan: also change it in the Toolkit's own config." }));
    };
  }
  function itemActions(el, r, d, box) {
    if (!d.can.edit) return;
    var wrap = h("div", { class: "sedit" });
    // price
    var pin = numIn(r.price, "New price"), pbtn = h("button", { class: "btn em small", type: "button", text: "Change price…" });
    pbtn.addEventListener("click", function () {
      var v = readNum(pin);
      if (v === null || v <= 0 || v > 10000) { setMsg(box, "err", "Enter a price above 0 (at most 10000, cents allowed)."); pin.focus(); return; }
      if (v === r.price) { setMsg(box, "warn", "That's the price already."); return; }
      review({ title: "Change the price", what: r.name, before: money(r.price), after: money(v), route: "shop/edit/price",
        body: { item_id: r.id, price: v, expect: r.price }, notes: PRICE_NOTES.slice(), more: impactNotes(r, v) });
    });
    wrap.appendChild(h("label", { text: "Regular price ($)" }));
    var prow = h("div", { class: "row" }, [pin, pbtn]);
    if (r.edited) {
      var orig = h("button", { class: "btn line small", type: "button", text: "Back to " + money(r.base) });
      orig.addEventListener("click", function () {
        review({ title: "Back to the original price", what: r.name, before: money(r.price), after: money(r.base), route: "shop/edit/price",
          body: { item_id: r.id, price: null, expect: r.price }, notes: PRICE_NOTES.slice(), more: impactNotes(r, null) });
      });
      prow.appendChild(orig);
    }
    wrap.appendChild(prow);
    // Shop title (display only)
    var key = r.title_key || r.id, tin = h("input", { type: "text", value: r.title || "", placeholder: r.kind === "panel" ? r.product : r.name, "aria-label": "Shop title", maxlength: "80" });
    var tbtn = h("button", { class: "btn line small", type: "button", text: "Rename…" });
    tbtn.addEventListener("click", function () {
      var t = tin.value.trim();
      if (!t) { setMsg(box, "err", "Type the title first (or use “Original title”)."); tin.focus(); return; }
      review({ title: "Rename in the Shop", what: r.kind === "panel" ? "Every duration of " + r.product : r.name, before: r.title || "(original) " + (r.kind === "panel" ? r.product : r.name), after: t,
        route: "shop/edit/title", body: { key: key, title: t, expect: r.title || null },
        notes: ["Display only: orders, invoices and the bot's own menus keep “" + r.name + "”.", "Shop links made from now on show it; open pages after they are reopened."] });
    });
    wrap.appendChild(h("label", { text: "Shown in the Shop as" }));
    var trow = h("div", { class: "row" }, [tin, tbtn]);
    if (r.title) {
      var tor = h("button", { class: "btn line small", type: "button", text: "Original title" });
      tor.addEventListener("click", function () {
        review({ title: "Original title back", what: r.name, before: r.title, after: "(original)", route: "shop/edit/title", body: { key: key, title: null, expect: r.title },
          notes: ["Display only: orders and the bot keep their names."] });
      });
      trow.appendChild(tor);
    }
    wrap.appendChild(trow);
    // cost
    var cin = numIn(r.cost, "Cost"), cbtn = h("button", { class: "btn line small", type: "button", text: "Save cost…" });
    cbtn.addEventListener("click", function () {
      var v = readNum(cin);
      if (v === null || v > 10000) { setMsg(box, "err", "Enter a cost of 0 or more."); cin.focus(); return; }
      if (v === r.cost) { setMsg(box, "warn", "That's the cost already."); return; }
      review({ title: "Change the cost", what: r.name, before: r.cost === null || r.cost === undefined ? "no cost" : money(r.cost), after: money(v), route: "shop/edit/cost",
        body: { item_id: r.id, cost: v, expect: r.cost === undefined ? null : r.cost },
        notes: ["What one account costs you: daily sales, profit and the Google Sheet from now on (orders already paid keep theirs).",
          r.kind === "panel" ? "Coworkers priced “% off after cost” pay a price that follows it." : "Customers' prices don't change."] });
    });
    wrap.appendChild(h("label", { text: "Cost to you ($)" }));
    wrap.appendChild(h("div", { class: "row" }, [cin, cbtn]));
    // stock, remove
    var sbtn = h("button", { class: "btn line small", type: "button", text: r.oos ? "✅ Mark available" : "🚫 Mark out of stock" });
    sbtn.addEventListener("click", function () {
      review({ title: r.oos ? "Available again" : "Out of stock", what: r.name, before: r.oos ? "Out of stock" : "Available", after: r.oos ? "Available" : "Out of stock",
        route: "shop/edit/stock", body: { item_id: r.id, out: !r.oos, expect: r.oos },
        notes: [r.oos ? "Customers can order it again." : "Shown as out of stock; customers can't add it. Orders already made are unaffected."] });
    });
    var rbtn = h("button", { class: r.removed ? "btn em small" : "btn red small", type: "button", text: r.removed ? "↩️ Put back in the Shop" : "🗑 Remove from the Shop" });
    rbtn.addEventListener("click", function () {
      var o = {}; o[r.id] = r.removed;
      review({ title: r.removed ? "Put back in the Shop" : "Remove from the Shop", what: r.name, before: r.removed ? "Removed" : "On sale", after: r.removed ? "On sale" : "Removed",
        route: "shop/edit/removed", body: { item_ids: [r.id], removed: !r.removed, expect: o },
        notes: [r.removed ? "Offered again in the Shop, the website and the bot's menus." : "Taken out of the Shop, the website and the bot's menus (like 📦 Manage Stock → Remove). Past orders are unaffected."] });
    });
    wrap.appendChild(h("div", { class: "wacts" }, [sbtn, rbtn]));
    el.appendChild(wrap);
  }
  function groupActions(head, gkey, g, d, box) {
    if (!d.can.edit) return;
    var b = h("button", { class: "btn line small", type: "button", text: "Rename group…" });
    b.addEventListener("click", function () {
      var tin = h("input", { type: "text", value: g.title || "", placeholder: g.name, "aria-label": "Group title", maxlength: "80" });
      var box2 = h("div"), go = h("button", { class: "btn em wide", type: "button", text: "Next" }), orig = h("button", { class: "btn line wide", type: "button", text: "Original name" });
      var cancel = h("button", { class: "btn line wide", type: "button", text: "Cancel" });
      var close = overlay([h("h2", { text: "Rename the group" }), h("p", { class: "muted small", text: g.name }), tin, box2, go, g.title ? orig : null, cancel].filter(Boolean));
      cancel.addEventListener("click", close);
      go.addEventListener("click", function () {
        var t = tin.value.trim(); if (!t) { setMsg(box2, "err", "Type the name first."); return; }
        close();
        review({ title: "Rename the group", what: g.name, before: g.title || g.name, after: t, route: "shop/edit/title", body: { key: gkey, title: t, expect: g.title || null },
          notes: ["Display only: the group's heading in the Shop's All Subscriptions tab."] });
      });
      orig.addEventListener("click", function () {
        close();
        review({ title: "Original group name", what: g.name, before: g.title, after: g.name, route: "shop/edit/title", body: { key: gkey, title: null, expect: g.title }, notes: [] });
      });
      tin.focus();
    });
    head.appendChild(b);
  }
  function editorExtras(body, box, d, tools) {
    if (S.undo && Date.now() < S.undo.until) {
      var u = S.undo, ub = h("button", { class: "btn line small", type: "button", text: "↩️ Undo" });
      ub.addEventListener("click", async function () {
        busy(ub, true);
        var key = P.idem(), r = await P.withStepUp(function () { return api("POST", u.route, Object.assign({}, u.body, { idem: key })); });
        busy(ub, false);
        if (r && r.code === "stepup") return;
        if (r && r.ok) { S.undo = null; S.flash = ["ok", "Undone. " + (r.note || "")]; screenShop(); }
        else setMsg(box, "err", (r && r.error) || "That didn't work.");
      });
      body.insertBefore(h("div", { class: "card undobar" }, [h("span", { class: "small", text: "Last change: " + (u.label || "") }), ub]), body.firstChild);
    }
    if (!d.can.edit) return;
    var add = h("button", { class: "btn line small", type: "button", text: "➕ Add" }), hist = h("button", { class: "btn line small", type: "button", text: "History" });
    tools.appendChild(add); tools.appendChild(hist);
    add.addEventListener("click", function () { addForm(); });
    hist.addEventListener("click", function () { history(box); });
  }
  function addForm() {
    var nm = h("input", { type: "text", placeholder: "Name, e.g. Medscape", "aria-label": "Name", maxlength: "80" });
    var du = h("input", { type: "text", placeholder: "Duration, e.g. 1 Year", "aria-label": "Duration", maxlength: "30" });
    var pr = numIn(null, "Price"), co = numIn(null, "Cost (optional)");
    pr.placeholder = "Price ($)"; co.placeholder = "Cost to you ($, optional)";
    var box2 = h("div"), go = h("button", { class: "btn em wide", type: "button", text: "Next" }), cancel = h("button", { class: "btn line wide", type: "button", text: "Cancel" });
    var close = overlay([h("h2", { text: "Add a subscription" }), nm, du, pr, co, box2, go, cancel]);
    cancel.addEventListener("click", close);
    go.addEventListener("click", function () {
      var p = readNum(pr), c = co.value.trim() ? readNum(co) : null;
      if (!nm.value.trim() || !du.value.trim()) { setMsg(box2, "err", "Give it a name and a duration."); return; }
      if (p === null || p <= 0) { setMsg(box2, "err", "Enter a price above 0."); return; }
      if (co.value.trim() && c === null) { setMsg(box2, "err", "Enter a cost of 0 or more."); return; }
      close();
      review({ title: "Add a subscription", before: "(new)", after: nm.value.trim() + " - " + du.value.trim() + " · " + money(p), route: "shop/edit/add",
        body: { name: nm.value, duration: du.value, price: p, cost: c },
        notes: ["Offered to customers as soon as their Shop link is refreshed (More Subscriptions).", "Undo takes it out of the Shop again."] });
    });
    nm.focus();
  }
  async function history(box) {
    var r = await api("GET", "shop/edit/history");
    if (!r || !r.ok) { setMsg(box, "err", (r && r.error) || "Couldn't load the history."); return; }
    var list = h("ul", { class: "list" }), close;
    r.items.forEach(function (it) {
      var kids = [h("span", { class: "t" }, [h("b", { text: it.text }), h("span", { text: P.when(it.at) })])];
      if (it.revert) {
        var b = h("button", { class: "btn line small", type: "button", text: "Revert" });
        b.addEventListener("click", function () { close(); review({ title: "Revert this change", what: it.text, before: "now", after: "as before", route: it.revert.route, body: it.revert.body,
          save: "Revert: live now", notes: ["A normal edit: live at once, and it can be undone."] }); });
        kids.push(b);
      }
      list.appendChild(h("li", null, kids));
    });
    if (!r.items.length) list.appendChild(h("li", null, [h("span", { class: "muted", text: "No edits from the panel yet." })]));
    var done = h("button", { class: "btn line wide", type: "button", text: "Close" });
    close = overlay([h("h2", { text: "Edits from the panel" }), list, done]);
    done.addEventListener("click", close);
  }
  P.shopItemActions = itemActions;
  P.shopUi = { overlay: overlay, review: review, S: S, bubble: function (m) { return bubble(m); } };   // stock.js (G12),
  // payments.js (💳 Payments) use the same sheets and bubbles
  P.shopGroupActions = groupActions;
  P.shopEditorExtras = editorExtras;

  // --- Preview (S3): the real page in a phone-sized frame, view only ------------------------------------------------
  var PV_FLAVOURS = [["app", "Telegram Shop"], ["site", "Website"], ["toolkit", "Medical Toolkit"]];
  S.pv = { flavour: "app", mode: "visitor", subject: null, subjectLabel: "" };
  async function previewSegment(body, box) {
    var st = await api("GET", "shop/preview/state");
    if (!live() || S.seg !== "preview") return;
    body.textContent = "";
    if (!st.ok) { body.appendChild(msg("err", st.error || "Couldn't load.")); return; }
    if (!st.can.preview) { body.appendChild(msg("warn", "The preview is switched off (ADMIN_PANEL_ACTIONS).")); return; }
    var pv = S.pv, chips = h("div", { class: "chips pvchips" });
    PV_FLAVOURS.forEach(function (f) {
      var b = h("button", { type: "button", class: pv.flavour === f[0] ? "on" : "", text: f[1], "data-pv": f[0] });
      b.addEventListener("click", function () { pv.flavour = f[0]; screenShop(); });
      chips.appendChild(b);
    });
    body.appendChild(chips);
    if (P.shopPreviewWho) P.shopPreviewWho(body, box, pv);
    if (pv.flavour !== "toolkit" && st.sample) sampleControl(body, st.sample, pv);
    var holder = h("div", { class: "stack" });
    body.appendChild(holder);
    if (pv.flavour === "toolkit") {
      holder.appendChild(h("p", { class: "muted small", text: "The Medical Toolkit's own page (its login screen: everything else is behind its login, which the panel can't open for you)." }));
      holder.appendChild(h("div", { class: "row" }, [h("a", { class: "btn line small", href: st.toolkit, target: "_blank", rel: "noopener noreferrer", text: "Open in a new tab" })]));
      holder.appendChild(phone(st.toolkit));
      return;
    }
    if (pv.flavour === "site" && !st.web) {
      holder.appendChild(msg("warn", "The website is switched off (WEB_SHOP_ENABLED isn't set): there is no website to preview. The Telegram Shop preview works."));
      return;
    }
    var reload = h("button", { class: "btn line small", type: "button", text: "↻ Reload" });
    reload.addEventListener("click", function () { screenShop(); });
    var bar = h("div", { class: "pvbar" }, [h("span", { class: "small muted", id: "pvLabel", text: "Opening…" }), reload]);
    holder.appendChild(bar);
    holder.appendChild(h("p", { class: "muted small", text: "View only: nothing you tap in it can order, pay, send or change anything. Prices and edits are as they are now." }));
    if (pv.mode !== "visitor" && pv.mode !== "test" && !pv.subject) { bar.firstChild.textContent = "Choose who to preview as."; return; }
    var open = pv.sample && pv.mode !== "visitor"
      ? function () { return api("POST", "shop/preview/sample", { mode: pv.mode, flavour: pv.flavour, subject: pv.subject, samples: pv.sample }); }
      : function () { return api("POST", "shop/preview/open", { mode: pv.mode, flavour: pv.flavour, subject: pv.subject }); };
    var r = pv.mode === "visitor" || pv.mode === "test" ? await open() : await P.withStepUp(open);   // 🧪 test: nobody's data, no fresh check
    if (!live() || S.seg !== "preview") return;
    if (!r || !r.ok) { bar.replaceChild(h("span", { class: "small", text: "" }), bar.firstChild); holder.appendChild(msg(r && r.code === "web_off" ? "warn" : "err", (r && r.error) || "The preview couldn't be opened.")); return; }
    document.getElementById("pvLabel").textContent = "👁 " + r.label;
    var wh = document.getElementById("pvSampleWhere");   // a customer's page is the server's choice (website / Telegram)
    if (wh && pv.sample) wh.textContent = sampleWhere(pv.sample, r.flavour);
    holder.appendChild(phone(r.url));
  }
  function phone(url) {
    var f = h("iframe", { title: "Preview", sandbox: "allow-scripts allow-same-origin", referrerpolicy: "no-referrer", src: url, id: "pvFrame" });
    return h("div", { class: "phone" }, [f]);
  }
  P.shopPreview = previewSegment;

  // --- 🧪 Sample order: a made-up order shown only in this preview (owner, 9 Dec 2026) -----------------------------
  // Carried by the preview's ticket on the server (never saved in the shop, never sent, never counted); "Show in
  // preview" opens a new preview with it, "Clear" one without it.
  var SAMPLE_WHERE = { payment: "Pending Orders → Not paid yet", receipt: "Pending Orders → Payment being checked",
    preparing: "Pending Orders and 📦 My Orders", delivered: "My Subscriptions and 📦 My Orders" };
  var SAMPLE_WHERE_SITE = { payment: "My subscriptions → Pending", receipt: "My subscriptions → Pending",
    preparing: "My subscriptions → Pending", delivered: "My subscriptions → Delivered" };
  function sampleControl(body, cfg, pv) {
    var card = h("div", { class: "card stack", id: "pvSample" }, [h("b", { text: "🧪 Sample order" })]);
    body.appendChild(card);
    // 🧪 (owner, 10 Dec 2026: "Show it without choosing a real customer"): without a chosen customer / coworker the
    // sample goes to the 🧪 Test customer (a made-up, empty account): "Show in preview" switches to it
    var toTest = pv.mode === "visitor" || pv.mode === "test" || !pv.subject;
    card.appendChild(h("p", { class: "muted small", text: toTest
      ? "Shown to the 🧪 Test customer: a made-up account with no orders, so only the sample shows. No real customer's data."
      : "Shown in " + pv.subjectLabel + "'s page." }));
    card.appendChild(h("p", { class: "muted small", text: "A made-up order shown only in this preview: nothing is saved, sent, counted or seen by anyone else. Logins are fake (sample.user / Sample-1234)." }));
    var items = cfg.items || [];
    if (!items.length) { card.appendChild(h("p", { class: "muted small", text: "No subscription is on sale." })); return; }
    if (!pv.draft || !pv.draft.length) pv.draft = (pv.sample || [{ item: items[0].id, stage: "delivered" }]).map(function (e) { return Object.assign({}, e); });
    var byId = {};
    items.forEach(function (it) { byId[it.id] = it; });
    var rows = h("div", { class: "stack" });
    card.appendChild(rows);
    function drawRows() {
      rows.textContent = "";
      pv.draft.forEach(function (e, i) {
        if (!byId[e.item]) e.item = items[0].id;
        var it = byId[e.item];
        var sel = h("select", { "aria-label": "Sample subscription " + (i + 1), "data-sample-item": String(i) }, items.map(function (x) {
          return h("option", { value: x.id, text: x.name + (x.web ? "" : " (not on the website)") });
        }));
        sel.value = e.item;
        sel.addEventListener("change", function () { e.item = sel.value; if ((byId[e.item].addons || []).indexOf(e.addon) < 0) delete e.addon; drawRows(); });
        var stage = h("select", { "aria-label": "Sample stage " + (i + 1), "data-sample-stage": String(i) }, (cfg.stages || []).map(function (x) {
          return h("option", { value: x[0], text: x[1] });
        }));
        stage.value = e.stage;
        stage.addEventListener("change", function () { e.stage = stage.value; });
        var line = h("div", { class: "row pvsample" }, [h("span", { class: "small muted", text: pv.draft.length > 1 ? (i + 1) + "." : "" }), sel, stage]);
        if ((it.addons || []).length) {
          var add = h("select", { "aria-label": "Sample add-on " + (i + 1), "data-sample-addon": String(i) },
            [h("option", { value: "", text: "No add-on" })].concat(it.addons.map(function (a) { return h("option", { value: a, text: "+ " + ((cfg.addons || {})[a] || a) }); })));
          add.value = e.addon || "";
          add.addEventListener("change", function () { if (add.value) e.addon = add.value; else delete e.addon; });
          line.appendChild(add);
        }
        if (i > 0) {
          var rm = h("button", { class: "btn line small", type: "button", text: "✕", "aria-label": "Remove the second sample order" });
          rm.addEventListener("click", function () { pv.draft.splice(i, 1); drawRows(); });
          line.appendChild(rm);
        }
        rows.appendChild(line);
      });
    }
    drawRows();
    var more = h("button", { class: "btn line small", type: "button", text: "➕ A second one", id: "pvSampleMore" });
    more.addEventListener("click", function () { if (pv.draft.length < 2) { pv.draft.push({ item: pv.draft[0].item, stage: "payment" }); drawRows(); } });
    var go = h("button", { class: "btn small", type: "button", text: "Show in preview", id: "pvSampleShow" });
    go.addEventListener("click", function () {
      if (toTest && pv.mode !== "test") { pv.mode = "test"; pv.subject = null; pv.subjectLabel = ""; }
      pv.sample = pv.draft.map(function (e) { return Object.assign({}, e); }); screenShop();
    });
    var btns = h("div", { class: "row" }, [more, go]);
    if (pv.sample) {
      var clear = h("button", { class: "btn line small", type: "button", text: "Clear", id: "pvSampleClear" });
      clear.addEventListener("click", function () { pv.sample = null; screenShop(); });
      btns.appendChild(clear);
    }
    card.appendChild(btns);
    if (pv.sample) {
      card.appendChild(h("p", { class: "small", id: "pvSampleWhere", text: sampleWhere(pv.sample, pv.flavour) }));
    }
  }
  function sampleWhere(sample, flavour) {
    var where = flavour === "site" ? SAMPLE_WHERE_SITE : SAMPLE_WHERE;
    return "In the preview: " + sample.map(function (e) { return where[e.stage] || ""; }).filter(function (x, i, a) { return x && a.indexOf(x) === i; }).join(" · ") + ". Order numbers are negative (#-1, #-2): they can't be a real order's.";
  }

  // --- Preview as a customer / a coworker (S4): a fresh check, then their own Shop, view only, passwords hidden ------
  var WHO = [["visitor", "A visitor"], ["customer", "A customer"], ["coworker", "A coworker"], ["test", "🧪 Test customer"]];
  function previewWho(body, box, pv) {
    var chips = h("div", { class: "chips" });
    WHO.forEach(function (w) {
      var b = h("button", { type: "button", class: pv.mode === w[0] ? "on" : "", text: w[1], "data-who": w[0] });
      b.addEventListener("click", function () { if (pv.mode !== w[0]) { pv.mode = w[0]; pv.subject = null; pv.subjectLabel = ""; pv.sample = null; } screenShop(); });
      chips.appendChild(b);
    });
    body.appendChild(chips);
    if (pv.mode === "visitor" || pv.flavour === "toolkit") return;
    if (pv.mode === "test") {
      body.appendChild(h("p", { class: "muted small", text: "A made-up customer, logged in, with no orders, tickets or messages. No real customer's data. Add a sample order below." }));
      return;
    }
    var row = h("div", { class: "stack" });
    body.appendChild(row);
    if (pv.subject) {
      var change = h("button", { class: "btn line small", type: "button", text: "Change" });
      change.addEventListener("click", function () { pv.subject = null; screenShop(); });
      row.appendChild(h("div", { class: "row" }, [h("b", { text: pv.subjectLabel }), change]));
      row.appendChild(h("p", { class: "muted small", text: pv.mode === "customer" ? "Their Shop as they see it: the website's page for a website customer, else the Telegram Shop. Passwords, serials and codes stay hidden." : "The Shop with this coworker's prices and orders, view only." }));
      return;
    }
    if (pv.mode === "coworker") {
      api("GET", "shop/preview/coworkers").then(function (r) {
        if (!r.ok) { row.appendChild(msg("err", r.error)); return; }
        if (!r.coworkers.length) { row.appendChild(h("p", { class: "muted", text: "No coworkers." })); return; }
        r.coworkers.forEach(function (c) {
          var b = h("button", { type: "button", class: "ihead card", "data-cw": String(c.id) }, [h("span", { class: "imain" }, [h("b", { text: c.name }), h("span", { class: "muted small", text: "Coworker #" + c.id })])]);
          b.addEventListener("click", function () { pv.subject = c.id; pv.subjectLabel = "Coworker " + c.name; screenShop(); });
          row.appendChild(b);
        });
      });
      return;
    }
    var search = h("input", { type: "text", placeholder: "Customer: Telegram ID, @username or email", "aria-label": "Find a customer to preview", maxlength: "64" });
    var res = h("div", { class: "inbox" }), timer;
    row.appendChild(search); row.appendChild(res);
    search.addEventListener("input", function () {
      clearTimeout(timer);
      timer = setTimeout(async function () {
        var q = search.value.trim(); res.textContent = "";
        if (!q) return;
        var r = await api("GET", "shop/customers?q=" + encodeURIComponent(q));
        if (q !== search.value.trim()) return;
        if (!r.ok) { res.appendChild(msg("err", r.error)); return; }
        if (!r.customers.length) { res.appendChild(h("p", { class: "muted", text: "No customer found." })); return; }
        r.customers.forEach(function (u) {
          var nm = u.username ? "@" + u.username : (u.email || "ID " + u.user_id);
          var b = h("button", { type: "button", class: "ihead card" }, [h("span", { class: "imain" }, [h("b", { text: nm }), h("span", { class: "muted small", text: "ID " + u.user_id + (u.email && u.username ? " · " + u.email : "") + (u.email ? " · 🌐 website" : "") })])]);
          b.addEventListener("click", function () { previewCustomer(u.user_id, nm); });
          res.appendChild(b);
        });
      }, 350);
    });
  }
  function previewCustomer(uid, label) {
    S.pv.mode = "customer"; S.pv.subject = uid; S.pv.subjectLabel = "Customer " + (label || uid);
    if (S.pv.flavour === "toolkit") S.pv.flavour = "app";
    S.seg = "preview"; P.st.tab = "shop"; P.screenReady();
  }
  P.shopPreviewWho = previewWho;
  P.previewCustomer = previewCustomer;
  P.previewCoworker = function (id, name) {   // 🤝 Coworkers → a coworker → 👁 Preview their Shop (G16)
    S.pv.mode = "coworker"; S.pv.subject = id; S.pv.subjectLabel = "Coworker " + (name || "#" + id);
    if (S.pv.flavour !== "app") S.pv.flavour = "app";
    S.seg = "preview"; P.st.tab = "shop"; P.screenReady();
  };
  P.shopConvActions = function (uid) {
    var b = h("button", { class: "btn line small", type: "button", text: "👁 Preview as them" });
    b.addEventListener("click", function () { previewCustomer(uid, S.conv.name); });
    return b;
  };
  function shopPreview(body, box) {
    body.textContent = "";
    if (P.shopPreview) return P.shopPreview(body, box);
    body.appendChild(h("div", { class: "card empty" }, [h("p", { class: "muted", text: "The preview isn't available yet." })]));
  }

  // --- Bots ----------------------------------------------------------------------------------------------------------
  var BOTS = [["start", "/start"], ["menu", "Chat menu"], ["pay", "Payment"], ["chatbot", "Support chatbot"], ["conv", "Conversations"]];
  async function shopBots(body, box) {
    var chips = h("div", { class: "chips" });
    BOTS.forEach(function (p) {
      var b = h("button", { type: "button", class: S.bots === p[0] ? "on" : "", text: p[1], "data-bots": p[0] });
      b.addEventListener("click", function () { S.bots = p[0]; screenShop(); });
      chips.appendChild(b);
    });
    body.textContent = ""; body.appendChild(chips);
    var holder = h("div", { class: "stack" }, [h("p", { class: "muted", text: "Loading…" })]);
    body.appendChild(holder);
    if (S.bots === "conv") return conversations(holder, box);
    var d = await api("GET", "shop/bots?total=" + encodeURIComponent(S.total));
    if (!live() || S.seg !== "bots") return;
    holder.textContent = "";
    if (!d.ok) { holder.appendChild(msg("err", d.error || "Couldn't load.")); return; }
    var links = h("div", { class: "row" }, (d.links || []).map(function (l) {
      return h("a", { class: "btn line small", href: l.url, target: "_blank", rel: "noopener noreferrer", text: l.label });
    }));
    holder.appendChild(links);
    holder.appendChild(h("p", { class: "muted small", text: "What the bots show, drawn here from their own code. Buttons are pictures only." }));
    if (S.bots === "start") d.start.forEach(function (m) { holder.appendChild(bubble(m)); });
    if (S.bots === "menu") holder.appendChild(bubble(d.menu));
    if (S.bots === "pay") {
      var amt = h("input", { type: "text", inputmode: "decimal", value: S.total, "aria-label": "Order total in USD", maxlength: "8" });
      var go = h("button", { class: "btn line small", type: "button", text: "Show" });
      go.addEventListener("click", function () { S.total = amt.value.trim() || "30"; screenShop(); });
      var payEdit = h("button", { class: "btn em small", type: "button", text: "✏️ Edit payment details" });
      payEdit.addEventListener("click", function () { S.seg = "pay"; screenShop(); });
      holder.appendChild(h("div", { class: "row" }, [h("label", { class: "small", text: "Order total ($)" }), amt, go, payEdit]));
      d.payments.forEach(function (m) { holder.appendChild(bubble(m)); });
    }
    if (S.bots === "chatbot") chatbotView(holder, d.chatbot);
  }
  // Telegram Markdown (v1) made into DOM nodes: `code`, *bold* (and _italic_ for 💳 Payments' previews: ital); everything
  // else is plain text
  function mdNodes(text, ital) {
    var out = [], buf = "", i = 0;
    function flush() { if (buf) { out.push(document.createTextNode(buf)); buf = ""; } }
    while (i < text.length) {
      var c = text[i];
      if (c === "`" || c === "*" || (ital && c === "_")) {
        var j = text.indexOf(c, i + 1);
        if (j > i + 1) { flush(); out.push(h(c === "`" ? "code" : c === "*" ? "b" : "i", { text: text.slice(i + 1, j) })); i = j + 1; continue; }
      }
      buf += c; i++;
    }
    flush();
    return out;
  }
  function bubble(m) {
    var text = h("div", { class: "bbtext" }, mdNodes(m.text || "", !!m.ital));
    var kids = [h("div", { class: "bbtitle muted small", text: m.title }), h("div", { class: "bb" }, [text])];
    if (m.buttons && m.buttons.length) kids.push(h("div", { class: "bbkeys" }, m.buttons.map(function (row) {
      return h("div", { class: "bbrow" }, row.map(function (l) { return h("span", { class: "bbkey", text: l }); }));
    })));
    return h("div", { class: "bubble" }, kids);
  }
  function chatbotView(holder, c) {
    holder.appendChild(h("section", { class: "card stack" }, [h("h2", { text: "What the support chatbot is told" }),
      h("p", { class: "muted small", text: "From the shop's catalogue answer (GET /api/public_catalog); the chatbot may use an answer up to 5 minutes old." }),
      h("details", null, [h("summary", { text: "The guide (" + c.guide.length + " characters)" }), h("pre", { class: "itext", text: c.guide })]),
      c.toolkit ? h("details", null, [h("summary", { text: "Medical Toolkit" }), h("pre", { class: "itext", text: c.toolkit })]) : null]));
    var t = h("ul", { class: "mini" }, c.products.map(function (p) {
      return h("li", null, [h("span", { text: p.name + (p.section === "all" ? " · All Subscriptions" : "") + (p.in_stock ? "" : " · out of stock") + (p.promo ? " · promo" : "") }), h("span", { text: money(p.price) })]);
    }));
    holder.appendChild(h("section", { class: "card" }, [h("h2", { text: "Products it can sell (" + c.products.length + ")" }), t]));
    holder.appendChild(h("section", { class: "card" }, [h("h2", { text: "Payment methods it knows" }),
      P.kv(c.international.map(function (m, i) { return ["International " + (i + 1), m]; }).concat(c.local.map(function (l) {
        return [l.country, l.method + " · " + l.currency + (l.rate && l.rate !== 1 ? " (" + l.rate + " per $1)" : "")]; })))]));
  }

  // conversations (read-only): a customer's chat with the shop bot, the support chatbot and the website chat
  var CHANS = [["shop", "Shop bot"], ["tg", "Support chatbot"], ["web", "Website chat"]];
  function conversations(holder, box) {
    var c = S.conv;
    holder.textContent = "";
    if (c.uid) return convThread(holder, box);
    var search = h("input", { type: "text", placeholder: "Telegram ID, @username or email", value: c.q, "aria-label": "Find a customer", maxlength: "64" });
    var res = h("div", { class: "inbox" });
    holder.appendChild(search); holder.appendChild(res);
    var timer;
    async function run() {
      c.q = search.value.trim();
      if (!c.q) { res.textContent = ""; return; }
      var r = await api("GET", "shop/customers?q=" + encodeURIComponent(c.q));
      if (!live() || S.bots !== "conv" || c.q !== search.value.trim()) return;
      res.textContent = "";
      if (!r.ok) { res.appendChild(msg("err", r.error)); return; }
      if (!r.customers.length) { res.appendChild(h("p", { class: "muted", text: "No customer found." })); return; }
      r.customers.forEach(function (u) {
        var nm = u.username ? "@" + u.username : (u.email || "ID " + u.user_id);
        var b = h("button", { type: "button", class: "ihead card" }, [h("span", { class: "imain" }, [h("b", { text: nm }),
          h("span", { class: "muted small", text: "ID " + u.user_id + (u.email && u.username ? " · " + u.email : "") + " · " + P.num(u.orders) + " paid orders" })])]);
        b.addEventListener("click", function () { c.uid = u.user_id; c.name = nm; conversations(holder, box); });
        res.appendChild(b);
      });
    }
    search.addEventListener("input", function () { clearTimeout(timer); timer = setTimeout(run, 350); });
    if (c.q) run();
  }
  async function convThread(holder, box) {
    var c = S.conv, back = h("button", { class: "btn line small", type: "button", text: "← Search" });
    back.addEventListener("click", function () { c.uid = null; conversations(holder, box); });
    var chips = h("div", { class: "chips" });
    CHANS.forEach(function (p) {
      var b = h("button", { type: "button", class: c.chan === p[0] ? "on" : "", text: p[1] });
      b.addEventListener("click", function () { c.chan = p[0]; conversations(holder, box); });
      chips.appendChild(b);
    });
    var extra = P.shopConvActions ? P.shopConvActions(c.uid, box) : null;
    holder.appendChild(h("div", { class: "row" }, [back, h("b", { text: c.name || "" }), extra]));
    holder.appendChild(chips);
    var t = h("div", { class: "thread" }, [h("p", { class: "muted small", text: "Loading…" })]);
    holder.appendChild(t);
    if (c.chan === "shop") return shopChat(t, null);
    var r = await api("GET", "chat/thread?channel=" + c.chan + "&chat=" + c.uid);
    if (r && r.pending) r = await P.cmdWait(r, t.firstChild);
    t.textContent = "";
    if (!r || !r.ok) { t.appendChild(msg("err", (r && r.error) || "Couldn't load the chat.")); return; }
    var d = r.data || r;
    (d.messages || []).forEach(function (m) {
      t.appendChild(h("div", { class: "tmsg " + (m.role === "customer" ? "in" : "out") }, [h("pre", { class: "itext", text: m.text }),
        h("span", { class: "muted small", text: ({ customer: "Customer", bot: "Bot", owner: "You" }[m.role] || "Note") + " · " + P.when(m.at) })]));
    });
    if (!t.children.length) t.appendChild(h("p", { class: "muted small", text: "No messages kept for this chat." }));
  }
  async function shopChat(t, before) {
    var c = S.conv, r = await api("GET", "shop/customer/chat?id=" + c.uid + "&limit=60" + (before ? "&before=" + before : ""));
    if (!before) t.textContent = "";
    if (!r.ok) { t.appendChild(msg("err", r.error)); return; }
    var first = t.firstChild, frag = document.createDocumentFragment();
    if (r.more && r.chat.length) {
      var older = h("button", { class: "btn line small more", type: "button", text: "Older messages" });
      older.addEventListener("click", function () { older.remove(); shopChat(t, r.chat[0].id); });
      frag.appendChild(older);
    }
    r.chat.forEach(function (m) {
      frag.appendChild(h("div", { class: "tmsg " + (m.direction === "customer" ? "in" : "out") }, [h("pre", { class: "itext", text: m.body }), h("span", { class: "muted small", text: m.at })]));
    });
    if (!before && !r.chat.length) frag.appendChild(h("p", { class: "muted small", text: "No chat kept." }));
    t.insertBefore(frag, first || null);
  }
})();
