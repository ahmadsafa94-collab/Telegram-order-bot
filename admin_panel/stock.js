/* 📦 Shop → Stock (G12): the serial pools (iMD 6 Months / 1 Year, Uptodate AI), how many are left, adding serials (a
   dry-run Check first), viewing them in full with 📋 Copy, deleting, putting back, the low-stock alert and the reseller sync.
   Uses panel.js's helpers (window.MAPanel) and shop.js's sheets (MAPanel.shopUi). Everything from the server goes in with
   textContent / DOM nodes, never as HTML. Codes are listed in full with a 📋 Copy button (owner, 9 Dec 2026). */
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
    var badge = document.getElementById("shopBadge");
    if (badge) { badge.hidden = !d.low; badge.textContent = String(d.low || ""); }   // the Shop tab's badge (S5)
    if (T.view && poolOf(d, T.view)) return viewPool(body, box, d, poolOf(d, T.view));
    T.view = null;
    body.appendChild(h("p", { class: "muted small", text: d.can.stock ? "Serials and codes the bot hands out by itself. Tap 📋 Copy to copy a code."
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
    var line = h("div", { class: "row pthr" }, [h("span", { class: "small", text: d.can.stock ? "Alert when ≤" : p.threshold ? "Alert at ≤ " + p.threshold : "No low-stock alert" })]);
    if (P.stockThreshold) P.stockThreshold(line, p, d, box);
    return line;
  }
  function itemChip(it, d, box) {
    var label = it.name + " · " + (it.out ? "Out of stock" : "Available");
    if (!P.stockItemToggle || !d.can.edit) return h("span", { class: "pill " + (it.out ? "red" : ""), text: label });
    return P.stockItemToggle(it, label);
  }

  // --- View: one pool's serials by status, full codes ----------------------------------------------------------------------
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
      var code = h("code", { class: "stail", text: row.code || row.tail });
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


  // --- S2: the writes. Add = a sheet with a dry-run Check; delete / put back / delete all = shop.js's review sheet. ----
  function ui() { return P.shopUi; }
  P.stockPoolActions = function (acts, p, d, box) {
    if (!d.can.stock) return;
    var add = h("button", { class: "btn em", type: "button", text: "➕ Add" });
    add.addEventListener("click", function () { addSheet(p); });
    acts.appendChild(add);
  };
  function planList(r) {
    var b = r.breakdown, out = [];
    out.push((b.new ? b.new : "No") + " new");
    if (b.same_pool) out.push(b.same_pool + " already in this pool");
    if (b.used) out.push(b.used + " already used" + (b.used_orders.length ? " (order " + b.used_orders.map(function (o) { return "#" + o; }).join(", ") + ")" : ""));
    b.other_pool.forEach(function (o) { out.push(o.n + " already in " + o.label); });
    if (b.repeated) out.push(b.repeated + " repeated in your paste");
    return out;
  }
  function addSheet(p) {
    var box = h("div"), ta = h("textarea", { class: "stockta", autocomplete: "off", spellcheck: "false", autocapitalize: "off",
      "aria-label": "Serial codes", placeholder: "Paste the codes here" });
    var res = h("div", { class: "stack" });
    var check = h("button", { class: "btn em wide", type: "button", text: "Check" });
    var addBtn = h("button", { class: "btn gold wide", type: "button", text: "Add", hidden: true });
    var cancel = h("button", { class: "btn line wide", type: "button", text: "Close" });
    var close = ui().overlay([h("h2", null, [h("span", { text: "Add serials to " }), h("b", { text: p.label })]),
      h("p", { class: "muted small", text: "One per line, or separated by spaces or “ - ”. Up to 1000 at a time: paste a big list in batches." }),
      ta, box, res, check, addBtn, cancel]);
    var key = P.idem(), added = false;
    cancel.addEventListener("click", function () { close(); if (added) T.again(); });
    ta.addEventListener("input", function () { key = P.idem(); addBtn.hidden = true; res.textContent = ""; box.textContent = ""; });
    function tooBig() {
      if (ta.value.length > 60000) { setMsg(box, "err", "That's too much at once: paste in batches."); return true; }
      if (!ta.value.trim()) { setMsg(box, "err", "Paste at least one code."); ta.focus(); return true; }
      return false;
    }
    check.addEventListener("click", async function () {
      if (tooBig()) return;
      P.busy(check, true);
      var r = await P.withStepUp(function () { return api("POST", "shop/stock/add", { pool: p.pool, codes: ta.value, dry: true, idem: P.idem() }); });
      P.busy(check, false);
      res.textContent = ""; box.textContent = "";
      if (!r || !r.ok) { if (r && r.code !== "stepup") setMsg(box, "err", r.error || "That didn't work."); return; }
      res.appendChild(h("ul", { class: "plan" }, planList(r).map(function (t) { return h("li", { text: t }); })));
      if (r.breakdown.odd_length) res.appendChild(msg("warn", r.breakdown.odd_length + " new code(s) aren't " + r.breakdown.usual_length +
        " characters long like the others in this pool: check you picked the right pool."));
      if (r.skipped.length) res.appendChild(h("p", { class: "muted small", text: "Skipped: " + r.skipped.map(function (x) { return (x.code || x.tail) + " (" + x.why + ")"; }).join(", ") }));
      addBtn.hidden = !r.breakdown.new;
      addBtn.textContent = "Add " + r.breakdown.new + " to " + p.label;
    });
    addBtn.addEventListener("click", async function () {
      if (tooBig()) return;
      P.busy(addBtn, true);
      var r = await P.withStepUp(function () { return api("POST", "shop/stock/add", { pool: p.pool, codes: ta.value, idem: key }); });
      P.busy(addBtn, false);
      if (!r || !r.ok) { if (r && r.code !== "stepup") setMsg(box, "err", r.error || "That didn't work."); return; }
      added = true; key = P.idem();
      ta.value = ""; addBtn.hidden = true; res.textContent = "";
      setMsg(box, "ok", r.note + (r.skipped ? " " + r.skipped + " skipped." : ""));
    });
    ta.focus();
  }
  P.stockRowActions = function (acts, row, code, p, d, box) {
    if (!d.can.stock) return;
    if (P.stockReveal) P.stockReveal(acts, row, code, box);
    if (row.status === "available" || row.status === "not_working") {
      var del = h("button", { class: "btn line small", type: "button", text: "🗑 Delete" });
      del.addEventListener("click", function () {
        ui().review({ title: "Delete this serial", what: p.label + " · " + (row.code || row.tail), before: row.status === "available" ? "available" : "not working",
          after: "deleted", route: "shop/stock/delete", body: { id: row.id, expect: row.status }, save: "Delete",
          notes: ["It can't be undone: to have it again, add the code again."] });
      });
      acts.appendChild(del);
    }
    if (row.status === "not_working" || row.status === "held") {
      var back = h("button", { class: "btn line small", type: "button", text: "♻️ Put back" });
      back.addEventListener("click", function () {
        ui().review({ title: "Put it back in the pool", what: p.label + " · " + (row.code || row.tail), before: row.status === "held" ? "set aside" : "not working",
          after: "available", route: "shop/stock/restore", body: row.status === "held" ? { id: row.id, expect: "held", expect_order: row.order } : { id: row.id, expect: row.status }, save: "Put back",
          notes: row.status === "held" ? ["Only if you checked on iMD that it wasn't used. The order's next try will take a new serial; the email lock on that order ends."]
            : ["Only if you checked that it works: the next order gets it."] });
      });
      acts.appendChild(back);
    }
  };
  P.stockViewTools = function (tools, p, d, box) {
    if (!d.can.stock || T.status !== "not_working" || !p.counts.not_working) return;
    var all = h("button", { class: "btn line small", type: "button", text: "🗑 Delete all " + p.counts.not_working });
    all.addEventListener("click", function () {
      ui().review({ title: "Delete every not-working serial", what: p.label, before: p.counts.not_working + " not working", after: "deleted",
        route: "shop/stock/clear", body: { pool: p.pool, expect_n: p.counts.not_working }, save: "Delete all",
        notes: ["Only this pool. It can't be undone."] });
    });
    tools.appendChild(all);
  };
  P.stockItemToggle = function (it, label) {
    var b = h("button", { type: "button", class: "pill " + (it.out ? "red" : ""), text: label });
    b.addEventListener("click", function () {
      ui().review({ title: it.out ? "Mark available" : "Mark out of stock", what: it.name, before: it.out ? "Out of stock" : "Available",
        after: it.out ? "Available" : "Out of stock", route: "shop/edit/stock", body: { item_id: it.id, out: !it.out, expect: it.out },
        notes: ["Live at once in the Shop, as with 📦 Manage Stock in Telegram. It can be undone in the Editor for 10 minutes."] });
    });
    return b;
  };

  // --- S3: 📋 Copy: the code to the clipboard (falls back to selecting it) -------------------------------------------------
  P.stockReveal = function (acts, row, code) {
    var b = h("button", { class: "btn line small", type: "button", text: "📋 Copy" });
    function done(t) { b.textContent = t; setTimeout(function () { b.textContent = "📋 Copy"; }, 1500); }
    function select() {
      try { var r = document.createRange(); r.selectNodeContents(code); var s = window.getSelection(); s.removeAllRanges(); s.addRange(r); } catch (e) {}
      done("Selected, copy it");
    }
    b.addEventListener("click", function () {
      var text = row.code || "";
      if (!text) return select();
      if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(text).then(function () { done("Copied ✓"); }, select);
      else select();
    });
    acts.appendChild(b);
  };

  // --- S4: the low-stock alert threshold ------------------------------------------------------------------------------
  P.stockThreshold = function (line, p, d, box) {
    if (!d.can.stock) return;
    var inp = h("input", { type: "text", inputmode: "numeric", value: String(p.threshold), maxlength: "3", autocomplete: "off", "aria-label": "Alert at" });
    var b = h("button", { class: "btn line small", type: "button", text: "Change" });
    b.addEventListener("click", function () {
      var t = inp.value.trim();
      if (!/^\d{1,3}$/.test(t) || Number(t) > 500) { setMsg(box, "err", "Enter a whole number from 0 to 500 (0 = no alert)."); inp.focus(); return; }
      var n = Number(t);
      if (n === p.threshold) { setMsg(box, "warn", "That's the alert already."); return; }
      ui().review({ title: "Low-stock alert", what: p.label, before: p.threshold ? "at ≤ " + p.threshold : "off", after: n ? "at ≤ " + n : "off",
        route: "shop/stock/threshold", body: { pool: p.pool, n: n, expect: p.threshold },
        notes: ["You get one Telegram message when it gets low, and one when it's empty (at most once every 6 hours each; adding serials re-arms it)."] });
    });
    line.appendChild(inp); line.appendChild(b);
  };

  // --- S6: 🔄 the iMD reseller sync (username and password typed each time, never kept) -------------------------------
  P.stockExtras = function (body, box, d) {
    if (!d.can.sync) return;
    var sy = d.sync || {}, out = h("div", { class: "stack" });
    var user = h("input", { type: "text", autocomplete: "off", spellcheck: "false", autocapitalize: "off", "aria-label": "Reseller username", placeholder: "Username", maxlength: "200" });
    var pw = h("input", { type: "password", autocomplete: "off", "aria-label": "Reseller password", placeholder: "Password", maxlength: "200" });
    var go = h("button", { class: "btn em wide", type: "button", text: "🔄 Sync from the reseller portal" });
    var card = h("section", { class: "card stack synccard", id: "stockSync" }, [h("b", { text: "🔄 Reseller sync (iMD 6 Months and 1 Year)" }),
      h("p", { class: "muted small", text: "Logs in to sg.imedicaldoctor.net and adds your unused serials that aren't here yet. About 20–45 seconds; it stops if the site shows its bot check. The password is used once and never kept." }),
      user, pw, go, out]);
    body.appendChild(card);
    function draw(s) {
      out.textContent = "";
      if (!s) return;
      if (s.state === "running" || s.running) { out.appendChild(msg("warn", "⏳ " + (s.step || "Working…"))); go.disabled = true; return; }
      go.disabled = false;
      if (s.state === "done" && s.result) {
        var r = s.result;
        out.appendChild(msg("ok", "✅ 6 Months: " + r.found["6m"] + " found, " + r.added["6m"] + " new · 1 Year: " + r.found["1y"] + " found, " + r.added["1y"] + " new. Now " + r.now["6m"] + " and " + r.now["1y"] + " left."));
      } else if (s.state === "failed" && s.result) out.appendChild(msg("err", s.result.error || "The sync failed."));
    }
    function poll() {
      setTimeout(async function () {
        if (!live() || T.view) return;
        var r = await api("GET", "shop/stock/sync/state");
        if (!r || !r.ok) return;
        draw(r.sync);
        if (r.sync.state === "running" || r.sync.running) poll(); else T.again();
      }, 2000);
    }
    draw(sy.state === "idle" ? null : sy);
    if (sy.state === "running" || sy.running) poll();
    go.addEventListener("click", async function () {
      if (!user.value.trim() || !pw.value) { setMsg(box, "err", "Type the reseller portal's username and password."); return; }
      P.busy(go, true);
      var key = P.idem();
      var r = await P.withStepUp(function () { return api("POST", "shop/stock/sync", { username: user.value, password: pw.value, idem: key }); });
      P.busy(go, false);
      if (!r || !r.ok) { if (r && r.code !== "stepup") setMsg(box, "err", r.error || "That didn't work."); return; }
      pw.value = "";
      draw(r.sync); poll();
    });
  };

  P.shopStock = stock;
  P.stockState = T;
})();
