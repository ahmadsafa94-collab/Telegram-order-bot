/* 📦 Shop → Stock (G12): the serial pools (iMD 6 Months / 1 Year, Uptodate AI), how many are left, adding serials (a
   dry-run Check first), viewing them masked (••••1234), deleting, putting back, the low-stock alert and the reseller sync.
   Uses panel.js's helpers (window.MAPanel) and shop.js's sheets (MAPanel.shopUi). Everything from the server goes in with
   textContent / DOM nodes, never as HTML. A full code is only ever on the page after 👁 Show, for 60 seconds. */
(function () {
  "use strict";
  var P = window.MAPanel;
  if (!P) return;
  var h = P.h, api = P.api, msg = P.msg, setMsg = P.setMsg, num = P.num;
  var T = { view: null, status: "available", flash: null };
  var STATUS = [["available", "Available"], ["not_working", "Not working"], ["held", "Set aside"], ["used", "Used"]];
  var LEVEL = { ok: ["", "OK"], low: ["warn", "Low"], empty: ["red", "Empty"] };

  function live() { return P.st.tab === "shop" && P.shopUi && P.shopUi.S.seg === "stock"; }
  function poolOf(d, pool) { return d.pools.filter(function (p) { return p.pool === pool; })[0]; }
  function countsLine(c) {
    return "held " + num(c.held) + " · being used " + num(c.pending) + " · not working " + num(c.not_working) + " · used " + num(c.used);
  }

  async function stock(body, box, again) {
    T.again = again;
    if (T.flash) { setMsg(box, T.flash[0], T.flash[1]); T.flash = null; }
    var d = await api("GET", "shop/stock/state");
    if (!live()) return;
    body.textContent = "";
    if (!d.ok) { body.appendChild(msg("err", d.error || "The stock couldn't be loaded.")); return; }
    T.d = d;
    if (T.view && poolOf(d, T.view)) return viewPool(body, box, d, poolOf(d, T.view));
    T.view = null;
    body.appendChild(h("p", { class: "muted small", text: d.can.stock ? "Serials and codes the bot hands out by itself. Codes are hidden as ••••1234; 👁 Show needs your passkey and is logged."
      : "Stock is switched off (ADMIN_PANEL_ACTIONS): counts only." }));
    var grid = h("div", { class: "pools" });
    d.pools.forEach(function (p) { grid.appendChild(poolCard(p, d, box)); });
    body.appendChild(grid);
    if (P.stockExtras) P.stockExtras(body, box, d);
  }

  function poolCard(p, d, box) {
    var lv = LEVEL[p.level] || LEVEL.ok;
    var chips = h("div", { class: "pitems" }, p.items.map(function (it) { return itemChip(it, d, box); }));
    var acts = h("div", { class: "wacts" });
    var card = h("section", { class: "card stack pcard lv-" + p.level, id: "pool-" + p.pool }, [
      h("div", { class: "phead" }, [h("b", { text: p.label }), h("span", { class: "pill " + lv[0], text: lv[1] })]),
      h("div", { class: "pleft" }, [h("b", { class: "pnum", text: num(p.counts.available) }), h("span", { class: "muted", text: " left" })]),
      h("p", { class: "muted small", text: countsLine(p.counts) }),
      thresholdLine(p, d, box),
      p.items.length ? chips : null, acts].filter(Boolean));
    if (P.stockPoolActions) P.stockPoolActions(acts, p, d, box);
    if (d.can.stock) {
      var view = h("button", { class: "btn line", type: "button", text: "📋 View" });
      view.addEventListener("click", function () { T.view = p.pool; T.status = "available"; T.again(); });
      acts.appendChild(view);
    }
    return card;
  }
  function thresholdLine(p, d, box) {
    var line = h("div", { class: "row pthr" }, [h("span", { class: "small", text: p.threshold ? "Alert at ≤ " + p.threshold : "No low-stock alert" })]);
    if (P.stockThreshold) P.stockThreshold(line, p, d, box);
    return line;
  }
  function itemChip(it, d, box) {
    var label = it.name + " · " + (it.out ? "Out of stock" : "Available");
    if (!P.stockItemToggle || !d.can.edit) return h("span", { class: "pill " + (it.out ? "red" : ""), text: label });
    return P.stockItemToggle(it, label);
  }

  // --- View: one pool's serials by status, masked ----------------------------------------------------------------------
  function viewPool(body, box, d, p) {
    var back = h("button", { class: "btn line small", type: "button", text: "← Pools" });
    back.addEventListener("click", function () { T.view = null; T.again(); });
    var chips = h("div", { class: "chips" });
    var keys = { available: "available", not_working: "not_working", held: "held", used: "used" };
    STATUS.forEach(function (s) {
      var b = h("button", { type: "button", class: T.status === s[0] ? "on" : "", text: s[1] + " · " + num(p.counts[keys[s[0]]]), "data-st": s[0] });
      b.addEventListener("click", function () { T.status = s[0]; T.again(); });
      chips.appendChild(b);
    });
    var list = h("div", { class: "inbox", id: "stockList" }), tools = h("div", { class: "row" });
    body.appendChild(h("div", { class: "row phead" }, [back, h("b", { text: p.label }), h("span", { class: "muted small", text: num(p.counts.available) + " left" })]));
    body.appendChild(chips);
    body.appendChild(tools);
    body.appendChild(list);
    if (P.stockViewTools) P.stockViewTools(tools, p, d, box);
    loadRows(list, p, d, box, null);
  }
  function rowMeta(r) {
    if (r.status === "used") return (r.order ? "order #" + r.order : "no order") + (r.used_at ? " · " + P.when(r.used_at) : "");
    if (r.status === "held") return (r.order ? "set aside for order #" + r.order : "set aside") + (r.note ? " · " + r.note : "");
    if (r.status === "not_working") return "iMD refused it" + (r.order ? " (order #" + r.order + ")" : "");
    return "ready to hand out";
  }
  async function loadRows(list, p, d, box, before) {
    var status = T.status;
    var r = await api("GET", "shop/stock/list?pool=" + encodeURIComponent(p.pool) + "&status=" + status + (before ? "&before=" + before : ""));
    if (!live() || T.view !== p.pool || T.status !== status) return;
    if (!before) list.textContent = "";
    if (!r.ok) { list.appendChild(msg("err", r.error || "The list couldn't be loaded.")); return; }
    r.rows.forEach(function (row) {
      var code = h("code", { class: "stail", text: row.tail });
      var meta = h("span", { class: "muted small", text: rowMeta(row) });
      var acts = h("div", { class: "row sacts" });
      var card = h("div", { class: "card stockrow", id: "serial-" + row.id }, [h("div", { class: "smain" }, [code, meta]), acts]);
      if (row.order && (row.status === "used" || row.status === "held")) {
        var go = h("button", { class: "btn line small", type: "button", text: "Open order #" + row.order });
        go.addEventListener("click", function () { P.st.work.order = row.order; P.st.work.customer = null; P.st.tab = "work"; P.screenReady(); });
        acts.appendChild(go);
      }
      if (P.stockRowActions) P.stockRowActions(acts, row, code, p, d, box);
      list.appendChild(card);
    });
    if (!before && !r.rows.length) list.appendChild(h("div", { class: "card empty" }, [h("p", { class: "muted", text: "None." })]));
    if (r.more) {
      var older = h("button", { class: "btn line small more", type: "button", text: "Older" });
      older.addEventListener("click", function () { older.remove(); loadRows(list, p, d, box, r.next); });
      list.appendChild(older);
    }
  }

  P.shopStock = stock;
  P.stockState = T;
})();
