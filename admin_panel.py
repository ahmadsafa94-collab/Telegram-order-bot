"""🔐 The owner's admin panel (MAP G, phase 1a, 7 Dec 2026): https://admin.medicaccounts.app, served by this bot's own
aiohttp app (bot.py build_api_app calls install()). Phase 1a = login, sessions, audit, the "Lock Telegram admin" switch
and a read-only dashboard; the inbox and the actions come later and slot into ROUTES / the page's tabs.

Login, every time: Telegram (OIDC, the website's verified code path; only ADMIN_CHAT_ID) and then a second factor: a
passkey (WebAuthn, primary) or the authenticator app's 6 digits (TOTP, backup). One-time recovery codes (10, shown
once, stored hashed) replace the second factor when a device is lost; after one is used a new passkey or authenticator
must be enrolled before the panel opens.
First set-up (nothing enrolled yet): after the Telegram login the page offers "Send me a set-up code"; this bot sends a
one-time code to ADMIN_CHAT_ID (10 minutes, once, only for that browser session). With it a passkey and/or the
authenticator app are enrolled, then the 10 recovery codes are shown once. From then on the set-up code is never
offered again: Telegram alone can never add a way in. Last resort when every factor and every recovery code is gone:
the Railway variable ADMIN_PANEL_RESET=<a new random value> opens the set-up code once more; finishing it removes every
old passkey, authenticator and recovery code and signs out every session; that value then counts as used.

Sessions: cookie __Host-ma_admin (Secure, HttpOnly, SameSite=Strict, Path=/, no Domain), only its SHA-256 stored, 30 min
idle / 12 h absolute, bound to the browser's User-Agent; a new token at each step up (Telegram → second factor).
Every request re-checks the session in the database. Every POST: Origin must be the panel's exact origin AND the
X-Admin-Csrf header must match the session. Strict CSP (no inline script or style), no-store everywhere, no CORS.
Everything is recorded in admin_audit. Off unless ADMIN_PANEL_ENABLED=1 and ADMIN_PANEL_SECRET (≥ 32 characters) is set;
answers only on ADMIN_PANEL_HOST (admin.medicaccounts.app), which answers nothing else.

🔒 Lock Telegram admin: a panel setting (needs a fresh passkey / authenticator check to change). While on, this bot,
@Utdreg_bot, the support chatbot and the Medical Toolkit refuse admin commands and buttons from Telegram ("Admin
actions from Telegram are locked — unlock in the panel"). The other bots read it from GET /api/panel/lock with their own
key (PANEL_UTDREG_KEY, PANEL_TOOLKIT_KEY, PANEL_CHATBOT_KEY), cache it a few seconds, and treat "can't reach the shop" as
NOT locked, so an outage never locks the owner out (the trade-off: while the shop is unreachable the lock is not
enforced there). With the panel switched off (ADMIN_PANEL_ENABLED unset) the lock is off too.
"""

import asyncio
import base64
import hashlib
import hmac
import json
import logging
import os
import re
import secrets
import sqlite3
import struct
import time
from datetime import datetime, timedelta
from urllib.parse import urlencode

logger = logging.getLogger("admin_panel")

S = None   # the shop module (bot.py), set by install(); the panel calls its functions in-process

COOKIE = "__Host-ma_admin"
OAUTH_COOKIE = "__Host-ma_admin_oauth"
IDLE_SECONDS = 30 * 60
ABSOLUTE_SECONDS = 12 * 3600
TG_STAGE_SECONDS = 10 * 60          # Telegram done, second factor pending
ENROLL_STAGE_SECONDS = 15 * 60      # set-up code / recovery code used, enrolment pending
STEPUP_SECONDS = 5 * 60             # a fresh second factor for the lock switch and sign-in method changes
CHALLENGE_SECONDS = 5 * 60
BOOT_SECONDS = 10 * 60
OAUTH_SECONDS = 10 * 60
RECOVERY_CODES = 10
LOCK_META = "admin_panel_tg_lock"
RESET_META = "admin_panel_reset_used"
LOCK_TEXT = "🔒 Admin actions from Telegram are locked — unlock in the panel."
PANEL_KEYS = {   # bot-to-bot keys of the panel (never CATALOG_API_KEY): which paths each may call on this bot
    "PANEL_UTDREG_KEY": frozenset(("/api/panel/lock",)),
    "PANEL_TOOLKIT_KEY": frozenset(("/api/panel/lock",)),
    "PANEL_CHATBOT_KEY": frozenset(("/api/panel/lock", "/api/panel/chatbot_stats")),
}
_STATIC = {"panel.js": "text/javascript; charset=utf-8", "panel.css": "text/css; charset=utf-8",
           "mark.svg": "image/svg+xml"}
_DIR = os.path.join(os.path.dirname(os.path.abspath(__file__)), "admin_panel")
_TOKEN_RE = re.compile(r"[A-Za-z0-9_-]{20,128}")
_RECOVERY_ALPHABET = "ABCDEFGHJKMNPQRSTUVWXYZ23456789"   # no 0/O, 1/I/L
_LOCK_CACHE = {"at": -1e9, "v": False}
_WARNED: dict = {}
_TASKS: set = set()

CSP = ("default-src 'none'; script-src 'self'; style-src 'self'; img-src 'self' blob:; connect-src 'self'; "
       "font-src 'self'; manifest-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'self'")


class PanelError(Exception):
    def __init__(self, status: int, message: str, code: str = ""):
        super().__init__(message)
        self.status, self.message, self.code = status, message, code


# --- configuration --------------------------------------------------------------------------------------------------

def _env(name: str, default: str = "") -> str:
    return (os.environ.get(name) or default).strip()


def _secret() -> str:
    return _env("ADMIN_PANEL_SECRET")


def enabled() -> bool:
    """The kill switch: ADMIN_PANEL_ENABLED on and ADMIN_PANEL_SECRET (≥ 32 characters) set."""
    if _env("ADMIN_PANEL_ENABLED").lower() not in ("1", "true", "yes", "on"):
        return False
    if len(_secret()) < 32:
        if time.monotonic() - _WARNED.get("secret", -1e9) > 86400:
            _WARNED["secret"] = time.monotonic()
            logger.warning("panel: ADMIN_PANEL_ENABLED is on but ADMIN_PANEL_SECRET is missing or shorter than 32 "
                           "characters: the panel stays off")
        return False
    return True


def host() -> str:
    return _env("ADMIN_PANEL_HOST", "admin.medicaccounts.app").lower()


def rp_id() -> str:
    return host().split(":")[0]


def origin() -> str:
    return _env("ADMIN_PANEL_ORIGIN", "https://" + host()).rstrip("/")


def on_admin_host(request) -> bool:
    return (request.host or "").split(":")[0].strip().lower() == rp_id()


def _admin_id() -> int:
    return int(getattr(S, "ADMIN_CHAT_ID", 0) or 0)


# --- database -------------------------------------------------------------------------------------------------------

SCHEMA = """
CREATE TABLE IF NOT EXISTS admin_sessions (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    token_hash TEXT UNIQUE NOT NULL,
    tg_id INTEGER NOT NULL,
    stage TEXT NOT NULL,              -- tg (second factor pending) / enroll (must enrol) / full
    mode TEXT,                        -- enroll: bootstrap / reset / recovery
    factor TEXT,                      -- passkey / totp / recovery / setup-code
    created_at REAL NOT NULL,
    last_seen REAL NOT NULL,
    expires_at REAL NOT NULL,
    stepup_at REAL,
    added_factor INTEGER NOT NULL DEFAULT 0,
    ua_hash TEXT,
    device TEXT,
    ip TEXT,
    revoked_at REAL,
    revoked_why TEXT
);
CREATE TABLE IF NOT EXISTS admin_passkeys (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    credential_id TEXT UNIQUE NOT NULL,
    public_key BLOB NOT NULL,
    sign_count INTEGER NOT NULL DEFAULT 0,
    label TEXT,
    transports TEXT,
    created_at REAL NOT NULL,
    last_used_at REAL
);
CREATE TABLE IF NOT EXISTS admin_totp (
    id INTEGER PRIMARY KEY CHECK (id = 1),
    secret_enc TEXT NOT NULL,         -- AES-GCM with a key from ADMIN_PANEL_SECRET (never readable from a DB backup)
    created_at REAL NOT NULL,
    last_step INTEGER NOT NULL DEFAULT 0
);
CREATE TABLE IF NOT EXISTS admin_recovery_codes (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    code_hash TEXT UNIQUE NOT NULL,
    created_at REAL NOT NULL,
    used_at REAL
);
CREATE TABLE IF NOT EXISTS admin_challenges (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    session_id INTEGER,
    kind TEXT NOT NULL,               -- oauth / wa_reg / wa_auth / boot / totp_new
    value TEXT NOT NULL,              -- a hash (oauth state, set-up code) or the challenge / encrypted secret
    payload TEXT,
    attempts INTEGER NOT NULL DEFAULT 0,
    created_at REAL NOT NULL,
    expires_at REAL NOT NULL,
    used_at REAL
);
CREATE TABLE IF NOT EXISTS admin_audit (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    at TEXT NOT NULL,
    session_id INTEGER,
    ip TEXT,
    device TEXT,
    event TEXT NOT NULL,
    detail TEXT,
    result TEXT
);
CREATE INDEX IF NOT EXISTS admin_audit_at ON admin_audit (at);
CREATE TABLE IF NOT EXISTS panel_bot_stats (
    bot TEXT PRIMARY KEY,
    at REAL NOT NULL,
    json TEXT NOT NULL
);
"""

_SCHEMA_DONE: dict = {}


def _db():
    conn = sqlite3.connect(S.DB_PATH, timeout=10)
    conn.row_factory = sqlite3.Row
    if _SCHEMA_DONE.get("path") != S.DB_PATH:
        conn.executescript(SCHEMA)
        conn.commit()
        _SCHEMA_DONE["path"] = S.DB_PATH
    return conn


def db_init() -> None:
    _SCHEMA_DONE.pop("path", None)
    _db().close()


def _q(sql: str, args=(), one: bool = False):
    conn = _db()
    try:
        cur = conn.execute(sql, args)
        rows = cur.fetchall()
        conn.commit()
        return (dict(rows[0]) if rows else None) if one else [dict(r) for r in rows]
    finally:
        conn.close()


def _x(sql: str, args=()) -> int:
    conn = _db()
    try:
        cur = conn.execute(sql, args)
        conn.commit()
        return cur.rowcount
    finally:
        conn.close()


def _hash(raw: str, salt: str = "") -> str:
    return hashlib.sha256((salt + raw).encode("utf-8")).hexdigest()


def _now_iso() -> str:
    return datetime.utcnow().replace(microsecond=0).isoformat()


# --- audit ----------------------------------------------------------------------------------------------------------

def audit(event: str, request=None, session=None, detail=None, result: str = "ok") -> None:
    """One admin_audit row (never a secret: codes, tokens and passwords are not passed here)."""
    try:
        ip = S._web_mask_ip(S._web_client_ip(request)) if request is not None else ""
        device = _device(request.headers.get("User-Agent", "")) if request is not None else ""
        _x("INSERT INTO admin_audit (at, session_id, ip, device, event, detail, result) VALUES (?, ?, ?, ?, ?, ?, ?)",
           (_now_iso(), (session or {}).get("id"), ip, device, event[:60],
            json.dumps(detail, ensure_ascii=False)[:500] if detail is not None else None, result[:20]))
        logger.info("panel: %s %s%s", event, result, f" ({ip})" if ip else "")
    except Exception:
        logger.exception("panel: audit row not written (%s)", event)


def _prune() -> None:
    cutoff = time.time() - 40 * 86400
    _x("DELETE FROM admin_challenges WHERE expires_at < ?", (time.time() - 86400,))
    _x("DELETE FROM admin_sessions WHERE (revoked_at IS NOT NULL AND revoked_at < ?) OR expires_at < ?",
       (cutoff, cutoff))
    _x("DELETE FROM admin_audit WHERE at < ?", ((datetime.utcnow() - timedelta(days=400)).isoformat(),))


# --- device and addresses --------------------------------------------------------------------------------------------

def _device(ua: str) -> str:
    ua = ua or ""
    if "iPhone" in ua:
        dev = "iPhone"
    elif "iPad" in ua:
        dev = "iPad"
    elif "Android" in ua:
        dev = "Android phone" if "Mobile" in ua else "Android tablet"
    elif "Windows" in ua:
        dev = "Windows computer"
    elif "Macintosh" in ua or "Mac OS X" in ua:
        dev = "Mac"
    elif "CrOS" in ua:
        dev = "Chromebook"
    elif "Linux" in ua:
        dev = "Linux computer"
    else:
        dev = "Unknown device"
    if "Edg/" in ua:
        br = "Edge"
    elif "SamsungBrowser" in ua:
        br = "Samsung Internet"
    elif "Firefox/" in ua or "FxiOS" in ua:
        br = "Firefox"
    elif "CriOS" in ua or ("Chrome/" in ua and "Chromium" not in ua):
        br = "Chrome"
    elif "Chromium" in ua:
        br = "Chromium"
    elif "Safari/" in ua:
        br = "Safari"
    else:
        br = "browser"
    return f"{dev} · {br}"


def _ua_hash(request) -> str:
    return _hash(request.headers.get("User-Agent", ""), "ua:")[:32]


def _ip(request) -> str:
    return S._web_mask_ip(S._web_client_ip(request))


# --- Telegram messages to the owner ----------------------------------------------------------------------------------

def _bot(request=None):
    bot = None
    if request is not None:
        bot = getattr(request.app.get("application"), "bot", None)
    return bot or S._WEB_BOT.get("bot")


def _tell_owner(request, text: str, revoke_button: bool = False) -> None:
    """A message to ADMIN_CHAT_ID from this bot, fire and forget (never blocks or fails a panel request)."""
    bot = _bot(request)
    if bot is None or not _admin_id():
        return

    async def run():
        try:
            markup = None
            if revoke_button:
                from telegram import InlineKeyboardButton, InlineKeyboardMarkup
                markup = InlineKeyboardMarkup([[InlineKeyboardButton("🚫 Not me: sign out every panel session",
                                                                     callback_data="apanel:revoke_all")]])
            await bot.send_message(chat_id=_admin_id(), text=text[:4000], reply_markup=markup)
        except Exception as e:
            logger.warning("panel: could not message the owner (%s)", type(e).__name__)
    try:
        task = asyncio.get_running_loop().create_task(run())
        _TASKS.add(task)
        task.add_done_callback(_TASKS.discard)
    except RuntimeError:
        pass


def _when() -> str:
    return datetime.utcnow().strftime("%d %b %Y %H:%M") + " UTC"


# --- the lock -------------------------------------------------------------------------------------------------------

def tg_admin_locked() -> bool:
    """True while 🔒 Lock Telegram admin is on (cached 2 s). Off whenever the panel itself is off."""
    now = time.monotonic()
    if now - _LOCK_CACHE["at"] < 2:
        return _LOCK_CACHE["v"]
    value = False
    try:
        value = enabled() and S.db_get_meta(LOCK_META) == "1"
    except Exception:
        logger.exception("panel: lock state unreadable; treated as unlocked")
    _LOCK_CACHE.update(at=now, v=value)
    return value


def _set_lock(on: bool) -> None:
    S.db_set_meta(LOCK_META, "1" if on else "0")
    _LOCK_CACHE.update(at=-1e9)


async def tg_lock_gate(update, context):
    """First handler group: while locked, every update from the admin's Telegram account is answered with LOCK_TEXT and
    goes no further (commands, menu buttons, inline buttons). Customers are untouched."""
    user = getattr(update, "effective_user", None)
    if user is None or not _admin_id() or user.id != _admin_id() or not tg_admin_locked():
        return
    from telegram.ext import ApplicationHandlerStop
    try:
        if update.callback_query is not None:
            await update.callback_query.answer(LOCK_TEXT, show_alert=True)
        elif update.effective_message is not None and update.effective_chat is not None \
                and update.effective_chat.type == "private":
            await update.effective_message.reply_text(LOCK_TEXT)
    except Exception as e:
        logger.info("panel: lock notice not sent (%s)", type(e).__name__)
    raise ApplicationHandlerStop


async def tg_revoke_all_callback(update, context):
    """🚫 Not me (under a sign-in alert): every panel session ends at once. Runs before the lock gate (same group), so it
    checks the lock itself; it always ends the update's handling."""
    from telegram.ext import ApplicationHandlerStop
    q = update.callback_query
    if q is None or q.from_user is None or q.from_user.id != _admin_id():
        if q is not None:
            await q.answer("Not authorized.", show_alert=True)
        raise ApplicationHandlerStop
    if tg_admin_locked():
        await q.answer(LOCK_TEXT, show_alert=True)
        raise ApplicationHandlerStop
    n = revoke_all("telegram button")
    audit("revoke_all_from_telegram", detail={"sessions": n})
    await q.answer("Every panel session is signed out.", show_alert=True)
    try:
        await q.edit_message_reply_markup(reply_markup=None)
        await q.message.reply_text(f"🚫 Signed out {n} admin panel session(s). Sign in again needs your passkey or "
                                   "authenticator; consider switching on 🔒 Lock Telegram admin from the panel.")
    except Exception:
        pass
    raise ApplicationHandlerStop


def revoke_all(why: str, keep_id: int = None) -> int:
    return _x("UPDATE admin_sessions SET revoked_at = ?, revoked_why = ? WHERE revoked_at IS NULL"
              + (" AND id != ?" if keep_id else ""), (time.time(), why[:40], *([keep_id] if keep_id else [])))


# --- bot-to-bot (key) endpoints ----------------------------------------------------------------------------------------

def panel_key_caller(request):
    """Which PANEL_*_KEY this request carries (only on that key's own paths), or None. Constant-time."""
    supplied = (request.headers.get("X-Api-Key", "") or "").encode("utf-8", "replace")
    if not supplied:
        return None
    found = None
    for var, paths in PANEL_KEYS.items():
        key = _env(var)
        if len(key) >= 16 and request.path in paths and hmac.compare_digest(supplied, key.encode()):
            found = var
    return found


def _key_refused(request):
    from aiohttp import web
    ip = S._web_client_ip(request)
    if not S._web_rate(f"apanel:badkey:{ip}", 20, 600):
        return web.json_response({"error": "Too many attempts"}, status=429)
    return web.json_response({"error": "Unauthorized"}, status=401)


async def http_panel_lock(request):
    """GET /api/panel/lock: {"locked": bool} for the other bots' admin gates (their own PANEL_*_KEY)."""
    from aiohttp import web
    if not enabled() or on_admin_host(request):
        raise web.HTTPNotFound()
    if request.method != "GET":
        raise web.HTTPMethodNotAllowed(request.method, ["GET"])
    if panel_key_caller(request) is None:
        return _key_refused(request)
    return web.json_response({"locked": tg_admin_locked()}, headers={"Cache-Control": "no-store"})


_CHATBOT_FIELDS = ("customers", "customer_messages", "bot_replies", "owner_replies", "handovers", "new_chats")


async def http_panel_chatbot_stats(request):
    """POST /api/panel/chatbot_stats (PANEL_CHATBOT_KEY): the support chatbot's numbers, pushed every few minutes (it
    has no HTTP server of its own). Only whole numbers in known fields are kept."""
    from aiohttp import web
    if not enabled() or on_admin_host(request):
        raise web.HTTPNotFound()
    if request.method != "POST":
        raise web.HTTPMethodNotAllowed(request.method, ["POST"])
    if panel_key_caller(request) != "PANEL_CHATBOT_KEY":
        return _key_refused(request)
    try:
        raw = await request.content.read(32 * 1024 + 1)
        data = json.loads(raw) if len(raw) <= 32 * 1024 else None
    except ValueError:
        data = None
    if not isinstance(data, dict) or not isinstance(data.get("periods"), dict):
        return web.json_response({"error": "Invalid request"}, status=400)
    num = lambda v: v if isinstance(v, int) and not isinstance(v, bool) and 0 <= v < 10 ** 9 else 0
    clean = {"periods": {}}
    for p in ("today", "7", "30"):
        src = data["periods"].get(p) if isinstance(data["periods"].get(p), dict) else {}
        clean["periods"][p] = {k: num(src.get(k)) for k in _CHATBOT_FIELDS}
    now = data.get("now") if isinstance(data.get("now"), dict) else {}
    clean["now"] = {"waiting": num(now.get("waiting")), "paused": bool(now.get("paused") is True),
                    "connected": bool(now.get("connected") is True)}
    _x("INSERT INTO panel_bot_stats (bot, at, json) VALUES ('chatbot', ?, ?) ON CONFLICT(bot) DO UPDATE SET "
       "at = excluded.at, json = excluded.json", (time.time(), json.dumps(clean)))
    return web.json_response({"ok": True})


# --- responses ------------------------------------------------------------------------------------------------------

def _harden(resp):
    h = resp.headers
    for k in [k for k in h.keys() if k.lower().startswith("access-control-")]:
        del h[k]
    h["Cache-Control"] = "no-store"
    h["Pragma"] = "no-cache"
    h["Content-Security-Policy"] = CSP
    h["X-Content-Type-Options"] = "nosniff"
    h["Referrer-Policy"] = "no-referrer"
    h["X-Frame-Options"] = "DENY"
    h["Cross-Origin-Opener-Policy"] = "same-origin"
    h["Cross-Origin-Resource-Policy"] = "same-origin"
    h["X-Robots-Tag"] = "noindex, nofollow"
    h["Permissions-Policy"] = ("camera=(), microphone=(), geolocation=(), payment=(), "
                               "publickey-credentials-get=(self), publickey-credentials-create=(self)")
    if origin().startswith("https://"):
        h["Strict-Transport-Security"] = "max-age=31536000"
    h.pop("ETag", None)
    h.pop("Last-Modified", None)
    return resp


def _plain404():
    from aiohttp import web
    return web.Response(status=404, text="Not found", content_type="text/plain")


def _j(data: dict, status: int = 200):
    from aiohttp import web
    return web.json_response(data, status=status)


def middleware():
    """Outermost: on the admin host only /admin*, /health and "/" (→ /admin) exist; every answer there gets the panel's
    headers and never a CORS header. Other hosts pass through (their /admin* handlers answer the normal 404)."""
    from aiohttp import web

    @web.middleware
    async def admin_host_mw(request, handler):
        if not on_admin_host(request):
            return await handler(request)
        path = request.path or "/"
        try:
            if path == "/health":
                resp = await handler(request)
            elif not enabled():
                resp = _plain404()
            elif path in ("/", "/admin/"):
                resp = web.Response(status=302, headers={"Location": "/admin"})
            elif path == "/admin" or path.startswith("/admin/"):
                resp = await handler(request)
            else:
                resp = _plain404()
        except web.HTTPException as e:
            resp = web.Response(status=e.status, text=(e.text or e.reason or "")[:200], content_type="text/plain")
            if e.headers.get("Location"):
                resp.headers["Location"] = e.headers["Location"]
        return _harden(resp)
    return admin_host_mw


def _gate(request) -> None:
    """The panel exists only while enabled and only on its own host (elsewhere: the normal unknown-path 404)."""
    from aiohttp import web
    if not enabled() or not on_admin_host(request):
        raise web.HTTPNotFound()


async def http_page(request):
    from aiohttp import web
    _gate(request)
    if request.method not in ("GET", "HEAD"):
        raise web.HTTPMethodNotAllowed(request.method, ["GET", "HEAD"])
    with open(os.path.join(_DIR, "index.html"), encoding="utf-8") as fh:
        return web.Response(text=fh.read(), content_type="text/html", charset="utf-8")


async def http_static(request):
    from aiohttp import web
    _gate(request)
    name = request.match_info.get("name", "")
    if request.method not in ("GET", "HEAD") or name not in _STATIC:
        return _plain404()
    with open(os.path.join(_DIR, name), "rb") as fh:
        return web.Response(body=fh.read(), headers={"Content-Type": _STATIC[name]})


# --- sessions -------------------------------------------------------------------------------------------------------

def _csrf(raw: str) -> str:
    return _hash(raw, "csrf:")[:40]


def _set_cookie(resp, raw: str) -> None:
    resp.set_cookie(COOKIE, raw, path="/", secure=True, httponly=True, samesite="Strict")


def _drop_cookie(resp, name: str = COOKIE) -> None:
    """An expired copy with the same attributes (a __Host- cookie is only replaced by a Secure one)."""
    resp.set_cookie(name, "", path="/", secure=True, httponly=True, max_age=0,
                    samesite="Strict" if name == COOKIE else "Lax")


def _new_session(request, tg_id: int, stage: str, seconds: float, mode: str = None, factor: str = None) -> str:
    raw = secrets.token_urlsafe(32)
    now = time.time()
    _x("INSERT INTO admin_sessions (token_hash, tg_id, stage, mode, factor, created_at, last_seen, expires_at, ua_hash, "
       "device, ip) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
       (_hash(raw), tg_id, stage, mode, factor, now, now, now + seconds, _ua_hash(request),
        _device(request.headers.get("User-Agent", "")), _ip(request)))
    return raw


def _session(request):
    """The live session behind this request's cookie, or None (expired, idle, revoked, another browser, not the admin)."""
    raw = request.cookies.get(COOKIE, "")
    if not isinstance(raw, str) or not _TOKEN_RE.fullmatch(raw):
        return None
    row = _q("SELECT * FROM admin_sessions WHERE token_hash = ?", (_hash(raw),), one=True)
    if row is None or row["revoked_at"] is not None:
        return None
    now = time.time()
    why = ""
    if row["tg_id"] != _admin_id() or not _admin_id():
        why = "not the admin"
    elif now >= row["expires_at"]:
        why = "expired"
    elif row["stage"] == "full" and now - row["last_seen"] > IDLE_SECONDS:
        why = "idle"
    elif not hmac.compare_digest(row["ua_hash"] or "", _ua_hash(request)):
        why = "other browser"
    if why:
        _x("UPDATE admin_sessions SET revoked_at = ?, revoked_why = ? WHERE id = ?", (now, why, row["id"]))
        audit("session_end", request, row, {"why": why})
        return None
    if now - row["last_seen"] > 15:
        _x("UPDATE admin_sessions SET last_seen = ? WHERE id = ?", (now, row["id"]))
    row["raw"] = raw
    return row


def _rotate(request, sess: dict, stage: str, seconds: float, **fields) -> str:
    """A new cookie value at each step up (the old one stops working)."""
    raw = secrets.token_urlsafe(32)
    now = time.time()
    sets = {"token_hash": _hash(raw), "stage": stage, "expires_at": now + seconds, "last_seen": now, **fields}
    _x(f"UPDATE admin_sessions SET {', '.join(k + ' = ?' for k in sets)} WHERE id = ?", (*sets.values(), sess["id"]))
    sess.update(sets, raw=raw)
    return raw


def _sessions_list(current_id: int) -> list:
    now = time.time()
    rows = _q("SELECT id, device, ip, created_at, last_seen, factor FROM admin_sessions WHERE stage = 'full' AND "
              "revoked_at IS NULL AND expires_at > ? AND last_seen > ? ORDER BY last_seen DESC",
              (now, now - IDLE_SECONDS))
    return [{**r, "current": r["id"] == current_id} for r in rows]


# --- factors --------------------------------------------------------------------------------------------------------

def _aes():
    from cryptography.hazmat.primitives.ciphers.aead import AESGCM
    return AESGCM(hashlib.sha256(b"admin-panel-totp:" + _secret().encode()).digest())


def _enc(data: bytes) -> str:
    nonce = secrets.token_bytes(12)
    return base64.b64encode(nonce + _aes().encrypt(nonce, data, b"totp")).decode()


def _dec(text: str) -> bytes:
    raw = base64.b64decode(text)
    return _aes().decrypt(raw[:12], raw[12:], b"totp")


def totp_code(secret: bytes, step: int) -> str:
    """RFC 6238 / 4226: HMAC-SHA1, 30-second steps, 6 digits."""
    mac = hmac.new(secret, struct.pack(">Q", step), hashlib.sha1).digest()
    o = mac[-1] & 0x0F
    return f"{(struct.unpack('>I', mac[o:o + 4])[0] & 0x7FFFFFFF) % 1000000:06d}"


def _totp_step_for(secret: bytes, code: str, after: int):
    """The step a code belongs to (now ± one step), never one at or before `after` (a code works once)."""
    if not isinstance(code, str) or not re.fullmatch(r"\d{6}", code):
        return None
    now = int(time.time() // 30)
    for step in (now - 1, now, now + 1):
        if step > after and hmac.compare_digest(totp_code(secret, step), code):
            return step
    return None


def _factors() -> dict:
    passkeys = _q("SELECT id, label, created_at, last_used_at FROM admin_passkeys ORDER BY id")
    totp = _q("SELECT created_at FROM admin_totp WHERE id = 1", one=True)
    rec = _q("SELECT COUNT(*) AS n FROM admin_recovery_codes WHERE used_at IS NULL", one=True)["n"]
    return {"passkeys": passkeys, "totp": bool(totp), "totp_since": totp["created_at"] if totp else None,
            "recovery_left": rec}


def _has_factor() -> bool:
    f = _factors()
    return bool(f["passkeys"]) or f["totp"]


def _reset_value() -> str:
    v = _env("ADMIN_PANEL_RESET")
    return v if len(v) >= 16 else ""


def _reset_pending() -> bool:
    v = _reset_value()
    return bool(v) and S.db_get_meta(RESET_META) != _hash(v, "reset:")


def _bootstrap_available() -> bool:
    return not _has_factor() or _reset_pending()


def _norm_code(code) -> str:
    return re.sub(r"[^A-Z0-9]", "", str(code or "").upper())[:32]


def _recovery_hash(code: str) -> str:
    """Keyed with ADMIN_PANEL_SECRET: a copy of the database (the nightly backup goes to a Telegram channel) can't be
    used to guess the codes offline."""
    return hmac.new(_secret().encode(), ("recovery:" + code).encode(), hashlib.sha256).hexdigest()


def _new_recovery_codes() -> list:
    codes = ["-".join("".join(secrets.choice(_RECOVERY_ALPHABET) for _ in range(4)) for _ in range(3))
             for _ in range(RECOVERY_CODES)]
    conn = _db()
    try:
        conn.execute("DELETE FROM admin_recovery_codes")
        now = time.time()
        conn.executemany("INSERT INTO admin_recovery_codes (code_hash, created_at) VALUES (?, ?)",
                         [(_recovery_hash(_norm_code(c)), now) for c in codes])
        conn.commit()
    finally:
        conn.close()
    return codes


def _challenge_put(sess, kind: str, value: str, seconds: float = CHALLENGE_SECONDS, payload=None) -> None:
    now = time.time()
    _x("UPDATE admin_challenges SET used_at = ? WHERE session_id = ? AND kind = ? AND used_at IS NULL",
       (now, sess["id"] if sess else None, kind))
    _x("INSERT INTO admin_challenges (session_id, kind, value, payload, created_at, expires_at) VALUES (?, ?, ?, ?, ?, ?)",
       (sess["id"] if sess else None, kind, value, json.dumps(payload) if payload is not None else None, now,
        now + seconds))


def _challenge_take(sess, kind: str):
    """The session's live challenge of this kind, spent at once (works once)."""
    row = _q("SELECT * FROM admin_challenges WHERE session_id = ? AND kind = ? AND used_at IS NULL AND expires_at > ? "
             "ORDER BY id DESC LIMIT 1", (sess["id"], kind, time.time()), one=True)
    if row is None:
        return None
    if _x("UPDATE admin_challenges SET used_at = ? WHERE id = ? AND used_at IS NULL", (time.time(), row["id"])) != 1:
        return None
    return row


def _second_factor_allowed(request) -> None:
    """5 wrong second factors within 15 minutes lock every second-factor check for 15 minutes (and the owner hears)."""
    if not S._web_rate("apanel:2fa:fail", 5, 900, record=False):
        raise PanelError(429, "Too many wrong attempts. Wait 15 minutes, then try again.", "locked_out")


def _second_factor_failed(request, sess, method: str, why: str = "") -> None:
    S._web_rate("apanel:2fa:fail", 5, 900)
    audit("second_factor_failed", request, sess, {"method": method, "why": why[:60]}, "refused")
    if not S._web_rate("apanel:2fa:fail", 5, 900, record=False):
        _tell_owner(request, f"⚠️ Admin panel: 5 wrong sign-in checks ({method}) in 15 minutes from "
                             f"{_device(request.headers.get('User-Agent', ''))}, network {_ip(request)}. Checks are "
                             "paused for 15 minutes. If this wasn't you, someone has your Telegram login: switch on "
                             "🔒 Lock Telegram admin in the panel.", revoke_button=True)


# --- WebAuthn (py_webauthn, Duo Labs) --------------------------------------------------------------------------------

def _wa_user_handle() -> bytes:
    v = S.db_get_meta("admin_panel_user_handle")
    if not v:
        v = base64.urlsafe_b64encode(secrets.token_bytes(32)).decode().rstrip("=")
        S.db_set_meta("admin_panel_user_handle", v)
    return v.encode()


def _wa_registration_options(sess) -> dict:
    import webauthn
    from webauthn.helpers import options_to_json, bytes_to_base64url, base64url_to_bytes
    from webauthn.helpers.structs import (AuthenticatorSelectionCriteria, PublicKeyCredentialDescriptor,
                                          ResidentKeyRequirement, UserVerificationRequirement)
    existing = [PublicKeyCredentialDescriptor(id=base64url_to_bytes(r["credential_id"]))
                for r in _q("SELECT credential_id FROM admin_passkeys")]
    opts = webauthn.generate_registration_options(
        rp_id=rp_id(), rp_name="Medic Accounts admin", user_name="owner", user_display_name="Medic Accounts owner",
        user_id=_wa_user_handle(), timeout=120000, exclude_credentials=existing,
        authenticator_selection=AuthenticatorSelectionCriteria(
            resident_key=ResidentKeyRequirement.PREFERRED, user_verification=UserVerificationRequirement.REQUIRED))
    _challenge_put(sess, "wa_reg", bytes_to_base64url(opts.challenge))
    return json.loads(options_to_json(opts))


def _wa_register(sess, credential, label: str) -> None:
    import webauthn
    from webauthn.helpers import bytes_to_base64url, base64url_to_bytes
    ch = _challenge_take(sess, "wa_reg")
    if ch is None:
        raise PanelError(400, "That took too long. Try again.", "expired")
    try:
        v = webauthn.verify_registration_response(
            credential=credential, expected_challenge=base64url_to_bytes(ch["value"]), expected_rp_id=rp_id(),
            expected_origin=origin(), require_user_verification=True)
    except Exception as e:
        logger.info("panel: passkey registration refused (%s: %s)", type(e).__name__, str(e)[:120])
        raise PanelError(400, "The passkey could not be verified. Try again.", "invalid")
    transports = (credential.get("response") or {}).get("transports") if isinstance(credential, dict) else None
    try:
        _x("INSERT INTO admin_passkeys (credential_id, public_key, sign_count, label, transports, created_at) VALUES "
           "(?, ?, ?, ?, ?, ?)", (bytes_to_base64url(v.credential_id), v.credential_public_key, v.sign_count,
                                  label, json.dumps(transports if isinstance(transports, list) else [])[:200],
                                  time.time()))
    except sqlite3.IntegrityError:
        raise PanelError(409, "This passkey is already added.", "duplicate")


def _wa_auth_options(sess) -> dict:
    import webauthn
    from webauthn.helpers import options_to_json, bytes_to_base64url, base64url_to_bytes
    from webauthn.helpers.structs import PublicKeyCredentialDescriptor, UserVerificationRequirement
    creds = [PublicKeyCredentialDescriptor(id=base64url_to_bytes(r["credential_id"]))
             for r in _q("SELECT credential_id FROM admin_passkeys")]
    if not creds:
        raise PanelError(400, "No passkey is set up.", "none")
    opts = webauthn.generate_authentication_options(rp_id=rp_id(), allow_credentials=creds, timeout=120000,
                                                    user_verification=UserVerificationRequirement.REQUIRED)
    _challenge_put(sess, "wa_auth", bytes_to_base64url(opts.challenge))
    return json.loads(options_to_json(opts))


def _wa_authenticate(sess, credential) -> dict:
    import webauthn
    from webauthn.helpers import base64url_to_bytes
    ch = _challenge_take(sess, "wa_auth")
    if ch is None:
        raise PanelError(400, "That took too long. Try again.", "expired")
    cid = credential.get("id") if isinstance(credential, dict) else None
    row = _q("SELECT * FROM admin_passkeys WHERE credential_id = ?", (cid,), one=True) \
        if isinstance(cid, str) and len(cid) < 1400 else None
    if row is None:
        raise PanelError(400, "This passkey isn't one of yours.", "unknown")
    try:
        v = webauthn.verify_authentication_response(
            credential=credential, expected_challenge=base64url_to_bytes(ch["value"]), expected_rp_id=rp_id(),
            expected_origin=origin(), credential_public_key=row["public_key"],
            credential_current_sign_count=row["sign_count"], require_user_verification=True)
    except Exception as e:
        logger.info("panel: passkey sign-in refused (%s: %s)", type(e).__name__, str(e)[:120])
        raise PanelError(400, "The passkey could not be verified.", "invalid")
    _x("UPDATE admin_passkeys SET sign_count = ?, last_used_at = ? WHERE id = ?",
       (v.new_sign_count, time.time(), row["id"]))
    return row


# --- the API ----------------------------------------------------------------------------------------------------------

ROUTES: dict = {}   # name -> (method, handler, stages); stages () = no session needed


def route(name: str, method: str = "GET", stages=("full",)):
    def deco(fn):
        ROUTES[name] = (method, fn, tuple(stages))
        return fn
    return deco


async def _body(request) -> dict:
    try:
        raw = await request.content.read(64 * 1024 + 1)
        data = json.loads(raw or b"{}") if len(raw) <= 64 * 1024 else None
    except (ValueError, UnicodeDecodeError):
        data = None
    if not isinstance(data, dict):
        raise PanelError(400, "Invalid request.", "bad_request")
    return data


def _origin_ok(request) -> bool:
    got = (request.headers.get("Origin") or "").rstrip("/")
    return bool(got) and hmac.compare_digest(got.encode(), origin().encode())


async def http_api(request):
    from aiohttp import web
    _gate(request)
    name = request.match_info.get("name", "")
    spec = ROUTES.get(name)
    if spec is None:
        return _plain404()
    method, fn, stages = spec
    if request.method != method:
        return _j({"ok": False, "error": "Method not allowed."}, 405)
    ip = S._web_client_ip(request)
    if method == "POST" and not _origin_ok(request):
        audit("origin_refused", request, None, {"path": name, "origin": (request.headers.get("Origin") or "")[:80]},
              "refused")
        return _j({"ok": False, "error": "Refused."}, 403)
    sess = None
    if stages:
        sess = _session(request)
        if sess is None:
            return _j({"ok": False, "error": "Please sign in again.", "code": "signed_out"}, 401)
        if sess["stage"] not in stages:
            return _j({"ok": False, "error": "Not available at this step.", "code": "stage"}, 403)
        if method == "POST":
            got = request.headers.get("X-Admin-Csrf", "")
            if not got or not hmac.compare_digest(got.encode(), _csrf(sess["raw"]).encode()):
                audit("csrf_refused", request, sess, {"path": name}, "refused")
                return _j({"ok": False, "error": "Refused."}, 403)
        if not S._web_rate(f"apanel:api:{sess['id']}", 300, 60):
            return _j({"ok": False, "error": "Too many requests. Wait a minute."}, 429)
    elif not S._web_rate(f"apanel:anon:{ip}", 120, 60):
        return _j({"ok": False, "error": "Too many requests. Wait a minute."}, 429)
    try:
        out = await fn(request, sess)
    except PanelError as e:
        out = _j({"ok": False, "error": e.message, "code": e.code}, e.status)
    except web.HTTPException:
        raise
    except Exception:
        logger.exception("panel: %s failed", name)
        out = _j({"ok": False, "error": "Something went wrong. Try again."}, 500)
    return out


# login ------------------------------------------------------------------------------------------------------------

def _tg_cfg() -> dict:
    cfg = S._telegram_login_cfg()
    cfg["redirect"] = origin() + "/admin/api/login/tg_callback"
    return cfg


@route("state", "GET", ())
async def api_state(request, _):
    sess = _session(request)
    cfg = _tg_cfg()
    if sess is None:
        return _j({"ok": True, "stage": "login", "telegram": bool(cfg["client_id"] and cfg["secret"])})
    out = {"ok": True, "csrf": _csrf(sess["raw"]), "device": sess["device"]}
    if sess["stage"] == "tg":
        f = _factors()
        out.update(stage="verify", passkey=bool(f["passkeys"]), totp=f["totp"], recovery=f["recovery_left"] > 0,
                   bootstrap=_bootstrap_available(), reset=_reset_pending() and _has_factor())
    elif sess["stage"] == "enroll":
        out.update(stage="enroll", mode=sess["mode"], factors=_factors(), added=bool(sess["added_factor"]))
    else:
        out.update(stage="ready", locked=tg_admin_locked(), expires_at=sess["expires_at"],
                   idle_seconds=IDLE_SECONDS)
    return _j(out)


@route("login/start", "POST", ())
async def api_login_start(request, _):
    ip = S._web_client_ip(request)
    if not S._web_rate(f"apanel:login:{ip}", 10, 3600):
        audit("login_rate_limited", request, None, None, "refused")
        raise PanelError(429, "Too many sign-in attempts. Try again later.", "busy")
    cfg = _tg_cfg()
    if not (cfg["client_id"] and cfg["secret"]):
        raise PanelError(503, "Telegram login isn't set up on the server.", "no_telegram")
    state, verifier, nonce = secrets.token_urlsafe(32), secrets.token_urlsafe(48), secrets.token_urlsafe(24)
    now = time.time()
    _x("INSERT INTO admin_challenges (session_id, kind, value, payload, created_at, expires_at) VALUES "
       "(NULL, 'oauth', ?, ?, ?, ?)", (_hash(state), json.dumps({"v": verifier, "n": nonce}), now, now + OAUTH_SECONDS))
    url = cfg["auth"] + "?" + urlencode({
        "client_id": cfg["client_id"], "redirect_uri": cfg["redirect"], "response_type": "code",
        "scope": "openid profile", "state": state, "nonce": nonce,
        "code_challenge": S._pkce_challenge(verifier), "code_challenge_method": "S256"})
    audit("login_start", request)
    resp = _j({"ok": True, "url": url})
    # Lax: it must come back on Telegram's top-level redirect to the callback
    resp.set_cookie(OAUTH_COOKIE, state, path="/", secure=True, httponly=True, samesite="Lax", max_age=OAUTH_SECONDS)
    return resp


def _back(fragment: str = ""):
    from aiohttp import web
    resp = web.Response(status=302, headers={"Location": "/admin" + (("#" + fragment) if fragment else "")})
    _drop_cookie(resp, OAUTH_COOKIE)
    return resp


async def http_tg_callback(request):
    """GET /admin/api/login/tg_callback: Telegram's redirect. The browser that started the login must be the one that
    comes back (state cookie, constant time); only ADMIN_CHAT_ID gets a session (second factor still pending)."""
    from aiohttp import web
    _gate(request)
    if request.method != "GET":
        return _plain404()
    ip = S._web_client_ip(request)
    if not S._web_rate(f"apanel:cb:{ip}", 30, 3600):
        return _back("e=busy")
    state = request.query.get("state", "")
    cookie = request.cookies.get(OAUTH_COOKIE, "")
    if not _TOKEN_RE.fullmatch(state or "") or not cookie or \
            not hmac.compare_digest(cookie.encode(), state.encode()):
        audit("login_refused", request, None, {"why": "state"}, "refused")
        return _back("e=expired")
    row = _q("SELECT * FROM admin_challenges WHERE kind = 'oauth' AND value = ? AND used_at IS NULL AND expires_at > ?",
             (_hash(state), time.time()), one=True)
    if row is None or _x("UPDATE admin_challenges SET used_at = ? WHERE id = ? AND used_at IS NULL",
                         (time.time(), row["id"])) != 1:
        audit("login_refused", request, None, {"why": "state used or expired"}, "refused")
        return _back("e=expired")
    if request.query.get("error"):
        return _back("e=cancelled")
    code = request.query.get("code", "")
    if not code or len(code) > 2048:
        return _back("e=failed")
    payload = json.loads(row["payload"] or "{}")
    try:
        claims = await S._telegram_identity(code, payload.get("v", ""), payload.get("n", ""),
                                            redirect=_tg_cfg()["redirect"])
    except S._OidcError as e:
        audit("login_refused", request, None, {"why": e.why[:60]}, "refused")
        return _back("e=failed")
    except Exception as e:
        logger.error("panel: telegram callback failed (%s)", type(e).__name__)
        return _back("e=failed")
    tg_id = S._web_tg_claim_id(claims.get("id"))
    if not isinstance(tg_id, int) or isinstance(tg_id, bool) or tg_id != _admin_id() or not _admin_id():
        audit("login_refused", request, None, {"why": "not the admin", "tg": str(tg_id)[-4:]}, "refused")
        if S._web_rate("apanel:stranger_alert", 1, 3600):
            _tell_owner(request, f"⚠️ Admin panel: a Telegram login by another account (…{str(tg_id)[-4:]}) was "
                                 f"refused ({_device(request.headers.get('User-Agent', ''))}, network {_ip(request)}).")
        return _back("e=denied")
    raw = _new_session(request, tg_id, "tg", TG_STAGE_SECONDS)
    sess = _q("SELECT id FROM admin_sessions WHERE token_hash = ?", (_hash(raw),), one=True)
    audit("telegram_ok", request, sess)
    resp = _back()
    _set_cookie(resp, raw)
    return resp


@route("logout", "POST", ("tg", "enroll", "full"))
async def api_logout(request, sess):
    _x("UPDATE admin_sessions SET revoked_at = ?, revoked_why = 'signed out' WHERE id = ?", (time.time(), sess["id"]))
    audit("logout", request, sess)
    resp = _j({"ok": True})
    _drop_cookie(resp)
    return resp


def _promote(request, sess, factor: str, extra: dict = None):
    """Second factor done: a full session with a new cookie, and the owner hears about the sign-in in Telegram."""
    raw = _rotate(request, sess, "full", ABSOLUTE_SECONDS, factor=factor, stepup_at=time.time())
    audit("login_ok", request, sess, {"factor": factor})
    _tell_owner(request, f"🔐 Admin panel: new sign-in ({factor}) · {_device(request.headers.get('User-Agent', ''))} · "
                         f"{_when()} · network {_ip(request)}.\nNot you? Tap below, then switch on 🔒 Lock Telegram "
                         "admin from the panel.", revoke_button=True)
    S._web_rate_cleanup()
    try:
        _prune()
    except Exception:
        logger.exception("panel: prune failed")
    resp = _j({"ok": True, "stage": "ready", "csrf": _csrf(raw), **(extra or {})})
    _set_cookie(resp, raw)
    return resp


def _stepped_up(request, sess, method: str):
    _x("UPDATE admin_sessions SET stepup_at = ? WHERE id = ?", (time.time(), sess["id"]))
    audit("stepup_ok", request, sess, {"method": method})
    return _j({"ok": True, "stepup": True})


# second factor (sign-in in stage tg, a fresh check in stage full) -----------------------------------------------

@route("2fa/passkey/options", "POST", ("tg", "full"))
async def api_2fa_passkey_options(request, sess):
    _second_factor_allowed(request)
    return _j({"ok": True, "options": _wa_auth_options(sess)})


@route("2fa/passkey/verify", "POST", ("tg", "full"))
async def api_2fa_passkey_verify(request, sess):
    _second_factor_allowed(request)
    data = await _body(request)
    try:
        _wa_authenticate(sess, data.get("credential"))
    except PanelError as e:
        _second_factor_failed(request, sess, "passkey", e.code)
        raise
    return _promote(request, sess, "passkey") if sess["stage"] == "tg" else _stepped_up(request, sess, "passkey")


@route("2fa/totp", "POST", ("tg", "full"))
async def api_2fa_totp(request, sess):
    _second_factor_allowed(request)
    data = await _body(request)
    row = _q("SELECT * FROM admin_totp WHERE id = 1", one=True)
    if row is None:
        raise PanelError(400, "The authenticator app isn't set up.", "none")
    try:
        secret = _dec(row["secret_enc"])
    except Exception:
        logger.error("panel: the authenticator secret can't be decrypted (ADMIN_PANEL_SECRET changed?)")
        raise PanelError(500, "The authenticator can't be checked on the server. Use your passkey.", "server")
    step = _totp_step_for(secret, re.sub(r"\s", "", str(data.get("code") or "")), row["last_step"])
    if step is None or _x("UPDATE admin_totp SET last_step = ? WHERE id = 1 AND last_step < ?", (step, step)) != 1:
        _second_factor_failed(request, sess, "authenticator")
        raise PanelError(400, "That code isn't right (or was already used). Wait for the next one.", "invalid")
    return _promote(request, sess, "authenticator") if sess["stage"] == "tg" \
        else _stepped_up(request, sess, "authenticator")


@route("2fa/recovery", "POST", ("tg",))
async def api_2fa_recovery(request, sess):
    _second_factor_allowed(request)
    data = await _body(request)
    code = _norm_code(data.get("code"))
    ok = len(code) == 12 and _x("UPDATE admin_recovery_codes SET used_at = ? WHERE code_hash = ? AND used_at IS NULL",
                                (time.time(), _recovery_hash(code))) == 1
    if not ok:
        _second_factor_failed(request, sess, "recovery code")
        raise PanelError(400, "That recovery code isn't valid (or was already used).", "invalid")
    left = _factors()["recovery_left"]
    raw = _rotate(request, sess, "enroll", ENROLL_STAGE_SECONDS, mode="recovery", factor="recovery code")
    audit("recovery_code_used", request, sess, {"left": left})
    _tell_owner(request, f"🔑 Admin panel: a recovery code was used ({left} left) · "
                         f"{_device(request.headers.get('User-Agent', ''))} · {_when()} · network {_ip(request)}. A new "
                         "passkey or authenticator must be added now.", revoke_button=True)
    resp = _j({"ok": True, "stage": "enroll", "csrf": _csrf(raw)})
    _set_cookie(resp, raw)
    return resp


# first set-up: the one-time code in Telegram ------------------------------------------------------------------

@route("bootstrap/send", "POST", ("tg",))
async def api_bootstrap_send(request, sess):
    if not _bootstrap_available():
        raise PanelError(403, "Set-up is already done: use your passkey or authenticator.", "done")
    if not S._web_rate("apanel:boot:send", 3, 3600):
        raise PanelError(429, "Too many set-up codes. Try again in an hour.", "busy")
    code = "".join(secrets.choice(_RECOVERY_ALPHABET) for _ in range(8))
    _challenge_put(sess, "boot", _hash(code, "boot:"), BOOT_SECONDS)
    bot = _bot(request)
    if bot is None:
        raise PanelError(503, "The bot can't send messages right now.", "no_bot")
    reset = _reset_pending() and _has_factor()
    text = (f"🔐 Admin panel {'RESET' if reset else 'set-up'} code: {code[:4]}-{code[4:]}\n\nValid 10 minutes, once, "
            f"only in the browser that asked for it ({_device(request.headers.get('User-Agent', ''))}, network "
            f"{_ip(request)}). Type it only on {origin()}.\n"
            + ("Using it removes every old passkey, authenticator and recovery code.\n" if reset else "")
            + "Didn't ask for it? Ignore this message and tell Claude.")
    try:
        await asyncio.wait_for(bot.send_message(chat_id=_admin_id(), text=text), 10)
    except Exception as e:
        logger.warning("panel: set-up code not sent (%s)", type(e).__name__)
        raise PanelError(503, "The code couldn't be sent to Telegram. Try again.", "not_sent")
    audit("setup_code_sent", request, sess, {"reset": reset})
    return _j({"ok": True})


@route("bootstrap/verify", "POST", ("tg",))
async def api_bootstrap_verify(request, sess):
    if not _bootstrap_available():
        raise PanelError(403, "Set-up is already done: use your passkey or authenticator.", "done")
    data = await _body(request)
    code = _norm_code(data.get("code"))
    row = _q("SELECT * FROM admin_challenges WHERE session_id = ? AND kind = 'boot' AND used_at IS NULL AND "
             "expires_at > ? ORDER BY id DESC LIMIT 1", (sess["id"], time.time()), one=True)
    if row is None:
        raise PanelError(400, "No live set-up code: send a new one.", "expired")
    attempts = row["attempts"] + 1
    _x("UPDATE admin_challenges SET attempts = ? WHERE id = ?", (attempts, row["id"]))
    if len(code) != 8 or not hmac.compare_digest(_hash(code, "boot:"), row["value"]):
        audit("setup_code_failed", request, sess, {"attempt": attempts}, "refused")
        if attempts >= 5:   # five wrong tries spend the code
            _x("UPDATE admin_challenges SET used_at = ? WHERE id = ?", (time.time(), row["id"]))
        raise PanelError(400, "That code isn't right." + (" Send a new one." if attempts >= 5 else ""), "invalid")
    if _x("UPDATE admin_challenges SET used_at = ? WHERE id = ? AND used_at IS NULL", (time.time(), row["id"])) != 1:
        raise PanelError(400, "No live set-up code: send a new one.", "expired")
    mode = "bootstrap"
    if _has_factor():   # ADMIN_PANEL_RESET: every old way in goes
        mode = "reset"
        conn = _db()
        try:
            conn.execute("DELETE FROM admin_passkeys")
            conn.execute("DELETE FROM admin_totp")
            conn.execute("DELETE FROM admin_recovery_codes")
            conn.commit()
        finally:
            conn.close()
        S.db_set_meta(RESET_META, _hash(_reset_value(), "reset:"))
        revoke_all("reset", keep_id=sess["id"])
        _tell_owner(request, "♻️ Admin panel: RESET used. Every old passkey, authenticator and recovery code was removed "
                             "and every other session signed out. Remove ADMIN_PANEL_RESET from Railway.")
    raw = _rotate(request, sess, "enroll", ENROLL_STAGE_SECONDS, mode=mode, factor="setup-code")
    audit("setup_code_ok", request, sess, {"mode": mode})
    resp = _j({"ok": True, "stage": "enroll", "csrf": _csrf(raw)})
    _set_cookie(resp, raw)
    return resp


# enrolment (stage enroll; or stage full after a fresh check) -----------------------------------------------------

def _need_stepup(sess) -> None:
    if sess["stage"] == "full" and time.time() - (sess["stepup_at"] or 0) > STEPUP_SECONDS:
        raise PanelError(403, "Confirm it's you first.", "stepup")


def _label(data) -> str:
    label = re.sub(r"[\x00-\x1f\x7f<>]", "", str(data.get("label") or "")).strip()[:40]
    return label or "Passkey"


@route("factors", "GET", ("enroll", "full"))
async def api_factors(request, sess):
    return _j({"ok": True, **_factors()})


@route("enroll/passkey/options", "POST", ("enroll", "full"))
async def api_enroll_passkey_options(request, sess):
    _need_stepup(sess)
    return _j({"ok": True, "options": _wa_registration_options(sess)})


@route("enroll/passkey/verify", "POST", ("enroll", "full"))
async def api_enroll_passkey_verify(request, sess):
    _need_stepup(sess)
    data = await _body(request)
    label = _label(data)
    _wa_register(sess, data.get("credential"), label)
    _x("UPDATE admin_sessions SET added_factor = 1 WHERE id = ?", (sess["id"],))
    audit("passkey_added", request, sess, {"label": label})
    if sess["stage"] == "full":
        _tell_owner(request, f"🔐 Admin panel: a passkey was added ({label}) · {_when()}.", revoke_button=True)
    return _j({"ok": True, **_factors()})


@route("enroll/totp/start", "POST", ("enroll", "full"))
async def api_enroll_totp_start(request, sess):
    _need_stepup(sess)
    secret = secrets.token_bytes(20)
    _challenge_put(sess, "totp_new", _enc(secret), 10 * 60)
    b32 = base64.b32encode(secret).decode().rstrip("=")
    return _j({"ok": True, "secret": " ".join(b32[i:i + 4] for i in range(0, len(b32), 4)), "uri": _otpauth(secret)})


def _otpauth(secret: bytes) -> str:
    b32 = base64.b32encode(secret).decode().rstrip("=")
    return ("otpauth://totp/Medic%20Accounts%20admin:owner?" +
            urlencode({"secret": b32, "issuer": "Medic Accounts admin", "algorithm": "SHA1", "digits": 6, "period": 30}))


@route("enroll/totp/qr", "GET", ("enroll", "full"))
async def api_enroll_totp_qr(request, sess):
    from aiohttp import web
    row = _q("SELECT value FROM admin_challenges WHERE session_id = ? AND kind = 'totp_new' AND used_at IS NULL AND "
             "expires_at > ? ORDER BY id DESC LIMIT 1", (sess["id"], time.time()), one=True)
    if row is None:
        return _plain404()
    import io
    import segno
    buf = io.BytesIO()
    segno.make(_otpauth(_dec(row["value"])), error="m").save(buf, kind="svg", scale=6, border=2, dark="#05241d",
                                                           light="#ffffff", xmldecl=False)
    return web.Response(body=buf.getvalue(), headers={"Content-Type": "image/svg+xml"})


@route("enroll/totp/confirm", "POST", ("enroll", "full"))
async def api_enroll_totp_confirm(request, sess):
    _need_stepup(sess)
    data = await _body(request)
    row = _q("SELECT * FROM admin_challenges WHERE session_id = ? AND kind = 'totp_new' AND used_at IS NULL AND "
             "expires_at > ? ORDER BY id DESC LIMIT 1", (sess["id"], time.time()), one=True)
    if row is None:
        raise PanelError(400, "That took too long. Start again.", "expired")
    secret = _dec(row["value"])
    step = _totp_step_for(secret, re.sub(r"\s", "", str(data.get("code") or "")), 0)
    if step is None:
        raise PanelError(400, "That code doesn't match. Check the app's newest code.", "invalid")
    _x("UPDATE admin_challenges SET used_at = ? WHERE id = ?", (time.time(), row["id"]))
    _x("INSERT INTO admin_totp (id, secret_enc, created_at, last_step) VALUES (1, ?, ?, ?) ON CONFLICT(id) DO UPDATE "
       "SET secret_enc = excluded.secret_enc, created_at = excluded.created_at, last_step = excluded.last_step",
       (_enc(secret), time.time(), step))
    _x("UPDATE admin_sessions SET added_factor = 1 WHERE id = ?", (sess["id"],))
    audit("authenticator_set", request, sess)
    if sess["stage"] == "full":
        _tell_owner(request, f"🔐 Admin panel: the authenticator app was set up again · {_when()}.", revoke_button=True)
    return _j({"ok": True, **_factors()})


@route("enroll/passkey/remove", "POST", ("enroll", "full"))
async def api_passkey_remove(request, sess):
    _need_stepup(sess)
    data = await _body(request)
    pid = data.get("id")
    f = _factors()
    if not isinstance(pid, int) or pid not in [p["id"] for p in f["passkeys"]]:
        raise PanelError(404, "No such passkey.", "unknown")
    if sess["stage"] == "full" and len(f["passkeys"]) <= 1 and not f["totp"]:
        raise PanelError(409, "That's your only way in: add another passkey or the authenticator first.", "last")
    _x("DELETE FROM admin_passkeys WHERE id = ?", (pid,))
    audit("passkey_removed", request, sess, {"id": pid})
    return _j({"ok": True, **_factors()})


@route("enroll/totp/remove", "POST", ("full",))
async def api_totp_remove(request, sess):
    _need_stepup(sess)
    if not _factors()["passkeys"]:
        raise PanelError(409, "That's your only way in: add a passkey first.", "last")
    _x("DELETE FROM admin_totp WHERE id = 1")
    audit("authenticator_removed", request, sess)
    return _j({"ok": True, **_factors()})


@route("enroll/finish", "POST", ("enroll",))
async def api_enroll_finish(request, sess):
    if not sess["added_factor"] or not _has_factor():
        raise PanelError(409, "Add a passkey or the authenticator app first.", "none")
    codes = _new_recovery_codes()
    audit("recovery_codes_made", request, sess, {"mode": sess["mode"]})
    return _promote(request, sess, sess["factor"] or "setup-code", {"recovery_codes": codes})


@route("recovery/regenerate", "POST", ("full",))
async def api_recovery_regenerate(request, sess):
    _need_stepup(sess)
    codes = _new_recovery_codes()
    audit("recovery_codes_made", request, sess, {"mode": "regenerate"})
    return _j({"ok": True, "recovery_codes": codes})


# sessions, settings, activity -------------------------------------------------------------------------------------

@route("sessions", "GET")
async def api_sessions(request, sess):
    return _j({"ok": True, "sessions": _sessions_list(sess["id"])})


@route("sessions/revoke", "POST")
async def api_sessions_revoke(request, sess):
    data = await _body(request)
    if data.get("all") is True:
        n = revoke_all("signed out everywhere")
        audit("revoke_all", request, sess, {"sessions": n})
        resp = _j({"ok": True, "signed_out": True})
        _drop_cookie(resp)
        return resp
    sid = data.get("id")
    if not isinstance(sid, int) or isinstance(sid, bool):
        raise PanelError(400, "Invalid request.", "bad_request")
    n = _x("UPDATE admin_sessions SET revoked_at = ?, revoked_why = 'signed out from the panel' WHERE id = ? AND "
           "revoked_at IS NULL", (time.time(), sid))
    audit("session_revoked", request, sess, {"id": sid})
    resp = _j({"ok": True, "signed_out": sid == sess["id"], "changed": n})
    if sid == sess["id"]:
        _drop_cookie(resp)
    return resp


@route("settings", "GET")
async def api_settings(request, sess):
    return _j({"ok": True, "tg_lock": tg_admin_locked(),
               "stepup_left": max(0, int(STEPUP_SECONDS - (time.time() - (sess["stepup_at"] or 0))))})


@route("settings/lock", "POST")
async def api_settings_lock(request, sess):
    _need_stepup(sess)
    data = await _body(request)
    if not isinstance(data.get("locked"), bool):
        raise PanelError(400, "Invalid request.", "bad_request")
    on = data["locked"]
    _set_lock(on)
    audit("setting_tg_lock", request, sess, {"locked": on})
    _tell_owner(request, ("🔒 Telegram admin is now LOCKED from the panel: the four bots refuse admin commands and "
                          "buttons in Telegram until you unlock it in the panel." if on else
                          "🔓 Telegram admin is unlocked again (from the panel).") + f" · {_when()}")
    return _j({"ok": True, "tg_lock": tg_admin_locked()})


@route("audit", "GET")
async def api_audit(request, sess):
    rows = _q("SELECT id, at, session_id, ip, device, event, detail, result FROM admin_audit ORDER BY id DESC LIMIT 150")
    return _j({"ok": True, "rows": rows})


# --- dashboard --------------------------------------------------------------------------------------------------------

_PERIODS = {"today": 1, "7": 7, "30": 30}


def _period(request) -> str:
    p = request.query.get("period", "today")
    if p not in _PERIODS:
        raise PanelError(400, "Unknown period.", "bad_request")
    return p


def _shop_since(period: str) -> str:
    """UTC start of the shop's local day (REPORT_UTC_OFFSET) N-1 days ago."""
    offset = timedelta(hours=S.REPORT_UTC_OFFSET)
    local = (datetime.utcnow() + offset).replace(hour=0, minute=0, second=0, microsecond=0)
    return (local - timedelta(days=_PERIODS[period] - 1) - offset).isoformat()


def _offset_label() -> str:
    o = S.REPORT_UTC_OFFSET
    return "UTC" if not o else f"UTC{'+' if o > 0 else '−'}{abs(o):g}"


def shop_card(period: str) -> dict:
    since = _shop_since(period)
    counts, revenue = S.db_sales_since(since)
    methods = S.db_sales_by_method_since(since)
    title = lambda k: S.MENU.get(k, (k,))[0]
    conn = sqlite3.connect(S.DB_PATH, timeout=5)
    try:
        awaiting = conn.execute("SELECT COUNT(*) FROM orders WHERE status = 'awaiting_confirmation'").fetchone()[0]
        mtk = conn.execute(
            "SELECT items_json, total FROM orders WHERE COALESCE(settled_at, created_at) >= ? AND status NOT IN "
            "('awaiting_payment', 'awaiting_receipt', 'awaiting_confirmation', 'cancelled', 'rejected') AND "
            f"{S.SALE_SQL} AND items_json LIKE '%mtk_%'", (since,)).fetchall()
    finally:
        conn.close()
    toolkit_units, toolkit_revenue = 0, 0.0
    for items_json, total in mtk:
        try:
            items = json.loads(items_json or "{}")
        except ValueError:
            continue
        units = sum(int(q) for k, q in items.items() if k in S.TOOLKIT_DAYS)
        toolkit_units += units
        if units and all(k in S.TOOLKIT_DAYS for k in items):
            toolkit_revenue += float(total or 0)
    return {"ok": True, "basis": f"local days ({_offset_label()})", "revenue": round(revenue, 2),
            "orders": sum(c for _, _, c in methods), "units": sum(q for _, q in counts),
            "top": [[title(k), q] for k, q in counts[:6]],
            "methods": [[m, round(r, 2), c] for m, r, c in methods[:6]],
            "queue": {"pending_units": S.db_pending_order_count(), "awaiting_check": awaiting,
                      "unread_inbox": S.db_unread_inbox_count(), "open_tickets": S.db_unresolved_ticket_count()},
            "toolkit": {"units": toolkit_units, "revenue": round(toolkit_revenue, 2)}}


def web_card(period: str) -> dict:
    first, last, label = S._web_stats_days(period)
    try:
        S.web_stats_flush()
    except Exception:
        pass
    d = S.web_stats_data(first, last)
    m = lambda metric: d["m"].get(metric, {})
    visitors = m("visitors").get("", 0)
    dev = m("device")
    steps = m("step")
    src = m("source")
    return {"ok": True, "basis": f"local days ({_offset_label()})", "first": first, "last": last,
            "enabled": S._web_enabled(), "visitors": visitors, "pageviews": m("pageviews").get("", 0),
            "phone": dev.get("phone", 0), "computer": dev.get("computer", 0), "tablet": dev.get("tablet", 0),
            "steps": {k: steps.get(k, 0) for k in ("view", "cart", "checkout", "pay")},
            "orders": d["orders"], "paid": d["paid"], "revenue": d["revenue"],
            "signups": sum(m("signup").values()), "logins": sum(m("login").values()),
            "sources": [[name, src.get(key, 0)] for key, name in S.WEB_STATS_SOURCE_NAMES if src.get(key, 0)]}


async def _remote(url: str, key_var: str, period: str) -> dict:
    """GET <bot>/api/panel/stats?days=N with that bot's key; {"ok": False, "why": …} when it can't answer (5 s)."""
    key = _env(key_var)
    if not url or len(key) < 16:
        return {"ok": False, "why": "not connected yet (address or key not set)"}
    import httpx
    try:
        async with httpx.AsyncClient(timeout=5, follow_redirects=False) as http:
            r = await http.get(url.rstrip("/") + "/api/panel/stats", params={"days": _PERIODS[period]},
                               headers={"X-Api-Key": key})
    except Exception as e:
        return {"ok": False, "why": f"no answer ({type(e).__name__})"}
    if r.status_code != 200:
        return {"ok": False, "why": f"answered {r.status_code}"}
    try:
        data = r.json()
    except ValueError:
        return {"ok": False, "why": "not JSON"}
    if not isinstance(data, dict):
        return {"ok": False, "why": "not JSON"}
    return {**data, "ok": True}


def chatbot_card(period: str) -> dict:
    row = _q("SELECT at, json FROM panel_bot_stats WHERE bot = 'chatbot'", one=True)
    if row is None:
        return {"ok": False, "why": "no report from the chatbot yet"}
    age = time.time() - row["at"]
    if age > 30 * 60:
        return {"ok": False, "why": "last report " + datetime.utcfromtimestamp(row["at"]).strftime("%d %b %H:%M UTC")}
    data = json.loads(row["json"])
    return {"ok": True, "basis": "UTC days", "at": row["at"], **(data["periods"].get(period) or {}),
            "now": data.get("now") or {}}


@route("dash/shop", "GET")
async def api_dash_shop(request, sess):
    p = _period(request)
    return _j(await asyncio.get_running_loop().run_in_executor(None, shop_card, p))


@route("dash/web", "GET")
async def api_dash_web(request, sess):
    p = _period(request)
    return _j(await asyncio.get_running_loop().run_in_executor(None, web_card, p))


@route("dash/utdreg", "GET")
async def api_dash_utdreg(request, sess):
    return _j(await _remote(getattr(S, "AUTOMATION_API_URL", ""), "PANEL_UTDREG_KEY", _period(request)))


@route("dash/toolkit", "GET")
async def api_dash_toolkit(request, sess):
    p = _period(request)
    url = _env("MEDICAL_TOOLKIT_API_URL", "https://medicaltoolkit.app")
    out = await _remote(url, "PANEL_TOOLKIT_KEY", p)
    try:   # plans are sold in this shop: its own numbers, whatever the Toolkit answers
        out["sales"] = (await asyncio.get_running_loop().run_in_executor(None, shop_card, p))["toolkit"]
    except Exception:
        logger.exception("panel: toolkit sales")
    return _j(out)


@route("dash/chatbot", "GET")
async def api_dash_chatbot(request, sess):
    return _j(chatbot_card(_period(request)))


# --- install --------------------------------------------------------------------------------------------------------

def install(api_app, shop_module) -> None:
    """Called by bot.py's build_api_app: the routes (always registered; they answer only while enabled, on the admin
    host). The host middleware is added by build_api_app as the outermost one."""
    global S
    S = shop_module
    try:
        db_init()
    except Exception:
        logger.exception("panel: tables not made")
    api_app.router.add_route("*", "/admin", http_page)
    api_app.router.add_route("*", "/admin/static/{name}", http_static)
    api_app.router.add_route("*", "/admin/api/login/tg_callback", http_tg_callback)
    api_app.router.add_route("*", "/admin/api/{name:.+}", http_api)
    api_app.router.add_route("*", "/api/panel/lock", http_panel_lock)
    api_app.router.add_route("*", "/api/panel/chatbot_stats", http_panel_chatbot_stats)
