/* 👥 Shop → Coworker prices (G11, owner 9 Dec 2026): the Mini App's Coworkers → 💲 Prices in the panel. Pick a coworker →
   every subscription with retail, your cost, their default and what they pay (★ = an own price) → tap one → set an own price
   or ↩️ Use default; and their default (the % discount, the "% off after cost" of the All Subscriptions tab). Every change
   goes through shop.js's review sheet (MAPanel.shopUi), with Undo and the editor's History. Uses panel.js's helpers
   (window.MAPanel). Everything from the server goes in with textContent / DOM nodes, never as HTML. */
(function () {
  "use strict";
  var P = window.MAPanel;
  if (!P) return;
  var h = P.h, api = P.api, msg = P.msg, setMsg = P.setMsg, money = P.money, busy = P.busy;
  var C = { id: null, q: "", open: null };

  function ui() { return P.shopUi; }
  // lives in 🤝 Coworkers → Prices since 12 Dec 2026 (coworkers.js; G16), was Shop → 👥 Coworker prices
  function live() { return P.st.tab === "coworkers" && ui() && P.cwTab && P.cwTab.seg === "prices"; }
  function pctText(v) { return v === null || v === undefined ? "—" : Number(v).toString() + "%"; }
  function defaultLine(c) {
    return pctText(c.pct) + " off" + (c.cost_pct !== null && c.cost_pct !== undefined ? " · All Subscriptions tab: " + pctText(c.cost_pct) + " off after cost" : "");
  }
  function readMoney(input) { var t = input.value.trim().replace(/^\$/, "").replace(",", "."); return /^\d{1,5}(\.\d{1,2})?$/.test(t) ? Number(t) : null; }
  function readPct(input) { var t = input.value.trim().replace(/%$/, "").replace(",", "."); return /^\d{1,3}(\.\d{1,2})?$/.test(t) ? Number(t) : null; }
  function numIn(v, label, ph) {
    return h("input", { type: "text", inputmode: "decimal", value: v === null || v === undefined ? "" : String(v), "aria-label": label, placeholder: ph || "", maxlength: "9", autocomplete: "off" });
  }

  async function shopCw(body, box, again) {
    C.again = again;
    undoBar(body, box);
    if (C.id) return prices(body, box);
    var d = await api("GET", "shop/cw/list");
    if (!live()) return;
    clearBelowUndo(body);
    if (!d.ok) { body.appendChild(msg("err", d.error || "The coworkers couldn't be loaded.")); return; }
    body.appendChild(h("p", { class: "muted small", text: d.can.cw ? "A coworker's own price (★) beats their default discount. Changes are live at once for their next order; each is shown to you before it's saved, and can be undone."
      : "Coworker prices are switched off (ADMIN_PANEL_ACTIONS): read only." }));
    var list = h("div", { class: "inbox", id: "cwList" });
    d.coworkers.forEach(function (c) {
      var b = h("button", { type: "button", class: "ihead" }, [h("span", { class: "imain" }, [h("b", { text: c.name }),
        h("span", { class: "muted small", text: (c.username ? "@" + c.username + " · " : "") + defaultLine(c) })]),
        h("span", { class: "sprice" }, [h("b", { text: c.own ? "★ " + c.own : "" }), h("span", { class: "muted small", text: c.own ? "own price" + (c.own > 1 ? "s" : "") : "" })])]);
      b.addEventListener("click", function () { C.id = c.id; C.q = ""; C.open = null; again(); });
      list.appendChild(h("div", { class: "card irow srow", id: "cw-" + c.id }, [b]));
    });
    if (!d.coworkers.length) list.appendChild(h("div", { class: "card empty" }, [h("p", { class: "muted", text: "No coworkers yet (add them in the Mini App: Admin → Coworkers)." })]));
    body.appendChild(list);
  }
  function clearBelowUndo(body) {
    Array.prototype.slice.call(body.childNodes).forEach(function (n) { if (!(n.classList && n.classList.contains("undobar"))) body.removeChild(n); });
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
    body.textContent = "";
    body.appendChild(h("div", { class: "card undobar" }, [h("span", { class: "small", text: "Last change: " + (u.label || "") }), ub]));
  }

  async function prices(body, box) {
    var id = C.id, d = await api("GET", "shop/cw/prices?id=" + encodeURIComponent(id));
    if (!live() || C.id !== id) return;
    clearBelowUndo(body);
    var back = h("button", { class: "btn line small", type: "button", text: "‹ All coworkers" });
    back.addEventListener("click", function () { C.id = null; C.again(); });
    if (!d.ok) { body.appendChild(back); body.appendChild(msg("err", d.error || "The prices couldn't be loaded.")); return; }
    var edit = d.can.cw;
    body.appendChild(h("div", { class: "cwhead" }, [back, h("h2", { text: d.name }), d.username ? h("span", { class: "muted small", text: "@" + d.username }) : null].filter(Boolean)));
    body.appendChild(defaults(d, edit));
    var search = h("input", { type: "text", placeholder: "Search a subscription", value: C.q, "aria-label": "Search a subscription", maxlength: "60" });
    var list = h("div", { class: "inbox", id: "cwPrices" });
    body.appendChild(h("div", { class: "row shoptools" }, [search]));
    body.appendChild(list);
    var timer;
    search.addEventListener("input", function () { clearTimeout(timer); timer = setTimeout(function () { C.q = search.value.trim(); draw(); }, 200); });
    function draw() {
      list.textContent = "";
      var q = C.q.toLowerCase(), last = null, n = 0;
      d.items.forEach(function (it) {
        if (q && (it.name + " " + it.id).toLowerCase().indexOf(q) < 0) return;
        if (it.section !== last) {
          list.appendChild(h("div", { class: "sgroup" }, [h("b", { text: it.section === "all" ? "All Subscriptions tab" + (d.cost_pct !== null && d.cost_pct !== undefined ? " · " + pctText(d.cost_pct) + " off after cost" : "") : "Main subscriptions · " + pctText(d.pct) + " off" })]));
          last = it.section;
        }
        list.appendChild(itemRow(d, it, edit));
        n++;
      });
      if (!n) list.appendChild(h("div", { class: "card empty" }, [h("p", { class: "muted", text: "Nothing matches." })]));
    }
    draw();
  }

  function defaults(d, edit) {
    var wrap = h("div", { class: "card cwdef", id: "cwDefault" }, [h("b", { text: "Default: " + defaultLine(d) }),
      h("p", { class: "muted small", text: "Everything without an own price ★: the main subscriptions get the % off the retail price; the All Subscriptions tab gets the “% off after cost” when one is set (you keep your cost; they get that % off the margin), else the same %." })]);
    if (!edit) return wrap;
    var pin = numIn(d.pct, "Discount %", "e.g. 10"), pbtn = h("button", { class: "btn line small", type: "button", text: "Change discount…" });
    pbtn.addEventListener("click", function () {
      var v = readPct(pin);
      if (v === null || v <= 0 || v > 100) { setMsg(document.getElementById("shopMsg"), "err", "The percentage must be a number between 1 and 100."); pin.focus(); return; }
      if (v === Number(d.pct)) { setMsg(document.getElementById("shopMsg"), "warn", "That's the discount already."); return; }
      ui().review({ title: "Change " + d.name + "'s discount", what: "Coworker " + d.name, before: pctText(d.pct) + " off", after: pctText(v) + " off",
        route: "shop/cw/default", body: { coworker: C.id, field: "pct", value: v, expect: d.pct },
        notes: ["Every subscription without an own price ★ follows, from their next order (chat, Mini App).", "Own prices ★ stay as they are.", "Unpaid orders keep their totals. The coworker isn't told."] });
    });
    wrap.appendChild(h("label", { class: "small", text: "Discount (% off the retail price)" }));
    wrap.appendChild(h("div", { class: "row" }, [pin, pbtn]));
    var cin = numIn(d.cost_pct, "% off after cost", "e.g. 25"), cbtn = h("button", { class: "btn line small", type: "button", text: "Save…" });
    cbtn.addEventListener("click", function () {
      var v = readPct(cin);
      if (v === null || v > 100) { setMsg(document.getElementById("shopMsg"), "err", "The percentage must be between 0 and 100."); cin.focus(); return; }
      if (d.cost_pct !== null && d.cost_pct !== undefined && v === Number(d.cost_pct)) { setMsg(document.getElementById("shopMsg"), "warn", "That's the percentage already."); return; }
      ui().review({ title: "All Subscriptions tab: % off after cost", what: "Coworker " + d.name,
        before: d.cost_pct === null || d.cost_pct === undefined ? pctText(d.pct) + " off the retail price" : pctText(d.cost_pct) + " off after cost", after: pctText(v) + " off after cost",
        route: "shop/cw/default", body: { coworker: C.id, field: "cost_pct", value: v, expect: d.cost_pct === undefined ? null : d.cost_pct },
        notes: ["The All Subscriptions tab only: you keep your cost; they get " + pctText(v) + " off the margin (retail − cost). Main subscriptions keep " + pctText(d.pct) + " off.",
          "Own prices ★ stay as they are. A subscription with no cost set is priced from $0 cost.", "Unpaid orders keep their totals. The coworker isn't told."] });
    });
    var crow = h("div", { class: "row" }, [cin, cbtn]);
    if (d.cost_pct !== null && d.cost_pct !== undefined) {
      var clr = h("button", { class: "btn line small", type: "button", text: "↩️ Plain " + pctText(d.pct) });
      clr.addEventListener("click", function () {
        ui().review({ title: "Back to the plain discount", what: "Coworker " + d.name, before: pctText(d.cost_pct) + " off after cost", after: pctText(d.pct) + " off the retail price",
          route: "shop/cw/default", body: { coworker: C.id, field: "cost_pct", value: null, expect: d.cost_pct },
          notes: ["The All Subscriptions tab goes back to their regular " + pctText(d.pct) + " discount. Own prices ★ stay."] });
      });
      crow.appendChild(clr);
    }
    wrap.appendChild(h("label", { class: "small", text: "All Subscriptions tab: % off after cost (optional)" }));
    wrap.appendChild(crow);
    return wrap;
  }

  function itemRow(d, it, edit) {
    var price = h("span", { class: "sprice" }, [h("b", null, [it.custom ? h("span", { class: "cwstar", text: "★" }) : null, document.createTextNode(money(it.price))].filter(Boolean)),
      h("span", { class: "muted small", text: it.custom ? "own price" : "default" })]);
    var head = h("button", { type: "button", class: "ihead" }, [h("span", { class: "imain" }, [h("b", { text: it.name }),
      h("span", { class: "muted small", text: "retail " + money(it.retail) + " · cost " + money(it.cost) + " · default " + money(it.default) })]), price]);
    var card = h("div", { class: "card irow srow", id: "cwi-" + it.id }, [head]);
    var bodyEl = h("div", { class: "ibody", hidden: C.open !== it.id });
    card.appendChild(bodyEl);
    function fill() {
      bodyEl.textContent = "";
      bodyEl.appendChild(P.kv([["Retail price", money(it.retail)], ["Your cost", money(it.cost)], ["Their default", money(it.default)],
        ["They pay", money(it.price) + (it.custom ? " (own price ★)" : " (default)")]]));
      if (!edit) return;
      var wrap = h("div", { class: "sedit" });
      var pin = numIn(it.custom ? it.price : null, "Own price", "Own price ($)"), pbtn = h("button", { class: "btn em small", type: "button", text: "Set own price…" });
      pbtn.addEventListener("click", function () {
        var v = readMoney(pin), shopMsg = document.getElementById("shopMsg");
        if (v === null || v <= 0 || v > 10000) { setMsg(shopMsg, "err", "Enter a price between 0 and 10,000 (cents allowed)."); pin.focus(); return; }
        if (it.custom && v === it.price) { setMsg(shopMsg, "warn", "That's their own price already."); return; }
        var notes = ["Beats their default (" + money(it.default) + "): used by their next order (chat, Mini App) and every one after.",
          "Unpaid orders keep their totals. The coworker isn't told."];
        if (v < it.cost) notes.unshift("Below your cost (" + money(it.cost) + ").");
        ui().review({ title: "Own price for " + d.name, what: it.name, before: money(it.price) + (it.custom ? " (own)" : " (default)"), after: money(v) + " (own)",
          route: "shop/cw/price", body: { coworker: C.id, item_id: it.id, price: v, expect: it.custom ? it.price : null }, notes: notes });
      });
      wrap.appendChild(h("label", { text: "Own price for " + d.name + " ($)" }));
      var row = h("div", { class: "row" }, [pin, pbtn]);
      if (it.custom) {
        var def = h("button", { class: "btn line small", type: "button", text: "↩️ Use default (" + money(it.default) + ")" });
        def.addEventListener("click", function () {
          ui().review({ title: "Use the default for " + d.name, what: it.name, before: money(it.price) + " (own)", after: money(it.default) + " (default)",
            route: "shop/cw/price", body: { coworker: C.id, item_id: it.id, price: null, expect: it.price },
            notes: ["They pay their default again from their next order. Unpaid orders keep their totals."] });
        });
        row.appendChild(def);
      }
      wrap.appendChild(row);
      bodyEl.appendChild(wrap);
    }
    head.addEventListener("click", function () {
      var open = bodyEl.hidden;
      C.open = open ? it.id : null;
      bodyEl.hidden = !open;
      if (open) fill();
    });
    if (C.open === it.id) fill();
    return card;
  }

  P.shopCw = shopCw;
  P.cwPricesOpen = function (id) { C.id = id; C.q = ""; C.open = null; };   // 🤝 a coworker's page → 💲 Their prices
})();
