/* 💳 Shop → Payments (G11, owner 10 Dec 2026: "Let me be able to edit payment methods from here"): every payment detail a
   customer is told to pay to (each country's text and short name, the money apps, the crypto wallets and exchange UIDs,
   Palestine), its current text drawn as the bot's bubble; ✏️ Edit (the bot's Telegram Markdown, a live preview) or
   ↩️ Reset to default, each through a review sheet (before → after, "Customers will be told to pay to this from now on")
   and a fresh check; ↩️ Undo for 10 minutes and History → Revert. 👁 Hide / Show per method and ➕ Add payment method (an
   added method also ⚙️ Settings and 🗑 Delete), each with its own review sheet (owner, 10 Dec 2026). Uses panel.js's helpers (window.MAPanel) and shop.js's
   sheets (MAPanel.shopUi). Everything from the server goes in with textContent / DOM nodes, never as HTML. */
(function () {
  "use strict";
  var P = window.MAPanel;
  if (!P) return;
  var h = P.h, api = P.api, msg = P.msg, setMsg = P.setMsg, busy = P.busy;
  var GROUPS = [["local", "💱 Local transfers (by country)"], ["apps", "📲 Money apps"], ["crypto", "₿ Crypto"], ["intl", "🌍 Card and Telegram Stars"], ["chat", "💬 Support chat only"]];
  var KIND_HELP = {
    text: "The bot's Telegram Markdown: *bold*, _italic_, `tap to copy` (use it for every number, alias or address). No HTML, no [ ] links, no backslashes.",
    label: "One short line, plain text (what the support chatbot says this method is). No account details here.",
    wallet: "The address only. It is checked: BEP20 = 0x + 40 hex, TRC20 = T + 33 characters with a valid checksum, BTC = bc1… / 1… / 3… with a valid checksum."
  };
  var C = { open: null };

  function ui() { return P.shopUi; }
  // 🩺 the same page for medicaltoolkit.app's own list (the Toolkit tab, toolkit.js): other routes, other words
  function tk() { return C.site === "toolkit"; }
  function rt(name) { return (tk() ? "toolkit/pay/" : "shop/pay/") + name; }
  function store() { return tk() ? P.tkTab : ui().S; }
  function live() { return tk() ? P.st.tab === "toolkit" && P.tkTab.seg === "pay" : P.st.tab === "shop" && ui() && ui().S.seg === "pay"; }
  // the owner went elsewhere while the server checked: no sheet for one site's change over the other site's page
  function moved(site) { return site !== C.site || !live(); }
  function shopMsg() { return document.getElementById(tk() ? "tkMsg" : "shopMsg"); }

  function preview(it, value) {
    if (it.kind === "label") return h("div", { class: "card" }, [h("b", { text: value })]);
    if (it.kind === "wallet") return h("div", { class: "bubble" }, [h("div", { class: "bb" }, [h("div", { class: "bbtext" }, [h("code", { text: value })])])]);
    return ui().bubble({ title: "", text: (it.group === "crypto" ? "" : "Amount to pay: $30.00\n\n") + value, buttons: [], ital: true });
  }

  function shopPay(body, box, again) { C.site = "shop"; return payPage(body, box, again); }
  P.toolkitPay = function (body, box, again) { C.site = "toolkit"; return payPage(body, box, again); };
  async function payPage(body, box, again) {
    C.again = again;
    var d = await api("GET", rt("list"));
    if (!live()) return;
    body.textContent = "";
    undoBar(body, box);
    if (!d.ok) { body.appendChild(msg("err", d.error || "The payment details couldn't be loaded.")); return; }
    body.appendChild(h("p", { class: "muted small", text: d.can.edit
      ? tk() ? "What buyers see at medicaltoolkit.app's checkout and in @Medicaltoolkit_bot. It starts as the shop's list; anything you change here (hide, show, edit) is the Toolkit's own and doesn't touch the shop. Each change is shown to you before it's saved, needs a passkey / authenticator check, sends you a Telegram message, and can be undone."
      : "What customers are told to pay to: the bot's checkout, the Mini App, the website, the support chatbot and the automatic receipt check all use these. Each change is shown to you before it's saved, needs a passkey / authenticator check, sends you a Telegram message, and can be undone."
      : "Editing payment details is switched off (ADMIN_PANEL_ACTIONS has no payedit): read only." }));
    var tools = h("div", { class: "row shoptools" });
    var hist = h("button", { class: "btn line small", type: "button", text: "History" });
    hist.addEventListener("click", function () { history(box); });
    tools.appendChild(hist);
    if (d.can.edit) {   // ➕ a new method (owner, 10 Dec 2026)
      var add = h("button", { class: "btn em small", type: "button", id: "payAdd", text: "➕ Add payment method" });
      add.addEventListener("click", function () { addForm(d); });
      tools.appendChild(add);
    }
    body.appendChild(tools);
    var list = h("div", { class: "inbox", id: "payList" });
    var methods = d.methods || [];
    GROUPS.forEach(function (g) {
      var ms = methods.filter(function (m) { return m.group === g[0]; });
      var items = d.items.filter(function (it) { return it.group === g[0]; });
      if (!items.length && !ms.length) return;
      list.appendChild(h("div", { class: "sgroup" }, [h("b", { text: g[1] })]));
      ms.forEach(function (m) {
        list.appendChild(methodCard(m, d));
        items.filter(function (it) { return it.mid === m.id; }).forEach(function (it) { list.appendChild(row(it, d)); });
      });
      items.filter(function (it) { return !ms.some(function (m) { return m.id === it.mid; }); }).forEach(function (it) { list.appendChild(row(it, d)); });
    });
    body.appendChild(list);
  }

  // 👁 a method: Hidden / Shown, Hide / Show; an added one also ⚙️ Settings and 🗑 Delete (owner, 10 Dec 2026)
  function methodCard(m, d) {
    var badge = m.hidden ? h("span", { class: "pill red", text: "Hidden" }) : h("span", { class: "pill", text: "Shown" });
    var kids = [h("div", { class: "row" }, [h("b", { text: m.title }), h("span", { class: "sbadges" }, [badge, m.custom ? h("span", { class: "pill warn", text: "Added" }) : null])])];
    if (m.note) kids.push(h("p", { class: "muted small", text: m.note }));
    if (m.custom && m.def) kids.push(h("p", { class: "muted small", text: (m.def.kind === "local" ? "Local transfer · paid in " + m.def.currency + (m.def.currency !== "USD" ? " (1 USD = " + m.def.rate + " " + m.def.currency + ")" : "") : "Money app · paid in USD")
      + " · receipt check: " + ((m.def.receipt_ids || []).join(", ") || "no recipient names (every receipt goes to you)") + (m.open_orders ? " · " + m.open_orders + " open order(s)" : "") }));
    if (d.can.edit) {
      var tg = h("button", { class: "btn " + (m.hidden ? "em" : "line") + " small", type: "button", "data-hide": m.id, text: m.hidden ? "👁 Show" : "👁 Hide" });
      tg.addEventListener("click", function () { hideCheck(m, !m.hidden); });
      var acts = [tg];
      if (m.custom) {
        var st = h("button", { class: "btn line small", type: "button", text: "⚙️ Settings" });
        st.addEventListener("click", function () { settingsForm(m); });
        var del = h("button", { class: "btn line small", type: "button", text: "🗑 Delete" });
        del.addEventListener("click", function () { methodCheck(m, Object.assign({}, m.def, { deleted: true }), null, null); });
        acts.push(st, del);
      }
      kids.push(h("div", { class: "wacts" }, acts));
    }
    return h("div", { class: "card srow paym" + (m.hidden ? " hiddenm" : ""), id: "paym-" + m.id.replace(/[^a-z0-9]/gi, "_") }, kids);
  }

  async function hideCheck(m, hidden) {
    var site = C.site, r = await api("POST", rt("hide_check"), { method: m.id, hidden: hidden });
    if (moved(site)) return;
    if (!r || !r.ok) { setMsg(shopMsg(), "err", (r && r.error) || "That isn't possible."); return; }
    var box = h("div"), save = h("button", { class: "btn gold wide", type: "button", text: hidden ? "Hide: live now" : "Show: live now" });
    var cancel = h("button", { class: "btn line wide", type: "button", text: "Cancel" });
    var notes = tk() ? [hidden ? "Gone from the Toolkit's checkout at once. The shop keeps it as it is." : "Buyers on the Toolkit's checkout can choose it at once, also when the shop hides it.",
      hidden ? (r.open_orders ? r.open_orders + " order(s) not paid yet (the shop's included) chose it: they" : "Orders not paid yet that chose it") + " keep it and can still send a receipt." : null,
      "You get a Telegram message with an ↩️ Undo button (24 hours)."].filter(Boolean).concat(r.also ? [r.also] : []) : hidden ? [
      "Gone from the bot's checkout, the Mini App and the website at once, and the support chatbot stops giving its details.",
      "A page already open with the old list can't use it: the order is refused with \"This payment method isn't available right now, please choose another.\"",
      (r.open_orders ? r.open_orders + " order(s) not paid yet chose it. " : "Orders not paid yet that chose it ") + "keep it (they aren't switched to another method): reopening their payment details shows \"This payment method isn't available right now. Please try again later.\" instead of the details, and I've Paid / Submit receipt stays, so a customer who already paid can still send the receipt, checked against this method's recipient as before. Admin flows don't change.",
      "You get a Telegram message with an ↩️ Undo button (24 hours)."
    ].concat(r.also ? [r.also] : []) : ["Customers can choose it again at once (the bot's checkout, the Mini App, the website, the support chatbot).", "You get a Telegram message with an ↩️ Undo button (24 hours)."];
    var parts = [h("h2", { text: (hidden ? "Hide: " : "Show: ") + m.title }),
      h("div", { class: "msg warn", role: "alert", text: hidden ? "⚠️ Customers won't be able to choose " + m.title + " or get its details until you show it again." : "Customers will be able to choose " + m.title + " and get its details from now on." }),
      h("ul", { class: "notes" }, notes.map(function (n) { return h("li", { text: n }); })), box, save, cancel];
    var close = ui().overlay(parts), key = P.idem();
    cancel.addEventListener("click", close);
    save.addEventListener("click", async function () {
      busy(save, true);
      var res = await P.withStepUp(function () { return api("POST", rt("hide"), { method: m.id, hidden: hidden, expect: m.hidden, idem: key }); });
      busy(save, false);
      done(res, box, save, cancel, close);
    });
    save.focus();
  }

  // the answer of a write: the Undo bar (10 minutes), the message, the list again; a 409 → reload
  function done(r, box, save, cancel, close) {
    if (r && r.code === "stepup") return;
    if (!r || !r.ok) {
      setMsg(box, "err", (r && r.error) || "That didn't work.");
      if (r && r.status === 409) { save.disabled = true; cancel.textContent = "Close and reload"; cancel.addEventListener("click", function () { C.again(); }); }
      return;
    }
    close();
    var S = store();
    if (r.undo) S.undo = { route: r.undo.route, body: r.undo.body, until: Date.now() + 10 * 60 * 1000, label: r.note };
    S.flash = ["ok", r.note || "Saved."];
    C.again();
  }

  function field(label, input, help) {
    return h("label", { class: "stack small" }, [h("span", { text: label }), input, help ? h("span", { class: "muted small", text: help }) : null]);
  }

  // ➕ Add payment method: a form → the server's check (the same rules as Save) → the review sheet (how customers see it)
  function addForm(d) {
    var kind = h("select", { "aria-label": "Kind" }, [h("option", { value: "local", text: "💱 Local transfer (a country, in its currency)" }), h("option", { value: "app", text: "📲 Money app (international, in USD)" })]);
    var name = h("input", { type: "text", maxlength: "30", autocomplete: "off", spellcheck: "false", placeholder: "e.g. Egypt or Wise", "aria-label": "Name" });
    var flag = h("input", { type: "text", maxlength: "16", autocomplete: "off", placeholder: "🇪🇬", "aria-label": "Icon" });
    var cur = h("input", { type: "text", maxlength: "3", autocomplete: "off", placeholder: "EGP", "aria-label": "Currency" });
    var rate = h("input", { type: "text", inputmode: "decimal", autocomplete: "off", placeholder: "48.5", "aria-label": "Rate" });
    var label = h("input", { type: "text", maxlength: "80", autocomplete: "off", placeholder: "e.g. InstaPay / Vodafone Cash", "aria-label": "Short name" });
    var text = h("textarea", { rows: "10", maxlength: "2000", spellcheck: "false", "aria-label": "Instructions" });
    var ids = h("input", { type: "text", autocomplete: "off", placeholder: "Filled in from the Name: lines when left empty", "aria-label": "Recipient names" });
    var hide = h("input", { type: "checkbox", checked: true, "aria-label": "Start hidden" });
    var pv = h("div"), box2 = h("div");
    var localOnly = [field("Currency (3 letters)", cur), field("1 USD = … in that currency", rate), field("Short name (what the support chatbot says this method is; no account details)", label)];
    function redraw() {
      localOnly.forEach(function (e) { e.hidden = kind.value !== "local"; });
      pv.textContent = "";
      pv.appendChild(h("p", { class: "muted small", text: "Preview (as the bot shows it):" }));
      pv.appendChild(ui().bubble({ title: "", text: "Amount to pay: $30.00\n\n" + (text.value || " "), buttons: [], ital: true }));
    }
    kind.addEventListener("change", redraw); text.addEventListener("input", redraw);
    var go = h("button", { class: "btn em wide", type: "button", text: "Next: review" }), cancel = h("button", { class: "btn line wide", type: "button", text: "Cancel" });
    var close = ui().overlay([h("h2", { text: "➕ Add payment method" }), field("Kind", kind),
      field("Name (on the buttons and tiles, and stored on the orders; can't be changed later)", name), field("Icon (a flag or an emoji; optional)", flag)]
      .concat(localOnly).concat([field("Instructions (what customers are told: the bot's Telegram Markdown, `tap to copy` for every number)", text, KIND_HELP.text),
      field("Recipient names for the receipt check (comma-separated)", ids, "A receipt is approved automatically only when it shows one of these (and a reference and the amount); with none, every receipt goes to you."),
      h("label", { class: "row small" }, [hide, h("span", { text: " Start hidden (recommended: check it first, then 👁 Show)" })]), pv, box2, go, cancel]));
    redraw();
    cancel.addEventListener("click", close);
    go.addEventListener("click", async function () {
      var body = { kind: kind.value, name: name.value, flag: flag.value, text: text.value };
      if (kind.value === "local") { body.currency = cur.value; body.rate = rate.value; body.label = label.value; }
      if (ids.value.trim()) body.receipt_ids = ids.value;
      var site = C.site, r = await api("POST", rt("add_check"), body);
      if (moved(site)) return;
      if (!r || !r.ok) { setMsg(box2, "err", (r && r.error) || "That can't be saved."); return; }
      close();
      addReview(body, hide.checked, r);
    });
    name.focus();
  }

  function addReview(body, hidden, chk) {
    var pvw = chk.preview, box = h("div"), save = h("button", { class: "btn gold wide", type: "button", text: hidden ? "Add (hidden)" : "Add: live now" });
    var cancel = h("button", { class: "btn line wide", type: "button", text: "Cancel" });
    var notes = [hidden ? "It starts hidden: nobody sees it until you tap 👁 Show on it." : tk() ? "⚠️ Buyers can choose it on the Toolkit's checkout at once." : "⚠️ Customers can choose it at once: the bot's checkout (" + pvw.group + "), the Mini App, the website and the support chatbot.",
      tk() ? "In the shop it starts hidden: show it there in Shop → Payments if you want it there too." : null,
      "Receipt check: " + ((chk.def.receipt_ids || []).join(", ") || "no recipient names: every receipt for it goes to you."),
      "You get a Telegram message with an ↩️ Undo button (24 hours). ⚙️ Settings, 👁 Hide / Show, ✏️ Edit and 🗑 Delete work on it later (Delete only while no order not paid yet uses it)."].filter(Boolean);
    var parts = [h("h2", { text: "Review: " + chk.def.name }),
      h("p", { class: "muted small", text: "The button customers tap (" + pvw.group + "):" }), h("div", { class: "bubble" }, [h("div", { class: "bbkeys" }, [h("div", { class: "bbrow" }, [h("span", { class: "bbkey", text: pvw.button })])])]),
      h("p", { class: "muted small", text: "The payment message (for a $30.00 order):" }), ui().bubble({ title: "", text: pvw.message, buttons: [["✅ I've Paid"], ["⬅️ Back"]], ital: true }),
      h("pre", { class: "itext", text: pvw.summary }),
      h("ul", { class: "notes" }, notes.map(function (n) { return h("li", { text: n }); })), box, save, cancel];
    var close = ui().overlay(parts), key = P.idem();
    cancel.addEventListener("click", close);
    save.addEventListener("click", async function () {
      busy(save, true);
      var send = Object.assign({}, body, { hidden: hidden, receipt_ids: chk.def.receipt_ids, idem: key });
      var r = await P.withStepUp(function () { return api("POST", rt("add"), send); });
      busy(save, false);
      done(r, box, save, cancel, close);
    });
    save.focus();
  }

  // ⚙️ an added method's settings (its name and kind stay; its instructions are ✏️ Edit below it)
  function settingsForm(m) {
    var df = m.def, flag = h("input", { type: "text", maxlength: "16", autocomplete: "off", "aria-label": "Icon" }); flag.value = df.flag || "";
    var cur = h("input", { type: "text", maxlength: "3", autocomplete: "off", "aria-label": "Currency" }); cur.value = df.currency;
    var rate = h("input", { type: "text", inputmode: "decimal", autocomplete: "off", "aria-label": "Rate" }); rate.value = String(df.rate);
    var label = h("input", { type: "text", maxlength: "80", autocomplete: "off", "aria-label": "Short name" }); label.value = df.label || "";
    var ids = h("input", { type: "text", autocomplete: "off", "aria-label": "Recipient names" }); ids.value = (df.receipt_ids || []).join(", ");
    var box2 = h("div"), go = h("button", { class: "btn em wide", type: "button", text: "Next: review" }), cancel = h("button", { class: "btn line wide", type: "button", text: "Cancel" });
    var kids = [h("h2", { text: "⚙️ " + m.title }), field("Icon", flag)];
    if (df.kind === "local") kids.push(field("Currency (3 letters)", cur), field("1 USD = … in that currency", rate), field("Short name (support chatbot)", label));
    kids.push(field("Recipient names for the receipt check (comma-separated)", ids), box2, go, cancel);
    var close = ui().overlay(kids);
    cancel.addEventListener("click", close);
    go.addEventListener("click", function () {
      var nd = Object.assign({}, df, { flag: flag.value, receipt_ids: ids.value });
      if (df.kind === "local") { nd.currency = cur.value; nd.rate = rate.value; nd.label = label.value; }
      methodCheck(m, nd, box2, close);
    });
  }

  async function methodCheck(m, nd, box2, closeForm) {
    var site = C.site, r = await api("POST", rt("method_check"), { id: m.id, def: nd });
    if (moved(site)) return;
    if (!r || !r.ok) { setMsg(box2 || shopMsg(), "err", (r && r.error) || "That can't be saved."); return; }
    if (closeForm) closeForm();
    var del = !!r.def.deleted && !m.def.deleted;
    var box = h("div"), save = h("button", { class: "btn gold wide", type: "button", text: del ? "Delete: live now" : "Save: live now" });
    var cancel = h("button", { class: "btn line wide", type: "button", text: "Cancel" });
    var parts = del ? [h("h2", { text: "🗑 Delete: " + m.title }), h("div", { class: "msg warn", role: "alert", text: "⚠️ Customers won't be able to choose " + m.title + " any more." }),
      h("ul", { class: "notes" }, ["Orders already placed with it keep it (their method, currency and recipients).", "↩️ Undo for 10 minutes, and History → Revert, bring it back."].map(function (n) { return h("li", { text: n }); }))]
      : [h("h2", { text: "⚙️ Review: " + m.title }), h("div", { class: "msg warn", role: "alert", text: "⚠️ Customers are shown this from now on." }),
        h("p", { class: "muted small", text: "Before" }), h("pre", { class: "itext", text: summary(m.def) }), h("p", { class: "muted small", text: "After" }), h("pre", { class: "itext", text: r.preview.summary }),
        ui().bubble({ title: "", text: r.preview.message, buttons: [], ital: true })];
    parts.push(box, save, cancel);
    var close = ui().overlay(parts), key = P.idem();
    cancel.addEventListener("click", close);
    save.addEventListener("click", async function () {
      busy(save, true);
      var res = await P.withStepUp(function () { return api("POST", rt("method"), { id: m.id, def: r.def, expect: m.def, idem: key }); });
      busy(save, false);
      done(res, box, save, cancel, close);
    });
    save.focus();
  }

  function summary(df) {
    return (df.kind === "local" ? "Local transfer, paid in " + df.currency + (df.currency !== "USD" ? " (1 USD = " + df.rate + ")" : "") + "\nShort name: " + (df.label || df.name) : "Money app, paid in USD")
      + "\nIcon: " + (df.flag || "(none)") + "\nReceipt check: " + ((df.receipt_ids || []).join(", ") || "(none)");
  }

  function undoBar(body, box) {
    var S = store(), u = S.undo;
    if (!u || Date.now() >= u.until) return;
    var ub = h("button", { class: "btn line small", type: "button", text: "↩️ Undo" });
    ub.addEventListener("click", async function () {
      busy(ub, true);
      var key = P.idem(), r = await P.withStepUp(function () { return api("POST", u.route, Object.assign({}, u.body, { idem: key })); });
      busy(ub, false);
      if (r && r.code === "stepup") return;
      if (r && r.ok) { S.undo = null; S.flash = ["ok", "Undone. " + (r.note || "")]; C.again(); }
      else setMsg(box, "err", (r && r.error) || "That didn't work.");
    });
    body.appendChild(h("div", { class: "card undobar" }, [h("span", { class: "small", text: "Last change: " + (u.label || "") }), ub]));
  }

  function row(it, d) {
    var badge = it.edited ? h("span", { class: "pill gold", text: tk() ? "Own text" : "Edited" }) : h("span", { class: "pill", text: tk() ? "As in the shop" : "Default" });
    var first = (it.value || "").split("\n").filter(Boolean)[0] || "";
    var head = h("button", { type: "button", class: "ihead" }, [h("span", { class: "imain" }, [h("b", { text: it.title }),
      h("span", { class: "muted small", text: first.length > 70 ? first.slice(0, 70) + "…" : first }), h("span", { class: "sbadges" }, [badge])])]);
    var card = h("div", { class: "card irow srow", id: "pay-" + it.key.replace(/[^a-z0-9]/gi, "_") }, [head]);
    var bodyEl = h("div", { class: "ibody", hidden: C.open !== it.key });
    card.appendChild(bodyEl);
    function fill() {
      bodyEl.textContent = "";
      bodyEl.appendChild(preview(it, it.value));
      bodyEl.appendChild(h("p", { class: "muted small", text: "Shown in: " + it.used_in + (it.also ? " " + it.also : "") }));
      if (it.receipt_ids) bodyEl.appendChild(h("p", { class: "muted small", text: "Automatic receipt check: the receipt must show one of " + (it.receipt_ids.join(", ") || "(none: every receipt goes to you)") + "." }));
      if (!d.can.edit) return;
      var ed = h("button", { class: "btn em small", type: "button", text: "✏️ Edit" });
      ed.addEventListener("click", function () { editor(it); });
      var acts = [ed];
      if (it.edited) {
        var rs = h("button", { class: "btn line small", type: "button", text: tk() ? "↩️ Same as the shop again" : "↩️ Reset to default" });
        rs.addEventListener("click", function () { check(it, null); });
        acts.push(rs);
      }
      bodyEl.appendChild(h("div", { class: "wacts" }, acts));
    }
    head.addEventListener("click", function () {
      var open = bodyEl.hidden;
      C.open = open ? it.key : null;
      bodyEl.hidden = !open;
      if (open) fill();
    });
    if (C.open === it.key) fill();
    return card;
  }

  function editor(it) {
    var max = it.kind === "label" ? 80 : it.kind === "wallet" ? 120 : 2000;
    var input = it.kind === "text" ? h("textarea", { rows: "12", "aria-label": it.title, maxlength: String(max), spellcheck: "false" })
      : h("input", { type: "text", "aria-label": it.title, maxlength: String(max), autocomplete: "off", spellcheck: "false" });
    input.value = it.value;
    var count = h("span", { class: "muted small" }), pv = h("div");
    var box2 = h("div"), go = h("button", { class: "btn em wide", type: "button", text: "Next: review" });
    var cancel = h("button", { class: "btn line wide", type: "button", text: "Cancel" });
    function redraw() {
      count.textContent = input.value.length + " / " + max;
      pv.textContent = "";
      pv.appendChild(h("p", { class: "muted small", text: "Preview (as the bot shows it):" }));
      pv.appendChild(preview(it, input.value || " "));
    }
    input.addEventListener("input", redraw);
    var close = ui().overlay([h("h2", { text: "Edit: " + it.title }), h("p", { class: "muted small", text: KIND_HELP[it.kind] }), input, count, pv, box2, go, cancel]);
    redraw();
    cancel.addEventListener("click", close);
    go.addEventListener("click", function () {
      if (input.value.trim() === it.value) { setMsg(box2, "warn", "Nothing changed."); return; }
      check(it, input.value, box2, close);
    });
    input.focus();
  }

  // the server's check (the same rules as Save), then the review sheet
  async function check(it, value, box2, closeEditor) {
    var site = C.site, r = await api("POST", rt("check"), { key: it.key, value: value });
    if (moved(site)) return;
    if (!r || !r.ok) { setMsg(box2 || shopMsg(), "err", (r && r.error) || "That can't be saved."); return; }
    if (r.value === it.value) { setMsg(box2 || shopMsg(), "warn", "That's what customers are shown already."); return; }
    if (closeEditor) closeEditor();
    review(it, value, r);
  }

  function review(it, value, chk) {
    var box = h("div"), save = h("button", { class: "btn gold wide", type: "button", text: value === null ? "Reset: live now" : "Save: live now" });
    var cancel = h("button", { class: "btn line wide", type: "button", text: "Cancel" });
    var notes = [];
    if (it.kind !== "label") notes.push("Customers who already have the old instructions open (an unpaid order's payment message in Telegram, a Mini App or website page already showing them) keep the old ones until they reopen them.");
    notes.push("Shown in: " + it.used_in + (it.also ? " " + it.also : ""));
    if (!tk() && it.kind === "text" && (it.group === "local" || it.group === "apps" || it.group === "crypto"))
      notes.push(chk.reset ? "The Mini App and the website go back to their own wording for this method." : "The Mini App and the website show this text (as the bot does) instead of their own wording for this method.");
    if (it.kind === "wallet") notes.push("The automatic receipt check accepts only the new address from now on; receipts paid to the old one go to you.");
    if (chk.receipt_ids) notes.push(chk.receipt_ids.length ? "Automatic receipt check: a receipt must show one of " + chk.receipt_ids.join(", ") + "." : "No name or alias found in it: every receipt for this country goes to you for a manual check.");
    if (it.hidden) notes.push("This method is hidden: customers don't see these details until you 👁 Show it.");
    notes.push("You get a Telegram message with the new details and an ↩️ Undo button (24 hours).");
    var parts = [h("h2", { text: (value === null ? (tk() ? "Same as the shop: " : "Reset to default: ") : "Change: ") + it.title }),
      h("div", { class: "msg warn", role: "alert", text: "⚠️ Customers will be told to pay to this from now on." }),
      h("p", { class: "muted small", text: "Before" }), preview(it, it.value),
      h("p", { class: "muted small", text: "After" + (chk.reset ? (tk() ? " (as in the shop)" : " (the default)") : "") }), preview(it, chk.value),
      h("ul", { class: "notes" }, notes.map(function (n) { return h("li", { text: n }); })), box, save, cancel];
    var close = ui().overlay(parts), key = P.idem();
    cancel.addEventListener("click", close);
    save.addEventListener("click", async function () {
      busy(save, true);
      var r = await P.withStepUp(function () { return api("POST", rt("edit"), { key: it.key, value: value, expect: it.value, idem: key }); });
      busy(save, false);
      if (r && r.code === "stepup") return;
      if (!r || !r.ok) {
        setMsg(box, "err", (r && r.error) || "That didn't work.");
        if (r && r.status === 409) { save.disabled = true; cancel.textContent = "Close and reload"; cancel.addEventListener("click", function () { C.again(); }); }
        return;
      }
      close();
      var S = store();
      if (r.undo) S.undo = { route: r.undo.route, body: r.undo.body, until: Date.now() + 10 * 60 * 1000, label: r.note };
      S.flash = ["ok", r.note || "Saved."];
      C.open = it.key;
      C.again();
    });
    save.focus();
  }

  async function history(box) {
    var site = C.site, r = await api("GET", rt("history"));
    if (moved(site)) return;
    if (!r || !r.ok) { setMsg(box, "err", (r && r.error) || "Couldn't load the history."); return; }
    var list = h("ul", { class: "list" }), close;
    var SRC = { panel: "panel", telegram_undo: "↩️ Undo in Telegram" };
    r.items.forEach(function (it) {
      var label = it.title + (it.label ? ": " + it.label : it.to_default ? (tk() ? ": as in the shop again" : ": back to the default") : ": changed") + (it.undone ? " (undone in Telegram)" : "");
      var kids = [h("span", { class: "t" }, [h("b", { text: label }), h("span", { text: P.when(it.at) + " · " + (SRC[it.source] || it.source) })])];
      var det = h("details", null, [h("summary", { text: "Before → after" }), h("pre", { class: "itext", text: it.before }), h("p", { class: "muted small", text: "→" }), h("pre", { class: "itext", text: it.after })]);
      kids.push(det);
      if (it.revert && it.revert.route !== rt("edit")) {   // a hide / show or an added method: confirm, then the same route
        var rb = h("button", { class: "btn line small", type: "button", text: "Revert" });
        rb.addEventListener("click", function () { close(); revertOther(it); });
        kids.push(rb);
      } else if (it.revert) {
        var b = h("button", { class: "btn line small", type: "button", text: "Revert" });
        b.addEventListener("click", function () {
          close();
          var cur = { key: it.key, title: it.title, kind: it.key.indexOf("wallet:") === 0 ? "wallet" : it.key.indexOf("label:") === 0 ? "label" : "text",
            group: it.key.indexOf("local:") === 0 || it.key.indexOf("label:") === 0 ? "local" : it.key.indexOf("usa:") === 0 ? "apps" : it.key.indexOf("chat:") === 0 ? "chat" : "crypto",
            value: it.revert.body.expect, used_in: "as listed in 💳 Payments." };
          check(cur, it.revert.body.value, null, null);
        });
        kids.push(b);
      }
      list.appendChild(h("li", null, kids));
    });
    if (!r.items.length) list.appendChild(h("li", null, [h("span", { class: "muted", text: "No payment changes yet." })]));
    var done = h("button", { class: "btn line wide", type: "button", text: "Close" });
    close = ui().overlay([h("h2", { text: "Payment changes (last 50)" }), list, done]);
    done.addEventListener("click", close);
  }

  function revertOther(it) {
    var box = h("div"), save = h("button", { class: "btn gold wide", type: "button", text: "Revert: live now" }), cancel = h("button", { class: "btn line wide", type: "button", text: "Cancel" });
    var close = ui().overlay([h("h2", { text: "Revert: " + it.title }), h("div", { class: "msg warn", role: "alert", text: "⚠️ Back to: " + it.before }), box, save, cancel]), key = P.idem();
    cancel.addEventListener("click", close);
    save.addEventListener("click", async function () {
      busy(save, true);
      var r = await P.withStepUp(function () { return api("POST", it.revert.route, Object.assign({}, it.revert.body, { idem: key })); });
      busy(save, false);
      done(r, box, save, cancel, close);
    });
  }

  P.shopPay = shopPay;
})();
