/* 🧾 Orders (G13): Pending — every unit waiting for delivery, grouped per order, with the Mini App's Pending Orders
   buttons (📤 Deliver with the ready-made template + Access, the details in full with 📋, 💬 Open in chat, 🔁 Retry automatic registration,
   🔁 Ask again / ↩️ Cancel re-ask, ✏️ Edit details / 🔀 Change subscription, 🤖 Send to @Utdreg_bot, 📝 Note, 🗑 Delete order).
   Delivered (G14): every delivered subscription (the text and the iMD serial in full, owner 9 Dec 2026: "Dont hide
   passwords in the admin panel"; a tap opens the card) with 📋 Copy, ✏️ Edit, 💬 In chat, 🗑 Delete / ♻️ Restore, 🔁 Transfer,
   🔁 Register again and the 🔒 iMD serial (MAPanel.imdSerialBox); 📑 Fill missing sheet rows (12 Dec 2026). 📑 Excel (G15): sheet.js (MAPanel.ordersSheet), which
   uses this file's helpers through MAPanel.ordersUi.
   Uses panel.js's helpers (window.MAPanel) and shop.js's sheet
   (MAPanel.shopUi.overlay). Everything from the server goes in with textContent / .value / DOM nodes, never as HTML. */
(function () {
  "use strict";
  var P = window.MAPanel;
  if (!P) return;
  var h = P.h, api = P.api, msg = P.msg, setMsg = P.setMsg, busy = P.busy, kv = P.kvCopy;
  var O = { seg: "pending", flash: null, d: null, dq: "", dl: [], dseq: 0 };
  var SEGS = [["pending", "Pending"], ["delivered", "Delivered"], ["deleted", "🗑 Deleted"], ["sheet", "📑 Excel"]];
  P.tabs.orders = screenOrders;

  function live() { return P.st.tab === "orders"; }
  function overlay(parts) {
    if (P.shopUi && P.shopUi.overlay) return P.shopUi.overlay(parts);
    var ov = h("div", { class: "overlay review", role: "dialog", "aria-modal": "true" }, [h("div", { class: "card stack" }, parts)]);
    document.body.appendChild(ov);
    return function () { if (ov.parentNode) ov.parentNode.removeChild(ov); };
  }
  function screenOrders() {
    var seg = h("div", { class: "seg", role: "tablist" });
    SEGS.forEach(function (p) {
      var b = h("button", { type: "button", class: O.seg === p[0] ? "on" : "", text: p[1], "data-oseg": p[0] });
      b.addEventListener("click", function () { O.seg = p[0]; screenOrders(); });
      seg.appendChild(b);
    });
    var box = h("div", { id: "ordersMsg" }), body = h("div", { id: "ordersBody", class: "inbox" }, [h("p", { class: "muted", text: "Loading…" })]);
    P.show([h("div", { class: "bar" }, [h("h1", { text: "Orders" }), seg]), box, body]);
    if (O.flash) { setMsg(box, O.flash[0], O.flash[1]); O.flash = null; }
    if (O.seg === "sheet") return P.ordersSheet ? P.ordersSheet(body, box) : null;   // sheet.js (G15)
    if (P.sheetPurge) P.sheetPurge();   // the 📑 rows (logins, passwords) leave memory with the segment
    return O.seg === "delivered" ? delivered(body, box) : O.seg === "deleted" ? deletedOrders(body, box) : pending(body, box);
  }

  // one write: a fresh check when the server asks for it (or always, stepup), the button busy meanwhile, the answer's
  // words in `box`. needs_force: "… anyway?" and the same call again with force and a NEW idem.
  async function run(btn, name, body, box, stepup, forceWord) {
    busy(btn, true);
    var line = h("span", { class: "busyline", text: "Working…" });
    if (btn && btn.parentNode) btn.parentNode.appendChild(line);
    try {
      var call = function () { return api("POST", name, body); };
      var r = stepup ? await P.withStepUp(call) : await call();
      if (r && !r.ok && r.needs_force && forceWord && confirm((r.error || "") + " " + forceWord + " anyway?")) {
        body = Object.assign({}, body, { force: true, idem: P.idem() });
        r = await P.withStepUp(function () { return api("POST", name, body); });
      }
      if (r && r.ok) setMsg(box, "ok", r.note || "Done.");
      else if (r && r.code !== "stepup") setMsg(box, "err", r.error || "That didn't work.");
      if (r && (r.ok || r.status === 409 || r.status === 404)) P.refreshBadges();
      return r;
    } finally { busy(btn, false); if (line.parentNode) line.parentNode.removeChild(line); }
  }
  function redrawAfter(r) {
    if (r && (r.ok || r.status === 409 || r.status === 404)) { O.flash = [r.ok ? "ok" : "err", r.ok ? (r.note || "Done.") : (r.error || "Changed meanwhile.")]; screenOrders(); return true; }
    return false;
  }

  // --- Pending -------------------------------------------------------------------------------------------------------
  async function pending(body, box) {
    var r = await api("GET", "shop/orders/pending");
    if (!live() || O.seg !== "pending") return;
    body.textContent = "";
    if (!r.ok) { body.appendChild(msg("err", r.error || "Couldn't load.")); return; }
    O.d = r;
    var orders = [];
    r.items.forEach(function (i) {
      var o = orders.filter(function (x) { return x.order_id === i.order_id; })[0];
      if (!o) { o = { order_id: i.order_id, customer: i.customer, date: i.date, done: i.order_done || 0, units: [] }; orders.push(o); }
      o.units.push(i);
    });
    if (r.books_open) body.appendChild(h("p", { class: "muted small", text: "📚 " + r.books_open + " book request(s) open: answer them in the Mini App for now." }));
    if (!r.items.length) { body.appendChild(h("div", { class: "card empty" }, [h("p", { class: "muted", text: "Nothing to deliver. 🎉" })])); return; }
    if (r.locked) body.appendChild(msg("warn", "🔒 Telegram admin is locked: “Open in chat” is off until you unlock it (Security)."));
    body.appendChild(h("p", { class: "muted small", text: r.items.length + " to deliver · " + orders.length + " order" + (orders.length === 1 ? "" : "s") }));
    orders.forEach(function (o) {
      var head = h("div", { class: "ohead", id: "order-" + o.order_id }, [h("b", { text: "Order #" + o.order_id + " · " + o.customer + " · " + o.date })]);
      if (r.can.orders) {
        var del = h("button", { class: "btn red small", type: "button", text: "🗑 Delete order" });
        del.addEventListener("click", function () { deleteOrder(o, box); });
        head.appendChild(del);
      }
      body.appendChild(head);
      o.units.forEach(function (u) { body.appendChild(unitCard(u, r, box)); });
    });
  }
  function tags(u) {
    var t = [];
    if (u.admin) {
      t.push(["gold", "🧾 by admin"]);
      if (u.admin.coworker && u.admin.coworker !== "Me") t.push(["", "🤝 for " + u.admin.coworker]);
      if (u.admin.start) t.push(["gold", "📅 starts " + u.admin.start]);
    } else if (!u.via) t.push(["", "👤 Direct"]);
    else {
      t.push(["", "🤝 via " + u.via.name]);
      if (u.via.pay) t.push([u.via.pay === "paid" ? "" : "warn", "📒 " + u.via.pay]);
    }
    if (u.replaces) t.push(["gold", "🔁 replaces " + (u.replaces.order_id ? "#" + u.replaces.order_id : "row " + (u.replaces.row || ""))]);
    return h("div", { class: "otags" }, t.map(function (x) { return h("span", { class: "pill " + x[0], text: x[1] }); }));
  }
  function unitCard(u, r, box) {
    var can = r.can || {};
    var pill = u.asked_again ? ["warn", "⌛ Asked again"] : u.state === "needs_info" ? ["warn", "⌛ Waiting for customer"] : ["", "📤 Ready"];
    var fields = h("div", null, [u.fields && u.fields.length ? kv(u.fields.map(function (f) { return [f.label, f.value]; }))
      : h("p", { class: "muted small", text: "The customer has not sent any details." })]);
    var acts = h("div", { class: "stack" });
    var card = h("section", { class: "card stack wcard", id: "unit-" + u.fid }, [
      h("div", { class: "whead" }, [h("b", { text: u.name + (u.unit > 1 ? " #" + u.unit : "") }), h("span", { class: "pill " + pill[0], text: pill[1] })]),
      tags(u), fields,
      u.asked_again && u.prev_fields && u.prev_fields.length ? h("div", null, [h("p", { class: "muted small", text: "🔁 Asked again · previous details:" }),
        kv(u.prev_fields.map(function (f) { return [f.label, f.value]; }))]) : null,
      u.admin_note ? h("p", { class: "onote", text: "📝 " + u.admin_note }) : null,
      (u.addons_sent || []).length ? h("p", { class: "muted small pre", text: u.addons_sent.join("\n") }) : null,
      acts]);
    if (can.deliver && !u.imd) deliverForm(u, acts, box);
    if (!can.orders) return card;
    var row = h("div", { class: "wacts" });
    function btn(text, fn, cls) { var b = h("button", { class: "btn " + (cls || "line") + " small", type: "button", text: text }); b.addEventListener("click", function () { fn(b); }); row.appendChild(b); return b; }
    var chat = btn(u.imd ? "🤖 Renew / deliver in chat" : "💬 Open in chat", function (b) {
      run(b, "shop/orders/chat", { action: "deliver", id: u.fid, idem: P.idem() }, box);
    });
    if (r.locked) { chat.disabled = true; chat.title = "Telegram admin is locked"; }
    if (u.imd && u.state !== "needs_info") btn("🔁 Retry automatic registration", async function (b) {
      redrawAfter(await run(b, "shop/orders/unit/imd_retry", { fid: u.fid, idem: P.idem() }, box, true));
    });
    if (u.can_reask) btn("🔁 Ask again" + (u.can_switch ? " · new / renewal" : ""), function () { openReask(u, box); });
    if (u.asked_again) btn("↩️ Cancel re-ask", async function (b) {
      if (!confirm("Cancel asking again? The previous details come back and the item is ready to deliver with them.")) return;
      redrawAfter(await run(b, "shop/orders/unit/reask/cancel", { fid: u.fid, idem: P.idem() }, box, true));
    });
    if (u.can_edit || u.can_change) btn("✏️ Edit details" + (u.can_change ? " · 🔀 subscription" : ""), function () { openEdit(u, box); });
    if (u.can_utd_push) btn("🤖 Send to @Utdreg_bot", async function (b) {
      redrawAfter(await run(b, "shop/orders/unit/utd", { fid: u.fid, idem: P.idem() }, box, true, "Send"));
    });
    btn("📝 Note", function () { openNote(u, box); });
    acts.appendChild(row);
    return card;
  }

  // 📤 Deliver: the Mini App's form (openDeliver): the ready-made template, Access (column H, never shown to the customer)
  function deliverForm(u, acts, box) {
    var noCust = u.admin && !u.admin.customer;
    var tplOf = noCust && u.admin.coworker && u.admin.coworker !== "Me" ? Object.assign({}, u, { via: { name: u.admin.coworker } }) : u;
    var form = h("div", { class: "stack oform" });
    var ta = h("textarea", { rows: "8", maxlength: "3500", "aria-label": "Account details to send" });
    ta.value = deliveryTemplate(tplOf);
    var access = h("input", { type: "text", maxlength: "100", placeholder: "Access (column H, never shown to the customer)", "aria-label": "Access" });
    var send = h("button", { class: "btn gold", type: "button", text: noCust ? "📤 Send to my chat (to forward)" : "📤 Send to the customer" });
    var key = P.idem();
    send.addEventListener("click", async function () {
      var text = ta.value.trim();
      if (!text) { ta.focus(); setMsg(box, "err", "Type the account details to send."); return; }
      if (!access.value.trim()) { access.focus(); setMsg(box, "err", "Fill in Access first (it goes in column H of your delivered sheet)."); return; }
      if (/^Username:[ \t]*$/m.test(text) && /^Password:[ \t]*$/m.test(text) && !confirm("Username and Password are both still empty. Send anyway?")) return;
      if (!confirm("Send these details " + (noCust ? "to your chat" : "to " + (u.customer || "the customer")) + " for " + u.name + " (order #" + u.order_id + ")?")) return;
      var r = await run(send, "shop/unit/deliver", { fid: u.fid, text: text, access: access.value, idem: key }, box, true);
      redrawAfter(r);
    });
    form.appendChild(h("label", { class: "small", text: "Account details to send to the customer — fill in what is missing" }));
    form.appendChild(ta); form.appendChild(access); form.appendChild(h("div", { class: "wacts" }, [send]));
    if (u.state === "needs_info") form.insertBefore(h("p", { class: "muted small", text: "The customer has not sent their details yet." }), form.firstChild);
    acts.appendChild(form);
  }

  // 📝 Note (one per order, yours only)
  function openNote(u, box) {
    var ta = h("textarea", { rows: "4", maxlength: "1000", "aria-label": "Note", placeholder: "e.g. Paid the rest on WhatsApp" });
    ta.value = u.admin_note || "";
    var err = h("div"), save = h("button", { class: "btn gold wide", type: "button", text: "💾 Save note" });
    var clear = u.admin_note ? h("button", { class: "btn line wide", type: "button", text: "Clear note" }) : null;
    var cancel = h("button", { class: "btn line wide", type: "button", text: "Cancel" });
    var close = overlay([h("h2", { text: "📝 Note · Order #" + u.order_id }), h("p", { class: "muted small", text: "Only you see it (here, the Mini App and the order's lists)." }), ta, err, save, clear, cancel].filter(Boolean));
    var key = P.idem();
    cancel.addEventListener("click", close);
    async function go(b, note) {
      if (note.length > 1000) { setMsg(err, "err", "At most 1000 characters."); return; }
      var r = await run(b, "shop/orders/note", { order_id: u.order_id, note: note, idem: key }, err);
      if (r && (r.ok || r.status === 404)) { close(); redrawAfter(r); }
    }
    save.addEventListener("click", function () { go(save, ta.value.trim()); });
    if (clear) clear.addEventListener("click", function () { go(clear, ""); });
    ta.focus();
  }

  // 🗑 Delete order: the Mini App's warning; refused when the order changed meanwhile (expect_units)
  function deleteOrder(o, box) {
    var err = h("div"), go = h("button", { class: "btn red wide", type: "button", text: "🗑 Delete order #" + o.order_id });
    var cancel = h("button", { class: "btn line wide", type: "button", text: "Cancel" });
    var n = o.units.length, done = o.done;
    var close = overlay([h("h2", { text: "🗑 Delete order #" + o.order_id + "?" }),
      h("p", { text: "Delete order #" + o.order_id + " (" + o.customer + ") completely? Its " + n + " pending item" + (n === 1 ? "" : "s") +
        (done ? " and " + done + " already delivered one" + (done === 1 ? "" : "s") + " (they vanish from the customer's My Subscriptions)" : "") +
        " will be removed from the Shop, the statistics and the bot. The customer is not told. This can't be undone." }),
      err, go, cancel]);
    var key = P.idem();
    cancel.addEventListener("click", close);
    go.addEventListener("click", async function () {
      var r = await run(go, "shop/orders/delete", { order_id: o.order_id, expect_units: n, idem: key }, err, true);
      if (r && (r.ok || r.status === 409 || r.status === 404)) { close(); redrawAfter(r); }
    });
  }

  // --- 🗑 Deleted orders (owner, 20 Dec 2026): every deleted order whose copy is kept (forever), ♻️ Restore -----------
  function deletedOrders(body, box) {
    body.textContent = "";
    var search = h("input", { type: "text", id: "dordSearch", maxlength: "64", autocomplete: "off", "aria-label": "Search deleted orders",
      placeholder: "🔎 Order #, customer, coworker or item" });
    search.value = O.xq || "";
    var count = h("p", { class: "muted small", id: "dordCount" }), list = h("div", { class: "stack", id: "dordList" });
    body.appendChild(search); body.appendChild(count); body.appendChild(list);
    var timer = null;
    search.addEventListener("input", function () {
      clearTimeout(timer);
      timer = setTimeout(function () { O.xq = search.value.trim(); loadDeleted(count, list, box); }, 350);
    });
    return loadDeleted(count, list, box);
  }
  async function loadDeleted(count, list, box) {
    var seq = ++O.dseq;
    list.textContent = ""; list.appendChild(h("p", { class: "muted", text: "Loading…" }));
    var r = await api("GET", "shop/orders/deleted?q=" + encodeURIComponent(O.xq || ""));
    if (!live() || O.seg !== "deleted" || seq !== O.dseq) return;
    list.textContent = "";
    if (!r.ok) { list.appendChild(msg("err", r.error || "Couldn't load.")); return; }
    count.textContent = r.total + " deleted order" + (r.total === 1 ? "" : "s") + (O.xq ? " match your search" : "") +
      (r.items.length < r.total ? " · newest " + r.items.length + " shown" : "");
    if (!r.items.length) { list.appendChild(h("div", { class: "card empty" }, [h("p", { class: "muted", text: O.xq ? "No deleted order matches your search." : "No deleted orders." })])); return; }
    r.items.forEach(function (i) { list.appendChild(deletedCard(i, r, box)); });
  }
  function deletedCard(i, r, box) {
    var t = [["red", "🗑 Deleted " + i.deleted_at], ["", "was " + (i.status || "?")]];
    if (i.coworker) t.push(["", "🤝 " + i.coworker]);
    if (i.deleted_by) t.push(["", "by " + i.deleted_by]);
    var card = h("section", { class: "card stack wcard ddeleted", id: "dord-" + i.order_id }, [
      h("b", { text: "Order #" + i.order_id + " · " + i.customer }),
      h("p", { class: "muted small", text: (i.items.join(", ") || "—") + " · " + i.total + " · placed " + (i.created || "?") +
        " · " + i.units + " item(s)" + (i.delivered ? ", " + i.delivered + " delivered" : "") }),
      h("div", { class: "otags" }, t.map(function (x) { return h("span", { class: "pill " + x[0], text: x[1] }); }))]);
    if (!i.can_restore) { card.appendChild(h("p", { class: "muted small", text: i.why || "Can't be restored." })); return card; }
    if (!(r.can || {}).orders) return card;
    var b = h("button", { class: "btn line small", type: "button", text: "♻️ Restore" }), key = P.idem();
    b.addEventListener("click", async function () {
      if (!confirm("Restore order #" + i.order_id + " (" + i.customer + ")? It comes back as it was when deleted (the customer isn't told).")) return;
      var res = await run(b, "shop/orders/restore", { order_id: i.order_id, idem: key }, box, true);
      if (fresh(res)) key = P.idem();
      if (res && res.ok) { O.flash = ["ok", res.note || "Restored."]; screenOrders(); }
    });
    card.appendChild(b);
    return card;
  }

  // a cached refusal (404 / 409) answers the same idem forever: the next try needs a new one
  function fresh(r) { return !!r && !r.ok && (r.status === 409 || r.status === 404); }
  function options(list, cur, pick) {   // a row of choices; the chosen one is "on"
    var row = h("div", { class: "chips" });
    list.forEach(function (o) {
      var b = h("button", { type: "button", class: cur === o[0] ? "on" : "", text: o[1], "data-opt": o[0] });
      b.addEventListener("click", function () { pick(o[0]); });
      row.appendChild(b);
    });
    return row;
  }

  // 🔁 Ask again: new account / renewal / the customer chooses, an optional note
  function openReask(u, box) {
    var type = u.can_switch && u.account_type ? u.account_type : "any";
    var types = h("div"), ta = h("textarea", { rows: "3", maxlength: "1000", "aria-label": "Note to include", placeholder: "Note to include (optional)" });
    var err = h("div"), send = h("button", { class: "btn gold wide", type: "button", text: "🔁 Ask again" });
    var cancel = h("button", { class: "btn line wide", type: "button", text: "Cancel" });
    function draw() {
      types.textContent = "";
      if (!u.can_switch) return;
      var now = function (t) { return u.account_type === t ? " (as now)" : ""; };
      types.appendChild(h("p", { class: "muted small", text: "Set it up as" }));
      types.appendChild(options([["new", "🆕 New account" + now("new")], ["renew", "🔄 Renewal" + now("renew")], ["any", "↩️ Let the customer choose"]], type, function (t) { type = t; draw(); }));
    }
    draw();
    var close = overlay([h("h2", { text: "🔁 Ask again · " + u.name + " · Order #" + u.order_id }),
      h("p", { class: "muted small", text: "The customer is asked for the details again; the new ones replace the old ones." }), types, ta, err, send, cancel]);
    var key = P.idem();   // one per sheet: a lost answer + a second tap never asks the customer twice
    cancel.addEventListener("click", close);
    send.addEventListener("click", async function () {
      var r = await run(send, "shop/orders/unit/reask", { fid: u.fid, type: type, note: ta.value.trim(), idem: key }, err, true, "Ask");
      if (r && (r.ok || r.status === 404)) { close(); redrawAfter(r); return; }
      if (fresh(r)) key = P.idem();
    });
  }

  // ✏️ Edit details · 🔀 Change subscription (the Mini App's openEdit / drawEditChange): the details come from shop/orders/unit/details
  var CARRY = { username: "login_username", login_username: "username", password: "login_password", login_password: "password" };
  async function openEdit(u, box) {
    var title = h("h2", { text: "✏️ Edit details" }), sub = h("p", { class: "muted small", text: "Loading…" });
    var change = h("div", { class: "stack" }), form = h("div", { class: "stack" }), err = h("div");
    var save = h("button", { class: "btn gold wide", type: "button", text: "💾 Save changes", hidden: true });
    var cancel = h("button", { class: "btn line wide", type: "button", text: "Cancel" });
    var close = overlay([title, sub, change, form, err, save, cancel]);
    function done() { form.textContent = ""; change.textContent = ""; close(); }
    cancel.addEventListener("click", done);
    var d = await P.withStepUp(function () { return api("POST", "shop/orders/unit/details", { fid: u.fid }); });
    if (!d || !d.ok) { sub.textContent = ""; if (!d || d.code !== "stepup") setMsg(err, "err", "Could not load the details: " + ((d && d.error) || "")); else done(); return; }
    title.textContent = "✏️ " + d.name + " · Order #" + d.order_id;
    var E = { type: d.account_type === "renew" ? "renew" : "new", vals: Object.assign({}, d.fields || {}), item: "", mode: "details", ask: "any",
      key: P.idem(), ckey: P.idem() };   // one idem per sheet for ✏️ and one for 🔀: a lost answer + a second tap does it once
    var forms = d.forms || {};

    function keep() { form.querySelectorAll("input[data-k]").forEach(function (i) { E.vals[i.getAttribute("data-k")] = i.value; }); }
    function fieldInputs(list) {
      list.forEach(function (f) {
        var inp = h("input", { type: f[0].indexOf("password") >= 0 ? "text" : f[0] === "email" ? "email" : "text", "data-k": f[0], "aria-label": f[1], autocomplete: "off", maxlength: "200" });
        inp.value = E.vals[f[0]] || "";
        form.appendChild(h("label", { class: "small", text: f[1] })); form.appendChild(inp);
      });
    }
    function setType(t) {
      keep();
      ((forms.generic || {})[t] || []).concat(((forms.toolkit || {})[t] || [])).forEach(function (f) { var o = CARRY[f[0]]; if (!E.vals[f[0]] && o && E.vals[o]) E.vals[f[0]] = E.vals[o]; });
      E.type = t;
    }
    function drawEdit() {   // the same product: its account details, new account ↔ renewal
      form.textContent = "";
      form.appendChild(h("p", { class: "muted small", text: "Set it up as" }));
      form.appendChild(options([["new", "🆕 New account"], ["renew", "🔄 Renewal"]], E.type, function (t) { setType(t); drawEdit(); }));
      fieldInputs((forms[d.kind || "generic"] || forms.generic || {})[E.type] || []);
      save.textContent = "💾 Save changes"; save.hidden = false;
    }
    function product(id) { return (d.products || []).filter(function (p) { return p.id === id; })[0]; }
    function drawChange() {   // 🔀 another product (or ✍️ the details of one that has none yet)
      var p = product(E.item); form.textContent = "";
      if (!p) return;
      var fill = E.item === d.item_id, addOnly = !!(p.combo && p.combo.plan === d.item_id && d.has_details !== false);
      var needs = p.details && !addOnly;
      if (fill || addOnly) E.mode = "details";
      if (fill) form.appendChild(h("p", { class: "muted small", text: "No details were sent for this item yet: enter them and it goes on like any order." }));
      if (addOnly) form.appendChild(h("p", { class: "muted small", text: "Adds the AI add-on to this plan; the plan keeps its details." }));
      if (needs && !fill) {
        form.appendChild(h("p", { class: "muted small", text: "Account details" }));
        form.appendChild(options([["details", "✍️ Enter the details"], ["ask", d.by_admin ? "📝 No details (deliver it by hand)" : "📨 Ask the customer"]], E.mode, function (m) { keep(); E.mode = m; drawChange(); }));
      }
      var warn = [];
      if (p.oos) warn.push("⚠️ Out of stock right now.");
      if (p.instant) warn.push("⚡ Delivered automatically right after you save (" + (p.kind === "imd" ? "the iMD registration runs" : "a code from the pool") + ").");
      if (p.addon) warn.push("ℹ️ An Uptodate AI add-on goes on the Uptodate account in the same order.");
      if (warn.length) form.appendChild(h("p", { class: "small " + (p.oos || p.instant ? "owarn" : "muted"), text: warn.join(" ") }));
      if (p.details && !addOnly && E.mode === "details") {
        var kind = p.kind || "generic";
        form.appendChild(h("p", { class: "muted small", text: "Set it up as" }));
        form.appendChild(options([["new", "🆕 New account"], ["renew", "🔄 Renewal"]], E.type, function (t) { setType(t); drawChange(); }));
        if (!E.filled) { Object.keys(d.all_fields || {}).forEach(function (k) { if (E.vals[k] === undefined) E.vals[k] = d.all_fields[k]; }); E.filled = true; }
        fieldInputs((forms[kind] || {})[E.type] || []);
      }
      if (E.mode === "ask" && !d.by_admin) {
        if (needs && p.kind !== "imd") {
          form.appendChild(h("p", { class: "muted small", text: "Set it up as" }));
          form.appendChild(options([["new", "🆕 New account"], ["renew", "🔄 Renewal"], ["any", "↩️ Let the customer choose"]], E.ask, function (t) { keep(); E.ask = t; drawChange(); }));
        }
        E.noteIn = E.noteIn || h("textarea", { rows: "2", maxlength: "1000", "aria-label": "Note to include", placeholder: "Note to include (optional)" });
        form.appendChild(E.noteIn);
      }
      if (!fill) {
        var old = product(d.item_id) || { price: 0, name: d.name };
        E.total = E.total || h("input", { type: "text", inputmode: "decimal", "aria-label": "Order total", maxlength: "9", value: String(d.total || 0) });
        var diff = h("button", { class: "btn line small", type: "button", text: "± apply difference" });
        diff.addEventListener("click", function () { E.total.value = String(Math.max(0, Math.round((Number(d.total || 0) - old.price + p.price) * 100) / 100)); });
        form.appendChild(h("p", { class: "muted small", text: "Money · paid $" + (d.total || 0) + " · " + (old.name || d.name) + " $" + old.price + " → " + p.name + " $" + p.price }));
        form.appendChild(h("div", { class: "row" }, [E.total, diff]));
        form.appendChild(h("p", { class: "muted small", text: "Order total: kept unless you change it. Nothing is refunded or credited." }));
      }
      if (!d.by_admin && !fill) {
        E.notify = E.notify || h("input", { type: "checkbox", checked: true });
        form.appendChild(h("label", { class: "check" }, [E.notify, h("span", { text: "Tell the customer about the change" })]));
      }
      save.textContent = fill ? "💾 Save details" : "🔀 Change subscription"; save.hidden = false;
    }
    function itemChanged(id) {
      var p = product(id);
      E.item = id === d.item_id && (d.has_details !== false || !(p || {}).details) ? "" : id;
      setMsg(err, "", "");
      if (!E.item) {
        if (d.editable) drawEdit(); else { form.textContent = ""; save.hidden = true; if (d.problem) setMsg(err, "warn", d.problem); }
        return;
      }
      keep(); E.mode = "details"; E.ask = "any"; E.total = null; E.noteIn = null; E.notify = null;
      drawChange();
    }
    if (d.can_change) {
      sub.textContent = "Change the account details, or pick another subscription for this item.";
      var search = h("input", { type: "text", placeholder: "🔎 Search subscriptions", "aria-label": "Search subscriptions", autocomplete: "off", maxlength: "60" });
      var sel = h("select", { "aria-label": "Subscription", class: "osel" });
      var fillSel = function (q) {
        var keepV = sel.value; q = (q || "").trim().toLowerCase(); sel.textContent = "";
        (d.products || []).filter(function (p) { return p.id === d.item_id || !q || p.name.toLowerCase().indexOf(q) >= 0 || p.id.toLowerCase() === q; }).forEach(function (p) {
          var o = h("option", { value: p.id, text: p.name + " · $" + p.price + (p.id === d.item_id ? " (now)" : "") + (p.oos ? " · out of stock" : "") });
          sel.appendChild(o);
        });
        sel.value = keepV && sel.querySelector('option[value="' + CSS.escape(keepV) + '"]') ? keepV : d.item_id;
      };
      fillSel("");
      search.addEventListener("input", function () { fillSel(search.value); if (sel.value !== (E.item || d.item_id)) itemChanged(sel.value); });
      sel.addEventListener("change", function () { itemChanged(sel.value); });
      change.appendChild(h("label", { class: "small", text: "🔀 Subscription" })); change.appendChild(search); change.appendChild(sel);
      itemChanged(d.item_id);
    } else if (!d.editable) { sub.textContent = d.problem || "These details can't be edited now."; }
    else { sub.textContent = "Subscription: " + d.name + " (it can't be changed). Change the account details, or switch between a new account and a renewal."; drawEdit(); }

    save.addEventListener("click", async function () {
      keep();
      var r;
      if (!E.item) {
        var fields = {};
        ((forms[d.kind || "generic"] || forms.generic || {})[E.type] || []).forEach(function (f) { fields[f[0]] = String(E.vals[f[0]] || "").trim(); });
        r = await run(save, "shop/orders/unit/edit", { fid: u.fid, account_type: E.type, fields: fields, idem: E.key }, err, true, "Save");
        if (fresh(r)) E.key = P.idem();
      } else {
        var p = product(E.item), fill = E.item === d.item_id, addOnly = !!(p.combo && p.combo.plan === d.item_id && d.has_details !== false);
        var asking = p.details && E.mode === "ask" && !fill, details = null;
        if (!asking && !addOnly) {
          details = {};
          if (p.details) { details.account_type = E.type; ((forms[p.kind || "generic"] || {})[E.type] || []).forEach(function (f) { details[f[0]] = String(E.vals[f[0]] || "").trim(); }); }
        }
        var total = null;
        if (E.total && E.total.value.trim() !== "" && Number(E.total.value) !== Number(d.total || 0)) {
          total = Number(E.total.value);
          if (!isFinite(total) || total < 0 || total > 10000) { setMsg(err, "err", "Type the order total in USD (0 to 10000)."); return; }
        }
        r = await run(save, "shop/orders/unit/change", { fid: u.fid, item_id: p.id, mode: asking ? "ask" : "details", details: details, ask_type: E.ask,
          note: E.noteIn ? E.noteIn.value.trim() : "", total: total, notify: E.notify ? E.notify.checked : false, idem: E.ckey }, err, true, "Change");
        if (fresh(r)) E.ckey = P.idem();
      }
      if (r && r.field) { var el = form.querySelector('input[data-k="' + CSS.escape(r.field) + '"]'); if (el) el.focus(); }
      if (r && (r.ok || r.status === 404)) { done(); redrawAfter(r); }
    });
  }

  // --- Delivered (G14) ------------------------------------------------------------------------------------------------
  // a form holding customer data closes itself after a minute without typing or tapping (🔁 Register again, 📑 Excel's forms)
  function idleClose(nodes, done, box, what) {
    var timer = null;
    function arm() {
      clearTimeout(timer);
      timer = setTimeout(function () { done(); setMsg(box, "warn", what + " closed after a minute without typing: the details aren't kept on the page. Open it again to go on."); }, 60000);
    }
    nodes.forEach(function (n) { n.addEventListener("input", arm); n.addEventListener("click", arm); });
    arm();
    return function () { clearTimeout(timer); };
  }
  function delivered(body, box) {
    body.textContent = "";
    var search = h("input", { type: "text", id: "delSearch", maxlength: "100", autocomplete: "off", "aria-label": "Search delivered subscriptions",
      placeholder: "🔎 #12, name, customer, ID, text, coworker, “deleted”" });
    search.value = O.dq || "";
    var count = h("p", { class: "muted small", id: "delCount" }), list = h("div", { class: "stack", id: "delList" }), more = h("div", { class: "stack" });
    var fill = h("button", { class: "btn line small", type: "button", id: "sheetFillBtn", text: "📑 Fill missing sheet rows" });
    fill.addEventListener("click", function () { openSheetFill(fill, box); });
    body.appendChild(fill);
    body.appendChild(search); body.appendChild(count); body.appendChild(list); body.appendChild(more);
    var timer = null;
    search.addEventListener("input", function () {
      clearTimeout(timer);
      timer = setTimeout(function () { O.dq = search.value.trim(); loadDelivered(true, count, list, more, box); }, 350);
    });
    return loadDelivered(true, count, list, more, box);
  }
  async function loadDelivered(reset, count, list, more, box) {
    var seq = ++O.dseq;
    if (reset) { O.dl = []; list.textContent = ""; list.appendChild(h("p", { class: "muted", text: "Loading…" })); }
    var r = await api("GET", "shop/delivered?q=" + encodeURIComponent(O.dq || "") + "&offset=" + (reset ? 0 : O.dl.length));
    if (!live() || O.seg !== "delivered" || seq !== O.dseq) return;
    if (reset) list.textContent = "";
    more.textContent = "";
    if (!r.ok) { list.appendChild(msg("err", r.code === "off" ? "Delivered is switched off (ADMIN_PANEL_ACTIONS)." : (r.error || "Couldn't load."))); return; }
    r.items.forEach(function (i) { O.dl.push(i); list.appendChild(deliveredCard(i, r, box)); });
    count.textContent = r.total + " delivered" + (O.dq ? " match your search" : "") + (r.deleted_total ? " · " + r.deleted_total + " deleted" : "");
    if (!O.dl.length) list.appendChild(h("div", { class: "card empty" }, [h("p", { class: "muted", text: O.dq ? "No delivered subscription matches your search." : "Nothing has been delivered yet." })]));
    if (r.locked) more.appendChild(msg("warn", "🔒 Telegram admin is locked: “In chat” is off until you unlock it (Security)."));
    if (O.dl.length < r.total) {
      var b = h("button", { class: "btn line wide", type: "button", text: "Show more" });
      b.addEventListener("click", function () { busy(b, true); loadDelivered(false, count, list, more, box); });
      more.appendChild(b);
    }
  }
  function deliveredCard(i, r, box) {
    var can = r.can || {};
    var head = h("button", { type: "button", class: "dhead", "aria-expanded": "false" }, [
      h("span", { class: "dtitle" }, [h("b", { text: i.name }), h("span", { class: "muted", text: " #" + i.order_id })]),
      h("span", { class: "pill" + (i.deleted ? " red" : ""), text: i.deleted ? "🗑 DELETED" : "✅" })]);
    var inner = h("div", { class: "stack", hidden: true });
    var card = h("section", { class: "card stack wcard" + (i.deleted ? " ddeleted" : ""), id: "deliv-" + (i.delivery_id || "f" + i.fid) }, [
      head, h("p", { class: "muted small", text: (i.customer || "") + (i.user_id ? " · ID " + i.user_id : "") + " · " + (i.date || "") }),
      i.transfer ? h("p", { class: "muted small", text: "🔁 from " + i.transfer.from + " (" + i.transfer.date + ")" }) : null,
      tags(i),
      i.deleted ? h("p", { class: "ddel", text: "🗑 Deleted " + i.deleted.date + " — " + i.deleted.reason }) : null, inner]);
    head.addEventListener("click", function () {
      if (!inner.hidden) { inner.textContent = ""; inner.hidden = true; head.setAttribute("aria-expanded", "false"); return; }
      drawOpen(i, can, r, inner, box);
      inner.hidden = false; head.setAttribute("aria-expanded", "true");
    });
    return card;
  }
  function drawOpen(i, can, r, inner, box) {
    inner.textContent = "";
    var full = i.text || "";   // in full (owner, 9 Dec 2026)
    var pre = h("pre", { class: "itext", text: full || "No text on file for this delivery." });
    inner.appendChild(pre);
    var codes = (i.serial && i.serial.codes) || [];
    if (i.serial && i.fid && can.deliver) inner.appendChild(P.imdSerialBox({ fid: i.fid, serial: i.serial }, box));
    else if (codes.length) {
      var sc = h("code", { text: "🔒 Serial: " + codes.join(" + ") });
      inner.appendChild(h("div", { class: "row adminonly" }, [sc, P.copyButton(codes.join(" + "), sc, "📋 Copy", "Copy serial")]));
    }
    if (i.admin_note) inner.appendChild(h("p", { class: "onote", text: "📝 " + i.admin_note }));
    var row = h("div", { class: "wacts" });
    function btn(text, fn, cls) { var b = h("button", { class: "btn " + (cls || "line") + " small", type: "button", text: text }); b.addEventListener("click", function () { fn(b); }); row.appendChild(b); return b; }
    if (full) row.appendChild(P.copyButton(full, pre));
    if (can.delivered) {
      if (i.delivery_id && !i.deleted && full) btn("✏️ Edit", function () { openEditDelivery(i, full, box); });
      if (i.delivery_id && !i.deleted) {
        var chat = btn("💬 In chat", function (b) { run(b, "shop/orders/chat", { action: "editdeliv", id: i.delivery_id, idem: P.idem() }, box); });
        if (r.locked) { chat.disabled = true; chat.title = "Telegram admin is locked"; }
      }
      if (i.can_delete) btn(i.deleted ? "♻️ Restore" : "🗑 Delete", function (b) { if (i.deleted) restoreDelivery(i, b, box); else openDeleteDelivery(i, box); }, i.deleted ? "line" : "red");
      if (i.can_transfer) btn("🔁 Transfer", function () { openTransfer(i, box); });
      if (i.can_reregister) btn("🔁 Register again", function () { openRereg(i, box); });
    }
    if (row.firstChild) inner.appendChild(row);
    var lines = (i.rereg_open ? ["🔁 Being registered again (order #" + i.rereg_open + " in Pending)"] : [])
      .concat((i.rereg || []).map(function (x) { return "🔁 Registered again " + x.date + " (order #" + x.order_id + ")" + (x.old_user ? " · old login: " + x.old_user : ""); }));
    if (lines.length) inner.appendChild(h("p", { class: "muted small pre", text: lines.join("\n") }));
  }
  function noCustomer(i) { return !!i.admin && !i.user_id; }   // an order by the admin without a Telegram customer
  function closer(r) { return !!r && (r.ok || r.status === 404 || r.status === 409); }

  // ✏️ Edit what was delivered (the Mini App's openEditDelivery): the full text, ☑ tell the customer
  function openEditDelivery(i, full, box) {
    var ta = h("textarea", { rows: "10", maxlength: "3500", "aria-label": "Account details the customer received" });
    ta.value = full;
    var tell = h("input", { type: "checkbox", "aria-label": "Tell the customer" }); tell.checked = !noCustomer(i);
    var err = h("div"), save = h("button", { class: "btn gold wide", type: "button", text: "💾 Save changes" });
    var cancel = h("button", { class: "btn line wide", type: "button", text: "Cancel" });
    var close = overlay([h("h2", { text: "✏️ Edit · " + i.name + " · Order #" + i.order_id }), h("p", { class: "muted small", text: i.customer || "" }),
      h("label", { class: "small", text: "Account details the customer received" }), ta,
      noCustomer(i) ? null : h("label", { class: "check" }, [tell, h("span", { text: "Tell the customer (their message is updated)" })]), err, save, cancel].filter(Boolean));
    function done() { ta.value = ""; close(); }
    var key = P.idem();   // one per sheet: a lost answer + a second tap edits once
    cancel.addEventListener("click", done);
    save.addEventListener("click", async function () {
      var text = ta.value.trim();
      if (!text) { ta.focus(); setMsg(err, "err", "Type the corrected account details."); return; }
      var r = await run(save, "shop/delivered/edit", { delivery_id: i.delivery_id, text: text, notify: noCustomer(i) ? false : tell.checked, idem: key }, err, true);
      if (closer(r)) { done(); redrawAfter(r); }
    });
    ta.focus();
  }

  // 📑 Fill missing sheet rows (owner, 12 Dec 2026): the delivered units whose row isn't in the delivered sheet, the ones
  // left out with the reason, then "Add N rows" (only the ids shown: 409 when the list changed meanwhile). No password,
  // serial or access comes to the page: "•••" stands for them.
  async function openSheetFill(btn, box) {
    busy(btn, true);
    var r;
    try { r = await P.withStepUp(function () { return api("POST", "shop/delivered/sheetfill/preview", {}); }); }
    finally { busy(btn, false); }
    if (!r || !r.ok) { if (r && r.code !== "stepup") setMsg(box, "err", r.error || "Couldn't check the sheet."); return; }
    var line = function (m, extra) {
      return h("div", { class: "card sfrow" }, [h("b", { text: "#" + m.order_id + " · " + m.product }),
        h("p", { class: "small pre", text: "Login: " + (m.login || "—") + " · Password: •••" + extra })]);
    };
    var add = h("button", { class: "btn gold wide", type: "button", id: "sheetFillAdd", text: "➕ Add " + r.missing.length + " row" + (r.missing.length === 1 ? "" : "s"), disabled: !r.missing.length });
    var err = h("div"), cancel = h("button", { class: "btn line wide", type: "button", text: "Close" });
    var miss = h("div", { class: "stack sflist", id: "sheetFillMissing" }, r.missing.length ? r.missing.map(function (m) {
      return line(m, "\nDelivered " + (m.delivered || "?") + " · tab " + m.tab);
    }) : [h("p", { class: "muted", text: "✅ Every delivered subscription is in the sheet." })]);
    var skip = h("div", { class: "stack sflist", id: "sheetFillSkipped" }, r.skipped.map(function (m) { return line(m, "\n⏭ " + m.reason); }));
    var close = overlay([h("h2", { text: "📑 Fill missing sheet rows" }),
      h("p", { class: "muted small", text: "Delivered subscriptions with no row in your delivered sheet (column J = order #, or column F = login). Each gets the row a new delivery gets, pink at the bottom of its tab." }),
      h("h3", { text: r.missing.length + " missing" }), miss,
      r.skipped.length ? h("h3", { text: r.skipped.length + " left out" }) : null, r.skipped.length ? skip : null,
      err, add, cancel].filter(Boolean));
    var key = P.idem(), ids = r.missing.map(function (m) { return m.id; });
    cancel.addEventListener("click", close);
    add.addEventListener("click", async function () {
      if (!confirm("Add " + ids.length + " row" + (ids.length === 1 ? "" : "s") + " to the delivered sheet?")) return;
      var res = await run(add, "shop/delivered/sheetfill", { expect: ids, idem: key }, err, true);
      if (closer(res)) { close(); setMsg(box, res.ok ? "ok" : "err", res.ok ? res.note : (res.error || "Changed meanwhile.")); }
    });
  }

  // 🗑 Delete (a reason, ☐ tell the customer) / ♻️ Restore
  function openDeleteDelivery(i, box) {
    var ta = h("textarea", { rows: "3", maxlength: "500", "aria-label": "Why is it deleted", placeholder: "Why? (required)" });
    var tell = h("input", { type: "checkbox", "aria-label": "Tell the customer" });
    var err = h("div"), go = h("button", { class: "btn red wide", type: "button", text: "🗑 Delete" });
    var cancel = h("button", { class: "btn line wide", type: "button", text: "Cancel" });
    var close = overlay([h("h2", { text: "🗑 Delete · " + i.name + " · #" + i.order_id }),
      h("p", { class: "muted small", text: "A marker, not a refund: it stays here marked DELETED with your reason, the customer no longer sees it, its Excel row turns red. ♻️ Restore undoes it." }),
      ta, noCustomer(i) ? null : h("label", { class: "check" }, [tell, h("span", { text: "Tell the customer it's no longer active" })]), err, go, cancel].filter(Boolean));
    var key = P.idem();
    cancel.addEventListener("click", close);
    go.addEventListener("click", async function () {
      var reason = ta.value.trim();
      if (reason.length < 3 || reason.length > 500) { ta.focus(); setMsg(err, "err", "Write the reason (3–500 characters)."); return; }
      if (!confirm("Delete " + i.name + " #" + i.order_id + "?")) return;
      var r = await run(go, "shop/delivered/delete", { delivery_id: i.delivery_id, reason: reason, notify: tell.checked, idem: key }, err, true);
      if (closer(r)) { close(); redrawAfter(r); }
    });
    ta.focus();
  }
  async function restoreDelivery(i, b, box) {
    if (!confirm("Restore " + i.name + " #" + i.order_id + "? The customer sees it again and its Excel row turns pink.")) return;
    redrawAfter(await run(b, "shop/delivered/delete", { delivery_id: i.delivery_id, restore: true, notify: false, idem: P.idem() }, box, true));
  }

  // 🔁 Transfer: the customer typed is looked up first (preview), then that Telegram ID is sent
  function openTransfer(i, box) {
    var who = h("input", { type: "text", maxlength: "100", autocomplete: "off", spellcheck: "false", "aria-label": "New customer", placeholder: "Telegram ID, @username or t.me link" });
    var out = h("p", { class: "small pre", id: "trResolved" });
    var nNew = h("input", { type: "checkbox", "aria-label": "Send the details to the new customer" }); nNew.checked = true;
    var nOld = h("input", { type: "checkbox", "aria-label": "Tell the old customer" });
    var err = h("div"), send = h("button", { class: "btn gold wide", type: "button", text: "🔁 Transfer", disabled: true });
    var cancel = h("button", { class: "btn line wide", type: "button", text: "Cancel" });
    var close = overlay([h("h2", { text: "🔁 Transfer · " + i.name + (i.order_id ? " · #" + i.order_id : "") }),
      h("p", { class: "muted small", text: "Now with " + i.customer + ". It moves out of their subscriptions into the new customer's." }), who, out,
      h("label", { class: "check" }, [nNew, h("span", { text: "Send the account details to the new customer" })]),
      h("label", { class: "check" }, [nOld, h("span", { text: "Tell the old customer" })]), err, send, cancel]);
    var T = { seq: 0, to: null, label: "" }, timer = null, key = P.idem();
    cancel.addEventListener("click", function () { clearTimeout(timer); close(); });
    who.addEventListener("input", function () { T.to = null; T.seq++; send.disabled = true; clearTimeout(timer); timer = setTimeout(preview, 450); });
    async function preview() {
      var v = who.value.trim(), seq = ++T.seq;
      out.className = "small pre muted";
      if (!v) { out.textContent = ""; return; }
      out.textContent = "Looking them up…";
      var r = await P.withStepUp(function () { return api("POST", "shop/delivered/transfer/preview", { delivery_id: i.delivery_id, customer: v }); });
      if (seq !== T.seq) return;
      if (!r || !r.ok) { out.className = "small pre owarn"; out.textContent = (r && r.error) || "Couldn't look them up."; return; }
      out.className = "small pre";
      out.textContent = "→ " + r.to.label + " · ID " + r.to.user_id + (r.to.warning ? "\n⚠️ " + r.to.warning : "") +
        (r.kind === "import" ? "" : r.moves_order ? "\nThe whole order #" + r.order_id + " moves with it." : "\nOnly this item moves; order #" + r.order_id + " stays with the buyer.");
      T.to = r.to.user_id; T.label = r.to.label; send.disabled = false;
    }
    send.addEventListener("click", async function () {
      if (!T.to || !confirm("Transfer it to " + T.label + "?")) return;
      var r = await run(send, "shop/delivered/transfer", { delivery_id: i.delivery_id, customer: String(T.to), from: i.user_id, notify_new: nNew.checked, notify_old: nOld.checked, idem: key }, err, true);
      if (closer(r)) { close(); redrawAfter(r); return; }   // a cached 404 / 409 (changed meanwhile) closes the sheet
      send.disabled = !T.to;
    });
    who.focus();
  }

  // 🔁 Register again: a new account that overwrites the old one once delivered (not a sale), the Mini App's replacement form
  // via (📑 Excel, G15): {form: [route, body], save: [route, body]} for a sheet row; default = this delivery
  async function openRereg(i, box, via) {
    via = via || { form: ["shop/delivered/rereg/form", { delivery_id: i.delivery_id }], save: ["shop/delivered/rereg", { delivery_id: i.delivery_id }] };
    var what = h("p", { class: "muted small pre", text: "Loading…" }), sel = h("select", { class: "osel", "aria-label": "Registered again as" });
    var form = h("div", { class: "stack" }), dates = h("div"), err = h("div");
    var tell = h("input", { type: "checkbox", "aria-label": "Send the new details to the customer" }); tell.checked = true;
    var save = h("button", { class: "btn gold wide", type: "button", text: "🔁 Register again", hidden: true });
    var cancel = h("button", { class: "btn line wide", type: "button", text: "Cancel" });
    var close = overlay([h("h2", { text: "🔁 Register again · " + i.name }), what, h("label", { class: "small", text: "Registered again as" }), sel,
      form, h("p", { class: "muted small", text: "Dates" }), dates, h("label", { class: "check" }, [tell, h("span", { text: "Send the new details to the customer" })]), err, save, cancel]);
    var stop = function () {};
    function done() { stop(); form.textContent = ""; close(); }
    cancel.addEventListener("click", done);
    var d = await P.withStepUp(function () { return api("POST", via.form[0], via.form[1]); });
    if (!d || !d.ok) { what.textContent = ""; if (!d || d.code !== "stepup") setMsg(err, "err", (d && d.error) || "Couldn't load the form."); else done(); return; }
    stop = idleClose([form, sel, dates], done, box, "🔁 Register again");
    var rp = d.replace || {}, R = { dates: "keep", vals: {}, key: P.idem() };
    Object.keys(rp.prefill || {}).forEach(function (k) { if (k !== "password") R.vals[k] = rp.prefill[k]; });
    what.textContent = "🔁 Replaces " + (rp.order_id ? "order #" + rp.order_id : "row " + rp.row) + " · " + (rp.name || "") + " · " + (rp.customer || "") +
      (rp.old_user ? "\nOld login: " + rp.old_user : "") + (rp.start ? " · started " + rp.start : "") +
      "\nNot a sale: no price, nothing in the sales. The old login stays until the new one is delivered; then it is overwritten in the bot and in your sheet.";
    (d.products || []).forEach(function (p) { sel.appendChild(h("option", { value: p.id, text: p.name })); });
    if ((d.products || []).some(function (p) { return p.id === rp.item_id; })) sel.value = rp.item_id;
    function product() { return (d.products || []).filter(function (p) { return p.id === sel.value; })[0]; }
    function keep() { form.querySelectorAll("input[data-k]").forEach(function (x) { R.vals[x.getAttribute("data-k")] = x.value; }); }
    function fields() { var p = product(); return p && p.details ? (((d.forms || {})[p.kind || "generic"] || {}).new || []) : []; }
    function drawForm() {
      form.textContent = "";
      var list = fields();
      if (list.length) form.appendChild(h("p", { class: "muted small", text: "New account details (a registration again is always a new account)" }));
      list.forEach(function (f) {
        var inp = h("input", { type: f[0] === "email" ? "email" : "text", "data-k": f[0], "aria-label": f[1], autocomplete: "off", maxlength: "200" });
        inp.value = R.vals[f[0]] || "";
        form.appendChild(h("label", { class: "small", text: f[1] })); form.appendChild(inp);
      });
    }
    function drawDates() { dates.textContent = ""; dates.appendChild(options([["keep", "Keep the original start and expiry"], ["fresh", "Fresh period from today"]], R.dates, function (v) { R.dates = v; drawDates(); })); }
    sel.addEventListener("change", function () { keep(); drawForm(); });
    drawForm(); drawDates(); save.hidden = false;
    save.addEventListener("click", async function () {
      keep();
      var p = product();
      if (!p) { setMsg(err, "err", "Pick the subscription."); return; }
      var details = null;
      if (p.details) { details = { account_type: "new" }; fields().forEach(function (f) { details[f[0]] = String(R.vals[f[0]] || "").trim(); }); }
      var r = await run(save, via.save[0], Object.assign({}, via.save[1], { item_id: p.id, details: details, dates: R.dates, notify: tell.checked, idem: R.key }), err, true);
      if (closer(r)) { done(); redrawAfter(r); return; }   // a cached 404 / 409 closes the sheet; a 502 keeps its idem
    });
  }

  // Ready-made delivery message per subscription: a copy of the Mini App's deliveryTemplate (index.html), kept equal by
  // admin_panel_orders_test.py's parity check
  var TPL_WARN_APP = "❌🛑 STRICTLY , DO NOT USE the account on the browser (web) or try to change the password as this will lead to blocking the account by Uptodate and it cant be restored. Use the account on the mobile app only.";
  var TPL_WARN_WEB = "❌🛑 STRICTLY , DO NOT USE the account of the app on the official website or try to change the password as this will lead to blocking the account by Uptodate and it cant be restored. Use the account on the mobile app only.";
  var TPL_UP_RENEW = "♦️ Uptodate account we gave you will automatically be disabled after 3 months, and we will automatically renew it for you. You dont have to do anything about it. ";
  var TPL_LOSE = "♦️ If you lose access to the account you bought, just contact us to renew your subscription or fix it.";
  var TPL_AMBOSS = ["♦️Though the account is personal, You cant change the username or password to keep the license active.", " ", "♦️If you face any problems, kindly contact us to fix it."];
  var TPL_CW_UTD = "❌🛑 Use this account on the UpToDate mobile app only (not on the website), and don't change its password: either gets the account blocked by UpToDate.";
  function deliveryTemplate(i) {
    if (i.via) {   // a coworker's order: just the login (+ the app-only remark for UpToDate)
      var utd = (i.template || "").indexOf("uptodate") === 0;
      var l = ["Username: ", "Password: "];
      if (i.template === "uptodate_web") l.push("", "Website (utd.libook.xyz):", "Username: ", "Password: ");
      if (utd) l.push("", TPL_CW_UTD);
      return l.join("\n");
    }
    var date = (i.day ? new Date(i.day + "T12:00:00") : new Date()).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" });
    var dur = i.duration || "1 Year", durl = dur.toLowerCase(), title = i.title || i.name;
    var guar = "♦️Your subscription is guaranteed the whole duration of " + durl + ".";
    var remarksApp = ["Remarks:", "", TPL_WARN_APP, "", "", TPL_UP_RENEW, "", guar, "", TPL_LOSE];
    var lines;
    switch (i.template) {
      case "uptodate":
        lines = ["Subscription:  " + durl, "Date: " + date, "", "Username:", "Password:", "", "", ""].concat(remarksApp); break;
      case "uptodate_app":
        lines = ["Subscription: " + title + " - " + durl, "Date: " + date, "", "Username:", "Password:", "", "", ""].concat(remarksApp); break;
      case "uptodate_web":
        lines = ["Subscription: " + title, "Date: " + date + " (" + dur + ")", "", "", "✅ App credentials: (dont use on website) ", "Username: ", "Password: ", "", "",
          "✅ Website Credentials through utd.libook.xyz ", "Username: ", "Password: ", "", "", "", "Remarks:", "", TPL_WARN_WEB, "", "", TPL_UP_RENEW, "", guar, "", TPL_LOSE]; break;
      case "amboss_premium":
        lines = ["✅ Amboss official " + durl + " full Access", "Date: " + date, "", "Username:", "Password: ", ""].concat(TPL_AMBOSS); break;
      case "amboss_library":
        lines = ["✅ Amboss Library - " + durl, "Date: " + date, "", "Username:", "Password: ", ""].concat(TPL_AMBOSS); break;
      case "imd": {
        var dl = (i.duration || "1 Year").toLowerCase();
        lines = ["✅ IMD " + dl + " Full Access ", "", "Date: " + date, "", "Username: ", "Password: ", "",
          "⭕️ This account is restricted to simultaneous use on a single device. Device changes are permitted; however, logging in on a new device will automatically terminate the session on the previous one.", "",
          "♦️ This account is designated for exclusive use by one individual. Please ensure your password is not shared with others. Unauthorized sharing or misuse may result in account suspension.", "",
          "🛑 Installation Guide:", "", "http://en.imedicaldoctor.net/dl", "",
          "🌐 Web Version for all platforms: ", "www.imdweb.org", "", "",
          "📱App version for Android:", "sg.imedicaldoctor.net/imd200.apk"]; break; }
      default:
        lines = ["Subscription: " + title + " - " + durl, "Date: " + date, "", "Username:", "Password:", "", "", "", "Remarks:", "", guar, "", TPL_LOSE];
    }
    return lines.join("\n");
  }
  P.ordersTemplate = deliveryTemplate;
  P.ordersUi = { run: run, overlay: overlay, redrawAfter: redrawAfter, idleClose: idleClose, closer: closer, options: options,
    openTransfer: openTransfer, openRereg: openRereg, live: live };
  P.ordersState = O;
})();
