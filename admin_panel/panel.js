/* 🔐 Admin panel (G, phase 1a): sign-in (Telegram, then passkey / authenticator / recovery code), first set-up,
   dashboard, statistics (G10), security (lock switch, devices, sign-in methods) and activity. Served as a file: the page's CSP has no
   'unsafe-inline'. Everything from the server is put in with textContent, never as HTML. */
(function () {
  "use strict";
  var st = { csrf: "", stage: "", period: "today", tab: "dash", state: null,
    stats: { card: "shop", mode: "period", period: "30", day: "", from: "", to: "", metric: {}, seq: 0, max: "" } };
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
    document.getElementById("tkTop").hidden = st.stage !== "ready";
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
    var tgNote = h("p", { class: "muted small center", text: "Then your passkey or authenticator app confirms it's you." });
    if (s.auto_login) {   // owner, 10 Dec 2026: a trusted device signs straight in (not right after "Sign out")
      var go = h("button", { class: "btn gold wide", type: "button", text: "Open the panel" });
      go.addEventListener("click", function () { autoSignIn(box, go); });
      btn.className = "btn line wide";
      var more = [btn, tgNote];
      if (s.trusted_device && passkeysSupported()) {
        var pk2 = h("button", { class: "btn line wide", type: "button", text: "🔑 Sign in with passkey" });
        pk2.addEventListener("click", async function () { if (await trustedSignIn(box, pk2)) start(); });
        more.unshift(pk2);
      }
      show(h("div", { class: "card narrow stack" }, [hero("Owner sign-in", "This is a trusted device."), box, go,
        h("p", { class: "muted small center", text: "No Telegram step or code needed here." }),
        h("details", null, [h("summary", { text: "Use another way" })].concat(more))]));
      if (!m && !st.noAuto && Date.now() - (st.autoAt || 0) > 10000) autoSignIn(box, go);
      return;
    }
    if (s.trusted_device && passkeysSupported()) {   // a trusted device: the passkey alone (no Telegram, no authenticator)
      var pk = h("button", { class: "btn gold wide", type: "button", text: "🔑 Sign in with passkey" });
      pk.addEventListener("click", async function () { if (await trustedSignIn(box, pk)) start(); });
      btn.className = "btn line wide";
      var other = h("details", null, [h("summary", { text: "Use another way" }), btn, tgNote]);
      show(h("div", { class: "card narrow stack" }, [hero("Owner sign-in", "This is a trusted device."), box, pk,
        h("p", { class: "muted small center", text: "Face ID, fingerprint or your device PIN. No Telegram step needed here." }), other]));
      return;
    }
    show(h("div", { class: "card narrow stack" }, [hero("Owner sign-in", "Medic Accounts admin panel"), box, btn, tgNote]));
  }

  // the automatic sign-in on a trusted device (owner, 10 Dec 2026): the trust cookie alone
  async function autoSignIn(box, btn) {
    st.autoAt = Date.now(); st.noAuto = false;
    busy(btn, true); setMsg(box, "", "");
    var r = await api("POST", "login/trusted");
    busy(btn, false);
    if (r.ok) return start();
    if (r.code === "not_trusted") return start();
    setMsg(box, "err", r.error || "That didn't work.");
  }

  // the passkey-only sign-in on a trusted device
  async function trustedSignIn(box, btn) {
    busy(btn, true); setMsg(box, "", "");
    try {
      var o = await api("POST", "login/passkey/options");
      if (!o.ok) { if (o.code === "not_trusted") return start().then(function () { return null; }); setMsg(box, "err", o.error); return null; }
      var cred;
      try { cred = await passkeyGet(o.options); } catch (e) { setMsg(box, "err", passkeyError(e)); return null; }
      var r = await api("POST", "login/passkey/verify", { credential: cred });
      if (!r.ok) { setMsg(box, "err", r.error); return null; }
      return r;
    } finally { busy(btn, false); }
  }

  // Trust this device: a passkey or authenticator check in the last 5 minutes, else one now (owner, 10 Dec 2026)
  async function trustDevice(box, btn) {
    var body = { label: guessDevice() };
    var r = await api("POST", "trust/add", body);
    if (r && r.code === "stepup") {
      if (!(await stepUp())) return null;
      r = await api("POST", "trust/add", body);
    }
    if (!r || !r.ok) { setMsg(box, "err", (r && r.error) || "That didn't work."); return null; }
    return r;
  }

  function screenOfferTrust() {
    var box = h("div");
    var yes = h("button", { class: "btn gold wide", type: "button", text: "Trust this device" });
    var no = h("button", { class: "btn line wide", type: "button", text: "Not now" });
    yes.addEventListener("click", async function () { busy(yes, true); var r = await trustDevice(box, yes); busy(yes, false); if (r) start(); });
    no.addEventListener("click", function () { start(); });
    show(h("div", { class: "card narrow stack" }, [hero("Trust this device?", "Only on your own phone or computer."), box,
      h("p", { class: "muted small", text: "This phone stays signed in for up to 6 months unless you remove it in Security. " +
        "Anyone who can open this browser can open the panel." }),
      h("p", { class: "muted small", text: "Changes to your sign-in methods, the lock and some shop actions still ask for your passkey or code." }), yes, no]));
  }

  function screenVerify(s) {
    var box = h("div"), parts = [hero("Confirm it's you", "Telegram said hello. One more step."), box];
    var any = s.passkey || s.totp;
    if (s.passkey) {
      var pb = h("button", { class: "btn gold wide", type: "button", text: "🔑 Use my passkey" });
      if (!passkeysSupported()) { pb.disabled = true; }
      pb.addEventListener("click", async function () {
        var r = await usePasskey(box, pb);
        if (r && r.offer_trust) return screenOfferTrust();
        if (r) start();
      });
      parts.push(pb);
    }
    if (s.totp) {
      var ti = codeInput("123456", 6), tb = h("button", { class: "btn em", type: "button", text: "Verify" });
      tb.addEventListener("click", async function () {
        var r = await useTotp(box, tb, ti);
        if (r && r.offer_trust) return screenOfferTrust();
        if (r) start();
      });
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
    document.querySelectorAll("#tabs button, #tkTop").forEach(function (b) { b.classList.toggle("on", b.getAttribute("data-tab") === st.tab); });
    if (MAPanel.tabs[st.tab]) return MAPanel.tabs[st.tab]();   // tabs in their own files (shop.js: the Shop tab, G11)
    if (st.tab === "inbox") return screenInbox();
    if (st.tab === "work") return screenWork();
    if (st.tab === "security") return screenSecurity();
    if (st.tab === "activity") return screenActivity();
    if (st.tab === "stats") return screenStats();
    return screenDash();
  }

  var CARDS = [["shop", "🛒", "Shop sales"], ["web", "🌐", "Website"], ["utdreg", "🤖", "@Utdreg_bot"],
    ["chatbot", "💬", "Support chatbot"]];   // the Medical Toolkit has its own tab (toolkit.js, G17; owner, 23 Dec 2026)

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
      var details = h("button", { type: "button", class: "details", text: "Details", "aria-label": "Statistics: " + c[2] });
      details.addEventListener("click", function () {   // 📊 Statistics (G10): this card, the same period
        st.stats.card = c[0]; st.stats.mode = "period"; st.stats.period = st.period; st.tab = "stats"; screenReady();
      });
      grid.appendChild(h("section", { class: "card dcard", id: "card-" + c[0] }, [
        h("header", null, [h("span", { class: "ic", text: c[1] }), h("h2", { text: c[2] }), basis, details]), body]));
      var period = st.period;
      api("GET", "dash/" + c[0] + "?period=" + period).then(function (d) {
        if (period !== st.period || st.tab !== "dash") return;
        body.textContent = "";
        if (d.basis) basis.textContent = d.basis;
        if (!d.ok) { body.appendChild(unavailable(d.why || d.error)); return; }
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
      if (d.queue.low_pools && d.queue.low_pools.length) {   // G12: 📦 low serial pools → Shop → Stock
        var low = h("button", { type: "button", class: "btn line small lowpools", text: "📦 Low: " + d.queue.low_pools.map(function (p) {
          return p.label + " (" + (p.left ? p.left + " left" : "none left") + ")"; }).join(", ") });
        low.addEventListener("click", function () { MAPanel.openStock(); });
        b.appendChild(low);
      }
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
      if (d.ai_cost_customers !== undefined) b.appendChild(mini("AI cost: customers and you", [   // owner, 14 Dec 2026
        ["Customers", money(d.ai_cost_customers) + " · " + num(d.ai_calls_customers) + " calls"],
        ["Admin and system (you)", money(d.ai_cost_admin) + " · " + num(d.ai_calls_admin) + " calls"]]));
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

  // --- 📊 Statistics (G10, owner 8 Dec 2026): one card, any range of days, a chart per metric, tables, CSV ----------
  var SVGNS = "http://www.w3.org/2000/svg";
  function s(tag, attrs, kids) {   // the SVG twin of h(): createElementNS + setAttribute only (no style attributes)
    var e = document.createElementNS(SVGNS, tag);
    if (attrs) Object.keys(attrs).forEach(function (k) {
      var v = attrs[k];
      if (v === null || v === undefined || v === false) return;
      if (k === "text") e.textContent = v;
      else e.setAttribute(k, String(v));
    });
    (kids || []).forEach(function (c) { if (c) e.appendChild(c); });
    return e;
  }
  // [key, label, money?] in the per-day table's order; DEFAULT_METRIC is charted first
  var STAT_LABELS = {
    shop: [["orders", "Orders"], ["units", "Accounts sold"], ["revenue", "Revenue", 1], ["costs", "Costs", 1], ["profit", "Profit", 1],
      ["new_customers", "New customers"], ["returning_customers", "Returning customers"], ["toolkit_units", "Toolkit plans"],
      ["toolkit_revenue", "Toolkit-only revenue", 1], ["new_units", "New registrations"], ["renew_units", "Renewals"],
      ["new_revenue", "Revenue from new registrations", 1], ["renew_revenue", "Revenue from renewals", 1]],
    web: [["visitors", "Visitors"], ["pageviews", "Page views"], ["step_view", "Viewed a product"], ["step_cart", "Added to cart"],
      ["step_checkout", "Reached checkout"], ["step_pay", "Reached payment"], ["signups", "Sign-ups"], ["logins", "Logins"],
      ["orders_placed", "Orders placed"], ["orders_paid", "Orders paid"], ["revenue", "Paid revenue", 1]],
    utdreg: [["renewals_done", "Renewals done"], ["registrations_done", "Registrations done"], ["renewals_failed", "Renewals failed"],
      ["registrations_failed", "Registrations failed"], ["renewal_requests_new", "New renewal requests"], ["problems_new", "New problem reports"]],
    chatbot: [["customers", "Customers talked to"], ["customer_messages", "Customer messages"], ["bot_replies", "Bot replies"],
      ["owner_replies", "Your replies"], ["handovers", "Hand-overs"], ["new_chats", "New chats"]],
    toolkit: [["new_users", "New users"], ["visits_bot", "Bot actions"], ["visits_miniapp", "Mini App opens"], ["visits_website", "Website visits"],
      ["people_bot", "Bot people"], ["people_miniapp", "Mini App people"], ["people_website", "Website people"],
      ["ai_cost_usd", "AI cost (all)", 1], ["ai_calls", "AI calls (all)"],
      ["ai_cost_customers", "AI cost: customers", 1], ["ai_calls_customers", "AI calls: customers"],
      ["ai_cost_admin", "AI cost: admin and system (you)", 1], ["ai_calls_admin", "AI calls: admin and system (you)"]]
  };
  STAT_LABELS.cw = [["orders", "Paid orders"], ["units", "Accounts"], ["revenue", "Revenue", 1], ["costs", "Costs", 1], ["profit", "Profit", 1]];   // 🤝 one coworker
  var DEFAULT_METRIC = { cw: "revenue", shop: "revenue", web: "visitors", utdreg: "renewals_done", chatbot: "customers", toolkit: "new_users" };
  var KPI_KEYS = { cw: ["orders", "units", "revenue", "profit"], shop: ["revenue", "profit", "orders", "units"], web: ["visitors", "pageviews", "orders_paid", "revenue"],
    utdreg: ["renewals_done", "registrations_done", "renewals_failed", "registrations_failed"],
    chatbot: ["customers", "customer_messages", "bot_replies", "handovers"], toolkit: ["new_users", "ai_cost_usd", "ai_cost_customers", "ai_cost_admin"] };
  var BD_TITLES = { kinds: "New registrations vs renewals", products: "Per subscription (new and renewals)", methods: "By payment method", channels: "By channel", buyers: "Customers and coworkers", coworkers: "Each coworker",
    weekdays: "By weekday (average a day)", funnel: "Visitors who…", sources: "Came from", devices: "Devices", browsers: "Browsers",
    signup_methods: "Sign-up methods", login_methods: "Login methods", sites: "Per site", features: "AI cost by feature",
    channels_tk: "Visits per place", ai_who: "AI use: customers vs you", top_bot: "Bot: features used", top_miniapp: "Mini App: screens viewed", top_website: "Website: screens viewed",
    tk_funnel: "Funnel: started → bought (only since the funnel was added; see the notes)" };
  var MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
  var WDAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
  function dparse(iso) { var p = iso.split("-"); return new Date(Date.UTC(+p[0], +p[1] - 1, +p[2])); }
  function dshort(iso) { var d = dparse(iso); return d.getUTCDate() + " " + MONTHS[d.getUTCMonth()]; }
  function dlong(iso) { var d = dparse(iso); return WDAYS[d.getUTCDay()] + " " + d.getUTCDate() + " " + MONTHS[d.getUTCMonth()] + " " + d.getUTCFullYear(); }
  function dshift(iso, n) { var d = dparse(iso); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); }
  function fmt(v, isMoney) { return isMoney ? money(v) : num(Math.round(Number(v || 0) * 100) / 100); }
  function sum(a) { return a.reduce(function (x, y) { return x + Number(y || 0); }, 0); }

  function statMetrics(card, d) {   // every metric the page can chart: {key, label, money, days, values, total, prev, unique}
    var out = [];
    (STAT_LABELS[card] || []).forEach(function (l) {
      var v = (d.series || {})[l[0]];
      if (!v) return;
      out.push({ key: l[0], label: l[1], money: !!l[2], days: d.days, values: v, total: (d.totals || {})[l[0]],
        prev: d.prev ? d.prev[l[0]] : null, unique: (d.unique || []).indexOf(l[0]) >= 0 });
    });
    Object.keys(d.groups || {}).forEach(function (g) {   // per site (Utdreg) / per AI feature (Toolkit)
      var tk = card === "toolkit";
      out.push({ key: "g:" + g, label: (tk ? "AI cost: " : "Done at ") + g, money: tk, days: d.days, values: d.groups[g],
        total: sum(d.groups[g]), prev: null, unique: false, extra: true });
    });
    if (card === "toolkit" && d.sales) {   // plans sold in the shop: its own local days
      [["plans_sold", "Plans sold (shop)", 0], ["plans_revenue", "Plans revenue (shop)", 1]].forEach(function (l) {
        out.push({ key: l[0], label: l[1], money: !!l[2], days: d.sales.days, values: d.sales.series[l[0]], total: d.sales.totals[l[0]],
          prev: null, unique: false, extra: true });
      });
    }
    return out;
  }
  function delta(m, nDays) {
    if (m.prev === null || m.prev === undefined) return null;
    var cur = Number(m.total || 0), prev = Number(m.prev || 0), txt, cls;
    var span = " vs previous " + (nDays === 1 ? "day" : nDays + " days");
    if (prev === 0 && cur === 0) { txt = "= same" + span; cls = "flat"; }
    else if (prev === 0) { txt = "new" + span; cls = "up"; }
    else {
      var p = Math.round(100 * (cur - prev) / Math.abs(prev));   // a loss before: the change against its size
      txt = (p > 0 ? "▲ " : p < 0 ? "▼ " : "= ") + Math.abs(p) + "%" + span; cls = p > 0 ? "up" : p < 0 ? "down" : "flat";
    }
    return h("span", { class: "delta " + cls, text: txt });
  }
  function niceMax(v) {
    if (v <= 0) return 4;
    var p = Math.pow(10, Math.floor(Math.log10(v))), n = v / p;
    var step = n <= 1 ? 1 : n <= 1.5 ? 1.5 : n <= 2 ? 2 : n <= 3 ? 3 : n <= 4 ? 4 : n <= 6 ? 6 : n <= 8 ? 8 : 10;
    var top = step * p;
    return top < 3 && !(v % 1) ? Math.max(3, Math.ceil(v)) : top;
  }
  function svgChart(m, readout, partialLast) {
    var days = m.days, vals = m.values, n = days.length;
    var W = 640, H = 260, L = 64, R = 10, T = 14, B = 36, pw = W - L - R, ph = H - T - B;
    var hiV = Math.max.apply(null, vals.map(Number).concat([0])), loV = Math.min.apply(null, vals.map(Number).concat([0]));
    var maxV = hiV > 0 || loV === 0 ? niceMax(hiV) : 0, minV = loV < 0 ? -niceMax(-loV) : 0;   // a loss goes below 0
    var y = function (v) { return T + ph * (maxV - Number(v || 0)) / (maxV - minV); }, y0 = y(0);
    var svg = s("svg", { viewBox: "0 0 " + W + " " + H, role: "img", "aria-label": m.label + ", " + n + " days, from " + dlong(days[0]) + " to " + dlong(days[n - 1]) });
    for (var g = 0; g < 4; g++) {   // 4 gridlines from the bottom to the top; the zero line stronger
      var gv = minV + (maxV - minV) * g / 3, gy = y(gv);
      svg.appendChild(s("line", { class: "ch-grid" + (Math.abs(gv) < 1e-9 ? " base" : ""), x1: L, x2: W - R, y1: gy, y2: gy }));
      svg.appendChild(s("text", { class: "ch-txt", x: L - 8, y: gy + 6, "text-anchor": "end",
        text: (gv < 0 ? "−" : "") + (m.money ? "$" + num(Math.round(Math.abs(gv))) : num(Math.round(Math.abs(gv) * 10) / 10)) }));
    }
    if (minV < 0) svg.appendChild(s("line", { class: "ch-grid base", x1: L, x2: W - R, y1: y0, y2: y0 }));
    var bw = pw / n, best = -1, bestV = -1;
    vals.forEach(function (v, i) { if (Number(v) > bestV) { bestV = Number(v); best = i; } });
    if (bestV <= 0) best = -1;
    var xs = {};
    [0, Math.floor((n - 1) / 2), n - 1].forEach(function (i) { xs[i] = 1; });
    if (n <= 31) days.forEach(function (d, i) {   // Mondays, when they don't crowd the others
      if (dparse(d).getUTCDay() !== 1) return;
      var near = Object.keys(xs).some(function (k) { return Math.abs(k - i) < 3; });
      if (!near) xs[i] = 1;
    });
    Object.keys(xs).forEach(function (k) {
      var i = +k, cx = L + bw * i + bw / 2;
      svg.appendChild(s("text", { class: "ch-txt", x: cx, y: H - 8, "text-anchor": i === 0 && n > 1 ? "start" : i === n - 1 && n > 1 ? "end" : "middle",
        text: dshort(days[i]) }));
    });
    var show = function (i) {
      readout.textContent = dlong(days[i]) + " · " + m.label + ": " + fmt(vals[i], m.money) + (partialLast && i === n - 1 ? " (so far today)" : "");
    };
    if (n <= 62) {
      vals.forEach(function (v, i) {
        var w = Math.max(1, bw - 2), x = L + bw * i + (bw - w) / 2, end = y(v), dir = end <= y0 ? 1 : -1;   // up, or down for a loss
        var r = Math.min(4, w / 2, Math.abs(y0 - end));   // rounded at the data end, square on the zero line
        var d = "M" + x + "," + y0 + "V" + (end + dir * r) + "Q" + x + "," + end + " " + (x + r) + "," + end + "H" + (x + w - r) +
          "Q" + (x + w) + "," + end + " " + (x + w) + "," + (end + dir * r) + "V" + y0 + "Z";
        svg.appendChild(s("path", { class: "ch-bar" + (i === best ? " ch-best" : ""), d: d }, [s("title", { text: dshort(days[i]) + ": " + fmt(v, m.money) })]));
      });
    } else {
      var pts = vals.map(function (v, i) { return (L + bw * i + bw / 2) + "," + y(v); }).join(" ");
      svg.appendChild(s("polyline", { class: "ch-line", points: pts }));
      vals.forEach(function (v, i) {
        if (n > 120 && i !== best && i !== n - 1) return;
        svg.appendChild(s("circle", { class: "ch-dot" + (i === best ? " ch-best" : ""), cx: L + bw * i + bw / 2, cy: y(v), r: 4 },
          [s("title", { text: dshort(days[i]) + ": " + fmt(v, m.money) })]));
      });
    }
    vals.forEach(function (v, i) {   // a full-height hit area per day: tap, hover or keyboard writes the readout
      var hit = s("rect", { class: "ch-hit", x: L + bw * i, y: T, width: Math.max(bw, 1), height: ph, tabindex: n <= 62 ? 0 : -1 },
        [s("title", { text: dshort(days[i]) + ": " + fmt(v, m.money) })]);
      hit.addEventListener("click", function () { show(i); });
      hit.addEventListener("focus", function () { show(i); });
      hit.addEventListener("mouseenter", function () { show(i); });
      svg.appendChild(hit);
    });
    return svg;
  }
  function bestLine(m, partialLast) {
    var n = m.values.length;
    if (n < 2) return null;
    var hi = 0, lo = -1, lim = partialLast ? n - 1 : n;
    for (var i = 0; i < n; i++) if (Number(m.values[i]) > Number(m.values[hi])) hi = i;
    for (var j = 0; j < lim; j++) if (lo < 0 || Number(m.values[j]) < Number(m.values[lo])) lo = j;
    var parts = ["Best: " + dshort(m.days[hi]) + " (" + fmt(m.values[hi], m.money) + ")"];
    if (lo >= 0) parts.push("Lowest: " + dshort(m.days[lo]) + " (" + fmt(m.values[lo], m.money) + ")");
    parts.push("Average: " + fmt(sum(m.values) / n, m.money) + " a day");
    return h("p", { class: "muted small", text: parts.join(" · ") });
  }
  function dayTable(card, ms, partialLast, cls) {
    var days = ms[0].days, n = days.length;
    var head = h("tr", null, [h("th", { scope: "col", text: "Day" })].concat(ms.map(function (m) { return h("th", { scope: "col", text: m.label }); })));
    var body = h("tbody", null, days.map(function (d, i) {
      return h("tr", null, [h("th", { scope: "row", text: dshort(d) + (partialLast && i === n - 1 ? " (so far)" : "") })].concat(
        ms.map(function (m) { return h("td", { text: fmt(m.values[i], m.money) }); })));
    }));
    var foot = h("tfoot", null, [h("tr", null, [h("th", { scope: "row", text: "Total" })].concat(ms.map(function (m) {
      return h("td", { text: fmt(m.total !== undefined && m.total !== null ? m.total : sum(m.values), m.money) + (m.unique ? "*" : "") });
    })))]);
    var table = h("table", { class: "audit " + (cls || "daytable") }, [h("caption", { text: "Per day" + (ms.some(function (m) { return m.unique; }) ?
      " (* counted once over the whole range)" : "") }), h("thead", null, [head]), body, foot]);
    var wrap = h("div", { class: "tblwrap" }, [table]);
    if (n <= 31) return wrap;
    return h("details", { class: "daydetails" }, [h("summary", { text: "Per day (" + n + " days)" }), wrap]);
  }
  function bdTable(card, name, b) {
    if (!b || !b.rows || !b.rows.length) return null;
    var isMoney = b.cols.map(function (c) { return /revenue|cost|profit/i.test(c) && !/%/.test(c); });
    var title = card === "toolkit" && name === "channels" ? BD_TITLES.channels_tk : BD_TITLES[name] || name;
    var table = h("table", { class: "audit bdtable" }, [h("caption", { text: title }),
      h("thead", null, [h("tr", null, b.cols.map(function (c) { return h("th", { scope: "col", text: c }); }))]),
      h("tbody", null, b.rows.map(function (r) {
        return h("tr", null, r.map(function (c, i) {
          return i === 0 ? h("th", { scope: "row", text: String(c) }) : h("td", { text: typeof c === "number" ? fmt(c, isMoney[i]) : String(c) });
        }));
      }))]);
    return h("div", { class: "tblwrap" }, [table]);
  }
  function statNow(card, d) {
    var n = d.now || {};
    if (card === "cw") return waiting([["To deliver now", n.pending_units], ["Paid orders, ever", n.lifetime_orders]]);
    if (card === "shop") return waiting([["To deliver", n.pending_units], ["Receipts to check", n.awaiting_check],
      ["Unread messages", n.unread_inbox], ["Open tickets", n.open_tickets]]);
    if (card === "utdreg") return waiting([["Renewal requests", n.renewal_requests], ["Awaiting approval", n.awaiting_approval],
      ["Pending orders", n.pending_orders], ["Problem reports", n.open_problems]]);
    if (card === "chatbot") return waiting([["Waiting for you", n.waiting], ["Auto-replies " + (n.paused ? "PAUSED" : "on"), null, n.paused]]);
    if (card === "toolkit") return waiting([["Users since start", n.users_total], ["Premium now", n.premium_users],
      ["Active 7 days", n.active_7d], ["Active 30 days", n.active_30d]]);
    if (card === "web" && n.enabled === false) return msg("warn", "The website is switched off (WEB_SHOP_ENABLED).");
    return null;
  }
  function csvCell(v) {
    if (typeof v === "number") return String(v);
    var t = String(v === null || v === undefined ? "" : v);
    if (/^(\s*[=+\-@]|[\t\r])/.test(t)) t = "'" + t;   // a spreadsheet must never read a cell as a formula
    return /[",\r\n']/.test(t) ? '"' + t.replace(/"/g, '""') + '"' : t;
  }
  function statCsv(card, d, ms) {
    var cardName = d.card_name || (CARDS.filter(function (c) { return c[0] === card; })[0] || [card, "", card === "toolkit" ? "Medical Toolkit" : card])[2];
    var lines = [["Card", cardName], ["Range", d.from + " to " + d.to], ["Basis", d.basis || ""], []];
    lines.push(["Day"].concat(ms.map(function (m) { return m.label; })));
    ms[0].days.forEach(function (day, i) { lines.push([day].concat(ms.map(function (m) { return Number(m.values[i] || 0); }))); });
    lines.push(["Total"].concat(ms.map(function (m) { return Number(m.total !== undefined && m.total !== null ? m.total : sum(m.values)); })));
    Object.keys(d.breakdowns || {}).forEach(function (name) {
      var b = d.breakdowns[name];
      if (!b || !b.rows || !b.rows.length) return;
      lines.push([], [BD_TITLES[name] || name], b.cols);
      b.rows.forEach(function (r) { lines.push(r); });
    });
    (d.csv_extra || []).forEach(function (t) {   // 🤝 a coworker's orders / unpaid orders (coworkers.js)
      lines.push([], [t.title], t.cols);
      t.rows.forEach(function (r) { lines.push(r); });
    });
    var text = lines.map(function (r) { return r.map(csvCell).join(","); }).join("\r\n") + "\r\n";
    var url = URL.createObjectURL(new Blob(["﻿" + text], { type: "text/csv;charset=utf-8" }));
    var a = h("a", { href: url, download: "stats-" + (d.csv_slug || card) + "-" + d.from + "_" + d.to + ".csv", hidden: true });
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(function () { URL.revokeObjectURL(url); }, 1500);
  }

  // the range control of 📊 Statistics, shared with 🤝 Coworkers (coworkers.js): presets, one day (‹ day ›), From – To.
  // R = {mode, period, day, from, to, max}; redraw() draws the screen again; o = {idp: id prefix, month: a "This month" preset}
  function rangeBar(R, redraw, o) {
    o = o || {};
    var idp = o.idp || "st", err = h("div", { class: "staterr" });
    var presets = h("div", { class: "seg", role: "group", "aria-label": "Period" });
    var PRE = [["today", "Today"], ["7", "7 days"], ["30", "30 days"]].concat(o.month ? [["month", "This month"]] : []).concat([["all", "Overall"]]);
    PRE.forEach(function (p) {
      var on = p[0] === "month" ? R.mode === "month" : R.mode === "period" && R.period === p[0];
      var b = h("button", { type: "button", class: on ? "on" : "", "aria-pressed": on ? "true" : "false", text: p[1], "data-preset": p[0] });
      b.addEventListener("click", function () { if (p[0] === "month") R.mode = "month"; else { R.mode = "period"; R.period = p[0]; } redraw(); });
      presets.appendChild(b);
    });
    var dayIn = h("input", { type: "date", id: idp + "-day", "aria-label": "Day", value: R.day || "", max: R.max || null });
    var prevB = h("button", { type: "button", class: "btn line small", text: "‹", "aria-label": "Day before" });
    var nextB = h("button", { type: "button", class: "btn line small", text: "›", "aria-label": "Day after" });
    var goDay = function (v) {
      if (!/^\d{4}-\d{2}-\d{2}$/.test(v)) { setMsg(err, "err", "Pick a day."); return; }
      if (R.max && v > R.max) { setMsg(err, "err", "That day hasn't come yet."); return; }
      R.mode = "day"; R.day = v; redraw();
    };
    dayIn.addEventListener("change", function () { goDay(dayIn.value); });
    prevB.addEventListener("click", function () { goDay(dshift(R.day || R.max || new Date().toISOString().slice(0, 10), -1)); });
    nextB.addEventListener("click", function () { goDay(dshift(R.day || R.max || new Date().toISOString().slice(0, 10), 1)); });
    var fromIn = h("input", { type: "date", id: idp + "-from", "aria-label": "From", value: R.from || "", max: R.max || null });
    var toIn = h("input", { type: "date", id: idp + "-to", "aria-label": "To", value: R.to || "", max: R.max || null });
    var showB = h("button", { type: "button", id: idp + "-show", class: "btn em small", text: "Show" });
    showB.addEventListener("click", function () {
      var f = fromIn.value, t = toIn.value;
      if (!f || !t) { setMsg(err, "err", "Pick both days."); return; }
      if (f > t) { setMsg(err, "err", "From is after To."); return; }
      if ((dparse(t) - dparse(f)) / 864e5 + 1 > 400) { setMsg(err, "err", "Pick at most 400 days."); return; }
      R.mode = "range"; R.from = f; R.to = t; redraw();
    });
    var pick = h("details", { class: "pick", open: R.mode === "day" || R.mode === "range" }, [h("summary", { text: "A day or a range of days" }),
      h("div", { class: "row dayrow" }, [h("label", { for: idp + "-day", text: "Day" }), prevB, dayIn, nextB]),
      h("div", { class: "row rangerow" }, [h("label", { for: idp + "-from", text: "From" }), fromIn, h("label", { for: idp + "-to", text: "To" }), toIn, showB])]);
    var today = function () { var d = new Date(); return R.max || d.getFullYear() + "-" + ("0" + (d.getMonth() + 1)).slice(-2) + "-" + ("0" + d.getDate()).slice(-2); };
    return { presets: presets, pick: pick, err: err,
      query: function () {
        if (R.mode === "month") { var t = today(); return "from=" + t.slice(0, 8) + "01&to=" + t; }
        return R.mode === "day" ? "day=" + R.day : R.mode === "range" ? "from=" + R.from + "&to=" + R.to : "period=" + R.period;
      },
      seen: function (d) {   // an answer: today's local day caps the date inputs
        if (d && d.partial_last && d.to && d.basis !== "UTC days") { R.max = d.to; [dayIn, fromIn, toIn].forEach(function (i) { i.max = d.to; }); }
      } };
  }

  function screenStats() {
    var S = st.stats;
    var cardSeg = h("div", { class: "seg cardpick", role: "group", "aria-label": "Card" });
    CARDS.forEach(function (c) {
      var b = h("button", { type: "button", class: S.card === c[0] ? "on" : "", "data-card": c[0], "aria-pressed": S.card === c[0] ? "true" : "false", text: c[1] + " " + c[2].replace("Support ", "").replace("Medical ", "") });
      b.addEventListener("click", function () { S.card = c[0]; screenStats(); });
      cardSeg.appendChild(b);
    });
    var rb = rangeBar(S, screenStats), presets = rb.presets, pick = rb.pick, err = rb.err;
    var bar = h("div", { class: "statbar card" }, [cardSeg, presets, pick, err]);
    var body = h("div", { class: "statbody" }, [h("div", { class: "skel" })]);
    show([h("div", { class: "bar" }, [h("h1", { text: "Statistics" })]), bar, body]);
    var q = rb.query();
    var seq = ++S.seq, card = S.card;
    api("GET", "stats/" + card + "?" + q).then(function (d) {
      if (seq !== S.seq || st.tab !== "stats") return;   // a newer request or another tab: drop this answer
      body.textContent = "";
      if (!d.ok && d.status >= 400) { setMsg(err, "err", d.error || "Couldn't load these numbers."); return; }
      rb.seen(d);
      statsAnswer(body, card, d);
    });
  }
  function statsAnswer(body, card, d) {   // one card's answer, or why there is none (the Toolkit tab uses it too)
    if (!d.ok) {
      body.appendChild(unavailable(d.why || d.error));
      if (card === "toolkit" && d.sales) renderStats(body, card, { days: d.sales.days, series: {}, totals: {}, sales: d.sales,
        from: d.sales.days[0], to: d.sales.days[d.sales.days.length - 1], basis: d.sales.basis, breakdowns: {}, notes: [] });
      return;
    }
    try { renderStats(body, card, d); } catch (e) { body.textContent = ""; body.appendChild(unavailable("couldn't show these numbers")); }
  }
  function dashAnswer(body, card, d) {
    if (!d.ok) { body.appendChild(unavailable(d.why || d.error)); if (d.sales) body.appendChild(toolkitSales(d.sales)); return; }
    try { RENDER[card](body, d); } catch (e) { body.textContent = ""; body.appendChild(unavailable("couldn't show these numbers")); }
  }
  function renderStats(body, card, d) {
    var S = st.stats, ms = statMetrics(card, d);
    if (!ms.length) { body.appendChild(unavailable("no figures")); return; }
    var n = (d.days || []).length || ms[0].days.length;
    var range = d.from === d.to ? dlong(d.from) : dlong(d.from) + " – " + dlong(d.to);
    var flags = [];
    if (d.clamped) flags.push("shortened to the days there are figures for");
    if (d.truncated) flags.push("the chart shows the last 400 days; totals cover everything");
    body.appendChild(h("div", { class: "card stathead" }, [h("h2", { text: range }),
      h("p", { class: "muted small", text: (d.basis || "") + (d.partial_last ? " · today so far" : "") + (flags.length ? " · " + flags.join("; ") : "") })]
      .concat((d.notes || []).map(function (t) { return h("p", { class: "muted small note", text: t }); }))));
    // KPIs with their change against the previous range
    var kp = h("div", { class: "kpis statkpis" });
    (KPI_KEYS[card] || []).forEach(function (k, i) {
      var m = ms.filter(function (x) { return x.key === k; })[0];
      if (!m) return;
      kp.appendChild(h("div", { class: "kpi" + (i === 0 ? " gold" : "") }, [h("b", { text: fmt(m.total, m.money) }), h("span", { text: m.label }), delta(m, n)]));
    });
    if (card === "toolkit" && d.sales) {
      kp.appendChild(h("div", { class: "kpi" }, [h("b", { text: num(d.sales.totals.plans_sold) }), h("span", { text: "Plans sold (shop)" })]));
    }
    if (kp.childNodes.length) body.appendChild(kp);
    // the chart: one metric at a time
    var key = S.metric[card] || DEFAULT_METRIC[card];
    var cur = ms.filter(function (x) { return x.key === key; })[0] || ms[0];
    var chips = h("div", { class: "chips mchips", role: "group", "aria-label": "Metric" });
    ms.forEach(function (m) {
      var b = h("button", { type: "button", class: (m.key === cur.key ? "on" : "") + (m.extra ? " extra" : ""), "aria-pressed": m.key === cur.key ? "true" : "false", text: m.label });
      b.addEventListener("click", function () { S.metric[card] = m.key; body.textContent = ""; renderStats(body, card, d); });
      chips.appendChild(b);
    });
    var chartBox = h("div", { class: "card chart" }, [chips]);
    var mDays = cur.days.length;
    var curPartial = d.partial_last && cur.days[mDays - 1] === d.to;
    if (mDays > 1) {
      var readout = h("p", { class: "readout", "aria-live": "polite", text: "Tap a day to see its number." });
      chartBox.appendChild(h("h3", { text: cur.label + " · " + fmt(cur.total, cur.money) + (cur.unique ? " (counted once)" : "") }));
      chartBox.appendChild(svgChart(cur, readout, curPartial));
      chartBox.appendChild(readout);
      var bl = bestLine(cur, curPartial);
      if (bl) chartBox.appendChild(bl);
    } else {
      chartBox.appendChild(h("p", { class: "muted small", text: cur.label + ": " + fmt(cur.total, cur.money) + " on this day." }));
    }
    body.appendChild(chartBox);
    // per day, breakdowns, now
    var tableMs = ms.filter(function (m) { return !m.extra; });
    var tools = h("div", { class: "row stattools" });
    var csvB = h("button", { type: "button", class: "btn line small csv", text: "⬇ CSV" });
    csvB.addEventListener("click", function () { statCsv(card, d, tableMs.length ? tableMs : ms); });
    tools.appendChild(csvB);
    body.appendChild(tools);
    if (tableMs.length) body.appendChild(dayTable(card, tableMs, d.partial_last));
    if (card === "toolkit" && d.sales) {
      var sm = ms.filter(function (m) { return m.key === "plans_sold" || m.key === "plans_revenue"; });
      var st2 = dayTable(card, sm, false, "plantable");
      body.appendChild(h("h3", { text: "Plans sold in the shop (" + d.sales.basis + ")" }));
      body.appendChild(st2);
    }
    Object.keys(d.breakdowns || {}).forEach(function (name) {
      var t = bdTable(card, name, d.breakdowns[name]);
      if (t) body.appendChild(t);
    });
    var nb = statNow(card, d);
    if (nb) { body.appendChild(h("h3", { text: "Now" })); body.appendChild(nb); }
  }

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
        // final review (10 Dec 2026): another trusted device would sign itself in again, so it stops being trusted too
        if (s.other_trust && !confirm("Sign out this device? It also stops being trusted (else it would sign in again " +
          "by itself) and next time needs Telegram and your passkey or code.")) return;
        var r = await api("POST", "sessions/revoke", { id: s.id });
        if (r.signed_out) { st.noAuto = true; return start(); }
        screenSecurity();
      });
      dl.appendChild(h("li", null, [h("div", { class: "t" }, [h("b", null, [s.device || "Unknown device", s.current ? " " : "", s.current ? h("span", { class: "pill", text: "this device" }) : null]),
        h("span", { text: "Signed in " + when(s.created_at) + " with " + (s.factor || "–").replace("_", " ") + (s.trusted ? " · trusted device" : "") + " · last active " + when(s.last_seen) + " · network " + (s.ip || "?") })]), out]));
    });
    var all = h("button", { class: "btn red", type: "button", text: "Sign out everywhere" });
    all.addEventListener("click", async function () {
      if (!confirm("Sign out every panel session, this one included, and remove every trusted device?")) return;
      await api("POST", "sessions/revoke", { all: true }); st.noAuto = true; start();
    });
    // trusted devices: the passkey alone signs in there, and sessions last longer
    var tl = h("ul", { class: "list" });
    (ses.trusted || []).forEach(function (t) {
      var rm = h("button", { class: "btn red small", type: "button", text: "Remove" });
      rm.addEventListener("click", async function () {
        if (!confirm("Stop trusting “" + (t.label || t.device) + "”? It will need Telegram and your passkey or code again.")) return;
        var r = await withStepUp(function () { return api("POST", "trust/remove", { id: t.id }); });
        if (r && !r.ok && r.code !== "stepup") setMsg(box, "err", r.error);
        screenSecurity();
      });
      tl.appendChild(h("li", null, [h("div", { class: "t" }, [h("b", null, ["✅ " + (t.label || t.device || "Device"), t.current ? " " : "", t.current ? h("span", { class: "pill", text: "this device" }) : null]),
        h("span", { text: (t.device || "") + " · trusted " + when(t.created_at) + " · last sign-in " + when(t.last_used) + " · until " + when(t.expires_at) })]), rm]));
    });
    var trustParts = [h("h3", { text: "Trusted devices" }), tl];
    if (!(ses.trusted || []).length) trustParts.push(h("p", { class: "muted small", text: "None yet." }));
    if (!ses.this_trusted) {
      var tr = h("button", { class: "btn em", type: "button", text: "Trust this device" });
      tr.addEventListener("click", async function () {
        busy(tr, true); var r = await trustDevice(box, tr); busy(tr, false);
        if (r) screenSecurity();
      });
      trustParts.push(tr);
    }
    if (ses.this_trusted) {   // owner, 10 Dec 2026: plain "Sign out" keeps the trust; this one forgets the device too
      var fg = h("button", { class: "btn red", type: "button", text: "Sign out and forget this device" });
      fg.addEventListener("click", async function () {
        if (!confirm("Sign out and stop trusting this device? Next time it needs Telegram and your passkey or code.")) return;
        await api("POST", "trust/forget"); st.noAuto = true; start();
      });
      trustParts.push(fg);
    }
    trustParts.push(h("p", { class: "muted small", text: "A trusted device opens the panel without Telegram or a code and stays signed in " +
      "for up to 6 months unless you remove it. Up to " + (ses.max_trusted || 5) + " devices. “Sign out everywhere” removes them all." }));
    var devCard = h("section", { class: "card stack" }, [h("h2", { text: "Signed-in devices" }), dl, all].concat(trustParts));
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
    var pushCard = MAPanel.pushCard ? MAPanel.pushCard() : null;   // 🔔 Notifications (push.js, 11 Dec 2026)
    show([h("div", { class: "bar" }, [h("h1", { text: "Security" })]), box, h("div", { class: "cols" }, [lockCard, devCard, pushCard, methCard])]);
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
      if (it.bot === "shop" && it.ref && /^(order|ticket):\d+$/.test(it.ref)) body.appendChild(liveRow(it));
      if (it.bot === "chatbot" && it.ref && /^cb(chat|web|order):/.test(it.ref)) {
        var gw = h("button", { class: "btn line small", type: "button", text: "Open in Work" });
        gw.addEventListener("click", function () { st.work.order = null; st.work.customer = null; st.work.seg = "chat"; st.tab = "work"; screenReady(); });
        body.appendChild(h("div", { class: "row live" }, [gw]));
      }
      if (it.bot === "utdreg" && it.ref && /^(renewal|registration|problem|utdorder):\d+$/.test(it.ref)) {
        var gu = h("button", { class: "btn line small", type: "button", text: "Open in Work" });
        gu.addEventListener("click", function () { utdOpen(it.ref); });
        body.appendChild(h("div", { class: "row live" }, [gu]));
      }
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

  // what a shop inbox item is about, as it stands now (phase 1c): a status chip and a jump to its Work card
  function liveRow(it) {
    var p = it.ref.split(":"), kind = p[0], id = Number(p[1]), lv = it.live;
    var chip = h("span", { class: "chip st-" + (lv ? lv.status : "missing"), text: lv ? statusText(kind, lv) : "no longer exists" });
    var go = h("button", { class: "btn line small", type: "button", text: kind === "order" ? "Open order #" + id : "Open ticket #" + id });
    go.addEventListener("click", function () {
      if (kind === "order") { st.work.order = id; }
      else { st.work.order = null; st.work.seg = "tickets"; st.work.tstatus = lv && lv.status === "resolved" ? "resolved" : "unresolved"; st.work.focus = id; }
      st.tab = "work"; screenReady();
    });
    return h("div", { class: "row live" }, [chip, lv ? go : null]);
  }
  function statusText(kind, lv) {
    if (kind === "ticket") return lv.status === "resolved" ? "✅ Resolved" : "🎫 Open";
    return ({ awaiting_confirmation: "🧾 Receipt to check", awaiting_payment: "⏳ Not paid yet", awaiting_receipt: "⏳ Waiting for a receipt",
      paid: "✅ Paid", delivered: lv.paid ? "📦 Delivered" : "📦 Delivered (not paid)", rejected: "❌ Rejected", cancelled: "Cancelled" })[lv.status] || lv.status;
  }

  // --- work: the shop's queue (phase 1c) --------------------------------------------------------------------------------
  st.work = { seg: "receipts", tstatus: "unresolved", order: null, focus: null, q: "", customer: null };
  var SEGS = [["receipts", "Receipts"], ["pending", "To deliver"], ["tickets", "Tickets"], ["messages", "Messages"], ["chat", "Chatbot"], ["utd", "Utdreg"], ["customers", "Customers"]];
  function setWorkBadge(c) {
    var b = document.getElementById("workBadge"), n = c ? (c.receipts || 0) + (c.pending || 0) + (c.tickets || 0) + (c.messages || 0) + (c.chat || 0) + (c.utd || 0) : 0;
    if (b) { b.hidden = !n; b.textContent = n > 99 ? "99+" : String(n || ""); }
    var o = document.getElementById("ordersBadge"), p = c ? c.pending || 0 : 0;   // G13: units to deliver
    if (o) { o.hidden = !p; o.textContent = p > 99 ? "99+" : String(p || ""); }
  }
  function setShopBadge(n) {   // G12: serial pools that are low or empty
    var b = document.getElementById("shopBadge");
    if (!b) return; b.hidden = !n; b.textContent = n > 99 ? "99+" : String(n || "");
  }
  async function refreshWorkBadge() { var r = await api("GET", "shop/work"); if (r && r.ok) { setWorkBadge(r.counts); setShopBadge(r.counts.stock); } return r; }
  function idem() {
    var a = new Uint8Array(16); crypto.getRandomValues(a);
    return Array.prototype.map.call(a, function (x) { return ("0" + x.toString(16)).slice(-2); }).join("");
  }
  // one action: the same idem for every retry of this form, a fresh check when the server asks for it, the button busy
  // meanwhile. 409 (changed meanwhile, already done): the server's words, then the list is drawn again.
  async function act(btn, name, body, box, stepup) {
    busy(btn, true);
    var line = h("span", { class: "busyline", text: "Working…" });
    if (btn && btn.parentNode) btn.parentNode.appendChild(line);
    try {
      var call = function () { return api("POST", name, body); };
      var r = stepup ? await withStepUp(call) : await call();
      if (r && r.pending) r = await cmdWait(r, line);   // part B: the chatbot carries it out
      if (r && r.ok) st.work.flash = [r.tg === "not_updated" ? "warn" : "ok", (r.note || "Done.") + (r.tg === "not_updated" ? " The Telegram message could not be updated." : "")];
      else if (r && r.code !== "stepup") st.work.flash = ["err", r.error || "That didn't work."];
      if (st.work.flash) { setMsg(box, st.work.flash[0], st.work.flash[1]); refreshWorkBadge(); }
      if (!r || !(r.ok || r.status === 409)) st.work.flash = null;   // kept only for the redraw that follows
      return r;
    } finally { busy(btn, false); if (line.parentNode) line.parentNode.removeChild(line); }
  }
  function textBox(ph, max) { return h("textarea", { placeholder: ph, maxlength: String(max || 3500), rows: "3" }); }
  function picButton(label, url, holder) {
    var b = h("button", { class: "btn line small", type: "button", text: label });
    b.addEventListener("click", async function () {
      var old = holder.querySelector("img.iimg");
      if (old) { URL.revokeObjectURL(old.src); old.remove(); b.textContent = label; return; }
      busy(b, true);
      try {
        var r = await fetch("/admin/api/" + url, { credentials: "same-origin", cache: "no-store" });
        if (!r.ok) { var js = {}; try { js = await r.json(); } catch (e) {} holder.appendChild(msg("err", js.error || "The picture couldn't be loaded.")); return; }
        holder.appendChild(h("img", { class: "iimg", alt: label, src: URL.createObjectURL(await r.blob()) })); b.textContent = "Hide picture";
      } finally { busy(b, false); }
    });
    return b;
  }
  function kv(rows) {
    return h("ul", { class: "mini" }, rows.filter(function (r) { return r && r[1] !== "" && r[1] !== null && r[1] !== undefined; }).map(function (r) {
      return h("li", null, [h("span", { text: r[0] }), h("span", { text: String(r[1]) })]);
    }));
  }
  // 📋 Copy (owner, 9 Dec 2026: "Dont hide passwords in the admin panel"): passwords, serials and delivered texts are shown
  // in full with a copy button. text: a string or a function giving it; node: what gets selected when the clipboard is refused.
  function copyButton(text, node, label, aria) {
    label = label || "📋 Copy";
    var b = h("button", { class: "btn line small cpy", type: "button", text: label, "aria-label": aria || "Copy" });
    var t = null;
    function done(x) { b.textContent = x; clearTimeout(t); t = setTimeout(function () { b.textContent = label; }, 1500); }
    function select() {
      try { var r = document.createRange(); r.selectNodeContents(node); var w = window.getSelection(); w.removeAllRanges(); w.addRange(r); } catch (e) {}
      done("Selected, copy it");
    }
    b.addEventListener("click", function () {
      var v = typeof text === "function" ? text() : text;
      if (!v) return select();
      try {
        if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(v).then(function () { done("Copied ✓"); }, select);
        else select();
      } catch (e) { select(); }
    });
    return b;
  }
  // a "Label: value" list with 📋 next to each value
  function kvCopy(rows) {
    return h("ul", { class: "mini" }, rows.filter(function (r) { return r && r[1] !== "" && r[1] !== null && r[1] !== undefined; }).map(function (r) {
      var v = h("span", { class: "kvval", text: String(r[1]) });
      return h("li", null, [h("span", { text: r[0] }), h("span", { class: "kvv" }, [v, copyButton(String(r[1]), v, "📋", "Copy " + r[0])])]);
    }));
  }
  // a delivered / filled-in text in full with 📋 Copy under it
  function textCopy(text, cls, noCopy) {
    var pre = h("pre", { class: cls || "itext", text: text || "" });
    return h("div", { class: "tcopy" }, [pre, text && !noCopy ? h("div", { class: "row" }, [copyButton(text, pre)]) : null]);
  }

  async function screenWork() {
    var w = st.work, box = h("div", { id: "workMsg" });
    if (w.order) return screenOrder(w.order);
    if (w.flash) { setMsg(box, w.flash[0], w.flash[1]); w.flash = null; }
    var seg = h("div", { class: "seg wseg", role: "tablist" });
    SEGS.forEach(function (p) {
      var b = h("button", { type: "button", class: w.seg === p[0] ? "on" : "", text: p[1], "data-seg": p[0] });
      b.addEventListener("click", function () {
        if (p[0] === "pending" && MAPanel.tabs.orders) { st.tab = "orders"; screenReady(); return; }   // G13: one pending screen, Orders → Pending
        w.seg = p[0]; w.focus = null; screenWork();
      });
      seg.appendChild(b);
    });
    if (w.seg === "pending" && MAPanel.tabs.orders) w.seg = "receipts";
    var list = h("div", { class: "inbox", id: "workList" }, [h("p", { class: "muted", text: "Loading…" })]);
    show([h("div", { class: "bar" }, [h("h1", { text: "Work" })]), h("div", { class: "ifilters" }, [seg]), box, list]);
    var r = await refreshWorkBadge();
    if (st.tab !== "work" || w.order) return;
    if (r && r.ok) {
      st.can = r.can;
      SEGS.forEach(function (p) { var n = r.counts[p[0]]; var b = seg.querySelector('[data-seg="' + p[0] + '"]'); if (b && n) b.textContent = p[1] + " · " + n; });
    }
    var fn = { receipts: workReceipts, pending: workPending, tickets: workTickets, messages: workMessages, chat: workChat, utd: workUtd, customers: workCustomers }[w.seg];
    await fn(list, box, r);
  }
  function empty(list, text) { list.textContent = ""; list.appendChild(h("div", { class: "card empty" }, [h("p", { class: "muted", text: text })])); }

  // receipts to check
  function receiptCard(o, box, redraw) {
    var pic = h("div"), acts = h("div", { class: "stack" });
    var card = h("section", { class: "card stack wcard", id: "order-" + o.order_id }, [
      h("div", { class: "whead" }, [h("b", { text: "Order #" + o.order_id }), h("span", { class: "wtotal", text: money(o.total) })]),
      h("p", { class: "muted small", text: o.customer + " · " + o.created }),
      kv((o.items || []).map(function (i) { return [i.name, "× " + i.qty]; }).concat([["Payment method", o.method], ["Payer name", o.payer],
        o.credits_applied ? ["Credits applied", num(o.credits_applied)] : null, o.discount_code ? ["Discount code", o.discount_code] : null])),
      o.has_photo ? h("div", { class: "row" }, [picButton("Show receipt", "shop/receipt?order=" + o.order_id, pic)]) : h("p", { class: "muted small", text: "No picture here (a PDF or several files): see Telegram." }),
      pic, acts]);
    orderActions(o, acts, box, redraw);
    return card;
  }
  function orderActions(o, acts, box, redraw) {   // ✅ confirm / ❌ reject (phase 1c, S4 / S5)
    var can = st.can || {}, row = h("div", { class: "wacts" });
    if (can.confirm && !o.paid && (o.status === "awaiting_confirmation" || o.status === "rejected")) {
      var ok = h("button", { class: "btn gold", type: "button", text: "✅ Confirm payment" }), key = idem();
      ok.addEventListener("click", async function () {
        if (!confirm("Confirm order #" + o.order_id + " (" + money(o.total) + ", " + o.customer + ") as paid? The customer is told and delivery starts.")) return;
        var r = await act(ok, "shop/order/confirm", { order_id: o.order_id, expect_status: o.status, idem: key }, box, true);
        if (r && (r.ok || r.status === 409 || r.status === 404)) redraw();
      });
      row.appendChild(ok);
    }
    rejectAction(o, row, acts, box, redraw);
    if (row.children.length) acts.insertBefore(row, acts.firstChild);
  }
  function rejectAction(o, row, acts, box, redraw) {   // ❌ reject an unpaid receipt (phase 1c, S5)
    if (!(st.can || {}).reject || o.paid || o.status !== "awaiting_confirmation") return;
    var no = h("button", { class: "btn red", type: "button", text: "❌ Reject" }), key = idem();
    var form = h("div", { class: "stack", hidden: true }), ta = textBox("Reason for the customer (optional)", 1000);
    var withReason = h("button", { class: "btn red", type: "button", text: "Send this reason" });
    var standard = h("button", { class: "btn line", type: "button", text: "Send the standard text" });
    var quiet = h("button", { class: "btn line", type: "button", text: "🔕 Reject without telling the customer" });
    form.appendChild(h("p", { class: "muted small", text: "Standard text: “We couldn't verify the receipt for order #" + o.order_id + ". Please double check and send a clearer screenshot, or contact us directly.”" }));
    form.appendChild(ta); form.appendChild(h("div", { class: "wacts" }, [withReason, standard, quiet]));
    no.addEventListener("click", function () { form.hidden = !form.hidden; if (!form.hidden) ta.focus(); });
    function go(btn, std, silent) {
      return async function () {
        if (!std && !silent && !ta.value.trim()) { ta.focus(); return; }
        if (!confirm("Reject order #" + o.order_id + " (" + money(o.total) + ", " + o.customer + ")? " +
            (silent ? "The customer is NOT told." : "The customer is told."))) return;
        var body = silent ? { order_id: o.order_id, expect_status: o.status, silent: true, idem: key }
          : std ? { order_id: o.order_id, expect_status: o.status, standard: true, idem: key }
          : { order_id: o.order_id, expect_status: o.status, reason: ta.value, idem: key };
        var r = await act(btn, "shop/order/reject", body, box, true);
        if (r && (r.ok || r.status === 409 || r.status === 404)) redraw();
      };
    }
    withReason.addEventListener("click", go(withReason, false));
    standard.addEventListener("click", go(standard, true));
    quiet.addEventListener("click", go(quiet, false, true));
    row.appendChild(no);
    acts.appendChild(form);
  }
  async function workReceipts(list, box, r) {
    if (!r || !r.ok) { list.textContent = ""; list.appendChild(msg("err", (r && r.error) || "Couldn't load.")); return; }
    if (!r.receipts.length) return empty(list, "No receipts to check. 🎉");
    list.textContent = "";
    r.receipts.forEach(function (o) { list.appendChild(receiptCard(o, box, screenWork)); });
  }

  // one order (from the inbox): its card, units and messages
  async function screenOrder(id) {
    var box = h("div"), back = h("button", { class: "btn line small", type: "button", text: "← Work" });
    if (st.work.flash) { setMsg(box, st.work.flash[0], st.work.flash[1]); st.work.flash = null; }
    back.addEventListener("click", function () { st.work.order = null; screenWork(); });
    show([h("div", { class: "bar" }, [h("h1", { text: "Order #" + id }), back]), box, h("p", { class: "muted", text: "Loading…" })]);
    var r = await api("GET", "shop/order?id=" + id);
    if (st.tab !== "work" || st.work.order !== id) return;
    if (!r.ok) { show([h("div", { class: "bar" }, [h("h1", { text: "Order #" + id }), back]), msg("err", r.error)]); return; }
    var o = r.order, parts = [h("div", { class: "bar" }, [h("h1", { text: "Order #" + id }), back]), box];
    parts.push(h("div", { class: "row" }, [h("span", { class: "chip st-" + r.live.status, text: statusText("order", r.live) })]));
    parts.push(receiptCard(o, box, function () { screenOrder(id); }));
    if (r.units.length) parts.push(h("section", { class: "card" }, [mini("Units", r.units.map(function (u) { return [u.name + " · unit " + u.unit, u.state.replace(/_/g, " ")]; }))]));
    parts.push(threadCard(o, r.messages, box, function () { screenOrder(id); }));
    show(parts);
  }
  function threadCard(o, msgs, box, redraw) {
    var t = h("div", { class: "thread" });
    (msgs || []).forEach(function (m) {
      t.appendChild(h("div", { class: "tmsg " + (m.direction === "from_customer" ? "in" : "out") }, [h("pre", { class: "itext", text: m.body }),
        h("span", { class: "muted small", text: (m.direction === "from_customer" ? "Customer" : "You") + " · " + m.at + (m.delivered ? "" : " · not delivered") })]));
    });
    if (!t.children.length) t.appendChild(h("p", { class: "muted small", text: "No messages on this order." }));
    var card = h("section", { class: "card stack" }, [h("h2", { text: "Messages" }), t]);
    replyBox(o, card, box, redraw);
    return card;
  }
  function replyBox(o, card, box, redraw) {   // 💬 reply on the order (phase 1c, S2)
    if (!st.can || !st.can.messages || o.by_admin) return;
    var ta = textBox("Message to the customer about order #" + o.order_id), key = idem();
    var send = h("button", { class: "btn em", type: "button", text: "💬 Send to the customer" });
    send.addEventListener("click", async function () {
      if (!ta.value.trim()) { ta.focus(); return; }
      var r = await act(send, "shop/order/message", { order_id: o.order_id, text: ta.value, idem: key }, box);
      if (r && (r.ok || r.status === 409)) redraw();
    });
    card.appendChild(ta); card.appendChild(h("div", { class: "wacts" }, [send]));
  }

  // units to deliver
  async function workPending(list, box) {
    var r = await api("GET", "shop/pending");
    if (st.tab !== "work" || st.work.seg !== "pending") return;
    if (!r.ok) { list.textContent = ""; list.appendChild(msg("err", r.error)); return; }
    if (!r.items.length) return empty(list, "Nothing to deliver. 🎉");
    list.textContent = "";
    r.items.forEach(function (u) {
      var acts = h("div", { class: "stack" }), fields = h("div");
      fields.appendChild(kvCopy((u.fields || []).map(function (f) { return [f.label, f.value]; })));
      var card = h("section", { class: "card stack wcard", id: "unit-" + u.fid }, [
        h("div", { class: "whead" }, [h("b", { text: u.name }), h("span", { class: "muted small", text: "#" + u.order_id + " · unit " + u.unit })]),
        h("p", { class: "muted small", text: (u.customer || "") + " · " + (u.date || "") + " · " + u.state.replace(/_/g, " ") }),
        fields, u.admin_note ? h("p", { class: "small", text: "📝 " + u.admin_note }) : null, acts]);
      unitActions(u, fields, acts, box);
      list.appendChild(card);
    });
  }
  function unitActions(u, fields, acts, box) {   // 📤 deliver (phase 1c, S3); the details are shown in full with 📋
    if (!st.can || !st.can.deliver) return;
    if (u.imd) { acts.appendChild(h("p", { class: "muted small", text: "iMD is renewed or registered from Telegram: deliver it there." })); return; }
    var ta = textBox("Account details to send (username, password …)"), key = idem();
    var access = h("input", { type: "text", maxlength: "100", placeholder: "Access (column H, never shown to the customer)", "aria-label": "Access" });
    var send = h("button", { class: "btn gold", type: "button", text: "📤 Send to the customer" });
    send.addEventListener("click", async function () {
      if (!ta.value.trim()) { ta.focus(); return; }
      if (!access.value.trim()) { access.focus(); setMsg(box, "err", "Fill in Access first."); return; }
      if (!confirm("Send these details to " + (u.customer || "the customer") + " for " + u.name + " (order #" + u.order_id + ")?")) return;
      var r = await act(send, "shop/unit/deliver", { fid: u.fid, text: ta.value, access: access.value, idem: key }, box, true);
      if (r && (r.ok || r.status === 409 || r.status === 404)) { if (!r.ok) st.work.flash = ["err", r.error]; screenWork(); }
    });
    acts.appendChild(ta); acts.appendChild(access); acts.appendChild(h("div", { class: "wacts" }, [send]));
  }

  // tickets
  async function workTickets(list, box) {
    var w = st.work, sub = h("div", { class: "seg" });
    [["unresolved", "Open"], ["resolved", "Resolved"]].forEach(function (p) {
      var b = h("button", { type: "button", class: w.tstatus === p[0] ? "on" : "", text: p[1] });
      b.addEventListener("click", function () { w.tstatus = p[0]; w.focus = null; screenWork(); });
      sub.appendChild(b);
    });
    var r = await api("GET", "shop/tickets?status=" + w.tstatus);
    if (st.tab !== "work" || w.seg !== "tickets") return;
    list.textContent = ""; list.appendChild(sub);
    if (!r.ok) { list.appendChild(msg("err", r.error)); return; }
    if (!r.tickets.length) { list.appendChild(h("div", { class: "card empty" }, [h("p", { class: "muted", text: w.tstatus === "resolved" ? "No resolved tickets." : "No open tickets. 🎉" })])); return; }
    r.tickets.forEach(function (t) {
      var pic = h("div"), acts = h("div", { class: "stack" });
      var card = h("section", { class: "card stack wcard", id: "ticket-" + t.id }, [
        h("div", { class: "whead" }, [h("b", { text: "🎫 Ticket #" + t.id }), h("span", { class: "muted small", text: t.date })]),
        h("p", { class: "muted small", text: t.customer + " · " + t.category + (t.sub ? " · " + t.sub : "") }),
        h("pre", { class: "itext", text: t.message || "(no message)" }),
        t.self_help ? h("details", null, [h("summary", { text: "Self-help shown" }), h("pre", { class: "itext", text: t.self_help })]) : null,
        t.resolved ? h("div", { class: "msg ok" }, [h("b", { text: "Answer (" + t.resolved_date + "): " }), t.answer]) : null,
        t.photo ? h("div", { class: "row" }, [picButton("Show screenshot", "shop/ticket/photo?id=" + t.id, pic)]) : null, pic,
        ticketThread(t), acts]);
      ticketActions(t, acts, box);
      list.appendChild(card);
    });
    focusCard("ticket-" + w.focus);
  }
  // 💬 our questions and 📝 the customer's replies, each reply with its screenshot (owner, 18 Dec 2026)
  function ticketThread(t) {
    if (!t.thread || !t.thread.length) return null;
    return h("div", { class: "stack" }, t.thread.map(function (e) {
      var us = e.who === "us", pic = h("div");
      return h("div", { class: "msg " + (us ? "info" : "ok") }, [
        h("b", { text: (us ? "💬 We asked" : "📝 Customer replied") + " (" + e.at + "): " }), e.text || (us ? "" : "(a screenshot)"),
        e.photo_id ? h("div", { class: "row" }, [picButton("Show their screenshot", "shop/ticket/photo?id=" + t.id + "&photo=" + e.photo_id, pic)]) : null,
        pic]);
    }));
  }
  function ticketActions(t, acts, box) {   // ✅ resolve / ✏️ correct the answer (phase 1c, S2)
    if (!st.can || !st.can.tickets) return;
    var ta = textBox(t.resolved ? "The corrected answer" : "Answer to the customer (optional)"), key = idem();
    function go(btn, mode, text, silent) {
      return async function () {
        if (mode === "edit" && !ta.value.trim()) { ta.focus(); return; }
        if (silent && !confirm("Close ticket #" + t.id + " without telling the customer?")) return;
        var body = { id: t.id, mode: mode, message: text ? ta.value : "", idem: key };
        if (silent) body.silent = true;
        var r = await act(btn, "shop/ticket/answer", body, box);
        if (r && (r.ok || r.status === 409)) screenWork();
      };
    }
    var btns = [];
    if (t.resolved) {
      var ed = h("button", { class: "btn line", type: "button", text: "✏️ Correct the answer" });
      ed.addEventListener("click", go(ed, "edit", true)); btns.push(ed);
    } else {
      var rs = h("button", { class: "btn em", type: "button", text: "✅ Resolve with this answer" });
      var std = h("button", { class: "btn line", type: "button", text: "Resolve with the standard text" });
      rs.addEventListener("click", function () { if (!ta.value.trim()) { ta.focus(); return; } go(rs, "resolve", true)(); });
      var quiet = h("button", { class: "btn line", type: "button", text: "🔕 Resolve without telling the customer" });
      std.addEventListener("click", go(std, "resolve", false)); quiet.addEventListener("click", go(quiet, "resolve", false, true));
      // 💬 Ask for more details (owner, 18 Dec 2026): the typed text goes to the customer as a question; the ticket stays open
      var ask = h("button", { class: "btn line", type: "button", text: "💬 Ask for more details" });
      ask.addEventListener("click", function () { if (!ta.value.trim()) { ta.focus(); return; } go(ask, "ask", true)(); });
      btns.push(rs, ask, std, quiet);
    }
    acts.appendChild(ta); acts.appendChild(h("div", { class: "wacts" }, btns));
  }
  function focusCard(id) {
    var el = document.getElementById(id);
    if (el) { el.classList.add("focus"); el.scrollIntoView({ block: "center" }); }
  }

  // customers' messages on their orders
  async function workMessages(list, box) {
    var r = await api("GET", "shop/messages");
    if (st.tab !== "work" || st.work.seg !== "messages") return;
    if (!r.ok) { list.textContent = ""; list.appendChild(msg("err", r.error)); return; }
    if (!r.messages.length) return empty(list, "No unread messages. 🎉");
    list.textContent = "";
    r.messages.forEach(function (m) {
      var acts = h("div", { class: "stack" });
      var open = h("button", { class: "btn line small", type: "button", text: "Open order #" + m.order_id });
      open.addEventListener("click", function () { st.work.order = m.order_id; screenWork(); });
      list.appendChild(h("section", { class: "card stack wcard", id: "msg-" + m.id }, [
        h("div", { class: "whead" }, [h("b", { text: "✉️ Order #" + m.order_id }), h("span", { class: "muted small", text: m.at })]),
        h("p", { class: "muted small", text: m.customer || "" }), h("pre", { class: "itext", text: m.body }),
        h("div", { class: "row" }, [open]), acts]));
      messageActions(m, acts, box);
    });
  }
  function messageActions(m, acts, box) {   // 💬 reply / mark read (phase 1c, S2)
    if (!st.can || !st.can.messages) return;
    var ta = textBox("Reply to the customer about order #" + m.order_id), key = idem();
    var send = h("button", { class: "btn em", type: "button", text: "💬 Reply" });
    var read = h("button", { class: "btn line", type: "button", text: "Mark read" });
    send.addEventListener("click", async function () {
      if (!ta.value.trim()) { ta.focus(); return; }
      var r = await act(send, "shop/order/message", { order_id: m.order_id, text: ta.value, idem: key }, box);
      if (r && (r.ok || r.status === 409)) screenWork();
    });
    read.addEventListener("click", async function () {
      busy(read, true); var r = await api("POST", "shop/messages/read", { ids: [m.id] }); busy(read, false);
      if (r && r.ok) { refreshWorkBadge(); screenWork(); } else setMsg(box, "err", (r && r.error) || "That didn't work.");
    });
    acts.appendChild(ta); acts.appendChild(h("div", { class: "wacts" }, [send, read]));
  }

  // the support chatbot (phase 1c, part B): customers waiting for you, its paid orders, the pause switch
  function sleep(ms) { return new Promise(function (r) { setTimeout(r, ms); }); }
  async function cmdWait(r, line) {   // a command queued for the chatbot: its state every 1.5 s until it is over
    var t0 = Date.now();
    while (r && r.pending && Date.now() - t0 < 240000) {
      if (line) line.textContent = r.state === "leased" ? "The chatbot is working…" : "Sending to the chatbot…";
      await sleep(1500);
      var q = await api("GET", "chat/cmd?id=" + encodeURIComponent(r.cmd));
      if (q && (q.pending || q.ok || q.code)) r = q; else return q;
    }
    if (r && r.pending) return { ok: false, code: "unfinished", status: 202, cmd: r.cmd, error: "Still not finished: check Telegram before trying again." };
    return r;
  }
  // a final answer that isn't a success: the next try is a new command (a fresh idem), except "changed" (look first)
  function retryable(x) { return !!x && !x.ok && !x.pending && x.code !== "changed"; }
  function redraws(x) { return !!x && (x.ok || x.status === 409 || x.status === 504); }
  st.chat = { open: null };
  async function workChat(list, box) {
    var r = await api("GET", "chat/state");
    if (st.tab !== "work" || st.work.seg !== "chat") return;
    if (!r.ok) { list.textContent = ""; list.appendChild(msg("err", r.error || "Couldn't load.")); return; }
    var can = r.can || {}, snap = r.snapshot, live = !!r.alive;
    list.textContent = "";
    var sc = h("section", { class: "card stack wcard", id: "chat-status" });
    if (!live) sc.appendChild(msg("warn", "The chatbot isn't connected to the panel right now: its Telegram chats can't be answered from here. Website chats still work."));
    if (snap) {
      sc.appendChild(h("div", { class: "whead" }, [h("b", { text: snap.paused ? "⏸ Auto-replies paused" : "▶️ Auto-replies on" }),
        h("span", { class: "muted small", text: "Report " + when(r.at) })]));
      sc.appendChild(h("p", { class: "muted small", text: !snap.connected ? "⚠️ Not connected to your business account." :
        snap.can_reply ? "Connected to your business account. A reply here pauses the bot in that chat for " + snap.handoff_minutes + " min." :
        "⚠️ Connected, but without permission to reply." }));
      if (snap.web_off) sc.appendChild(h("p", { class: "muted small", text: "🌐 The website assistant is off (/webchat off)." }));
      if (can.chatpause && live) {
        var pb = h("button", { class: "btn " + (snap.paused ? "em" : "line"), type: "button", text: snap.paused ? "▶️ Resume auto-replies" : "⏸ Pause auto-replies" }), pk = idem();
        pb.addEventListener("click", async function () {
          if (!confirm(snap.paused ? "Turn auto-replies back on in every chat? Chats paused one by one are handed back to the bot too." :
            "Pause auto-replies in every chat? Customers get no answer from the bot until you resume.")) return;
          var x = await act(pb, "chat/pause", { on: !snap.paused, idem: pk }, box);
          if (retryable(x)) pk = idem();
          if (redraws(x)) screenWork();
        });
        sc.appendChild(h("div", { class: "wacts" }, [pb]));
      }
    } else if (live) sc.appendChild(h("p", { class: "muted small", text: "No report from the chatbot yet." }));
    list.appendChild(sc);
    var orders = (snap && snap.orders) || [], tg = (snap && snap.waiting) || [], web = r.web_waiting || [];
    orders.forEach(function (o) { list.appendChild(chatOrderCard(o, can, live, box)); });
    tg.forEach(function (w) {
      list.appendChild(chatCard({ channel: "tg", id: w.chat, name: w.name || ("ID " + w.chat), user: w.username ? "@" + w.username : "",
        since: w.since, owner: w.with_owner_until, last: w.last, last_at: w.last_at }, box, can.chat && live && snap.can_reply));
    });
    web.forEach(function (w) {
      list.appendChild(chatCard({ channel: "web", id: w.uid, name: w.name, since: w.waiting ? w.since : "", owner: w.with_owner,
        last: w.last, last_at: w.last_at }, box, can.chat));
    });
    if (!orders.length && !tg.length && !web.length) list.appendChild(h("div", { class: "card empty" }, [h("p", { class: "muted", text: "Nobody is waiting for you. 🎉" })]));
    var o = st.chat.open;
    if (o) { var c = document.getElementById("chat-" + o.channel + "-" + o.id); if (c) c.querySelector(".copen").click(); else st.chat.open = null; }
  }
  function chatOrderCard(o, can, live, box) {
    var acts = h("div", { class: "wacts" });
    var label = { pending: "⏳ Waiting for you", creating: "⏳ Being created", created: "✅ Created", cancelled: "❌ Cancelled",
      superseded: "Replaced by a newer one", expired: "⌛ Expired", failed: "⚠️ Not created" }[o.state] || o.state;
    var card = h("section", { class: "card stack wcard", id: "corder-" + o.token }, [
      h("div", { class: "whead" }, [h("b", { text: "🧾 Paid order · " + (o.name || "customer") }), h("span", { class: "chip st-" + (o.state === "pending" ? "unresolved" : o.state === "created" ? "paid" : "rejected"), text: label + (o.order_id ? " #" + o.order_id : "") })]),
      h("pre", { class: "itext", text: o.text || "" }), acts]);
    if (o.state === "pending" && can.chatorder && live) {
      var ok = h("button", { class: "btn gold", type: "button", text: "✅ Create paid order" }), no = h("button", { class: "btn red", type: "button", text: "❌ Cancel" }), okKey = idem(), noKey = idem();
      ok.addEventListener("click", async function () {
        if (!confirm("Create this PAID order for " + (o.name || "the customer") + "? The shop delivers it and the customer is told.")) return;
        var x = await act(ok, "chat/order", { token: o.token, action: "ok", idem: okKey }, box, true);
        if (retryable(x)) okKey = idem();
        if (redraws(x)) screenWork();
      });
      no.addEventListener("click", async function () {
        if (!confirm("Cancel this paid order? Nothing is created.")) return;
        var x = await act(no, "chat/order", { token: o.token, action: "no", idem: noKey }, box);
        if (retryable(x)) noKey = idem();
        if (redraws(x)) screenWork();
      });
      acts.appendChild(ok); acts.appendChild(no);
    }
    return card;
  }
  function chatCard(c, box, canAct) {
    var holder = h("div", { class: "stack" });
    var open = h("button", { class: "btn line small copen", type: "button", text: "Open chat" });
    var sub = [c.user, c.since ? "waiting since " + when(c.since) : "", c.owner ? (c.owner === true ? "with you" :
      (c.owner > 4e9 ? "bot paused here" : "with you until " + when(c.owner))) : ""].filter(Boolean).join(" · ");
    var card = h("section", { class: "card stack wcard", id: "chat-" + c.channel + "-" + c.id }, [
      h("div", { class: "whead" }, [h("b", { text: (c.channel === "web" ? "🌐 " : "💬 ") + c.name }), h("span", { class: "chip", text: c.channel === "web" ? "Website" : "Telegram" })]),
      sub ? h("p", { class: "muted small", text: sub }) : null,
      c.last ? h("pre", { class: "itext", text: c.last }) : null,
      h("div", { class: "row" }, [open]), holder]);
    open.addEventListener("click", function () {
      if (holder.children.length) { holder.textContent = ""; st.chat.open = null; open.textContent = "Open chat"; return; }
      st.chat.open = { channel: c.channel, id: c.id }; open.textContent = "Close chat";
      loadThread(c, holder, box, canAct);
    });
    return card;
  }
  async function loadThread(c, holder, box, canAct, note) {
    holder.textContent = ""; holder.appendChild(h("p", { class: "muted small", text: "Loading…" }));
    var r = await api("GET", "chat/thread?channel=" + c.channel + "&chat=" + c.id);
    if (r && r.pending) r = await cmdWait(r, holder.firstChild);
    holder.textContent = "";
    if (!r || !r.ok) { holder.appendChild(msg("err", (r && r.error) || "Couldn't load the chat.")); return; }
    if (c.channel === "tg" && !r.data) { holder.appendChild(msg("err", "Couldn't load this chat (too long).")); return; }
    var d = r.data || r, t = h("div", { class: "thread" });
    (d.messages || []).forEach(function (m) {
      t.appendChild(h("div", { class: "tmsg " + (m.role === "customer" ? "in" : "out") }, [h("pre", { class: "itext", text: m.text }),
        h("span", { class: "muted small", text: ({ customer: "Customer", bot: "Bot", owner: "You" }[m.role] || "Note") + " · " + when(m.at) })]));
    });
    if (!t.children.length) t.appendChild(h("p", { class: "muted small", text: "No messages kept for this chat." }));
    holder.appendChild(t);
    if (note) holder.appendChild(note);
    if (!canAct) return;
    var seen = d.seen_at || Date.now() / 1000, ta = textBox(c.channel === "web" ? "Your answer in their website chat" : "Your answer, sent as you in Telegram"), key = idem();
    var send = h("button", { class: "btn em", type: "button", text: "💬 Send as me" });
    var cont = h("button", { class: "btn line", type: "button", text: "▶️ Bot continues" }), ck = idem();
    function reply(force) {
      return async function () {
        if (!ta.value.trim()) { ta.focus(); return; }
        var body = { channel: c.channel, chat: c.id, text: ta.value, seen_at: seen, idem: key };
        if (force) body.force = true;
        var x = await act(send, "chat/reply", body, box);
        if (x && x.ok) { st.chat.open = null; screenWork(); return; }
        if (retryable(x)) key = idem();
        if (x && x.code === "changed") {   // he answered in Telegram meanwhile: look again, then decide
          var keep = ta.value, again = h("button", { class: "btn line", type: "button", text: "Send anyway" });
          await loadThread(c, holder, box, canAct, h("div", { class: "stack" }, [msg("warn", x.error), again]));
          var nta = holder.querySelector("textarea"); if (nta) nta.value = keep;
          var cs = holder.querySelector(".csend");
          if (!cs) return;   // he can't answer from here any more (switched off, or the chatbot left)
          cs.dataset.force = "1";
          again.addEventListener("click", function () { var t2 = holder.querySelector("textarea"); if (t2) t2.value = t2.value || keep; cs.click(); }, { once: true });
        }
      };
    }
    send.classList.add("csend");
    send.addEventListener("click", function () { return reply(send.dataset.force === "1")(); });
    cont.addEventListener("click", async function () {
      var x = await act(cont, "chat/resume", { channel: c.channel, chat: c.id, idem: ck }, box);
      if (retryable(x)) ck = idem();
      if (redraws(x)) { st.chat.open = null; screenWork(); }
    });
    holder.appendChild(ta); holder.appendChild(h("div", { class: "wacts" }, [send, cont]));
  }

  // --- @Utdreg_bot (phase 1c, part C): renewals and registrations to approve, pending orders, 🆘 problem reports ------
  // Everything comes from @Utdreg_bot through utd/state; its runs go on there (questions and results in Telegram and the
  // Inbox), so while one runs the list is drawn again every 8 s (not while you type or a dialog is open).
  st.utd = { chip: "approvals", focus: null, timer: null, site: {} };
  var UTD_CHIPS = [["approvals", "Approvals"], ["orders", "Pending orders"], ["problems", "Problems"], ["recent", "Recent"]];
  function utdOpen(ref) {   // "Open in Work" from an Inbox item (renewal:12, registration:3, problem:4, utdorder:55)
    var p = ref.split(":");
    st.utd.chip = { renewal: "approvals", registration: "approvals", problem: "problems", utdorder: "orders" }[p[0]] || "approvals";
    st.utd.focus = (p[0] === "utdorder" ? "uorder-" : p[0] === "problem" ? "uprob-" : (p[0] === "renewal" ? "urnw-" : "ureg-")) + p[1];
    st.work.order = null; st.work.customer = null; st.work.seg = "utd"; st.tab = "work"; screenReady();
  }
  function utdQuiet() {   // nothing would be lost by drawing the list again
    var a = document.activeElement, list = document.getElementById("workList");
    if (document.hidden || document.querySelector(".overlay")) return false;
    if (a && /^(TEXTAREA|SELECT|INPUT)$/.test(a.tagName) && list && list.contains(a)) return false;
    if (Date.now() - (st.utd.changedAt || 0) < 30000) return false;   // a website just chosen: let him act first
    return !Array.prototype.some.call(list ? list.querySelectorAll("textarea") : [], function (t) { return t.value.trim(); });
  }
  function utdLater() {
    clearTimeout(st.utd.timer);
    st.utd.timer = setTimeout(function again() {
      if (st.tab !== "work" || st.work.seg !== "utd" || st.work.order) return;
      if (!utdQuiet()) { st.utd.timer = setTimeout(again, 8000); return; }
      screenWork();
    }, 8000);
  }
  async function workUtd(list, box) {
    clearTimeout(st.utd.timer);
    var u = st.utd, r = await api("GET", "utd/state" + (u.chip === "problems" && u.closed ? "?closed=1" : ""));
    if (st.tab !== "work" || st.work.seg !== "utd") return;
    list.textContent = "";
    if (!r.ok) { list.appendChild(msg("err", r.error || "@Utdreg_bot isn't answering; use Telegram.")); return; }
    var c = r.counts || {}, seg = h("div", { class: "seg wseg" });
    UTD_CHIPS.forEach(function (p) {
      var n = { approvals: c.approvals, orders: c.orders, problems: c.problems }[p[0]];
      var b = h("button", { type: "button", class: u.chip === p[0] ? "on" : "", text: p[1] + (n ? " · " + n : "") });
      b.addEventListener("click", function () { u.chip = p[0]; u.focus = null; screenWork(); });
      seg.appendChild(b);
    });
    list.appendChild(seg);
    if (r.busy) list.appendChild(msg("warn", "⏳ An automation is running in @Utdreg_bot right now."));
    var rows = [];
    if (u.chip === "approvals") {
      rows = (r.renewals || []).concat(r.registrations || []).sort(function (a, b) { return utdRank(a) - utdRank(b) || (a.updated_at < b.updated_at ? 1 : a.updated_at > b.updated_at ? -1 : b.id - a.id); });
      rows.forEach(function (x) { list.appendChild(utdCard(x, r, box)); });
      if (!rows.length) list.appendChild(h("div", { class: "card empty" }, [h("p", { class: "muted", text: "Nothing waits for your approval. 🎉" })]));
    } else if (u.chip === "orders") {
      (r.orders || []).forEach(function (o) { list.appendChild(utdOrderCard(o, r, box)); });
      if (!(r.orders || []).length) list.appendChild(h("div", { class: "card empty" }, [h("p", { class: "muted", text: "No pending orders. 🎉" })]));
    } else if (u.chip === "problems") {
      (r.problems || []).forEach(function (p) { list.appendChild(utdProblemCard(p, r, box)); });
      if (!(r.problems || []).length) list.appendChild(h("div", { class: "card empty" }, [h("p", { class: "muted", text: "No open problem reports. 🎉" })]));
      var cl = h("button", { class: "btn line small more", type: "button", text: u.closed ? "Hide closed reports" : "Closed reports" });
      cl.addEventListener("click", function () { u.closed = !u.closed; screenWork(); });
      list.appendChild(cl);
      (r.closed_problems || []).forEach(function (p) { list.appendChild(utdProblemCard(p, r, box)); });
    } else {
      rows = r.recent || [];
      rows.forEach(function (x) { list.appendChild(utdCard(x, r, box, true)); });
    }
    if (u.focus) { focusCard(u.focus); u.focus = null; }
    var running = rows.some(function (x) { return x.status === "running"; }) || (r.renewals || []).concat(r.registrations || []).some(function (x) { return x.status === "running"; });
    if (running || r.busy) utdLater();
  }
  function utdRank(x) { return { awaiting_approval: 0, running: 1, completed: 2, requested: 3, new: 3, failed: 4 }[x.status] || 5; }
  function utdStatusClass(s) {
    return { awaiting_approval: "unresolved", running: "awaiting_confirmation", completed: "resolved", failed: "rejected", declined: "rejected",
      open: "unresolved", resolved: "resolved", ignored: "rejected", pending: "unresolved", started: "awaiting_confirmation" }[s] || "missing";
  }
  function utdMore(kind, id, holder) {   // the 📑 Uni / 🗑 lines, asked live (slow: only when tapped)
    var b = h("button", { class: "btn line small", type: "button", text: "More" });
    b.addEventListener("click", async function () {
      var old = holder.querySelector(".udetail");
      if (old) { old.remove(); b.textContent = "More"; return; }
      busy(b, true); var x = await api("GET", "utd/detail?kind=" + kind + "&id=" + id); busy(b, false);
      holder.appendChild(x && x.ok ? h("pre", { class: "itext udetail", text: x.text || "Nothing more to show." }) : msg("err", (x && x.error) || "Couldn't load."));
      b.textContent = "Less";
    });
    return b;
  }
  function utdCard(x, r, box, compact) {   // a renewal (R) or registration (N)
    var ren = x.kind === "renewal", pic = h("div"), acts = h("div", { class: "stack" }), extra = h("div");
    var btns = [];
    if (x.has_shot) btns.push(picButton("🖼 Result screenshot", "utd/shot?kind=" + (ren ? "result" : "regresult") + "&id=" + x.id, pic));
    if (x.has_request_photo) btns.push(picButton("🖼 Customer's screenshot", "utd/shot?kind=request&id=" + x.id, pic));
    if (ren) btns.push(utdMore("renewal", x.id, extra));
    var card = h("section", { class: "card stack wcard", id: (ren ? "urnw-" : "ureg-") + x.id }, [
      h("div", { class: "whead" }, [h("b", { text: (ren ? "🔄 " : "🆕 ") + x.number + " · " + (x.user || "?") }),
        h("span", { class: "chip st-" + utdStatusClass(x.status), text: x.status_label })]),
      h("pre", { class: "itext", text: x.text }), extra, btns.length ? h("div", { class: "row" }, btns) : null, pic, acts]);
    if (!compact) utdActions(x, r, acts, box);
    return card;
  }
  // one button of a form: its own idem (a new one after a final answer that isn't a success), drawn again after
  // keepOn504: a 🆘 answer that timed out keeps its idem, so trying again can't send it twice (review L2)
  function utdButton(cls, label, run, keepOn504) {
    var b = h("button", { class: "btn " + cls, type: "button", text: label }), key = idem();
    b.addEventListener("click", async function () {
      var x = await run(b, key);
      if (retryable(x) && !(keepOn504 && x.status === 504)) key = idem();
      if (redraws(x)) screenWork();
    });
    return b;
  }
  function utdActions(x, r, acts, box) {
    var ren = x.kind === "renewal", can = r.can || {}, route = ren ? "utd/renewal" : "utd/registration", row = h("div", { class: "wacts" });
    function decide(action, extra, stepup) {
      return function (b, key) { return act(b, route, Object.assign({ id: x.id, action: action, expect: x.status, idem: key }, extra || {}), box, stepup); };
    }
    if (x.status === "running") acts.appendChild(h("p", { class: "muted small", text: "▶️ Running… a question (reload, code) comes in Telegram." }));
    if (x.hand_made) { acts.appendChild(h("p", { class: "muted small", text: "Made by hand in Telegram (no order): decide it there." })); return; }
    if (can.utdapprove && x.status === "awaiting_approval") {
      if (x.superseded) acts.appendChild(msg("warn", "⚠️ Superseded: its order was asked for its details again after " + x.number + " was started."));
      else if (!x.last_ok) {
        acts.appendChild(msg("warn", "⚠️ The last run didn't succeed: check the screenshot before approving."));
        row.appendChild(utdButton("gold", "✅ Approve anyway and deliver", function (b, key) {
          if (!confirm("The last run of " + x.number + " didn't succeed. Approve anyway and deliver it to the customer?")) return null;
          return decide("approve", { force: true }, true)(b, key);
        }));
      } else {
        row.appendChild(utdButton("gold", "✅ Approve and deliver", function (b, key) {
          if (!confirm("Approve " + x.number + " (" + (x.user || "?") + ")" + (x.fulfilment_id ? " and deliver it to the customer" : "") + "?")) return null;
          return decide("approve", null, true)(b, key);
        }));
      }
      row.appendChild(utdButton("red", "❌ Failed", function (b, key) {
        if (!confirm("Mark " + x.number + " as failed? Nothing is sent to the customer.")) return null;
        return decide("fail")(b, key);
      }));
    }
    if (can.utdapprove && ren && x.status === "requested") {
      row.appendChild(utdButton("line", "✋ Not this way", function (b, key) {
        if (!confirm(x.number + " won't be done through the automation. Go on?")) return null;
        return decide("decline")(b, key);
      }));
    }
    if (can.utdapprove && x.status === "completed" && x.fulfilment_id && x.delivery_status !== "delivered" && !x.superseded) {
      acts.appendChild(msg("warn", "⚠️ Not delivered to the customer yet."));
      row.appendChild(utdButton("gold", "🔁 Deliver again", decide("deliver", null, true)));
    }
    if (row.children.length) acts.appendChild(row);
    utdRunRow(x, r, acts, box);
  }
  // ▶️ Start / 🔁 Run again on a chosen site (fresh check); 🗑 a deleted subscription is asked first ("Run it anyway?")
  // the website chosen on a card is kept across the 8 s redraws (review M3)
  function utdSites(r, kind, pick, cardKey) {
    var sites = (r.sites || {})[kind === "registration" ? "register" : "renew"] || [];
    var sel = h("select", { "aria-label": "Website" }, sites.map(function (s) { return h("option", { value: String(s.id), text: "🌐 " + s.label }); }));
    var kept = Number(st.utd.site[cardKey]);
    if (kept && sites.some(function (s) { return s.id === kept; })) sel.value = String(kept);
    else if (pick && sites.some(function (s) { return s.id === pick; })) sel.value = String(pick);
    sel.addEventListener("change", function () { st.utd.site[cardKey] = sel.value; st.utd.changedAt = Date.now(); });
    return sites.length ? sel : null;
  }
  async function utdRun(b, key, route, body, box) {
    var x = await act(b, route, Object.assign({}, body, { idem: key }), box, true);
    if (x && x.status === 409 && x.code === "deleted" && confirm((x.banner || "This subscription was deleted.") + "\n\nRun it anyway?")) {
      x = await act(b, route, Object.assign({}, body, { idem: idem(), deleted_ok: true }), box, true);
    }
    return x;
  }
  function utdRunRow(x, r, acts, box) {
    if (!(r.can || {}).utdrun || ["requested", "new", "awaiting_approval", "failed"].indexOf(x.status) < 0) return;
    var sel = utdSites(r, x.kind, x.site_id, x.kind + ":" + x.id);
    if (!sel) { acts.appendChild(h("p", { class: "muted small", text: "No website can run this yet (record one in Telegram first)." })); return; }
    var first = x.status === "requested" || x.status === "new";
    acts.appendChild(h("div", { class: "row" }, [sel, utdButton(first ? "em" : "line", first ? "▶️ Start" : "🔁 Run again", function (b, key) {
      return utdRun(b, key, x.kind === "renewal" ? "utd/renewal" : "utd/registration", { id: x.id, action: "run", site_id: Number(sel.value) }, box);
    })]));
  }
  function utdOrderCard(o, r, box) {
    var extra = h("div"), acts = h("div", { class: "stack" }), btns = [utdMore("order", o.fid, extra)];
    if (o.linked) {
      var go = h("button", { class: "btn line small", type: "button", text: "Started as " + o.linked.number + " (" + o.linked.status.replace(/_/g, " ") + ")" });
      go.addEventListener("click", function () { utdOpen(o.linked.kind + ":" + o.linked.id); });
      btns.push(go);
    }
    var card = h("section", { class: "card stack wcard", id: "uorder-" + o.fid }, [
      h("div", { class: "whead" }, [h("b", { text: "📥 Order #" + o.order_id + " · " + (o.kind === "new" ? "🆕 New account" : "🔄 Renewal") }),
        h("span", { class: "chip st-" + utdStatusClass(o.status), text: { pending: "Not started", started: "▶️ Started", waiting: "⌛ Asked again" }[o.status] || o.status })]),
      h("pre", { class: "itext", text: o.text }), extra, h("div", { class: "row" }, btns), acts]);
    utdOrderActions(o, r, acts, box);
    return card;
  }
  function utdOrderActions(o, r, acts, box) {
    if (o.status === "waiting") acts.appendChild(h("p", { class: "muted small", text: "⌛ The customer is being asked for the details again." }));
    if (!(r.can || {}).utdrun) return;
    var busyLink = o.linked && (o.linked.status === "running" || o.linked.status === "awaiting_approval" || o.linked.status === "completed");
    if ((o.status === "pending" || o.status === "started") && !busyLink) {
      var sel = utdSites(r, o.kind === "new" ? "registration" : "renewal", null, "order:" + o.fid);
      if (sel) acts.appendChild(h("div", { class: "row" }, [sel, utdButton("em", o.linked ? "▶️ Run " + o.linked.number : "▶️ Start", function (b, key) {
        return utdRun(b, key, "utd/order", { fid: o.fid, action: "start", site_id: Number(sel.value) }, box);
      })]));
      else acts.appendChild(h("p", { class: "muted small", text: "No website can run this yet (record one in Telegram first)." }));
    }
    if (o.status === "pending" || o.status === "started" || o.status === "waiting") {
      acts.appendChild(h("div", { class: "wacts" }, [utdButton("line", "✋ Dismiss (deliver it yourself)", function (b, key) {
        if (!confirm("Remove order #" + o.order_id + " from @Utdreg_bot's pending orders? You deliver it from the shop yourself.")) return null;
        return act(b, "utd/order", { fid: o.fid, action: "dismiss", idem: key }, box);
      })]));
    }
  }
  function utdProblemCard(p, r, box) {
    var pic = h("div"), extra = h("div"), acts = h("div", { class: "stack" }), btns = [];
    if (p.has_shot) btns.push(picButton("🖼 Customer's screenshot", "utd/shot?kind=problem&id=" + p.id, pic));
    btns.push(utdMore("problem", p.id, extra));
    if (p.renewal) {
      var go = h("button", { class: "btn line small", type: "button", text: "Renewal " + p.renewal.number + " (" + p.renewal.status.replace(/_/g, " ") + ")" });
      go.addEventListener("click", function () { utdOpen("renewal:" + p.renewal.id); });
      btns.push(go);
    }
    var card = h("section", { class: "card stack wcard", id: "uprob-" + p.id }, [
      h("div", { class: "whead" }, [h("b", { text: "🆘 " + p.number + " · " + (p.user || "?") }), h("span", { class: "chip st-" + utdStatusClass(p.status), text: p.status_label })]),
      h("pre", { class: "itext", text: p.text }), extra, h("div", { class: "row" }, btns), pic, acts]);
    if (p.status === "open") utdProblemActions(p, r, acts, box);
    return card;
  }
  function utdProblemActions(p, r, acts, box) {
    if (!(r.can || {}).utdproblem) return;
    if (p.password) {   // the password the customer changed to, in full (owner, 9 Dec 2026)
      var pwv = h("span", { class: "ureveal", text: p.password });
      acts.appendChild(h("div", { class: "row upw" }, [h("span", { text: "🔑 New password:" }), pwv, copyButton(p.password, pwv, "📋 Copy", "Copy password")]));
    }
    var tpl = h("select", { "aria-label": "Template" }, [h("option", { value: "", text: "Templates…" })].concat((r.templates || []).map(function (t, i) {
      return h("option", { value: String(i), text: t.name });
    })));
    var ta = textBox("Message to the customer (the shop sends it on their ticket)", r.text_max || 2000);
    tpl.addEventListener("change", function () { var t = (r.templates || [])[Number(tpl.value)]; if (t) { ta.value = t.text; ta.focus(); } });
    function answer(resolve, text) {
      return function (b, key) {
        var body = text || ta.value;
        if (!body.trim()) { ta.focus(); return null; }
        if (resolve && !confirm("Send this to " + (p.user || "the customer") + " and close " + p.number + " (and its shop ticket)?")) return null;
        return act(b, "utd/problem", { id: p.id, action: "answer", text: body, resolve: resolve, idem: key }, box);
      };
    }
    function close(action, q) {
      return function (b, key) { if (!confirm(q)) return null; return act(b, "utd/problem", { id: p.id, action: action, idem: key }, box); };
    }
    var renew = utdButton("line", "🔄 Renew now", function (b, key) {
      return act(b, "utd/problem", { id: p.id, action: "renew", idem: key }, box).then(function (x) {
        if (x && x.ok && x.renewal) { st.utd.chip = "approvals"; st.utd.focus = "urnw-" + x.renewal; }
        return x;
      });
    });
    acts.appendChild(tpl); acts.appendChild(ta);
    acts.appendChild(h("div", { class: "wacts" }, [utdButton("em", "✉️ Send", answer(false), true), utdButton("em", "✉️ Send and resolve", answer(true), true)]));
    acts.appendChild(h("div", { class: "wacts" }, [
      utdButton("gold", "✅ Renewed: tell the customer and close", answer(true, r.renewed_text || ""), true), renew,
      utdButton("line", "✅ Resolved (no message)", close("done", "Close " + p.number + " without a message to the customer?"), true),
      utdButton("line", "❌ Not ours / ignore", close("ignore", "Close " + p.number + " as not ours (no message)?"), true)]));
  }

  // find a customer
  async function workCustomers(list, box) {
    var w = st.work;
    if (w.customer) return customerDetail(list, box, w.customer);
    var search = h("input", { type: "text", placeholder: "Telegram ID or @username", value: w.q, "aria-label": "Find a customer", maxlength: "64" });
    var res = h("div", { class: "inbox" });
    list.textContent = ""; list.appendChild(search); list.appendChild(res);
    var timer;
    async function run() {
      w.q = search.value.trim();
      if (!w.q) { res.textContent = ""; return; }
      var r = await api("GET", "shop/customers?q=" + encodeURIComponent(w.q));
      if (st.tab !== "work" || w.seg !== "customers" || w.q !== search.value.trim()) return;
      res.textContent = "";
      if (!r.ok) { res.appendChild(msg("err", r.error)); return; }
      if (!r.customers.length) { res.appendChild(h("p", { class: "muted", text: "No customer found." })); return; }
      r.customers.forEach(function (c) {
        var b = h("button", { type: "button", class: "ihead card" }, [h("span", { class: "imain" }, [h("b", { text: (c.username ? "@" + c.username : "ID " + c.user_id) }),
          h("span", { class: "muted small", text: "ID " + c.user_id + " · " + num(c.orders) + " paid orders · " + money(c.spent) + " · " + num(c.credits) + " credits" + (c.last_seen ? " · seen " + c.last_seen : "") })])]);
        b.addEventListener("click", function () { w.customer = c.user_id; screenWork(); });
        res.appendChild(b);
      });
    }
    search.addEventListener("input", function () { clearTimeout(timer); timer = setTimeout(run, 350); });
    search.focus();
    if (w.q) run();
  }
  async function customerDetail(list, box, uid) {
    var w = st.work, back = h("button", { class: "btn line small", type: "button", text: "← Search" });
    back.addEventListener("click", function () { w.customer = null; screenWork(); });
    var r = await api("GET", "shop/customer?id=" + uid);
    if (st.tab !== "work" || w.customer !== uid) return;
    list.textContent = ""; list.appendChild(h("div", { class: "row" }, [back]));
    if (!r.ok) { list.appendChild(msg("err", r.error)); return; }
    var c = r.customer, pvb = null;
    if (MAPanel.previewCustomer) {   // 👁 the Shop tab's preview as this customer (G11)
      pvb = h("button", { class: "btn line small", type: "button", text: "👁 Preview as this customer" });
      pvb.addEventListener("click", function () { MAPanel.previewCustomer(c.user_id, c.username ? "@" + c.username : "ID " + c.user_id); });
    }
    list.appendChild(h("section", { class: "card stack" }, [h("h2", { text: (c.username ? "@" + c.username : "Customer") + " · ID " + c.user_id }),
      kv([["Paid orders", num(c.orders)], ["Spent", money(c.spent)], ["Credits", num(c.credits) + " (" + money(c.credits_usd) + ")"],
        ["First seen · last seen", c.seen ? c.seen.first + " · " + c.seen.last : "–"]]), pvb]));
    if (r.orders.length) {
      var ol = h("ul", { class: "mini" });
      r.orders.forEach(function (o) {
        var b = h("button", { class: "linkish", type: "button", text: "#" + o.order_id + " · " + o.items.join(", ") });
        b.addEventListener("click", function () { w.order = o.order_id; screenWork(); });
        ol.appendChild(h("li", null, [b, h("span", { text: money(o.total) + " · " + o.status.replace(/_/g, " ") })]));
      });
      list.appendChild(h("section", { class: "card" }, [h("h2", { text: "Orders" }), ol]));
    }
    [["pending", "Waiting"], ["delivered", "Delivered units"]].forEach(function (p) {
      var units = c[p[0]] || [];
      if (!units.length) return;
      list.appendChild(h("section", { class: "card stack" }, [h("h2", { text: p[1] })].concat(units.map(function (u) {
        return h("div", { class: "unit" }, [h("b", { text: u.name + " · #" + u.order_id + (u.label ? " · " + u.label : "") }), textCopy(u.info || "", null, (u.info || "").indexOf(":") < 0)]);   // "(no details collected)": nothing to copy
      }))));
    });
    if (r.deliveries.length) {
      list.appendChild(h("section", { class: "card stack" }, [h("h2", { text: "Deliveries" })].concat(r.deliveries.map(function (d) {
        return h("div", { class: "unit", id: "cdel-" + d.id }, [h("b", { text: (d.name || "Delivery") + " · #" + d.order_id + " · " + d.at }), textCopy(d.text),
          d.serial ? imdSerialBox(d, box) : null]);
      }))));
    }
    var chat = h("div", { class: "thread" }), cb = h("button", { class: "btn line small", type: "button", text: "Show the chat" });
    cb.addEventListener("click", async function () {
      busy(cb, true); var c2 = await api("GET", "shop/customer/chat?id=" + uid + "&limit=100"); busy(cb, false);
      chat.textContent = "";
      if (!c2.ok) { chat.appendChild(msg("err", c2.error)); return; }
      if (!c2.chat.length) chat.appendChild(h("p", { class: "muted small", text: "No chat kept." }));
      c2.chat.forEach(function (m) {
        chat.appendChild(h("div", { class: "tmsg " + (m.direction === "customer" ? "in" : "out") }, [h("pre", { class: "itext", text: m.body }), h("span", { class: "muted small", text: m.at })]));
      });
      cb.hidden = true;
    });
    list.appendChild(h("section", { class: "card stack" }, [h("h2", { text: "Chat with the bot" }), cb, chat]));
  }
  // 🔒 The iMD serial(s) a delivered unit used (9 Dec 2026): admin only, never in anything the customer gets. ✏️ corrects it.
  // Shared as MAPanel.imdSerialBox (Customers here, Orders → Delivered in orders.js); d = {fid, serial}.
  function imdSerialBox(d, box) {
    var wrap = h("div", { class: "adminonly" });
    function show() {
      var s = d.serial || {}, codes = s.codes || [];
      var edit = h("button", { class: "btn line small", type: "button", text: "✏️ Edit" });
      edit.addEventListener("click", form);
      wrap.textContent = "";
      wrap.appendChild(h("b", { text: "🔒 Admin only · not shown to the customer" }));
      var sc = h("code", { text: "Serial: " + (codes.length ? codes.join(" + ") : s.saved ? "saved (open it again to see it)" : "none on file") });
      wrap.appendChild(h("div", { class: "row" }, [sc, codes.length ? copyButton(codes.join(" + "), sc, "📋 Copy", "Copy serial") : null, edit]));
      var note = s.source === "order" ? (s.ambiguous ? "The order's serials: it has several iMD units, so not all may be this one." : "From the order's used serials.") : (s.edited ? "Edited by the admin." : "");
      if (note) wrap.appendChild(h("span", { class: "muted small", text: note }));
    }
    function form() {
      var inp = h("input", { type: "text", maxlength: "81", "aria-label": "Serial", value: ((d.serial || {}).codes || []).join(",") });
      var save = h("button", { class: "btn gold small", type: "button", text: "Save" }), cancel = h("button", { class: "btn line small", type: "button", text: "Cancel" });
      var err = h("div"), key = idem();
      cancel.addEventListener("click", show);
      save.addEventListener("click", async function () {
        var v = inp.value.trim(), parts = v.split(",").map(function (x) { return x.trim(); });
        if (!v || parts.length > 2 || parts.some(function (x) { return !x || /\s/.test(x) || x.length > 40; })) { setMsg(err, "err", "One word of at most 40 characters (two at most, comma-separated)."); return; }
        busy(save, true);
        var r = await withStepUp(function () { return api("POST", "shop/delivery/imd_serial", { fid: d.fid, serial: parts.join(","), idem: key }); });
        busy(save, false);
        if (!r || !r.ok) { if (!r || r.code !== "stepup") setMsg(err, "err", (r && r.error) || "Could not save."); return; }
        d.serial = r.serial || { saved: true }; show();   // a replay answers without the serial: "Saved", no codes invented
        if (r.note) setMsg(box, "warn", r.note);
      });
      wrap.textContent = "";
      wrap.appendChild(h("b", { text: "🔒 Admin only · ✏️ Serial" }));
      wrap.appendChild(inp); wrap.appendChild(err);
      wrap.appendChild(h("div", { class: "row" }, [save, cancel]));
    }
    show();
    return wrap;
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
    if (st.stage === "ready") { refreshBadge(); refreshWorkBadge(); if (deepRoute()) return; return screenReady(); }
    if (!s.ok && s.status !== 200) { show(h("div", { class: "card narrow" }, [msg("err", s.error || "The panel isn't available.")])); return; }
    return screenLogin(s);
  }
  // 🔔 deep links (owner, 11 Dec 2026): a tapped notification opens /admin#work/order/612, #orders/pending/612,
  // #work/tickets/7, #work/chat, #work/utd/problem:4, #shop/stock, #inbox, #security. Kept through the sign-in (also
  // Telegram's round trip and the trusted device's automatic one) in sessionStorage, routed once the panel is ready.
  var DEEP = /^(work\/order\/\d{1,9}|orders\/pending(\/\d{1,9})?|work\/tickets\/\d{1,9}|work\/chat|work\/utd\/(renewal|registration|problem|utdorder):\d{1,9}|shop\/stock|shop\/cw|coworkers(\/(\d{1,9}|prices))?|toolkit|inbox|security)$/;
  function keepDeep(hash) {
    if (!DEEP.test(hash || "")) return false;
    try { sessionStorage.setItem("ma_deep", hash); } catch (e) { /* private mode */ }
    return true;
  }
  if (keepDeep(location.hash.slice(1))) history.replaceState(null, "", "/admin");
  function deepRoute(hash) {
    if (!hash) { try { hash = sessionStorage.getItem("ma_deep"); sessionStorage.removeItem("ma_deep"); } catch (e) { hash = null; } }
    if (!hash || !DEEP.test(hash) || st.stage !== "ready") return false;
    var p = hash.split("/");
    st.work.order = null; st.work.customer = null;
    if (p[0] === "work" && p[1] === "order") { st.work.order = Number(p[2]); st.tab = "work"; }
    else if (p[0] === "work" && p[1] === "tickets") { st.work.seg = "tickets"; st.work.tstatus = "unresolved"; st.work.focus = Number(p[2]); st.tab = "work"; }
    else if (p[0] === "work" && p[1] === "chat") { st.work.seg = "chat"; st.tab = "work"; }
    else if (p[0] === "work" && p[1] === "utd") { utdOpen(p[2]); return true; }
    else if (p[0] === "orders") { st.tab = MAPanel.tabs.orders ? "orders" : "work"; if (p[2] && !MAPanel.tabs.orders) st.work.order = Number(p[2]); }
    else if (p[0] === "shop" && p[1] === "cw" && MAPanel.openCoworkers) { MAPanel.openCoworkers("prices"); return true; }   // moved (G16)
    else if (p[0] === "shop") { MAPanel.openStock(); return true; }
    else if (p[0] === "coworkers" && MAPanel.openCoworkers) { MAPanel.openCoworkers(p[1] || null); return true; }
    else st.tab = p[0];
    screenReady();
    return true;
  }
  window.addEventListener("hashchange", function () {
    var hsh = location.hash.slice(1);
    if (keepDeep(hsh)) { history.replaceState(null, "", "/admin"); if (st.stage === "ready") deepRoute(); }
  });
  if (navigator.serviceWorker) navigator.serviceWorker.addEventListener("message", function (e) {   // a tapped notification
    var hsh = e.data && typeof e.data.deep === "string" ? e.data.deep : "";
    if (keepDeep(hsh) && st.stage === "ready") deepRoute();
  });
  // the helpers other tab files use (shop.js, G11); they add themselves to MAPanel.tabs
  var MAPanel = window.MAPanel = { h: h, api: api, act: act, withStepUp: withStepUp, show: show, msg: msg, setMsg: setMsg,
    money: money, num: num, when: when, stepUp: stepUp, guessDevice: guessDevice, deepRoute: deepRoute, idem: idem, kv: kv, busy: busy, cmdWait: cmdWait, st: st, tabs: {}, copyButton: copyButton, kvCopy: kvCopy, textCopy: textCopy, imdSerialBox: imdSerialBox,
    rangeBar: rangeBar, renderStats: function (body, card, d) { renderStats(body, card, d); }, dlong: dlong, dshort: dshort, fmt: fmt, statsAnswer: statsAnswer, dashAnswer: dashAnswer,
    screenReady: function () { screenReady(); }, refreshBadges: function () { refreshWorkBadge(); },
    openStock: function () { if (MAPanel.shopUi) MAPanel.shopUi.S.seg = "stock"; st.tab = "shop"; screenReady(); } };
  document.getElementById("logout").addEventListener("click", async function () { await api("POST", "logout"); st.noAuto = true; start(); });
  document.querySelectorAll("#tabs button, #tkTop").forEach(function (b) {
    b.addEventListener("click", function () { st.tab = b.getAttribute("data-tab"); screenReady(); });
  });
  start();
})();
