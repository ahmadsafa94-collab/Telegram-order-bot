/* 📑 Orders → Excel (G15): the delivered-subscriptions Google Sheet as the Mini App's 📑 Excel shows it — Delivered / iMD,
   search, rows in full (newest first; 🗑 DELETED rows red), ✏️ Edit / ➕ Add a row, ➕ Add to delivered subscriptions +
   ↩️ Undo (and 🔁 Transfer of what was added), 🔁 Register again on a row, 📌 Write 🔁 order #X here, 📥 the .xlsx to the
   Telegram chat (the only thing that asks for the sheet password). Every call that returns cells is a logged reveal behind
   the panel's fresh check; the rows leave the page after 3 minutes without a tap. Uses orders.js's helpers
   (MAPanel.ordersUi). Everything from the server goes in with textContent / .value / DOM nodes, never as HTML. */
(function () {
  "use strict";
  var P = window.MAPanel;
  if (!P) return;
  var h = P.h, api = P.api, msg = P.msg, setMsg = P.setMsg, kv = P.kv;
  var X = { tab: "main", q: "", seq: 0, shown: {}, header: [], d: null, idle: null, st: null };
  var FIELDS = [[0, "Subscription", "e.g. UTD VIP"], [1, "Duration", "1y, 6m, 3m"], [5, "Username", ""], [6, "Password", ""],
    [3, "Date created", "dd/mm/yy"], [4, "Date end", "dd/mm/yy (empty: worked out from Duration)"], [2, "Renewal date", "Auto, End or ddmmyy"],
    [7, "Access / Uni", "iMD tab: the serial"], [8, "Coworker", "Me"], [9, "Order", ""], [10, "Telegram ID", ""], [11, "Telegram username", ""], [12, "Renewals", "R numbers"]];
  var EXTRA = [[2, "Renewal"], [3, "Created"], [4, "Ends"], [7, "Access"], [8, "Coworker"], [9, "Order"], [10, "Telegram"], [11, "@"], [12, "Renewals"]];

  function U() { return P.ordersUi; }
  function live() { return P.st.tab === "orders" && P.ordersState && P.ordersState.seg === "sheet"; }
  function pad(cells) { var c = (cells || []).slice(0, 13).map(function (x) { return String(x == null ? "" : x); }); while (c.length < 13) c.push(""); return c; }
  function cell(r, i) { return String((r.cells || [])[i] || "").trim(); }
  function tabName() { return X.tab === "imd" ? "iMD" : "Delivered"; }

  P.ordersSheet = async function (body, box) {
    body.textContent = "";
    var st = await api("GET", "shop/sheet/state");
    if (!live()) return;
    X.st = st;
    if (!st.ok) { body.appendChild(msg("err", st.error || "Couldn't load.")); return; }
    if (!st.can.sheet) { body.appendChild(msg("warn", "📑 Excel is switched off (ADMIN_PANEL_ACTIONS).")); return; }
    if (!st.connected) body.appendChild(msg("warn", "⚠️ " + (st.why || "The Google Sheet isn't connected.")));
    if (st.waiting) body.appendChild(h("p", { class: "muted small", text: "⏳ " + st.waiting + " change(s) waiting to be written to the sheet." }));
    var file = h("button", { class: "btn line", type: "button", id: "sheetFile", text: "📥 Send me the .xlsx (password-protected)" });
    file.addEventListener("click", function () { openFile(box); });
    var seg = h("div", { class: "seg", role: "tablist", id: "sheetSeg" });
    [["main", "Delivered"], ["imd", "iMD"]].forEach(function (p) {
      var b = h("button", { type: "button", class: X.tab === p[0] ? "on" : "", text: p[1], "data-stab": p[0] });
      b.addEventListener("click", function () {
        X.tab = p[0];
        seg.querySelectorAll("button").forEach(function (x) { x.classList.toggle("on", x.getAttribute("data-stab") === X.tab); });
        load(box);
      });
      seg.appendChild(b);
    });
    var add = h("button", { class: "btn line", type: "button", id: "sheetAdd", text: "➕ Add a row (credentials, subscription)" });
    add.addEventListener("click", function () { openForm(null, box); });
    var search = h("input", { type: "text", id: "sheetSearch", maxlength: "100", autocomplete: "off", spellcheck: "false",
      "aria-label": "Search the sheet", placeholder: "🔎 name, username, order #, customer…" });
    search.value = X.q;
    var timer = null;
    search.addEventListener("input", function () { clearTimeout(timer); timer = setTimeout(function () { X.q = search.value.trim(); load(box); }, 350); });
    body.appendChild(h("div", { class: "wacts" }, [file, add]));
    body.appendChild(seg);
    body.appendChild(search);
    body.appendChild(h("p", { class: "muted small", id: "sheetInfo" }));
    body.appendChild(h("div", { class: "stack", id: "sheetRows" }));
    body.addEventListener("click", arm);
    body.addEventListener("input", arm);
    return load(box);
  };

  // the rows hold every login and password: they leave the page (and this file's memory) after 3 minutes without a tap
  // or a key, and as soon as the 📑 segment or the Orders tab is left
  function purge() {
    clearTimeout(X.idle); X.idle = null;
    X.seq++;   // a load still on its way is dropped
    X.shown = {}; X.d = null; X.header = [];
  }
  P.sheetPurge = purge;
  document.addEventListener("click", function (e) {
    var t = e.target && e.target.closest ? e.target.closest("#tabs button") : null;
    if (t && t.getAttribute("data-tab") !== "orders") purge();
  }, true);
  function arm() {
    clearTimeout(X.idle);
    X.idle = setTimeout(function () {
      purge();
      var rows = document.getElementById("sheetRows");
      if (!rows || !live()) return;
      rows.textContent = "";
      var again = h("button", { class: "btn line wide", type: "button", text: "📑 Show the rows again" });
      again.addEventListener("click", function () { load(document.getElementById("ordersMsg")); });
      rows.appendChild(h("p", { class: "muted small", text: "The rows were removed from the page after 3 minutes without activity." }));
      rows.appendChild(again);
      var info = document.getElementById("sheetInfo"); if (info) info.textContent = "";
    }, 180000);
  }

  async function load(box) {
    var rowsEl = document.getElementById("sheetRows"), info = document.getElementById("sheetInfo");
    if (!rowsEl) return;
    var seq = ++X.seq;
    rowsEl.textContent = ""; rowsEl.appendChild(h("p", { class: "muted", text: "Loading…" }));
    var r = await P.withStepUp(function () { return api("POST", "shop/sheet/rows", { tab: X.tab, q: X.q }); });
    if (seq !== X.seq || !live()) return;
    rowsEl.textContent = "";
    if (!r || !r.ok) {
      if (r && r.code === "stepup") {
        var go = h("button", { class: "btn gold wide", type: "button", text: "🔑 Confirm it's you to open the sheet" });
        go.addEventListener("click", function () { load(box); });
        rowsEl.appendChild(h("p", { class: "muted small", text: "The sheet holds every login and password: it opens after a fresh check (passkey or authenticator)." }));
        rowsEl.appendChild(go);
      } else rowsEl.appendChild(msg("err", (r && r.error) || "Couldn't load the sheet."));
      return;
    }
    arm();
    X.d = r; X.header = r.header || []; X.shown = {};
    r.rows.forEach(function (x) { X.shown[x.n] = x; });
    info.textContent = (X.q ? r.matches + " of " + r.total + " rows match" : r.total + " rows") +
      (r.rows.length < r.matches ? " · showing the newest " + r.rows.length : "") + " · newest first";
    if ((r.retarget || []).length) {
      rowsEl.appendChild(h("section", { class: "card stack", id: "sheetWaiting" }, [h("b", { text: "🔁 Waiting for their row (it changed since it was picked)" }),
        h("p", { class: "muted small pre", text: r.retarget.map(function (x) { return "Order #" + x.carrier + " · " + x.customer + " · new login " + x.user + "\n  " + x.note; }).join("\n") }),
        h("p", { class: "muted small", text: "Find the right row and tap 📌 on it." })]));
    }
    if ((r.orphans || []).length) {
      var oc = h("section", { class: "card stack", id: "sheetOrphans" }, [h("b", { text: "⚠️ Added from rows no longer in the sheet as they were" })]);
      r.orphans.forEach(function (x) {
        var line = h("div", { class: "whead" }, [h("span", { class: "small", text: x.name + " · from " + x.date + " · in " + x.customer + "'s subscriptions" })]);
        if (r.can.sheet) line.appendChild(undoButton(x.delivery_id, box));
        oc.appendChild(line);
      });
      rowsEl.appendChild(oc);
    }
    if (!r.rows.length) { rowsEl.appendChild(h("div", { class: "card empty" }, [h("p", { class: "muted", text: "Nothing found." })])); return; }
    r.rows.forEach(function (x) { rowsEl.appendChild(rowCard(x, r, box)); });
  }

  function rowCard(x, r, box) {
    var H = X.header, can = r.can || {};
    var extra = EXTRA.filter(function (e) { return cell(x, e[0]); }).map(function (e) { return ((H[e[0]] || "").trim() || e[1]) + ": " + cell(x, e[0]); }).join(" · ");
    var card = h("section", { class: "card stack wcard srow" + (x.deleted ? " ddeleted" : ""), id: "srow-" + x.n, "data-n": String(x.n) }, [
      h("div", { class: "whead" }, [h("b", { text: cell(x, 0) + (cell(x, 1) ? " · " + cell(x, 1) : "") }), h("span", { class: "muted small", text: "row " + x.n })]),
      x.deleted ? h("p", { class: "ddel", text: "🗑 " + x.deleted }) : null,
      kv([[(H[5] || "").trim() || "Username", cell(x, 5)], [(H[6] || "").trim() || "Pass", cell(x, 6)]]),
      extra ? h("p", { class: "muted small", text: extra }) : null]);
    (x.imported || []).forEach(function (m) {
      var line = h("div", { class: "whead" }, [h("span", { class: "small", text: "✅ In " + m.customer + "'s subscriptions" })]);
      var b = h("span", { class: "wacts" });
      if (can.delivered && m.user_id) {
        var t = h("button", { class: "btn line small", type: "button", text: "🔁 Transfer" });
        t.addEventListener("click", function () {
          U().openTransfer({ delivery_id: m.delivery_id, name: cell(x, 0) || "Subscription", order_id: 0, customer: m.customer, user_id: m.user_id }, box);
        });
        b.appendChild(t);
      }
      if (can.sheet) b.appendChild(undoButton(m.delivery_id, box));
      line.appendChild(b);
      card.appendChild(line);
    });
    if (!can.sheet) return card;
    var row = h("div", { class: "wacts" });
    function btn(text, fn, cls) { var b = h("button", { class: "btn " + (cls || "line") + " small", type: "button", text: text }); b.addEventListener("click", function () { fn(b); }); row.appendChild(b); return b; }
    btn("✏️ Edit", function () { openForm(x.n, box); });
    if (!x.deleted) {   // 🗑 a deleted row is frozen: restore the subscription first (the server refuses these too)
      btn("➕ Add to delivered subscriptions", function () { openImport(x.n, box); });
      btn("🔁 Register again", function () { openRereg(x.n, box); });
      (r.retarget || []).forEach(function (t) { btn("📌 Write 🔁 order #" + t.carrier + " here", function (b) { retarget(t, x.n, b, box); }); });
    }
    card.appendChild(row);
    return card;
  }

  function undoButton(did, box) {
    var b = h("button", { class: "btn line small", type: "button", text: "↩️ Undo" });
    b.addEventListener("click", async function () {
      if (!confirm("Remove it from the customer's subscriptions? The sheet row stays as it is.")) return;
      U().redrawAfter(await U().run(b, "shop/sheet/unimport", { delivery_id: did, idem: P.idem() }, box, true));
    });
    return b;
  }

  // ➕ / ✏️ a row: written to the Google Sheet right away; an edit writes only the changed cells and is refused when the
  // row in the sheet is no longer what was shown here
  function openForm(n, box) {
    var x = n ? X.shown[n] : null;
    if (n && !x) return;
    var old = x ? pad(x.cells) : null;
    var t = new Date(), today = String(t.getDate()).padStart(2, "0") + "/" + String(t.getMonth() + 1).padStart(2, "0") + "/" + String(t.getFullYear()).slice(2);
    var inputs = {}, parts = [h("h2", { text: (n ? "✏️ Edit row " + n : "➕ Add a row") + " · " + tabName() })];
    FIELDS.forEach(function (f) {
      var ta = h("textarea", { rows: "1", "data-col": String(f[0]), "aria-label": f[1], autocomplete: "off", spellcheck: "false", maxlength: "500" });
      ta.value = old ? old[f[0]] : (f[0] === 3 ? today : f[0] === 8 ? "Me" : "");
      if (ta.value.indexOf("\n") >= 0) ta.rows = Math.min(6, ta.value.split("\n").length);
      inputs[f[0]] = ta;
      parts.push(h("label", { class: "small", text: ((X.header[f[0]] || "").trim() || f[1]) + " (" + String.fromCharCode(65 + f[0]) + ")" + (f[2] ? " · " + f[2] : "") }));
      parts.push(ta);
    });
    var err = h("div"), save = h("button", { class: "btn gold wide", type: "button", text: n ? "💾 Save changes" : "➕ Add to the sheet" });
    var cancel = h("button", { class: "btn line wide", type: "button", text: "Cancel" });
    parts.push(err, save, cancel);
    var close = U().overlay(parts);
    var stop = U().idleClose(Object.keys(inputs).map(function (k) { return inputs[k]; }), done, box, n ? "✏️ Edit row" : "➕ Add a row");
    function done() { stop(); Object.keys(inputs).forEach(function (k) { inputs[k].value = ""; }); close(); }
    var key = P.idem();   // one per sheet: a lost answer + a second tap writes once
    cancel.addEventListener("click", done);
    save.addEventListener("click", async function () {
      var cells = []; for (var i = 0; i < 13; i++) cells.push(inputs[i].value.trim());
      if (!n && !cells[0] && !cells[5]) { setMsg(err, "err", "Fill in the subscription or the username."); return; }
      var body = n ? { tab: X.tab, n: n, cells: cells, expect: old, deleted: !!x.deleted, idem: key } : { tab: X.tab, cells: cells, idem: key };
      var r = await U().run(save, n ? "shop/sheet/edit" : "shop/sheet/add", body, err, true);
      if (U().closer(r)) { done(); U().redrawAfter(r); }
    });
    if (!n) inputs[0].focus();
  }

  // ➕ Add to delivered subscriptions: a subscription from before the bot, in that customer's 📋 My Subscriptions from
  // column D; nothing is sent to the customer unless ticked
  async function openImport(n, box) {
    var x = X.shown[n]; if (!x) return;
    var old = pad(x.cells);
    var info = h("p", { class: "muted small pre" , text: "Loading…" }), who = h("input", { type: "text", maxlength: "100", autocomplete: "off", spellcheck: "false", "aria-label": "Customer", placeholder: "123456789 or @username" });
    var whoMsg = h("p", { class: "small", id: "siWhoMsg" }), sel = h("select", { class: "osel", "aria-label": "Subscription" });
    var ta = h("textarea", { rows: "10", maxlength: "3500", "aria-label": "What the customer sees" });
    var tell = h("input", { type: "checkbox", "aria-label": "Tell the customer" });
    var err = h("div"), add = h("button", { class: "btn gold wide", type: "button", text: "➕ Add to their subscriptions", disabled: true });
    var cancel = h("button", { class: "btn line wide", type: "button", text: "Cancel" });
    var close = U().overlay([h("h2", { text: "➕ Add to delivered subscriptions · row " + n + " · " + tabName() }), info,
      h("label", { class: "small", text: "Customer: Telegram ID or @username" }), who, whoMsg,
      h("label", { class: "small", text: "Subscription" }), sel,
      h("label", { class: "small", text: "What the customer sees (you can change it)" }), ta,
      h("label", { class: "check" }, [tell, h("span", { text: "Tell the customer" })]), err, add, cancel]);
    var stop = function () {};
    function done() { stop(); ta.value = ""; close(); }
    cancel.addEventListener("click", done);
    var key = P.idem(), seq = 0;
    async function preview(body) {
      return P.withStepUp(function () { return api("POST", "shop/sheet/import/preview", Object.assign({ tab: X.tab, n: n, expect: old }, body || {})); });
    }
    function showWho(c) {
      whoMsg.className = "small";
      if (!c || !c.text) { whoMsg.textContent = ""; return; }
      if (c.error) { whoMsg.className = "small owarn"; whoMsg.textContent = c.error; return; }
      whoMsg.textContent = "👤 " + c.label + (c.label !== String(c.user_id) ? " · ID " + c.user_id : "") + (c.warning ? " · " + c.warning : "");
      if (c.warning) whoMsg.className = "small owarn";
    }
    var d = await preview();
    if (!d || !d.ok) { info.textContent = ""; if (!d || d.code !== "stepup") setMsg(err, "err", (d && d.error) || "Couldn't load the form."); else done(); return; }
    stop = U().idleClose([who, sel, ta, tell], done, box, "➕ Add to delivered subscriptions");
    info.textContent = cell(x, 0) + (cell(x, 1) ? " · " + cell(x, 1) : "") + " · starts " + d.start + (cell(x, 5) ? " · " + cell(x, 5) : "") +
      (d.imported && d.imported.length ? " · already in: " + d.imported.map(function (m) { return m.customer; }).join(", ") : "") + (d.note ? "\n⚠️ " + d.note : "");
    sel.appendChild(h("option", { value: d.keep_id, text: "Keep the sheet's name: " + d.keep_id }));
    var sug = d.suggested ? (d.products || []).filter(function (p) { return p.id === d.suggested; })[0] : null;
    if (sug) sel.appendChild(h("option", { value: sug.id, text: "✨ " + sug.name + " (matches the sheet)" }));
    (d.products || []).forEach(function (p) { if (p.id !== d.suggested) sel.appendChild(h("option", { value: p.id, text: p.name })); });
    sel.value = d.item_id;
    who.value = (d.customer && d.customer.text) || "";
    ta.value = d.text || "";
    showWho(d.customer);
    add.disabled = false;
    async function refresh(newText) {
      var s = ++seq;
      var r = await preview({ customer: who.value.trim(), item_id: sel.value });
      if (s !== seq) return;
      if (!r || !r.ok) { if (r && r.code !== "stepup") setMsg(err, "err", r.error || "Couldn't check that."); return; }
      showWho(r.customer);
      if (newText) ta.value = r.text || "";
    }
    sel.addEventListener("change", function () { refresh(true); });
    who.addEventListener("change", function () { refresh(false); });
    add.addEventListener("click", async function () {
      var c = who.value.trim(), text = ta.value.trim();
      if (!c) { who.focus(); setMsg(err, "err", "Type the customer's Telegram ID or @username."); return; }
      if (!text) { ta.focus(); setMsg(err, "err", "Type the message the customer sees."); return; }
      var r = await U().run(add, "shop/sheet/import", { tab: X.tab, n: n, expect: old, customer: c, item_id: sel.value, text: text, notify: tell.checked, idem: key }, err, true);
      if (U().closer(r)) { done(); U().redrawAfter(r); }
    });
  }

  // 🔁 Register again from a row: orders.js's form, on the sheet's routes
  function openRereg(n, box) {
    var x = X.shown[n]; if (!x) return;
    var t = { tab: X.tab, n: n, expect: pad(x.cells) };
    U().openRereg({ name: cell(x, 0) || "row " + n }, box, { form: ["shop/sheet/rereg/form", t], save: ["shop/sheet/rereg", t] });
  }

  // 📌 a registration again whose row changed: written into the row picked here (taken once)
  async function retarget(t, n, b, box) {
    var x = X.shown[n]; if (!x) return;
    if (!confirm("Write the new account of 🔁 order #" + t.carrier + " into row " + n + "?")) return;
    U().redrawAfter(await U().run(b, "shop/sheet/retarget", { rep: t.rep, tab: X.tab, n: n, expect: pad(x.cells), idem: P.idem() }, box, true));
  }

  // 📥 the .xlsx: locked with the sheet password, so it must be typed; it goes to the Telegram chat, never downloaded here
  function openFile(box) {
    var st = X.st || {};
    var err = h("div"), cancel = h("button", { class: "btn line wide", type: "button", text: "Cancel" });
    if (!st.password_set) {
      var c0 = U().overlay([h("h2", { text: "📥 The .xlsx" }), msg("warn", "Set the sheet password in the Mini App first (📑 Excel sheet): the file is locked with it."), cancel]);
      cancel.addEventListener("click", c0);
      return;
    }
    var pw = h("input", { type: "password", autocomplete: "off", "aria-label": "Sheet password", placeholder: "Sheet password", maxlength: "200" });
    var send = h("button", { class: "btn gold wide", type: "button", text: "📥 Send to my Telegram chat" });
    var close = U().overlay([h("h2", { text: "📥 Send me the .xlsx" }),
      h("p", { class: "muted small", text: "The file is locked with the sheet password and sent to your chat with the bot (not downloaded here). Type the sheet password:" }),
      pw, err, send, cancel]);
    var stop = U().idleClose([pw], done, box, "📥 .xlsx");   // the typed password doesn't wait on the page
    function done() { stop(); pw.value = ""; close(); }
    cancel.addEventListener("click", done);
    pw.addEventListener("keydown", function (e) { if (e.key === "Enter") send.click(); });
    send.addEventListener("click", async function () {
      if (!pw.value) { pw.focus(); setMsg(err, "err", "Type the sheet password."); return; }
      var r = await U().run(send, "shop/sheet/file", { password: pw.value, idem: P.idem() }, err, true);
      if (r && r.ok) { done(); setMsg(box, "ok", r.note || "Sent."); return; }
      pw.value = ""; pw.focus();
    });
    pw.focus();
  }
  P.sheetState = X;
})();
