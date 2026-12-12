/* 🤝 The admin panel's Coworkers tab (G16, owner 12 Dec 2026: "For coworker statistics i want to be able to see for each
   coworker separately and based on date … put them under the main tab coworkers"). Read only, except 💲 Prices, which is
   the Shop's 👥 Coworker prices moved here unchanged (cwprices.js).
   👥 Coworkers: every coworker with their figures in the chosen range → one coworker: 📊 Statistics' shop card narrowed to
   their orders (KPIs, chart, per day, products, CSV), their orders in the range (→ 🧾 Orders) and, for a postpaid
   coworker, Unpaid orders (the bot's own owed rule). Uses panel.js's helpers (window.MAPanel); everything from the server
   goes in with textContent / DOM nodes, never as HTML. */
(function () {
  "use strict";
  var P = window.MAPanel;
  if (!P) return;
  var h = P.h, api = P.api, msg = P.msg, setMsg = P.setMsg, money = P.money, num = P.num;
  var K = P.cwTab = { seg: "list", id: null, seq: 0, range: { mode: "period", period: "30", day: "", from: "", to: "", max: "", metric: {} } };
  P.tabs.coworkers = screen;
  P.openCoworkers = function (what) {   // deep links #coworkers, #coworkers/<id>, #coworkers/prices (and the old #shop/cw)
    if (what === "prices") K.seg = "prices";
    else { K.seg = "list"; K.id = what ? Number(what) : null; }
    P.st.tab = "coworkers"; P.screenReady();
  };
  function live() { return P.st.tab === "coworkers"; }
  var SEGS = [["list", "👥 Coworkers"], ["prices", "💲 Prices"]];

  function screen() {
    var seg = h("div", { class: "seg shopseg", role: "tablist" });
    SEGS.forEach(function (p) {
      var b = h("button", { type: "button", class: K.seg === p[0] ? "on" : "", text: p[1], "data-cwseg": p[0] });
      b.addEventListener("click", function () { if (p[0] === "list" && K.seg === "list") K.id = null; K.seg = p[0]; screen(); });
      seg.appendChild(b);
    });
    var box = h("div", { id: "cwMsg" }), body = h("div", { id: "cwBody", class: "shopbody" }, [h("p", { class: "muted", text: "Loading…" })]);
    P.show([h("div", { class: "bar" }, [h("h1", { text: "Coworkers" }), seg]), box, body]);
    var ui = P.shopUi;
    if (ui && ui.S.flash) { setMsg(box, ui.S.flash[0], ui.S.flash[1]); ui.S.flash = null; }   // after a price change (review sheet)
    if (K.flash) { setMsg(box, K.flash[0], K.flash[1]); K.flash = null; }   // after 💰 Mark all as paid
    if (K.seg === "prices") {
      if (P.shopCw && ui) return P.shopCw(body, box, screen);
      body.textContent = ""; body.appendChild(msg("err", "The price editor didn't load. Reload the page."));
      return;
    }
    if (K.id) return page(body, box);
    return list(body, box);
  }

  function pctText(v) { return v === null || v === undefined ? "—" : Number(v).toString() + "%"; }
  function defaultLine(c) {
    return pctText(c.pct) + " off" + (c.cost_pct !== null && c.cost_pct !== undefined ? " · All Subscriptions tab " + pctText(c.cost_pct) + " off after cost" : "") +
      (c.own ? " · ★ " + c.own + " own price" + (c.own > 1 ? "s" : "") : "");
  }
  function rangeLine(d) {
    var r = d.from === d.to ? P.dlong(d.from) : P.dlong(d.from) + " – " + P.dlong(d.to);
    return r + " · " + (d.basis || "") + (d.partial_last ? " · today so far" : "");
  }
  function rangeCard(rb) { return h("div", { class: "statbar card" }, [rb.presets, rb.pick, rb.err]); }
  function table(title, cols, rows, money_cols) {
    if (!rows.length) return null;
    return h("div", { class: "tblwrap" }, [h("table", { class: "audit bdtable" }, [h("caption", { text: title }),
      h("thead", null, [h("tr", null, cols.map(function (c) { return h("th", { scope: "col", text: c }); }))]),
      h("tbody", null, rows.map(function (r) {
        return h("tr", null, r.map(function (c, i) {
          var t = typeof c === "number" ? (money_cols.indexOf(i) >= 0 ? money(c) : num(c)) : String(c === null || c === undefined ? "" : c);
          return i === 0 ? h("th", { scope: "row", text: t }) : h("td", { text: t });
        }));
      }))])]);
  }

  // --- the list ------------------------------------------------------------------------------------------------------
  async function list(body, box) {
    var rb = P.rangeBar(K.range, screen, { idp: "cw", month: true });
    body.textContent = "";
    body.appendChild(rangeCard(rb));
    var out = h("div", { class: "stack", id: "cwTabList" }, [h("div", { class: "skel" })]);
    body.appendChild(out);
    var seq = ++K.seq, d = await api("GET", "cw/list?" + rb.query());
    if (!live() || seq !== K.seq || K.seg !== "list" || K.id) return;
    out.textContent = "";
    if (!d.ok) { setMsg(rb.err, "err", d.error || "The coworkers couldn't be loaded."); return; }
    rb.seen(d);
    out.appendChild(h("p", { class: "muted small", text: rangeLine(d) + ". Orders and revenue: their paid orders in the range, as in 📊 Statistics. Owes: a postpaid coworker's delivered orders on credit not yet marked paid (now)." }));
    if (!d.coworkers.length) {
      out.appendChild(h("div", { class: "card empty" }, [h("p", { class: "muted", text: "No coworkers yet (add them in the Mini App: Admin → Coworkers)." })]));
    }
    d.coworkers.forEach(function (c) {
      var post = c.mode === "postpaid";
      var sub = [c.username ? "@" + c.username : null, post ? "postpaid" : "prepaid", defaultLine(c)].filter(Boolean).join(" · ");
      var right = [h("b", { text: money(c.revenue) }), h("span", { class: "muted small", text: num(c.orders) + " order" + (c.orders === 1 ? "" : "s") + " · " + num(c.accounts) + " acc." })];
      if (post) right.push(h("span", { class: "pill" + (c.owed_total > 0 ? " red" : ""), text: c.owed_total > 0 ? "Owes " + money(c.owed_total) : "Owes nothing" }));
      var extra = [];
      if (c.waiting_orders) extra.push(c.waiting_orders + " on credit still being delivered");
      if (c.to_deliver) extra.push(c.to_deliver + " account" + (c.to_deliver === 1 ? "" : "s") + " to deliver now");
      if (c.sheet_orders) extra.push(c.sheet_orders + " order" + (c.sheet_orders === 1 ? "" : "s") + " you registered for them (" + money(c.sheet_revenue) + ")");
      var main = [h("b", { text: c.name }), h("span", { class: "muted small", text: sub })];
      if (extra.length) main.push(h("span", { class: "muted small", text: extra.join(" · ") }));
      var b = h("button", { type: "button", class: "ihead", "data-cw": String(c.id) }, [h("span", { class: "imain" }, main), h("span", { class: "sprice" }, right)]);
      b.addEventListener("click", function () { K.id = c.id; screen(); });
      out.appendChild(h("div", { class: "card irow srow", id: "cwrow-" + c.id }, [b]));
    });
    var t = table("Registered for a name that is no coworker (delivered sheet)", ["Name", "Orders", "Accounts", "Revenue"],
      (d.others || []).map(function (o) { return [o.name, o.orders, o.accounts, o.revenue]; }), [3]);
    if (t) out.appendChild(t);
    out.appendChild(h("p", { class: "muted small", text: "💲 Prices: each coworker's own prices and default discount (moved here from Shop). Add or remove coworkers, change their login or mark a postpaid coworker's orders as paid in the Mini App: Admin → Coworkers." }));
  }

  // --- one coworker --------------------------------------------------------------------------------------------------
  function openOrder(o) {
    var O = P.ordersState;
    if (!P.tabs.orders || !O) { P.st.work.order = o.id; P.st.tab = "work"; P.screenReady(); return; }
    if (o.delivered_units > 0 && !o.units_left) { O.seg = "delivered"; O.dq = "#" + o.id; }
    else O.seg = "pending";
    P.st.tab = "orders"; P.screenReady();
  }
  async function page(body, box) {
    var id = K.id, rb = P.rangeBar(K.range, screen, { idp: "cw", month: true });
    body.textContent = "";
    var back = h("button", { class: "btn line small", type: "button", text: "‹ All coworkers" });
    back.addEventListener("click", function () { K.id = null; screen(); });
    var head = h("div", { class: "cwhead" }, [back, h("h2", { id: "cwName", text: "Coworker #" + id })]);
    var links = h("div", { class: "row cwlinks" });
    body.appendChild(head); body.appendChild(links); body.appendChild(rangeCard(rb));
    var out = h("div", { class: "statbody", id: "cwPage" }, [h("div", { class: "skel" })]);
    body.appendChild(out);
    var seq = ++K.seq, d = await api("GET", "cw/one?id=" + encodeURIComponent(id) + "&" + rb.query());
    if (!live() || seq !== K.seq || K.seg !== "list" || K.id !== id) return;
    out.textContent = "";
    if (!d.ok) { setMsg(rb.err, "err", d.error || "This coworker couldn't be loaded."); return; }
    rb.seen(d);
    var p = d.profile;
    head.querySelector("h2").textContent = p.name;
    if (p.username) head.appendChild(h("span", { class: "muted small", text: "@" + p.username }));
    head.appendChild(h("span", { class: "pill", text: p.mode === "postpaid" ? "postpaid" : "prepaid" }));
    links.appendChild(h("p", { class: "muted small", text: "Default: " + defaultLine(p) + (p.since ? " · coworker since " + p.since : "") }));
    var pr = h("button", { class: "btn line small", type: "button", text: "💲 Their prices" });
    pr.addEventListener("click", function () { if (P.cwPricesOpen) P.cwPricesOpen(p.id); K.seg = "prices"; screen(); });
    links.appendChild(pr);
    if (P.previewCoworker) {
      var pv = h("button", { class: "btn line small", type: "button", text: "👁 Preview their Shop" });
      pv.addEventListener("click", function () { P.previewCoworker(p.id, p.name); });
      links.appendChild(pv);
    }
    if (P.tabs.orders && P.ordersState) {
      var dl = h("button", { class: "btn line small", type: "button", text: "📦 Delivered to them" });
      dl.addEventListener("click", function () { P.ordersState.seg = "delivered"; P.ordersState.dq = p.name; P.st.tab = "orders"; P.screenReady(); });
      links.appendChild(dl);
    }
    var c = d.credit;
    d.card_name = "Coworker " + p.name;
    d.csv_slug = "coworker-" + p.id;
    d.csv_extra = [{ title: "Orders in this range", cols: ["Order", "Day", "Items", "Amount", "Status"],
      rows: d.orders.map(function (o) { return ["#" + o.id, o.day, o.items, o.total, o.status]; }) }];
    if (c) {
      d.csv_extra.push({ title: "Unpaid orders now (owed " + c.owed_total + ")", cols: ["Order", "Placed", "Items", "Amount", "Age (days)", "State"],
        rows: c.unpaid.map(function (o) { return ["#" + o.id, o.date, o.items, o.total, o.age_days, o.delivered ? "to pay" : "being delivered"]; }) });
      d.csv_extra.push({ title: "Settled in this range", cols: ["Order", "Placed", "Settled", "Items", "Amount"],
        rows: c.settled.map(function (o) { return ["#" + o.id, o.date, o.settled_date, o.items, o.total]; }) });
    }
    var sbox = h("div", { class: "stack" });   // renderStats redraws its own box when a metric chip is tapped
    out.appendChild(sbox);
    try { P.renderStats(sbox, "cw", d); } catch (e) { sbox.appendChild(msg("err", "Couldn't show these numbers.")); }
    if (d.sheet && d.sheet.orders) out.appendChild(h("p", { class: "muted small note", text: "Not counted above: " + d.sheet.orders +
      " order" + (d.sheet.orders === 1 ? "" : "s") + " you registered for " + p.name + " on the delivered sheet (" + money(d.sheet.revenue) + "); 📊 Statistics' “Each coworker” adds them." }));
    if (c) out.appendChild(credit(c, p, d.can || {}));
    out.appendChild(h("h3", { text: "Orders in this range (" + d.orders.length + (d.orders_more ? "+" : "") + ")" }));
    var ol = h("div", { class: "inbox", id: "cwOrders" });
    d.orders.forEach(function (o) {
      var b = h("button", { type: "button", class: "ihead", "data-order": String(o.id) }, [
        h("span", { class: "imain" }, [h("b", { text: "#" + o.id + " · " + o.day }), h("span", { class: "muted small", text: o.items }),
          h("span", { class: "muted small", text: o.status + (o.method ? " · " + o.method : "") + (o.units_left ? " · " + o.units_left + " to deliver" : "") })]),
        h("span", { class: "sprice" }, [h("b", { text: money(o.total) }), h("span", { class: "muted small", text: "🧾 Open" })])]);
      b.addEventListener("click", function () { openOrder(o); });
      ol.appendChild(h("div", { class: "card irow srow" }, [b]));
    });
    if (!d.orders.length) ol.appendChild(h("div", { class: "card empty" }, [h("p", { class: "muted", text: "No orders in this range." })]));
    out.appendChild(ol);
  }
  function credit(c, p, can) {
    var box = h("div", { class: "card stack", id: "cwCredit" }, [h("h3", { text: "Unpaid orders" + (p.mode !== "postpaid" ? " (orders on credit from when they were postpaid)" : "") })]);
    box.appendChild(h("div", { class: "kpis" }, [
      h("div", { class: "kpi gold" }, [h("b", { id: "cwOwed", text: money(c.owed_total) }), h("span", { text: "Owed now · " + c.owed_orders + " delivered order" + (c.owed_orders === 1 ? "" : "s") })]),
      h("div", { class: "kpi" }, [h("b", { text: money(c.waiting_total) }), h("span", { text: "Still being delivered · " + c.waiting_orders })]),
      h("div", { class: "kpi" }, [h("b", { text: money(c.settled_total) }), h("span", { text: "Settled in this range · " + c.settled_orders })])]));
    box.appendChild(h("p", { class: "muted small", text: "As in the Mini App (Coworkers → Unpaid): an order on credit is owed once every account in it is delivered; “mark all as paid” there settles the owed ones. Ages count from the day the order was placed." }));
    var t = table("Not settled now", ["Order", "Placed", "Items", "Amount", "Age", "State"], c.unpaid.map(function (o) {
      return ["#" + o.id, o.date, o.items, o.total, o.age_days === null ? "" : o.age_days + " d", o.delivered ? "to pay" : "being delivered"];
    }), [3]);
    box.appendChild(t || h("p", { class: "muted", text: "Nothing unpaid." }));
    if (c.owed_orders) box.appendChild(P.textCopy(c.report));
    if (c.owed_orders && can.cw) {   // 💰 the Mini App's "mark all as paid" (owner, 12 Dec 2026)
      var ids = c.unpaid.filter(function (o) { return o.delivered; }).map(function (o) { return o.id; });
      var pm = h("div", { id: "cwPayMsg" });
      var pay = h("button", { class: "btn", type: "button", id: "cwMarkPaid",
        text: "💰 Mark all as paid (" + c.owed_orders + " · " + money(c.owed_total) + ")" });
      pay.addEventListener("click", async function () {
        if (!confirm("Mark all " + c.owed_orders + " delivered unpaid order" + (c.owed_orders === 1 ? "" : "s") + " (" +
          money(c.owed_total) + ") of " + p.name + " as paid? The unpaid report will be cleared.")) return;
        P.busy(pay, true);
        var key = P.idem(), r = await P.withStepUp(function () {
          return api("POST", "cw/settle", { coworker: p.id, expect: ids, idem: key }); });
        P.busy(pay, false);
        if (r && r.code === "stepup") return;
        if (r && r.ok) { K.flash = ["ok", r.note]; screen(); return; }
        setMsg(pm, "err", (r && r.code === "changed") ? "What they owe changed meanwhile (in Telegram or the Mini App). " +
          "The page is reloaded: check it and try again." : ((r && r.error) || "That didn't work."));
        if (r && r.code === "changed") setTimeout(screen, 1500);
      });
      box.appendChild(pay); box.appendChild(pm);
    }
    var s = table("Settled in this range", ["Order", "Placed", "Settled", "Items", "Amount"], c.settled.map(function (o) {
      return ["#" + o.id, o.date, o.settled_date, o.items, o.total];
    }), [4]);
    if (s) box.appendChild(s);
    box.appendChild(h("p", { class: "muted small", text: "Paid on credit so far, all time: " + money(c.paid_total_all) + "." }));
    return box;
  }
})();
