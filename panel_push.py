"""🔔 Phone notifications for the owner's admin panel (owner, 10–11 Dec 2026: "whenever there is a payment i need to
approve or a chat i need to reply to i get a notification on my phone from the website"; MAP G1 / G6 / G7).

Standard Web Push (RFC 8030 / 8291 aes128gcm / 8292 VAPID), written with `cryptography` (no new dependency):
- the VAPID key pair is made once and kept in the panel's own `admin_panel.db` (panel_meta `push_vapid`; the private key
  AES-GCM-encrypted with a key from ADMIN_PANEL_SECRET, like the authenticator's secret; never logged or audited). A
  changed ADMIN_PANEL_SECRET makes a new pair and drops the old subscriptions (they were made for the old key);
- subscriptions (`panel_push_subs`, at most MAX_SUBS, the oldest dropped) are encrypted the same way, bound to the
  device (label, "iPhone · Safari", the trusted device and the sign-in that made them) and removed with the same revoke
  paths as the trusted devices (admin_panel.push_drop), and when the push service answers 404 / 410;
- triggers: one central hook, admin_panel.inbox_add (every bot's message to the owner, also kept in 📥 Inbox): a new
  unread item the owner must act on (classify()) is pushed once per item, bursts collapsed (a per-item cooldown, a
  short debounce for chats, the notification `tag`). What the owner did himself is never an Inbox item, so never a push;
- payloads carry only the kind, the order / item number, the amount and a customer's first name (or "a customer"):
  never a password, credential, payment detail or message text. Tapping opens /admin#<route> (panel.js routes it after
  the sign-in, also the automatic one on a trusted device).
The service worker (/admin/sw.js, scope /admin) and the web app manifest are served only on the admin host.
Switch: `push` in ADMIN_PANEL_ACTIONS (default on). Works while 🔒 Lock Telegram admin is on (it's the panel).
"""
import asyncio
import base64
import hashlib
import json
import logging
import os
import re
import secrets
import sqlite3
import struct
import time
from urllib.parse import urlsplit

import admin_panel as ap
from admin_panel import PanelError, _j, route

logger = logging.getLogger(__name__)

MAX_SUBS = 10
TTL = 24 * 3600
VAPID_META = "push_vapid"
KINDS_META = "push_kinds"
# the toggles in Security → 🔔 Notifications (all on by default), in the order shown
KINDS = (("payment", "💳 Payments and receipts to approve"),
         ("chat", "💬 Customers waiting for a reply (shop bot chat, chatbot hand-overs, website chat)"),
         ("problem", "🆘 Problem reports (@Utdreg_bot)"),
         ("ticket", "🎫 Support tickets"),
         ("deliver", "📤 Orders to deliver"),
         ("renewal", "🔄 Renewals and registrations to approve (@Utdreg_bot)"),
         ("stock", "📦 Low stock"))
KIND_KEYS = tuple(k for k, _ in KINDS)
# a push per item at most once in this window (a repeated alert about the same order / chat / report stays quiet) ...
COOLDOWN = {"payment": 30 * 60, "chat": 5 * 60, "problem": 6 * 3600, "ticket": 30 * 60, "deliver": 6 * 3600,
            "renewal": 6 * 3600, "stock": 6 * 3600, "test": 0}
# ... and it waits this long first, so a burst (5 messages in a chat, a receipt album and its review) gives one push
DEBOUNCE = {"chat": 20.0, "payment": 3.0}
DEBOUNCE_DEFAULT = 2.0
# the push services the browsers use (contacted from the server only); anything else is refused at subscribe
PUSH_HOSTS = ("fcm.googleapis.com", "android.googleapis.com", "push.apple.com", "push.services.mozilla.com",
              "notify.windows.com")
_B64URL = re.compile(r"[A-Za-z0-9_-]+={0,2}")
_SENT: dict = {}        # key -> time of its last push (the cooldown)
_PENDING: dict = {}     # key -> {"kind", "payload", "n"} waiting for its debounce
_TASKS: set = set()
_HTTP = {"s": None}


def _env_float(name: str, default: float) -> float:
    try:
        return float(os.environ.get(name) or default)
    except ValueError:
        return default


def push_on() -> bool:
    return "push" in ap.shop_actions_on()


def _test_prefixes() -> tuple:
    """Tests only (never set on Railway): extra endpoint prefixes allowed, e.g. a local fake push service."""
    return tuple(p.strip() for p in (os.environ.get("ADMIN_PANEL_PUSH_TEST_ENDPOINTS") or "").split(",") if p.strip())


def _b64u(data: bytes) -> str:
    return base64.urlsafe_b64encode(data).rstrip(b"=").decode()


def _unb64u(text: str) -> bytes:
    text = str(text or "").strip()
    if not _B64URL.fullmatch(text):
        raise ValueError("b64")
    return base64.urlsafe_b64decode(text.rstrip("=") + "=" * (-len(text.rstrip("=")) % 4))


# --- encryption at rest ---------------------------------------------------------------------------------------------

def _aes():
    from cryptography.hazmat.primitives.ciphers.aead import AESGCM
    return AESGCM(hashlib.sha256(b"admin-panel-push:" + ap._secret().encode()).digest())


def _enc(data: bytes, aad: bytes) -> str:
    nonce = secrets.token_bytes(12)
    return base64.b64encode(nonce + _aes().encrypt(nonce, data, aad)).decode()


def _dec(text: str, aad: bytes) -> bytes:
    raw = base64.b64decode(text)
    return _aes().decrypt(raw[:12], raw[12:], aad)


# --- VAPID (RFC 8292) -----------------------------------------------------------------------------------------------

def _vapid():
    """(private key object, public key as base64url of the uncompressed point). Made once; a key that no longer
    decrypts (ADMIN_PANEL_SECRET changed) is replaced and the subscriptions made for it are dropped."""
    from cryptography.hazmat.primitives import serialization
    from cryptography.hazmat.primitives.asymmetric import ec
    raw = ap._meta_get(VAPID_META)
    if raw:
        try:
            rec = json.loads(raw)
            der = _dec(rec["priv"], b"vapid")
            key = serialization.load_der_private_key(der, password=None)
            return key, rec["pub"]
        except Exception:
            logger.warning("panel push: the stored VAPID key can't be read (ADMIN_PANEL_SECRET changed?): a new one is "
                           "made and the old subscriptions are dropped")
            ap.push_drop("new VAPID key", every=True)
    key = ec.generate_private_key(ec.SECP256R1())
    der = key.private_bytes(serialization.Encoding.DER, serialization.PrivateFormat.PKCS8,
                            serialization.NoEncryption())
    pub = _b64u(key.public_key().public_bytes(serialization.Encoding.X962,
                                              serialization.PublicFormat.UncompressedPoint))
    ap._meta_set(VAPID_META, json.dumps({"pub": pub, "priv": _enc(der, b"vapid"), "at": time.time()}))
    return key, pub


def _vapid_header(endpoint: str) -> str:
    from cryptography.hazmat.primitives import hashes
    from cryptography.hazmat.primitives.asymmetric import ec
    from cryptography.hazmat.primitives.asymmetric.utils import decode_dss_signature
    key, pub = _vapid()
    u = urlsplit(endpoint)
    port = u.port
    # the push service's origin (RFC 8292 §2): no default port, as the browser's origin has none
    aud = f"{u.scheme}://{u.hostname}" + (f":{port}" if port and port != {"https": 443, "http": 80}.get(u.scheme) else "")
    head = _b64u(json.dumps({"typ": "JWT", "alg": "ES256"}, separators=(",", ":")).encode())
    claims = _b64u(json.dumps({"aud": aud, "exp": int(time.time()) + 12 * 3600,
                               "sub": ap.origin() if ap.origin().startswith("https://") else
                               "https://admin.medicaccounts.app"}, separators=(",", ":")).encode())
    r, s = decode_dss_signature(key.sign(f"{head}.{claims}".encode(), ec.ECDSA(hashes.SHA256())))
    sig = _b64u(r.to_bytes(32, "big") + s.to_bytes(32, "big"))
    return f"vapid t={head}.{claims}.{sig}, k={pub}"


# --- message encryption (RFC 8291, aes128gcm) ------------------------------------------------------------------------

def _hkdf(salt: bytes, ikm: bytes, info: bytes, length: int) -> bytes:
    from cryptography.hazmat.primitives import hashes
    from cryptography.hazmat.primitives.kdf.hkdf import HKDF
    return HKDF(algorithm=hashes.SHA256(), length=length, salt=salt, info=info).derive(ikm)


def encrypt(payload: bytes, p256dh: str, auth: str) -> bytes:
    """The body of one push message for this subscription (one record, RFC 8188 aes128gcm)."""
    from cryptography.hazmat.primitives import serialization
    from cryptography.hazmat.primitives.asymmetric import ec
    from cryptography.hazmat.primitives.ciphers.aead import AESGCM
    ua_pub = _unb64u(p256dh)
    auth_secret = _unb64u(auth)
    ua_key = ec.EllipticCurvePublicKey.from_encoded_point(ec.SECP256R1(), ua_pub)
    as_key = ec.generate_private_key(ec.SECP256R1())
    as_pub = as_key.public_key().public_bytes(serialization.Encoding.X962, serialization.PublicFormat.UncompressedPoint)
    shared = as_key.exchange(ec.ECDH(), ua_key)
    ikm = _hkdf(auth_secret, shared, b"WebPush: info\x00" + ua_pub + as_pub, 32)
    salt = secrets.token_bytes(16)
    cek = _hkdf(salt, ikm, b"Content-Encoding: aes128gcm\x00", 16)
    nonce = _hkdf(salt, ikm, b"Content-Encoding: nonce\x00", 12)
    cipher = AESGCM(cek).encrypt(nonce, payload + b"\x02", None)
    return salt + struct.pack(">I", 4096) + bytes([len(as_pub)]) + as_pub + cipher


# --- subscriptions --------------------------------------------------------------------------------------------------

_HOST_RE = re.compile(r"[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?)+")


def _endpoint_ok(endpoint: str) -> bool:
    """Only https://<a push service's host>[:443]/... (review, 11 Dec 2026: a plain ASCII host name, nothing else in the
    authority, so the URL parser of aiohttp/yarl can't read another host out of it than this check does)."""
    if not isinstance(endpoint, str) or len(endpoint) > 1024 or not endpoint.isascii() or \
            any(c in endpoint for c in " \r\n\t\"'<>\\") or any(ord(c) < 0x20 or ord(c) == 0x7f for c in endpoint):
        return False
    try:
        u = urlsplit(endpoint)
        port = u.port
    except ValueError:
        return False
    if any(endpoint.startswith(p) for p in _test_prefixes()):
        return u.scheme in ("http", "https") and bool(u.hostname) and "@" not in u.netloc
    hostname = (u.hostname or "").rstrip(".")
    return u.scheme == "https" and port in (None, 443) and u.netloc.lower() in (u.hostname, f"{u.hostname}:443") and \
        bool(_HOST_RE.fullmatch(hostname)) and any(hostname == h or hostname.endswith("." + h) for h in PUSH_HOSTS)


def _service(host: str) -> str:
    """The push service's name for the audit (never the endpoint)."""
    for word, name in (("google", "Google (Chrome / Android)"), ("apple", "Apple (Safari / iPhone)"),
                       ("mozilla", "Mozilla (Firefox)"), ("windows", "Microsoft (Edge)")):
        if word in host:
            return name
    return "other"


def _subs() -> list:
    """Live subscriptions (decrypted); those of an ended trusted device are dropped on the way."""
    rows = ap._q("SELECT * FROM panel_push_subs ORDER BY id")
    live_trusts = {t["id"] for t in ap._trusted_list()}
    out = []
    for r in rows:
        if r["trust_id"] is not None and r["trust_id"] not in live_trusts:
            ap._x("DELETE FROM panel_push_subs WHERE id = ?", (r["id"],))
            ap.audit("push_removed", None, None, {"why": "trusted device ended", "count": 1, "sub": r["id"]})
            continue
        try:
            sub = json.loads(_dec(r["sub_enc"], b"push-sub"))
        except Exception:   # made under another ADMIN_PANEL_SECRET
            ap._x("DELETE FROM panel_push_subs WHERE id = ?", (r["id"],))
            ap.audit("push_removed", None, None, {"why": "unreadable", "count": 1, "sub": r["id"]})
            continue
        out.append({**r, **sub})
    return out


def _sub_list() -> list:
    return [{"id": r["id"], "label": r["label"], "device": r["device"], "host": r["host"], "hash": r["endpoint_hash"],
             "created_at": r["created_at"], "last_ok": r["last_ok"], "trusted": r["trust_id"] is not None}
            for r in ap._q("SELECT * FROM panel_push_subs ORDER BY created_at DESC")]


def kinds_on() -> dict:
    try:
        saved = json.loads(ap._meta_get(KINDS_META) or "{}")
    except ValueError:
        saved = {}
    return {k: saved.get(k) is not False for k in KIND_KEYS}


# --- sending --------------------------------------------------------------------------------------------------------

async def _session():
    import aiohttp
    if _HTTP["s"] is None or _HTTP["s"].closed:
        _HTTP["s"] = aiohttp.ClientSession(timeout=aiohttp.ClientTimeout(total=15))
    return _HTTP["s"]


async def _send_one(sub: dict, payload: dict, urgency: str = "high") -> str:
    """'ok', 'gone' (removed), or 'failed'."""
    body = encrypt(json.dumps(payload, ensure_ascii=False, separators=(",", ":")).encode(), sub["p256dh"], sub["auth"])
    topic = re.sub(r"[^A-Za-z0-9_-]", "", str(payload.get("tag") or ""))[:32]
    headers = {"TTL": str(TTL), "Content-Encoding": "aes128gcm", "Content-Type": "application/octet-stream",
               "Urgency": urgency, "Authorization": _vapid_header(sub["endpoint"])}
    if topic:
        headers["Topic"] = topic
    try:
        s = await _session()
        async with s.post(sub["endpoint"], data=body, headers=headers, allow_redirects=False) as r:
            status = r.status
    except Exception as e:
        logger.warning("panel push: %s didn't answer (%s)", sub.get("host"), type(e).__name__)
        ap._x("UPDATE panel_push_subs SET fails = fails + 1 WHERE id = ?", (sub["id"],))
        return "failed"
    if status in (200, 201, 202, 204):
        ap._x("UPDATE panel_push_subs SET last_ok = ?, fails = 0 WHERE id = ?", (time.time(), sub["id"]))
        return "ok"
    if status in (404, 410):   # the browser dropped it (unsubscribed, app removed): gone for good
        ap._x("DELETE FROM panel_push_subs WHERE id = ?", (sub["id"],))
        ap.audit("push_removed", None, None, {"why": f"push service {status}", "count": 1, "sub": sub["id"]})
        return "gone"
    logger.warning("panel push: %s answered %s", sub.get("host"), status)
    ap._x("UPDATE panel_push_subs SET fails = fails + 1 WHERE id = ?", (sub["id"],))
    return "failed"


async def send_all(payload: dict, only_id: int = None) -> dict:
    out = {"ok": 0, "gone": 0, "failed": 0}
    subs = [s for s in _subs() if only_id is None or s["id"] == only_id]
    for res in await asyncio.gather(*(_send_one(s, payload) for s in subs), return_exceptions=True):
        out[res if isinstance(res, str) else "failed"] += 1
    return out


def _spawn(coro) -> bool:
    try:
        loop = asyncio.get_running_loop()
    except RuntimeError:
        coro.close()
        return False
    t = loop.create_task(coro)
    _TASKS.add(t)
    t.add_done_callback(_TASKS.discard)
    return True


def queue(kind: str, key: str, payload: dict, check=None) -> bool:
    """One push for this item: debounced, at most once per COOLDOWN[kind]. check(): still worth sending (at send time)."""
    now = time.time()
    if len(_SENT) > 2000:   # review (11 Dec 2026): the cooldown memory doesn't grow for ever
        for k in [k for k, at in _SENT.items() if now - at > max(COOLDOWN.values())]:
            _SENT.pop(k, None)
    if key in _PENDING:
        _PENDING[key]["n"] += 1
        return False
    if now - _SENT.get(key, -1e12) < COOLDOWN.get(kind, 600):
        return False
    _PENDING[key] = {"kind": kind, "payload": payload, "n": 1, "check": check}
    delay = _env_float("ADMIN_PANEL_PUSH_DEBOUNCE", -1)
    delay = delay if delay >= 0 else DEBOUNCE.get(kind, DEBOUNCE_DEFAULT)

    async def later():
        await asyncio.sleep(delay)
        item = _PENDING.pop(key, None)
        if not item:
            return
        try:
            if not push_on() or not ap.enabled() or not kinds_on().get(kind, True):
                return
            if item["check"] is not None and not item["check"]():
                return
            p = dict(item["payload"])
            if item["n"] > 1 and kind == "chat":
                p["body"] = f"{p.get('body', '')} · {item['n']} messages".strip(" ·")
            _SENT[key] = time.time()
            res = await send_all(p)
            logger.info("panel push: %s %s → %s", kind, p.get("tag"), res)
        except Exception:
            logger.exception("panel push: sending failed (%s)", kind)
    if not _spawn(later()):   # review (11 Dec 2026): no event loop here: don't leave the item pending (muted) for ever
        _PENDING.pop(key, None)
        return False
    return True


# --- what an Inbox item means (the triggers) ------------------------------------------------------------------------

def _first_name(name) -> str:
    """A customer's first name for the notification, only when it plainly is one; "a customer" otherwise."""
    word = str(name or "").strip().lstrip("@").split(" ")[0][:20]
    return word if word and all(c.isalpha() or c in "'-" for c in word) and word[0].isalpha() else "a customer"


def _order(order_id: int):
    try:
        conn = sqlite3.connect(ap.S.DB_PATH, timeout=10)
        try:
            return conn.execute("SELECT id, username, total, status FROM orders WHERE id = ?", (order_id,)).fetchone()
        finally:
            conn.close()
    except Exception:
        return None


def _money(x) -> str:
    try:
        v = float(x)
    except (TypeError, ValueError):
        return ""
    cur = getattr(ap.S, "CURRENCY", "$")
    return f"{cur}{v:.0f}" if v == int(v) else f"{cur}{v:.2f}"


def _cb_num(cbs, prefixes) -> str:
    for cb in cbs or ():
        m = re.match(r"^(?:%s):(\d{1,18})(?::|$)" % "|".join(prefixes), cb)
        if m:
            return m.group(1)
    return ""


def _unpaid(order_id: int) -> bool:
    row = _order(order_id)
    return row is not None and row[3] in getattr(ap.S, "UNPAID_ORDER_STATUSES", {"awaiting_confirmation"})


def classify(bot: str, kind: str, text: str, ref: str, cbs: list):
    """(push kind, item key, payload, check) for an Inbox item the owner must act on; None for the rest."""
    head = (text or "")[:300]
    low = head.lower()
    ref = ref or ""
    if bot == "shop":
        oid = _cb_num(cbs, ("admin_confirm",))
        if oid:   # a receipt to check (Telegram, website, the AI's verdict): ✅ Confirm / ❌ Reject
            row = _order(int(oid))
            amount = _money(row[2]) if row else ""
            who = _first_name(row[1]) if row else "a customer"
            return ("payment", f"pay:{oid}",
                    {"title": f"💳 Payment to approve · #{oid}" + (f" · {amount}" if amount else ""),
                     "body": f"{who[0].upper() + who[1:]} sent a receipt", "url": f"/admin#work/order/{oid}"},
                    lambda: _unpaid(int(oid)))
        tid = _cb_num(cbs, ("ticketresolve",))
        if tid:
            return ("ticket", f"ticket:{tid}", {"title": f"🎫 Support ticket · #{tid}", "body": "A customer needs help",
                                                "url": f"/admin#work/tickets/{tid}"}, None)
        fid = _cb_num(cbs, ("deliver", "imddeliver"))
        m = re.search(r"\bOrder #(\d{1,9})\b", head)
        if fid and m:
            oid = m.group(1)
            row = _order(int(oid))
            who = _first_name(row[1]) if row else "a customer"
            return ("deliver", f"deliver:{fid}", {"title": f"📤 To deliver · #{oid}",
                                                  "body": f"{who[0].upper() + who[1:]}'s order is ready to deliver",
                                                  "url": f"/admin#orders/pending/{oid}"}, None)
        oid = _cb_num(cbs, ("admin_msg",))
        if oid and head.startswith("💬") and ("reply from" in low or "message from" in low or "wrote" in low):
            row = _order(int(oid))
            who = _first_name(row[1]) if row else "a customer"
            return ("chat", f"chat:order:{oid}", {"title": f"💬 Message · Order #{oid}",
                                                  "body": f"{who[0].upper() + who[1:]} is waiting for a reply",
                                                  "url": f"/admin#work/order/{oid}"}, None)
        m = re.match(r"📦 Stock (low|empty): (.{1,60}?) has (\d+|none) left", head)
        if m:
            return ("stock", f"stock:{m.group(2)}", {"title": f"📦 Stock {m.group(1)} · {m.group(2)}",
                                                     "body": f"{m.group(3)} left", "url": "/admin#shop/stock"}, None)
        return None
    if bot == "chatbot":
        m = re.fullmatch(r"(cbchat|cbweb|cborder):([0-9a-f]{1,15})", ref)
        if not m:
            return None
        if m.group(1) == "cborder":
            return ("payment", ref, {"title": "💳 Paid order to confirm · Chatbot",
                                     "body": "A customer paid: create the order", "url": "/admin#work/chat"}, None)
        web_chat = m.group(1) == "cbweb"
        return ("chat", ref, {"title": "💬 Website chat" if web_chat else "💬 Chatbot hand-over",
                              "body": "A customer is waiting for a reply", "url": "/admin#work/chat"}, None)
    if bot == "utdreg":
        m = re.fullmatch(r"(renewal|registration|problem|utdorder):(\d{1,9})", ref)
        if not m:
            return None
        what, n = m.groups()
        url = f"/admin#work/utd/{what}:{n}"
        if what == "problem":
            return ("problem", ref, {"title": f"🆘 Problem report · P{n}", "body": "A customer reported a problem",
                                     "url": url}, None)
        if what == "renewal":
            return ("renewal", ref, {"title": f"🔄 Renewal · R{n}", "body": "Waiting for you in Work → Utdreg",
                                     "url": url}, None)
        if what == "registration":
            return ("renewal", ref, {"title": f"🆕 Registration · N{n}", "body": "Waiting for you in Work → Utdreg",
                                     "url": url}, None)
        return ("deliver", ref, {"title": f"📤 UpToDate order · #{n}", "body": "Waiting for you in Work → Utdreg",
                                 "url": url}, None)
    return None


def on_inbox(bot: str, kind: str, text: str, ref: str, cbs: list, item_id: int) -> None:
    """admin_panel.inbox_add's hook: a new unread Inbox item (never what the owner did himself)."""
    if not push_on() or not ap.enabled():
        return
    try:
        if not ap._q("SELECT 1 FROM panel_push_subs LIMIT 1"):
            return
    except sqlite3.Error:
        return
    got = classify(bot, kind, text, ref, cbs)
    if not got:
        return
    pkind, key, payload, check = got
    if not kinds_on().get(pkind, True):
        return
    payload = {**payload, "kind": pkind, "tag": re.sub(r"[^A-Za-z0-9:_-]", "", f"{pkind}-{key}")[:60]}
    queue(pkind, key, payload, check)


ap.INBOX_HOOKS.append(on_inbox)


# --- the panel's routes (Security → 🔔 Notifications) ----------------------------------------------------------------

def _need_push() -> None:
    if not push_on():
        raise PanelError(404, "Notifications are switched off.", "off")


@route("push/state", "GET")
async def api_push_state(request, sess):
    _need_push()
    _, pub = _vapid()
    return _j({"ok": True, "vapid": pub, "subs": _sub_list(), "kinds": kinds_on(),
               "kind_labels": [{"key": k, "label": label} for k, label in KINDS], "max": MAX_SUBS,
               "stepup_left": max(0, int(ap.STEPUP_SECONDS - (time.time() - (sess["stepup_at"] or 0))))})


@route("push/subscribe", "POST")
async def api_push_subscribe(request, sess):
    """Turn on notifications on this device: a full sign-in with a fresh passkey / authenticator check."""
    _need_push()
    ap._need_stepup(sess)
    data = await ap._body(request)
    sub = data.get("subscription") if isinstance(data.get("subscription"), dict) else {}
    keys = sub.get("keys") if isinstance(sub.get("keys"), dict) else {}
    endpoint, p256dh, auth = sub.get("endpoint"), keys.get("p256dh"), keys.get("auth")
    if not _endpoint_ok(endpoint):
        raise PanelError(400, "This browser's push service isn't supported.", "endpoint")
    try:
        from cryptography.hazmat.primitives.asymmetric import ec
        pk = _unb64u(p256dh)
        ec.EllipticCurvePublicKey.from_encoded_point(ec.SECP256R1(), pk)
        assert len(pk) == 65 and len(_unb64u(auth)) == 16
    except Exception:
        raise PanelError(400, "Invalid subscription.", "bad_request")
    label = re.sub(r"[\x00-\x1f\x7f<>]", "", str(data.get("label") or "")).strip()[:40] \
        or ap._device(request.headers.get("User-Agent", ""))
    trust = ap._trust(request)
    trust_id = trust["id"] if trust else (sess.get("trust_id") if sess.get("trusted") else None)
    host = (urlsplit(endpoint).hostname or "")[:80]
    eh = hashlib.sha256(endpoint.encode()).hexdigest()
    enc = _enc(json.dumps({"endpoint": endpoint, "p256dh": p256dh, "auth": auth}).encode(), b"push-sub")
    _vapid()
    conn = ap._db()
    try:
        conn.execute("DELETE FROM panel_push_subs WHERE endpoint_hash = ?", (eh,))
        cur = conn.execute("INSERT INTO panel_push_subs (endpoint_hash, sub_enc, host, label, device, trust_id, "
                           "session_id, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)",
                           (eh, enc, host, label, ap._device(request.headers.get("User-Agent", "")), trust_id,
                            sess["id"], time.time()))
        sid = cur.lastrowid
        old = [r[0] for r in conn.execute("SELECT id FROM panel_push_subs ORDER BY created_at DESC, id DESC")][MAX_SUBS:]
        for oid in old:
            conn.execute("DELETE FROM panel_push_subs WHERE id = ?", (oid,))
        conn.commit()
    finally:
        conn.close()
    ap.audit("push_subscribed", request, sess, {"sub": sid, "label": label, "service": _service(host),
                                                 "trusted": trust_id is not None, "dropped": len(old)})
    return _j({"ok": True, "subs": _sub_list(), "id": sid})


@route("push/remove", "POST")
async def api_push_remove(request, sess):
    """Remove a device's notifications (no fresh check: it only takes something away)."""
    _need_push()
    data = await ap._body(request)
    sid = data.get("id")
    if not isinstance(sid, int) or isinstance(sid, bool):
        raise PanelError(400, "Invalid request.", "bad_request")
    n = ap._x("DELETE FROM panel_push_subs WHERE id = ?", (sid,))
    if not n:
        raise PanelError(404, "No such device.", "unknown")
    ap.audit("push_removed", request, sess, {"why": "removed in the panel", "count": 1, "sub": sid})
    return _j({"ok": True, "subs": _sub_list()})


@route("push/kinds", "POST")
async def api_push_kinds(request, sess):
    _need_push()
    data = await ap._body(request)
    kinds = data.get("kinds")
    if not isinstance(kinds, dict) or not all(k in KIND_KEYS and isinstance(v, bool) for k, v in kinds.items()):
        raise PanelError(400, "Invalid request.", "bad_request")
    now = {**kinds_on(), **kinds}
    ap._meta_set(KINDS_META, json.dumps(now))
    ap.audit("push_settings", request, sess, {"off": [k for k, v in now.items() if not v]})
    return _j({"ok": True, "kinds": now})


@route("push/test", "POST")
async def api_push_test(request, sess):
    _need_push()
    if not ap.S._web_rate(f"apanel:pushtest:{sess['id']}", 5, 60):
        raise PanelError(429, "Too many tests. Wait a minute.", "rate")
    data = await ap._body(request)
    only = data.get("id") if isinstance(data.get("id"), int) and not isinstance(data.get("id"), bool) else None
    res = await send_all({"title": "🔔 Test notification", "body": "Notifications from the admin panel work.",
                          "tag": "test", "kind": "test", "url": "/admin#security"}, only)
    ap.audit("push_test", request, sess, {"sent": res["ok"], "removed": res["gone"], "failed": res["failed"]})
    return _j({"ok": True, **res, "subs": _sub_list()})


# --- the service worker and the manifest (admin host only) ----------------------------------------------------------

def _file(name: str) -> bytes:
    with open(os.path.join(ap._DIR, name), "rb") as fh:
        return fh.read()


async def http_sw(request):
    from aiohttp import web
    ap._gate(request)
    if request.method not in ("GET", "HEAD"):
        return ap._plain404()
    return web.Response(body=_file("sw.js"), headers={"Content-Type": "text/javascript; charset=utf-8",
                                                     "Service-Worker-Allowed": "/admin"})


MANIFEST = {"name": "Medic Accounts Admin", "short_name": "MA Admin", "id": "/admin", "start_url": "/admin",
            "scope": "/admin", "display": "standalone", "background_color": "#05241d", "theme_color": "#05241d",
            "icons": [{"src": "/admin/static/mark.svg", "sizes": "any", "type": "image/svg+xml"},
                      {"src": "/admin/static/icon-192.png", "sizes": "192x192", "type": "image/png"},
                      {"src": "/admin/static/icon-512.png", "sizes": "512x512", "type": "image/png"},
                      {"src": "/admin/static/icon-512.png", "sizes": "512x512", "type": "image/png",
                       "purpose": "maskable"}]}


async def http_manifest(request):
    from aiohttp import web
    ap._gate(request)
    if request.method not in ("GET", "HEAD"):
        return ap._plain404()
    return web.Response(text=json.dumps(MANIFEST, ensure_ascii=False), content_type="application/manifest+json")


def install(api_app) -> None:
    api_app.router.add_route("*", "/admin/sw.js", http_sw)
    api_app.router.add_route("*", "/admin/manifest.webmanifest", http_manifest)
