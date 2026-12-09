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

  var SEGS = [["editor", "Editor"], ["preview", "Preview"], ["bots", "Bots"]];
  function screenShop() {
    var seg = h("div", { class: "seg", role: "tablist" });
    SEGS.forEach(function (p) {
      var b = h("button", { type: "button", class: S.seg === p[0] ? "on" : "", text: p[1], "data-sseg": p[0] });
      b.addEventListener("click", function () { S.seg = p[0]; screenShop(); });
      seg.appendChild(b);
    });
    var box = h("div", { id: "shopMsg" }), body = h("div", { id: "shopBody", class: "shopbody" }, [h("p", { class: "muted", text: "Loading…" })]);
    P.show([h("div", { class: "bar" }, [h("h1", { text: "Shop" }), seg]), box, body]);
    if (S.flash) { setMsg(box, S.flash[0], S.flash[1]); S.flash = null; }
    if (S.seg === "preview") return shopPreview(body, box);
    if (S.seg === "bots") return shopBots(body, box);
    return shopEditor(body, box);
  }
  function live() { return P.st.tab === "shop"; }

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
      var rows = d.rows.filter(rowMatches), shown = 0, lastGroup = null;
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

  // --- Preview (S3/S4 fill this in) ----------------------------------------------------------------------------------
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
      holder.appendChild(h("div", { class: "row" }, [h("label", { class: "small", text: "Order total ($)" }), amt, go]));
      d.payments.forEach(function (m) { holder.appendChild(bubble(m)); });
    }
    if (S.bots === "chatbot") chatbotView(holder, d.chatbot);
  }
  // Telegram Markdown (v1) made into DOM nodes: `code` and *bold*; everything else is plain text
  function mdNodes(text) {
    var out = [], buf = "", i = 0;
    function flush() { if (buf) { out.push(document.createTextNode(buf)); buf = ""; } }
    while (i < text.length) {
      var c = text[i];
      if (c === "`" || c === "*") {
        var j = text.indexOf(c, i + 1);
        if (j > i + 1) { flush(); out.push(h(c === "`" ? "code" : "b", { text: text.slice(i + 1, j) })); i = j + 1; continue; }
      }
      buf += c; i++;
    }
    flush();
    return out;
  }
  function bubble(m) {
    var text = h("div", { class: "bbtext" }, mdNodes(m.text || ""));
    var kids = [h("div", { class: "bbtitle muted small", text: m.title }), h("div", { class: "bb" }, [text])];
    if (m.buttons && m.buttons.length) kids.push(h("div", { class: "bbkeys" }, m.buttons.map(function (row) {
      return h("div", { class: "bbrow" }, row.map(function (l) { return h("span", { class: "bbkey", text: l }); }));
    })));
    return h("div", { class: "bubble" }, kids);
  }
  function chatbotView(holder, c) {
    holder.appendChild(h("section", { class: "card stack" }, [h("h2", { text: "What the support chatbot is told" }),
      h("p", { class: "muted small", text: "From the shop's catalogue answer (GET /api/public_catalog); the chatbot may use an answer up to 15 minutes old." }),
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
    var search = h("input", { type: "text", placeholder: "Telegram ID or @username", value: c.q, "aria-label": "Find a customer", maxlength: "64" });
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
        var b = h("button", { type: "button", class: "ihead card" }, [h("span", { class: "imain" }, [h("b", { text: u.username ? "@" + u.username : "ID " + u.user_id }),
          h("span", { class: "muted small", text: "ID " + u.user_id + " · " + P.num(u.orders) + " paid orders" })])]);
        b.addEventListener("click", function () { c.uid = u.user_id; c.name = u.username ? "@" + u.username : "ID " + u.user_id; conversations(holder, box); });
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
