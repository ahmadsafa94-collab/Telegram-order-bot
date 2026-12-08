/* 🔐 Admin panel (G, phase 1a): sign-in (Telegram, then passkey / authenticator / recovery code), first set-up,
   dashboard, security (lock switch, devices, sign-in methods) and activity. Served as a file: the page's CSP has no
   'unsafe-inline'. Everything from the server is put in with textContent, never as HTML. */
(function () {
  "use strict";
  var st = { csrf: "", stage: "", period: "today", tab: "dash", state: null };
  var app = document.getElementById("app");

  // --- small helpers -------------------------------------------------------------------------------------------------
  function h(tag, attrs, kids) {
    var e = document.createElement(tag);
    if (attrs) Object.keys(attrs).forEach(function (k) {
      var v = attrs[k];
      if (v === null || v === undefined || v === false) return;
      if (k === "class") e.className = v;
      else if (k === "text") e.textContent = v;
      else if (k.slice(0, 2) === "on") e.addEventListener(k.slice(2), v);
      else e.setAttribute(k, v === true ? "" : v);
    });
    (kids || []).forEach(function (c) {
      if (c === null || c === undefined || c === false) return;
      e.appendChild(typeof c === "string" || typeof c === "number" ? document.createTextNode(String(c)) : c);
    });
    return e;
  }
  function show(nodes) {
    app.textContent = "";
    (Array.isArray(nodes) ? nodes : [nodes]).forEach(function (n) { if (n) app.appendChild(n); });
    window.scrollTo(0, 0);
  }
  function msg(kind, text) { return h("div", { class: "msg " + kind, role: kind === "err" ? "alert" : "status", text: text }); }
  function setMsg(box, kind, text) { box.textContent = ""; if (text) box.appendChild(msg(kind, text)); }
  function money(n) { return "$" + Number(n || 0).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 }); }
  function num(n) { return Number(n || 0).toLocaleString("en-US"); }
  function when(ts) {
    if (!ts) return "–";
    var d = new Date(typeof ts === "number" ? ts * 1000 : ts + "Z");
    return d.toLocaleString(undefined, { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });
  }
  async function api(method, name, body) {
    var o = { method: method, credentials: "same-origin", cache: "no-store", headers: {} };
    if (method === "POST") {
      o.headers["Content-Type"] = "application/json";
      o.headers["X-Admin-Csrf"] = st.csrf;
      o.body = JSON.stringify(body || {});
    }
    var r, js;
    try { r = await fetch("/admin/api/" + name, o); } catch (e) { return { ok: false, error: "No connection. Try again." }; }
    try { js = await r.json(); } catch (e) { js = { ok: false, error: "Unexpected answer (" + r.status + ")." }; }
    js.status = r.status;
    if (js.csrf) st.csrf = js.csrf;
    if (r.status === 401 && js.code === "signed_out" && name !== "state") { setTimeout(start, 0); }
    return js;
  }
  function busy(btn, on) { if (btn) { btn.disabled = !!on; } }

  // --- WebAuthn: JSON options ⇄ the browser's ArrayBuffers ---------------------------------------------------------
  function b64uToBuf(s) {
    s = s.replace(/-/g, "+").replace(/_/g, "/"); while (s.length % 4) s += "=";
    var bin = atob(s), out = new Uint8Array(bin.length);
    for (var i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
    return out.buffer;
  }
  function bufToB64u(buf) {
    var b = new Uint8Array(buf), s = "";
    for (var i = 0; i < b.length; i++) s += String.fromCharCode(b[i]);
    return btoa(s).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
  }
  function passkeysSupported() { return !!(window.PublicKeyCredential && navigator.credentials); }
  async function passkeyCreate(o) {
    o.challenge = b64uToBuf(o.challenge); o.user.id = b64uToBuf(o.user.id);
    (o.excludeCredentials || []).forEach(function (c) { c.id = b64uToBuf(c.id); });
    var c = await navigator.credentials.create({ publicKey: o });
    return { id: c.id, rawId: bufToB64u(c.rawId), type: c.type,
      response: { clientDataJSON: bufToB64u(c.response.clientDataJSON), attestationObject: bufToB64u(c.response.attestationObject),
        transports: c.response.getTransports ? c.response.getTransports() : [] },
      clientExtensionResults: c.getClientExtensionResults ? c.getClientExtensionResults() : {},
      authenticatorAttachment: c.authenticatorAttachment || null };
  }
  async function passkeyGet(o) {
    o.challenge = b64uToBuf(o.challenge);
    (o.allowCredentials || []).forEach(function (c) { c.id = b64uToBuf(c.id); });
    var c = await navigator.credentials.get({ publicKey: o });
    return { id: c.id, rawId: bufToB64u(c.rawId), type: c.type,
      response: { clientDataJSON: bufToB64u(c.response.clientDataJSON), authenticatorData: bufToB64u(c.response.authenticatorData),
        signature: bufToB64u(c.response.signature), userHandle: c.response.userHandle ? bufToB64u(c.response.userHandle) : null },
      clientExtensionResults: c.getClientExtensionResults ? c.getClientExtensionResults() : {},
      authenticatorAttachment: c.authenticatorAttachment || null };
  }
  function passkeyError(e) {
    if (e && e.name === "NotAllowedError") return "The passkey request was cancelled or timed out.";
    if (e && e.name === "InvalidStateError") return "This device already has a passkey here.";
    return "The passkey didn't work on this device" + (e && e.name ? " (" + e.name + ")" : "") + ".";
  }
  // a second factor in stage tg (sign-in) or full (a fresh check): passkey
  async function usePasskey(box, btn) {
    busy(btn, true); setMsg(box, "", "");
    try {
      var o = await api("POST", "2fa/passkey/options");
      if (!o.ok) { setMsg(box, "err", o.error); return null; }
      var cred;
      try { cred = await passkeyGet(o.options); } catch (e) { setMsg(box, "err", passkeyError(e)); return null; }
      var r = await api("POST", "2fa/passkey/verify", { credential: cred });
      if (!r.ok) { setMsg(box, "err", r.error); return null; }
      return r;
    } finally { busy(btn, false); }
  }
  async function useTotp(box, btn, input) {
    busy(btn, true); setMsg(box, "", "");
    try {
      var r = await api("POST", "2fa/totp", { code: input.value.replace(/\s/g, "") });
      if (!r.ok) { setMsg(box, "err", r.error); input.select(); return null; }
      return r;
    } finally { busy(btn, false); }
  }
  function codeInput(ph, maxlen) {
    return h("input", { type: "text", inputmode: maxlen === 6 ? "numeric" : "text", autocomplete: "one-time-code",
      class: "code", placeholder: ph, maxlength: String(maxlen), spellcheck: "false", autocapitalize: "characters" });
  }
  function enter(input, btn) { input.addEventListener("keydown", function (e) { if (e.key === "Enter") btn.click(); }); }

  // --- screens before the panel ----------------------------------------------------------------------------------------
  var ERRORS = { expired: "That sign-in took too long or was opened in another browser. Try again.",
    denied: "This Telegram account can't use this page.", failed: "Telegram sign-in didn't work. Try again.",
    cancelled: "Sign-in was cancelled.", busy: "Too many attempts. Try again later." };

  function chrome(signedIn) {
    document.getElementById("logout").hidden = !signedIn;
    document.getElementById("tabs").hidden = st.stage !== "ready";
    document.getElementById("lockBadge").hidden = !(st.state && st.state.locked && st.stage === "ready");
  }

  function hero(title, sub) {
    return h("div", { class: "hero" }, [h("img", { src: "/admin/static/mark.svg", alt: "", width: "52", height: "52" }),
      h("h1", { text: title }), sub ? h("p", { class: "muted", text: sub }) : null]);
  }

  function screenLogin(s) {
    var m = /(?:^|&)e=([a-z_]+)/.exec(location.hash.slice(1));
    if (m) history.replaceState(null, "", "/admin");
    var box = h("div"), btn = h("button", { class: "btn gold wide", type: "button", text: "Log in with Telegram" });
    if (m) setMsg(box, "err", ERRORS[m[1]] || ERRORS.failed);
    if (!s.telegram) { btn.disabled = true; setMsg(box, "warn", "Telegram login isn't set up on the server yet."); }
    btn.addEventListener("click", async function () {
      busy(btn, true);
      var r = await api("POST", "login/start");
      if (r.ok && r.url) { location.href = r.url; return; }
      busy(btn, false); setMsg(box, "err", r.error || ERRORS.failed);
    });
    show(h("div", { class: "card narrow stack" }, [hero("Owner sign-in", "Medic Accounts admin panel"), box, btn,
      h("p", { class: "muted small center", text: "Then your passkey or authenticator app confirms it's you." })]));
  }

  function screenVerify(s) {
    var box = h("div"), parts = [hero("Confirm it's you", "Telegram said hello. One more step."), box];
    var any = s.passkey || s.totp;
    if (s.passkey) {
      var pb = h("button", { class: "btn gold wide", type: "button", text: "🔑 Use my passkey" });
      if (!passkeysSupported()) { pb.disabled = true; }
      pb.addEventListener("click", async function () { var r = await usePasskey(box, pb); if (r) start(); });
      parts.push(pb);
    }
    if (s.totp) {
      var ti = codeInput("123456", 6), tb = h("button", { class: "btn em", type: "button", text: "Verify" });
      tb.addEventListener("click", async function () { var r = await useTotp(box, tb, ti); if (r) start(); });
      enter(ti, tb);
      if (s.passkey) parts.push(h("div", { class: "or", text: "or the authenticator app" }));
      else parts.push(h("p", { class: "muted small", text: "Type the 6-digit code from your authenticator app." }));
      parts.push(h("div", { class: "row" }, [ti, tb]));
    }
    if (s.recovery) {
      var ri = codeInput("XXXX-XXXX-XXXX", 16), rb = h("button", { class: "btn line", type: "button", text: "Use code" });
      enter(ri, rb);
      rb.addEventListener("click", async function () {
        busy(rb, true);
        var r = await api("POST", "2fa/recovery", { code: ri.value });
        busy(rb, false);
        if (!r.ok) { setMsg(box, "err", r.error); return; }
        start();
      });
      parts.push(h("details", null, [h("summary", { text: "Lost your phone or computer? Use a recovery code" }),
        h("p", { class: "muted small", text: "Each code works once. After it, you add a new passkey or authenticator." }),
        h("div", { class: "row" }, [ri, rb])]));
    }
    if (s.bootstrap) parts.push(bootstrapBlock(s, box, any));
    if (!any && !s.bootstrap) parts.push(msg("warn", "No sign-in method is set up and set-up is closed. Ask Claude about ADMIN_PANEL_RESET."));
    show(h("div", { class: "card narrow stack" }, parts));
  }

  function bootstrapBlock(s, box, others) {
    var sent = h("div", { hidden: true }), sb = h("button", { class: "btn " + (others ? "line" : "gold") + " wide", type: "button",
      text: "Send a set-up code to my Telegram" });
    var ci = codeInput("XXXX-XXXX", 9), cb = h("button", { class: "btn em", type: "button", text: "Continue" });
    enter(ci, cb);
    sb.addEventListener("click", async function () {
      busy(sb, true); setMsg(box, "", "");
      var r = await api("POST", "bootstrap/send");
      busy(sb, false);
      if (!r.ok) { setMsg(box, "err", r.error); return; }
      sent.hidden = false; sb.textContent = "Send a new code"; setMsg(box, "ok", "Sent. Check @MedicAccounts_bot in Telegram."); ci.focus();
    });
    cb.addEventListener("click", async function () {
      busy(cb, true);
      var r = await api("POST", "bootstrap/verify", { code: ci.value });
      busy(cb, false);
      if (!r.ok) { setMsg(box, "err", r.error); return; }
      start();
    });
    sent.appendChild(h("div", { class: "row" }, [ci, cb]));
    return h("div", { class: "stack" }, [
      h("h2", { text: s.reset ? "Reset sign-in (ADMIN_PANEL_RESET is set)" : "First-time set-up" }),
      h("p", { class: "muted small", text: s.reset
        ? "This removes every old passkey, authenticator and recovery code. The shop bot sends a one-time code to your Telegram."
        : "Nothing is set up yet. The shop bot sends a one-time code to your Telegram (valid 10 minutes, this browser only). " +
          "Then you add a passkey and/or the authenticator app; after that this code is never offered again." }),
      sb, sent]);
  }

  function screenEnroll(s) {
    var box = h("div"), list = h("ul", { class: "list" }), totpBox = h("div", { class: "stack" });
    var recovery = s.mode === "recovery";
    var finish = h("button", { class: "btn gold wide", type: "button", text: "Finish set-up", disabled: !s.added });
    function draw(f) {
      list.textContent = "";
      (f.passkeys || []).forEach(function (p) {
        var rm = h("button", { class: "btn red small", type: "button", text: "Remove" });
        rm.addEventListener("click", async function () {
          if (!confirm("Remove the passkey “" + p.label + "”?")) return;
          var r = await api("POST", "enroll/passkey/remove", { id: p.id });
          if (!r.ok) { setMsg(box, "err", r.error); return; }
          draw(r);
        });
        list.appendChild(h("li", null, [h("div", { class: "t" }, [h("b", { text: "🔑 " + p.label }),
          h("span", { text: "Added " + when(p.created_at) + (p.last_used_at ? " · last used " + when(p.last_used_at) : "") })]),
          recovery ? rm : null]));
      });
      if (f.totp) list.appendChild(h("li", null, [h("div", { class: "t" }, [h("b", { text: "📱 Authenticator app" }),
        h("span", { text: "Set up " + when(f.totp_since) })])]));
      if (!list.children.length) list.appendChild(h("li", null, [h("span", { class: "muted small", text: "Nothing added yet." })]));
    }
    draw(s.factors || {});
    var label = h("input", { type: "text", maxlength: "40", value: guessDevice(), "aria-label": "Passkey name" });
    var add = h("button", { class: "btn em", type: "button", text: "🔑 Add a passkey" });
    add.addEventListener("click", async function () {
      var r = await addPasskey(box, add, label.value);
      if (r) { draw(r); finish.disabled = false; setMsg(box, "ok", "Passkey added."); }
    });
    if (!passkeysSupported()) { add.disabled = true; }
    var tstart = h("button", { class: "btn line", type: "button", text: "📱 Set up the authenticator app" });
    tstart.addEventListener("click", function () {
      totpSetup(totpBox, box, function (r) { draw(r); finish.disabled = false; setMsg(box, "ok", "Authenticator app added."); });
    });
    finish.addEventListener("click", async function () {
      busy(finish, true);
      var r = await api("POST", "enroll/finish");
      busy(finish, false);
      if (!r.ok) { setMsg(box, "err", r.error); return; }
      screenCodes(r.recovery_codes, function () { start(); });
    });
    show(h("div", { class: "card narrow stack" }, [
      hero(recovery ? "Add a new way to sign in" : "Set up sign-in",
        recovery ? "You used a recovery code. Add a passkey or the authenticator app on the device you have now, and remove any you lost."
          : "Add a passkey (Face ID, fingerprint or device PIN; recommended) and, as a backup, the authenticator app."),
      box, h("h2", { text: "Your sign-in methods" }), list,
      h("h3", { text: "Passkey (recommended)" }), h("div", { class: "row" }, [label, add]),
      h("p", { class: "muted small", text: "Add one on your phone and one on your computer (or let iCloud / Google sync it)." }),
      h("h3", { text: "Authenticator app (backup)" }), tstart, totpBox, finish]));
  }

  function guessDevice() {
    var ua = navigator.userAgent;
    if (/iPhone/.test(ua)) return "iPhone"; if (/iPad/.test(ua)) return "iPad"; if (/Android/.test(ua)) return "Android";
    if (/Mac/.test(ua)) return "Mac"; if (/Windows/.test(ua)) return "Windows PC"; return "This device";
  }

  async function addPasskey(box, btn, label) {
    busy(btn, true); setMsg(box, "", "");
    try {
      var o = await api("POST", "enroll/passkey/options");
      if (!o.ok) { if (o.code === "stepup") return "stepup"; setMsg(box, "err", o.error); return null; }
      var cred;
      try { cred = await passkeyCreate(o.options); } catch (e) { setMsg(box, "err", passkeyError(e)); return null; }
      var r = await api("POST", "enroll/passkey/verify", { credential: cred, label: label });
      if (!r.ok) { setMsg(box, "err", r.error); return null; }
      return r;
    } finally { busy(btn, false); }
  }

  async function totpSetup(container, box, done) {
    var r = await api("POST", "enroll/totp/start");
    if (!r.ok) { if (r.code === "stepup" && await stepUp()) return totpSetup(container, box, done); setMsg(box, "err", r.error); return; }
    var ci = codeInput("123456", 6), cb = h("button", { class: "btn em", type: "button", text: "Confirm" });
    enter(ci, cb);
    cb.addEventListener("click", async function () {
      busy(cb, true);
      var c = await api("POST", "enroll/totp/confirm", { code: ci.value });
      busy(cb, false);
      if (!c.ok) { setMsg(box, "err", c.error); return; }
      container.textContent = ""; done(c);
    });
    var link = h("a", { href: r.uri, text: "Open in the authenticator app on this phone" });
    container.textContent = "";
    [h("p", { class: "muted small", text: "Scan with Google Authenticator, 1Password, Microsoft Authenticator or similar:" }),
      h("div", { class: "qr" }, [h("img", { src: "/admin/api/enroll/totp/qr?t=" + Date.now(), alt: "QR code for the authenticator app" })]),
      h("p", { class: "center small" }, [link]),
      h("p", { class: "muted small center", text: "Or type this key:" }), h("div", { class: "secret", text: r.secret }),
      h("p", { class: "muted small", text: "Then type the 6-digit code the app shows:" }), h("div", { class: "row" }, [ci, cb])
    ].forEach(function (n) { container.appendChild(n); });
  }

  function screenCodes(codes, next) {
    var ok = h("input", { type: "checkbox" }), go = h("button", { class: "btn gold wide", type: "button", text: "Open the panel", disabled: true });
    ok.addEventListener("change", function () { go.disabled = !ok.checked; });
    go.addEventListener("click", next);
    var copy = h("button", { class: "btn line small", type: "button", text: "Copy all" });
    copy.addEventListener("click", function () {
      if (navigator.clipboard) navigator.clipboard.writeText(codes.join("\n")).then(function () { copy.textContent = "Copied"; });
    });
    show(h("div", { class: "card narrow stack" }, [hero("Your recovery codes", "Shown only now. Each works once, instead of your passkey or authenticator."),
      msg("warn", "Keep them somewhere safe that is NOT your Telegram (a password manager, or printed). Anyone with your Telegram and one of these codes can sign in."),
      h("ul", { class: "codes" }, codes.map(function (c) { return h("li", { text: c }); })), copy,
      h("label", { class: "check" }, [ok, h("span", { text: "I've saved these codes." })]), go]));
  }

  // --- step-up dialog (lock switch, sign-in method changes) -------------------------------------------------------
  async function stepUp() {
    var f = await api("GET", "factors");
    return new Promise(function (resolve) {
      var box = h("div"), parts = [h("h2", { text: "Confirm it's you" }),
        h("p", { class: "muted small", text: "This change needs a fresh check." }), box];
      var ov;
      function close(v) { if (ov && ov.parentNode) ov.parentNode.removeChild(ov); resolve(v); }
      if (f.passkeys && f.passkeys.length) {
        var pb = h("button", { class: "btn gold wide", type: "button", text: "🔑 Use my passkey" });
        pb.addEventListener("click", async function () { if (await usePasskey(box, pb)) close(true); });
        parts.push(pb);
      }
      if (f.totp) {
        var ti = codeInput("123456", 6), tb = h("button", { class: "btn em", type: "button", text: "Verify" });
        enter(ti, tb);
        tb.addEventListener("click", async function () { if (await useTotp(box, tb, ti)) close(true); });
        parts.push(h("div", { class: "or", text: "or the authenticator app" }), h("div", { class: "row" }, [ti, tb]));
      }
      var cancel = h("button", { class: "btn line wide", type: "button", text: "Cancel" });
      cancel.addEventListener("click", function () { close(false); });
      parts.push(cancel);
      ov = h("div", { class: "overlay", role: "dialog", "aria-modal": "true" }, [h("div", { class: "card stack" }, parts)]);
      document.body.appendChild(ov);
    });
  }
  async function withStepUp(fn) {
    var r = await fn();
    if (r && r.code === "stepup" && await stepUp()) r = await fn();
    return r;
  }

  // --- the panel ---------------------------------------------------------------------------------------------------
  function screenReady() {
    document.querySelectorAll("#tabs button").forEach(function (b) { b.classList.toggle("on", b.getAttribute("data-tab") === st.tab); });
    if (st.tab === "inbox") return screenInbox();
    if (st.tab === "security") return screenSecurity();
    if (st.tab === "activity") return screenActivity();
    return screenDash();
  }

  var CARDS = [["shop", "🛒", "Shop sales"], ["web", "🌐", "Website"], ["utdreg", "🤖", "@Utdreg_bot"],
    ["chatbot", "💬", "Support chatbot"], ["toolkit", "🧰", "Medical Toolkit"]];

  function screenDash() {
    var seg = h("div", { class: "seg", role: "tablist" });
    [["today", "Today"], ["7", "7 days"], ["30", "30 days"], ["all", "Overall"]].forEach(function (p) {
      var b = h("button", { type: "button", class: st.period === p[0] ? "on" : "", text: p[1] });
      b.addEventListener("click", function () { st.period = p[0]; screenDash(); });
      seg.appendChild(b);
    });
    var grid = h("div", { class: "grid" });
    show([h("div", { class: "bar" }, [h("h1", { text: "Dashboard" }), seg]), grid]);
    CARDS.forEach(function (c) {
      var body = h("div", null, [h("div", { class: "skel" })]), basis = h("span", { class: "basis" });
      grid.appendChild(h("section", { class: "card dcard", id: "card-" + c[0] }, [
        h("header", null, [h("span", { class: "ic", text: c[1] }), h("h2", { text: c[2] }), basis]), body]));
      var period = st.period;
      api("GET", "dash/" + c[0] + "?period=" + period).then(function (d) {
        if (period !== st.period || st.tab !== "dash") return;
        body.textContent = "";
        if (d.basis) basis.textContent = d.basis;
        if (!d.ok) { body.appendChild(unavailable(d.why || d.error)); if (c[0] === "toolkit" && d.sales) body.appendChild(toolkitSales(d.sales)); return; }
        try { RENDER[c[0]](body, d); } catch (e) { body.textContent = ""; body.appendChild(unavailable("couldn't show these numbers")); }
      });
    });
  }
  function unavailable(why) { return h("div", { class: "unavail" }, [h("span", { text: "⚪" }), h("span", { text: "Unavailable" + (why ? " · " + why : "") })]); }
  function kpis(items) {
    return h("div", { class: "kpis" }, items.map(function (k) {
      return h("div", { class: "kpi" + (k[2] ? " gold" : "") }, [h("b", { text: k[0] }), h("span", { text: k[1] })]);
    }));
  }
  function mini(title, rows) {
    if (!rows || !rows.length) return null;
    return h("div", null, [h("h3", { text: title }), h("ul", { class: "mini" }, rows.map(function (r) {
      return h("li", null, [h("span", { text: r[0] }), h("span", { text: r[1] })]);
    }))]);
  }
  function waiting(items) {
    return h("div", { class: "waiting" }, items.map(function (w) { return h("span", { class: w[1] > 0 || w[2] ? "hot" : "", text: w[1] === null ? w[0] : w[0] + ": " + num(w[1]) }); }));
  }
  function toolkitSales(s) { return mini("Plans sold in the shop", [["Plans", num(s.units)], ["Revenue (Toolkit-only orders)", money(s.revenue)]]); }
  var RENDER = {
    shop: function (b, d) {
      b.appendChild(kpis([[money(d.revenue), "Revenue", true], [num(d.orders), "Paid orders"], [num(d.units), "Accounts sold"]]));
      b.appendChild(h("h3", { text: "Waiting now" }));
      b.appendChild(waiting([["To deliver", d.queue.pending_units], ["Receipts to check", d.queue.awaiting_check],
        ["Unread messages", d.queue.unread_inbox], ["Open tickets", d.queue.open_tickets]]));
      var top = mini("Top products", (d.top || []).map(function (t) { return [t[0], num(t[1])]; }));
      if (top) b.appendChild(top);
      var m = mini("By payment method", (d.methods || []).map(function (t) { return [t[0] + " (" + t[2] + ")", money(t[1])]; }));
      if (m) b.appendChild(m);
    },
    web: function (b, d) {
      b.appendChild(kpis([[num(d.visitors), "Visitors"], [num(d.pageviews), "Page views"], [money(d.revenue), "Paid revenue", true]]));
      var f = h("div", { class: "funnel" }), base = Math.max(d.visitors, 1);
      [["Viewed a product", d.steps.view], ["Added to cart", d.steps.cart], ["Checkout", d.steps.checkout], ["Payment", d.steps.pay]].forEach(function (s) {
        var fill = h("div", { class: "fill" }); fill.style.width = Math.min(100, Math.round(100 * s[1] / base)) + "%";
        f.appendChild(h("div", { class: "f" }, [h("span", { text: s[0] }), h("div", { class: "track" }, [fill]), h("span", { text: num(s[1]) })]));
      });
      b.appendChild(h("h3", { text: "Visitors who…" })); b.appendChild(f);
      b.appendChild(mini("Orders", [["Placed", num(d.orders)], ["Paid", num(d.paid)], ["Sign-ups · logins", num(d.signups) + " · " + num(d.logins)],
        ["Phone · computer", num(d.phone) + " · " + num(d.computer)]]));
      var src = mini("Came from", (d.sources || []).map(function (s) { return [s[0], num(s[1])]; }));
      if (src) b.appendChild(src);
      if (!d.enabled) b.appendChild(msg("warn", "The website is switched off (WEB_SHOP_ENABLED)."));
    },
    utdreg: function (b, d) {
      b.appendChild(kpis([[num(d.renewals_done), "Renewals done", true], [num(d.registrations_done), "Registrations"],
        [num((d.renewals_failed || 0) + (d.registrations_failed || 0)), "Failed runs"]]));
      var n = d.now || {};
      b.appendChild(h("h3", { text: "Waiting now" }));
      b.appendChild(waiting([["Renewal requests", n.renewal_requests], ["Awaiting approval", n.awaiting_approval],
        ["Pending orders", n.pending_orders], ["Problem reports", n.open_problems]]));
      b.appendChild(mini("In this period", [["New renewal requests", num(d.renewal_requests_new)], ["New problem reports", num(d.problems_new)]]));
      var s = mini("Done per site (🔄 · 🆕)", (d.per_site || []).map(function (r) { return [r[0], num(r[1]) + " · " + num(r[2])]; }));
      if (s) b.appendChild(s);
    },
    chatbot: function (b, d) {
      b.appendChild(kpis([[num(d.customers), "Customers talked to", true], [num(d.bot_replies), "Bot replies"], [num(d.handovers), "Hand-overs"]]));
      var n = d.now || {};
      b.appendChild(h("h3", { text: "Now" }));
      b.appendChild(waiting([["Waiting for you", n.waiting], ["Auto-replies " + (n.paused ? "PAUSED" : "on"), null, n.paused]]));
      b.appendChild(mini("In this period", [["Customer messages", num(d.customer_messages)], ["Your replies", num(d.owner_replies)],
        ["New chats", num(d.new_chats)]]));
      b.appendChild(h("p", { class: "muted small", text: "Last report " + when(d.at) }));
    },
    toolkit: function (b, d) {
      b.appendChild(kpis([[num(d.users_total), d.stats_since ? "Users since start" : "Users", false], [num(d.premium_users), "Premium now"],
        [money(d.ai_cost_usd), "AI cost", true]]));
      b.appendChild(mini("Users", [["New in this period", num(d.new_users)], ["Active 7 days · 30 days", num(d.active_7d) + " · " + num(d.active_30d)],
        ["AI calls in this period", num(d.ai_calls)]]));
      var c = mini("AI cost by feature", (d.cost_by_feature || []).map(function (r) { return [r[0], money(r[1])]; }));
      if (c) b.appendChild(c);
      if (d.visits) {   // 📊 visits (owner, 8 Dec 2026): the bot, the Mini App and the website
        var V = d.visits, ch = [["bot", "🤖 Telegram bot", "Actions"], ["miniapp", "📱 Mini App", "Opens"], ["website", "🌐 Website", "Visits"]];
        b.appendChild(mini("Visits in this period", ch.map(function (c) {
          var x = V[c[0]] || {}; return [c[1], num(x.visits) + " " + c[2].toLowerCase() + " · " + num(x.people) + " people"]; })));
        ch.forEach(function (c) {
          var x = V[c[0]] || {};
          var m = mini(c[0] === "bot" ? "Bot: features used" : c[1] + ": screens viewed", (x.top || []).map(function (r) { return [r[0], num(r[1])]; }));
          if (m) b.appendChild(m);
        });
        b.appendChild(h("p", { class: "muted small", text: "People are counted once a day per place, without keeping who they are; admins aren't counted." }));
      }
      if (d.sales) b.appendChild(toolkitSales(d.sales));
      if (d.stats_since) b.appendChild(h("p", { class: "muted small",   // the Toolkit's statistics start (8 Dec 2026)
        text: "Toolkit figures counted from " + new Date(d.stats_since * 1000).toISOString().slice(0, 16).replace("T", " ") + " UTC" }));
    }
  };

  async function screenSecurity() {
    var box = h("div");
    show([h("div", { class: "bar" }, [h("h1", { text: "Security" })]), box, h("p", { class: "muted", text: "Loading…" })]);
    var res = await Promise.all([api("GET", "settings"), api("GET", "sessions"), api("GET", "factors")]);
    if (st.tab !== "security") return;
    var set = res[0], ses = res[1], f = res[2];
    if (!set.ok) return;
    // 🔒 Lock Telegram admin
    var locked = !!set.tg_lock;
    var lockBtn = h("button", { class: "btn " + (locked ? "em" : "gold"), type: "button", text: locked ? "🔓 Unlock Telegram admin" : "🔒 Lock Telegram admin" });
    lockBtn.addEventListener("click", async function () {
      busy(lockBtn, true);
      var r = await withStepUp(function () { return api("POST", "settings/lock", { locked: !locked }); });
      busy(lockBtn, false);
      if (!r || !r.ok) { if (r && r.code !== "stepup") setMsg(box, "err", r.error); return; }
      st.state.locked = r.tg_lock; chrome(true); screenSecurity();
    });
    var lockCard = h("section", { class: "card stack" }, [h("h2", { text: "Telegram admin" }),
      h("div", { class: "switch" }, [h("span", { class: "state " + (locked ? "on" : "off"), text: locked ? "🔒 Locked" : "Unlocked" }), lockBtn]),
      h("p", { class: "muted small", text: "While locked, @MedicAccounts_bot, @Utdreg_bot, the support chatbot and the Medical Toolkit refuse admin " +
        "commands and buttons from Telegram (“Admin actions from Telegram are locked”), until you unlock it here. Customers are not affected. " +
        "If a bot can't reach the shop it does NOT lock, so an outage never locks you out." })]);
    // devices
    var dl = h("ul", { class: "list" });
    (ses.sessions || []).forEach(function (s) {
      var out = h("button", { class: "btn red small", type: "button", text: s.current ? "Sign out" : "Sign out" });
      out.addEventListener("click", async function () {
        var r = await api("POST", "sessions/revoke", { id: s.id });
        if (r.signed_out) return start();
        screenSecurity();
      });
      dl.appendChild(h("li", null, [h("div", { class: "t" }, [h("b", null, [s.device || "Unknown device", s.current ? " " : "", s.current ? h("span", { class: "pill", text: "this device" }) : null]),
        h("span", { text: "Signed in " + when(s.created_at) + " with " + (s.factor || "–") + " · last active " + when(s.last_seen) + " · network " + (s.ip || "?") })]), out]));
    });
    var all = h("button", { class: "btn red", type: "button", text: "Sign out everywhere" });
    all.addEventListener("click", async function () {
      if (!confirm("Sign out every panel session, this one included?")) return;
      await api("POST", "sessions/revoke", { all: true }); start();
    });
    var devCard = h("section", { class: "card stack" }, [h("h2", { text: "Signed-in devices" }), dl, all]);
    // sign-in methods
    var ml = h("ul", { class: "list" });
    (f.passkeys || []).forEach(function (p) {
      var rm = h("button", { class: "btn red small", type: "button", text: "Remove" });
      rm.addEventListener("click", async function () {
        if (!confirm("Remove the passkey “" + p.label + "”?")) return;
        var r = await withStepUp(function () { return api("POST", "enroll/passkey/remove", { id: p.id }); });
        if (r && !r.ok && r.code !== "stepup") setMsg(box, "err", r.error);
        screenSecurity();
      });
      ml.appendChild(h("li", null, [h("div", { class: "t" }, [h("b", { text: "🔑 " + p.label }),
        h("span", { text: "Added " + when(p.created_at) + (p.last_used_at ? " · last used " + when(p.last_used_at) : "") })]), rm]));
    });
    if (f.totp) {
      var trm = h("button", { class: "btn red small", type: "button", text: "Remove" });
      trm.addEventListener("click", async function () {
        if (!confirm("Remove the authenticator app?")) return;
        var r = await withStepUp(function () { return api("POST", "enroll/totp/remove"); });
        if (r && !r.ok && r.code !== "stepup") setMsg(box, "err", r.error);
        screenSecurity();
      });
      ml.appendChild(h("li", null, [h("div", { class: "t" }, [h("b", { text: "📱 Authenticator app" }), h("span", { text: "Set up " + when(f.totp_since) })]), trm]));
    }
    var label = h("input", { type: "text", maxlength: "40", value: guessDevice(), "aria-label": "Passkey name" });
    var add = h("button", { class: "btn em", type: "button", text: "Add a passkey" });
    add.addEventListener("click", async function () {
      var r = await addPasskey(box, add, label.value);
      if (r === "stepup") { if (await stepUp()) r = await addPasskey(box, add, label.value); else return; }
      if (r && r.ok) screenSecurity();
    });
    var totpBox = h("div", { class: "stack" });
    var tset = h("button", { class: "btn line", type: "button", text: f.totp ? "Replace the authenticator app" : "Set up the authenticator app" });
    tset.addEventListener("click", function () { totpSetup(totpBox, box, function () { screenSecurity(); }); });
    var regen = h("button", { class: "btn line", type: "button", text: "Make new recovery codes" });
    regen.addEventListener("click", async function () {
      if (!confirm("Make 10 new recovery codes? The old ones stop working.")) return;
      var r = await withStepUp(function () { return api("POST", "recovery/regenerate"); });
      if (r && r.ok) screenCodes(r.recovery_codes, function () { screenSecurity(); });
    });
    var methCard = h("section", { class: "card stack" }, [h("h2", { text: "Sign-in methods" }), ml,
      h("div", { class: "row" }, [label, add]), tset, totpBox,
      h("div", { class: "row" }, [h("span", { class: "muted small", text: "Recovery codes left: " + num(f.recovery_left) }), regen])]);
    show([h("div", { class: "bar" }, [h("h1", { text: "Security" })]), box, h("div", { class: "cols" }, [lockCard, devCard, methCard])]);
  }

  async function screenActivity() {
    show([h("div", { class: "bar" }, [h("h1", { text: "Activity" })]), h("p", { class: "muted", text: "Loading…" })]);
    var r = await api("GET", "audit");
    if (st.tab !== "activity" || !r.ok) return;
    var tb = h("tbody");
    r.rows.forEach(function (a) {
      var detail = "";
      try { var o = a.detail ? JSON.parse(a.detail) : null; if (o) detail = Object.keys(o).map(function (k) { return k + ": " + o[k]; }).join(", "); } catch (e) { detail = a.detail || ""; }
      tb.appendChild(h("tr", null, [h("td", { text: when(a.at) }), h("td", null, [h("b", { text: a.event.replace(/_/g, " ") }), detail ? h("div", { class: "muted small", text: detail }) : null]),
        h("td", { class: a.result === "refused" ? "res-refused" : "", text: a.result }), h("td", { class: "hide-m", text: (a.device || "") + (a.ip ? " · " + a.ip : "") })]));
    });
    show([h("div", { class: "bar" }, [h("h1", { text: "Activity" })]), h("section", { class: "card" }, [h("table", { class: "audit" }, [
      h("thead", null, [h("tr", null, [h("th", { text: "When" }), h("th", { text: "What" }), h("th", { text: "Result" }), h("th", { class: "hide-m", text: "Device" })])]), tb])])]);
  }

  // --- inbox: every bot's messages to the owner (G6) -----------------------------------------------------------------
  var BOTS = { shop: ["🛒", "Shop"], utdreg: ["🤖", "Utdreg"], chatbot: ["💬", "Chatbot"], toolkit: ["🧰", "Toolkit"] };
  var KIND_IC = { receipt: "🧾", ticket: "🎫", handover: "🙋", problem: "🆘", renewal: "🔄", book: "📚", order: "📦",
    message: "✉️", security: "🔐", backup: "🗄", stock: "📉", other: "🔔" };
  st.inbox = { bot: "", unread: false, q: "" };
  function setBadge(n) {
    var b = document.getElementById("inboxBadge");
    if (!b) return;
    b.hidden = !n; b.textContent = n > 99 ? "99+" : String(n || "");
  }
  async function refreshBadge() { var r = await api("GET", "inbox?unread=1"); if (r && r.ok) setBadge(r.unread_total); }
  async function screenInbox(append) {
    var f = st.inbox;
    var typed = document.querySelector(".ifilters input[type=text]");   // a search typed just before a filter tap
    if (typed && st.tab === "inbox") f.q = typed.value.trim();
    var seg = h("div", { class: "seg", role: "tablist" });
    [["", "All"]].concat(Object.keys(BOTS).map(function (k) { return [k, BOTS[k][0] + " " + BOTS[k][1]]; })).forEach(function (p) {
      var b = h("button", { type: "button", class: f.bot === p[0] ? "on" : "", text: p[1], "data-bot": p[0] });
      b.addEventListener("click", function () { f.bot = p[0]; screenInbox(); });
      seg.appendChild(b);
    });
    var only = h("label", { class: "chk" }, [h("input", { type: "checkbox", checked: f.unread ? true : null }), " Unread only"]);
    only.querySelector("input").addEventListener("change", function (e) { f.unread = e.target.checked; screenInbox(); });
    var search = h("input", { type: "text", placeholder: "Search", value: f.q, "aria-label": "Search the inbox" });
    var timer;
    search.addEventListener("input", function () { clearTimeout(timer); timer = setTimeout(function () { f.q = search.value.trim(); shown = []; load(0); }, 350); });
    var allBtn = h("button", { class: "btn line small", type: "button", text: "Mark all read" });
    var list = h("div", { class: "inbox", id: "inboxList" }, [h("p", { class: "muted", text: "Loading…" })]);
    show([h("div", { class: "bar" }, [h("h1", { text: "Inbox" }), allBtn]), h("div", { class: "ifilters" }, [seg, h("div", { class: "row" }, [search, only])]), list]);
    allBtn.addEventListener("click", async function () {
      busy(allBtn, true); await api("POST", "inbox/read", { all: true, bot: f.bot || undefined }); busy(allBtn, false); screenInbox();
    });
    var shown = [];
    async function load(before) {
      var qs = "inbox?" + [f.bot ? "bot=" + f.bot : "", f.unread ? "unread=1" : "", f.q ? "q=" + encodeURIComponent(f.q) : "",
        before ? "before=" + before : ""].filter(Boolean).join("&");
      var r = await api("GET", qs);
      if (st.tab !== "inbox") return;
      if (!before) list.textContent = "";
      var oldMore = list.querySelector(".more"); if (oldMore) oldMore.remove();
      if (!r.ok) { list.appendChild(msg("err", r.error || "The inbox couldn't be loaded.")); return; }
      setBadge(r.unread_total);
      Object.keys(BOTS).forEach(function (k) {
        var b = seg.querySelector('[data-bot="' + k + '"]');
        if (b) b.textContent = BOTS[k][0] + " " + BOTS[k][1] + (r.unread[k] ? " · " + r.unread[k] : "");
      });
      if (!r.items.length && !before) { list.appendChild(h("div", { class: "card empty" }, [h("p", { class: "muted", text: f.q || f.unread || f.bot ? "Nothing matches." : "No messages yet. Everything the bots send you from now on shows up here." })])); return; }
      r.items.forEach(function (it) { shown.push(it.id); list.appendChild(item(it)); });
      if (r.more) {
        var more = h("button", { class: "btn line small more", type: "button", text: "Older messages" });
        more.addEventListener("click", function () { load(r.items[r.items.length - 1].id); });
        list.appendChild(more);
      }
    }
    function item(it) {
      var body = h("div", { class: "ibody", hidden: true });
      body.appendChild(h("pre", { class: "itext", text: it.body }));
      if (it.buttons && it.buttons.length) body.appendChild(h("div", { class: "ibtns" }, it.buttons.map(function (b) { return h("span", { class: "chip", text: b }); })));
      if (it.media && !it.has_image) body.appendChild(h("p", { class: "muted small", text: "📎 " + it.media + " (open it in Telegram)" }));
      body.appendChild(h("p", { class: "muted small", text: "Answer it in Telegram for now; actions from here come next." }));
      var dot = h("span", { class: "dot", "aria-label": it.read ? "read" : "unread" });
      var head = h("button", { type: "button", class: "ihead", "aria-expanded": "false" }, [dot,
        h("span", { class: "iic", "aria-hidden": "true", text: (it.title || "").indexOf(KIND_IC[it.kind] || "🔔") === 0 ? "" : (KIND_IC[it.kind] || "🔔") }),
        h("span", { class: "imain" }, [h("b", { text: it.title || "(no text)" }),
          h("span", { class: "muted small", text: BOTS[it.bot][0] + " " + BOTS[it.bot][1] + " · " + when(it.at) + (it.media ? " · 📎 " + it.media : "") })])]);
      var row = h("section", { class: "card irow" + (it.read ? "" : " unread") }, [head, body]);
      var readBtn = h("button", { type: "button", class: "btn line small", text: it.read ? "Mark unread" : "Mark read" });
      body.appendChild(readBtn);
      async function setRead(v) {
        var r = await api("POST", "inbox/read", { ids: [it.id], unread: !v });
        if (r && r.ok) { it.read = v; row.classList.toggle("unread", !v); readBtn.textContent = v ? "Mark unread" : "Mark read"; refreshBadge(); }
      }
      readBtn.addEventListener("click", function () { setRead(!it.read); });
      head.addEventListener("click", function () {
        var open = body.hidden;
        body.hidden = !open; head.setAttribute("aria-expanded", open ? "true" : "false");
        if (open && it.has_image && !body.querySelector("img")) {
          fetch("/admin/api/inbox/image?id=" + it.id, { credentials: "same-origin", cache: "no-store" }).then(function (r) {
            return r.ok ? r.blob() : null; }).then(function (b) {
            if (b) body.insertBefore(h("img", { class: "iimg", alt: "Picture sent with this message", src: URL.createObjectURL(b) }), body.children[1] || null); });
        }
        if (open && !it.read) setRead(true);
      });
      return row;
    }
    await load(0);
  }

  // a sign-in ended by "🚫 Not me" in Telegram: for 2 minutes it can only lock Telegram admin (re-review R2)
  function screenGrace(s) {
    var box = h("div"), btn = h("button", { class: "btn gold wide", type: "button", text: "🔒 Lock Telegram admin now" });
    if (s.locked) { btn.disabled = true; setMsg(box, "ok", "Telegram admin is already locked."); }
    btn.addEventListener("click", async function () {
      busy(btn, true);
      var r = await withStepUp(function () { return api("POST", "settings/lock", { locked: true }); });
      busy(btn, false);
      if (r && r.ok) { setMsg(box, "ok", "🔒 Locked. This sign-in is now closed: sign in again with your passkey."); btn.disabled = true;
        setTimeout(start, 4000); return; }
      if (r && r.code !== "stepup") setMsg(box, "err", r.error || "That didn't work.");
    });
    show(h("div", { class: "card narrow stack" }, [hero("This sign-in was ended from Telegram",
      "Someone pressed “🚫 Not me” under its sign-in alert. If that wasn't you, someone has your Telegram: lock it now. " +
      "For " + Math.max(0, s.grace_left || 0) + " more seconds this page can do only that."), box, btn]));
  }

  // --- start ---------------------------------------------------------------------------------------------------------
  async function start() {
    var s = await api("GET", "state");
    st.state = s; st.stage = s.stage || "login";
    chrome(st.stage !== "login");
    if (st.stage === "verify") return screenVerify(s);
    if (st.stage === "enroll") return screenEnroll(s);
    if (st.stage === "grace") return screenGrace(s);
    if (st.stage === "ready") { refreshBadge(); return screenReady(); }
    if (!s.ok && s.status !== 200) { show(h("div", { class: "card narrow" }, [msg("err", s.error || "The panel isn't available.")])); return; }
    return screenLogin(s);
  }
  document.getElementById("logout").addEventListener("click", async function () { await api("POST", "logout"); start(); });
  document.querySelectorAll("#tabs button").forEach(function (b) {
    b.addEventListener("click", function () { st.tab = b.getAttribute("data-tab"); screenReady(); });
  });
  start();
})();
