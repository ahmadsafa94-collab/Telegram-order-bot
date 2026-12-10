/* 💳 Shop → Payments (G11, owner 10 Dec 2026: "Let me be able to edit payment methods from here"): every payment detail a
   customer is told to pay to (each country's text and short name, the money apps, the crypto wallets and exchange UIDs,
   Palestine), its current text drawn as the bot's bubble; ✏️ Edit (the bot's Telegram Markdown, a live preview) or
   ↩️ Reset to default, each through a review sheet (before → after, "Customers will be told to pay to this from now on")
   and a fresh check; ↩️ Undo for 10 minutes and History → Revert. Uses panel.js's helpers (window.MAPanel) and shop.js's
   sheets (MAPanel.shopUi). Everything from the server goes in with textContent / DOM nodes, never as HTML. */
(function () {
  "use strict";
  var P = window.MAPanel;
  if (!P) return;
  var h = P.h, api = P.api, msg = P.msg, setMsg = P.setMsg, busy = P.busy;
  var GROUPS = [["local", "💱 Local transfers (by country)"], ["apps", "📲 Money apps"], ["crypto", "₿ Crypto"], ["chat", "💬 Support chat only"]];
  var KIND_HELP = {
    text: "The bot's Telegram Markdown: *bold*, _italic_, `tap to copy` (use it for every number, alias or address). No HTML, no [ ] links, no backslashes.",
    label: "One short line, plain text (what the support chatbot says this method is). No account details here.",
    wallet: "The address only. It is checked: BEP20 = 0x + 40 hex, TRC20 = T + 33 characters with a valid checksum, BTC = bc1… / 1… / 3… with a valid checksum."
  };
  var C = { open: null };

  function ui() { return P.shopUi; }
  function live() { return P.st.tab === "shop" && ui() && ui().S.seg === "pay"; }
  function shopMsg() { return document.getElementById("shopMsg"); }

  function preview(it, value) {
    if (it.kind === "label") return h("div", { class: "card" }, [h("b", { text: value })]);
    if (it.kind === "wallet") return h("div", { class: "bubble" }, [h("div", { class: "bb" }, [h("div", { class: "bbtext" }, [h("code", { text: value })])])]);
    return ui().bubble({ title: "", text: (it.group === "crypto" ? "" : "Amount to pay: $30.00\n\n") + value, buttons: [], ital: true });
  }

  async function shopPay(body, box, again) {
    C.again = again;
    var d = await api("GET", "shop/pay/list");
    if (!live()) return;
    body.textContent = "";
    undoBar(body, box);
    if (!d.ok) { body.appendChild(msg("err", d.error || "The payment details couldn't be loaded.")); return; }
    body.appendChild(h("p", { class: "muted small", text: d.can.edit
      ? "What customers are told to pay to: the bot's checkout, the Mini App, the website, the support chatbot and the automatic receipt check all use these. Each change is shown to you before it's saved, needs a passkey / authenticator check, sends you a Telegram message, and can be undone."
      : "Editing payment details is switched off (ADMIN_PANEL_ACTIONS has no payedit): read only." }));
    var tools = h("div", { class: "row shoptools" });
    var hist = h("button", { class: "btn line small", type: "button", text: "History" });
    hist.addEventListener("click", function () { history(box); });
    tools.appendChild(hist);
    body.appendChild(tools);
    var list = h("div", { class: "inbox", id: "payList" });
    GROUPS.forEach(function (g) {
      var items = d.items.filter(function (it) { return it.group === g[0]; });
      if (!items.length) return;
      list.appendChild(h("div", { class: "sgroup" }, [h("b", { text: g[1] })]));
      items.forEach(function (it) { list.appendChild(row(it, d)); });
    });
    body.appendChild(list);
  }

  function undoBar(body, box) {
    var S = ui().S, u = S.undo;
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
    var badge = it.edited ? h("span", { class: "pill gold", text: "Edited" }) : h("span", { class: "pill", text: "Default" });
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
        var rs = h("button", { class: "btn line small", type: "button", text: "↩️ Reset to default" });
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
    var r = await api("POST", "shop/pay/check", { key: it.key, value: value });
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
    if (it.kind === "text" && (it.group === "local" || it.group === "apps" || it.group === "crypto"))
      notes.push(chk.reset ? "The Mini App and the website go back to their own wording for this method." : "The Mini App and the website show this text (as the bot does) instead of their own wording for this method.");
    if (it.kind === "wallet") notes.push("The automatic receipt check accepts only the new address from now on; receipts paid to the old one go to you.");
    if (chk.receipt_ids) notes.push(chk.receipt_ids.length ? "Automatic receipt check: a receipt must show one of " + chk.receipt_ids.join(", ") + "." : "No name or alias found in it: every receipt for this country goes to you for a manual check.");
    notes.push("You get a Telegram message with the new details and an ↩️ Undo button (24 hours).");
    var parts = [h("h2", { text: (value === null ? "Reset to default: " : "Change: ") + it.title }),
      h("div", { class: "msg warn", role: "alert", text: "⚠️ Customers will be told to pay to this from now on." }),
      h("p", { class: "muted small", text: "Before" }), preview(it, it.value),
      h("p", { class: "muted small", text: "After" + (chk.reset ? " (the default)" : "") }), preview(it, chk.value),
      h("ul", { class: "notes" }, notes.map(function (n) { return h("li", { text: n }); })), box, save, cancel];
    var close = ui().overlay(parts), key = P.idem();
    cancel.addEventListener("click", close);
    save.addEventListener("click", async function () {
      busy(save, true);
      var r = await P.withStepUp(function () { return api("POST", "shop/pay/edit", { key: it.key, value: value, expect: it.value, idem: key }); });
      busy(save, false);
      if (r && r.code === "stepup") return;
      if (!r || !r.ok) {
        setMsg(box, "err", (r && r.error) || "That didn't work.");
        if (r && r.status === 409) { save.disabled = true; cancel.textContent = "Close and reload"; cancel.addEventListener("click", function () { C.again(); }); }
        return;
      }
      close();
      var S = ui().S;
      if (r.undo) S.undo = { route: r.undo.route, body: r.undo.body, until: Date.now() + 10 * 60 * 1000, label: r.note };
      S.flash = ["ok", r.note || "Saved."];
      C.open = it.key;
      C.again();
    });
    save.focus();
  }

  async function history(box) {
    var r = await api("GET", "shop/pay/history");
    if (!r || !r.ok) { setMsg(box, "err", (r && r.error) || "Couldn't load the history."); return; }
    var list = h("ul", { class: "list" }), close;
    var SRC = { panel: "panel", telegram_undo: "↩️ Undo in Telegram" };
    r.items.forEach(function (it) {
      var label = it.title + (it.to_default ? ": back to the default" : ": changed") + (it.undone ? " (undone in Telegram)" : "");
      var kids = [h("span", { class: "t" }, [h("b", { text: label }), h("span", { text: P.when(it.at) + " · " + (SRC[it.source] || it.source) })])];
      var det = h("details", null, [h("summary", { text: "Before → after" }), h("pre", { class: "itext", text: it.before }), h("p", { class: "muted small", text: "→" }), h("pre", { class: "itext", text: it.after })]);
      kids.push(det);
      if (it.revert) {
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

  P.shopPay = shopPay;
})();
