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
Everything is recorded in admin_audit. All of the panel's data (sessions, passkeys, authenticator, recovery codes,
set-up codes, audit, the lock, the reset marker) lives in its OWN SQLite file next to DB_PATH (db_path(): admin_panel.db),
which the nightly backup, 🗄 Backup and /restore never touch, so restoring a backup can't change who gets in. A sign-in
alert's "🚫 Not me" button signs out that one sign-in, once; passkeys are never refused by the wrong-code counters (only
authenticator and recovery codes are: 5 per sign-in, 20 an hour, 60 a day in all). Off unless ADMIN_PANEL_ENABLED=1 and ADMIN_PANEL_SECRET (≥ 32 characters) is set;
answers only on ADMIN_PANEL_HOST (admin.medicaccounts.app), which answers nothing else.

🔒 Lock Telegram admin: a panel setting (needs a fresh passkey / authenticator check to change). While on, this bot,
@Utdreg_bot, the support chatbot and the Medical Toolkit refuse admin commands and buttons from Telegram ("Admin
actions from Telegram are locked — unlock in the panel"). The other bots read it from GET /api/panel/lock with their own
key (PANEL_UTDREG_KEY, PANEL_TOOLKIT_KEY, PANEL_CHATBOT_KEY), cache it a few seconds and keep the last answer they got
(saved in their own data): once they read "locked" they stay locked until the shop answers "unlocked" (or 404: the
panel is off); only a bot that never got an answer, or whose last answer was "unlocked", treats "can't reach the shop"
as unlocked. With the panel switched off (ADMIN_PANEL_ENABLED unset) the lock is off too.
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
TRUST_COOKIE = "__Host-ma_trust"      # a trusted device (owner, 9 Dec 2026): passkey-only sign-in, longer sessions
TRUST_SECONDS = 30 * 86400            # a trust lasts 30 days from its last use (sliding) ...
TRUST_MAX_SECONDS = 180 * 86400       # ... but never more than 180 days from when it was made
TRUST_MAX_DEVICES = 5                 # the oldest trusted device is dropped when a sixth is added
# owner, 10 Dec 2026 ("stay logged in … without Telegram or the code every time"; branch trusted-device-2): a session
# on a trusted device lasts as long as its trust: 30 days idle (= the trust's own sliding end), capped at the trust's
# created_at + TRUST_MAX_SECONDS; and a live trust cookie signs straight in (factor trusted_device)
TRUSTED_IDLE_SECONDS = 30 * 86400     # a session on a trusted device: 30 days idle ...
TRUSTED_ABSOLUTE_SECONDS = TRUST_MAX_SECONDS   # ... at most until its trust's 180-day cap (others: IDLE/ABSOLUTE_SECONDS)
TRUST_NOTE_SECONDS = 86400            # the "new sign-in (trusted device)" note: at most once a day per device (automatic)
_TRUSTABLE_FACTORS = ("passkey", "passkey_trusted", "authenticator", "trusted_device")   # never a recovery / set-up code
IDLE_SECONDS = 30 * 60
ABSOLUTE_SECONDS = 12 * 3600
TG_STAGE_SECONDS = 10 * 60          # Telegram done, second factor pending
ENROLL_STAGE_SECONDS = 15 * 60      # set-up code / recovery code used, enrolment pending
STEPUP_SECONDS = 5 * 60             # a fresh second factor for the lock switch and sign-in method changes
CHALLENGE_SECONDS = 5 * 60
BOOT_SECONDS = 10 * 60
OAUTH_SECONDS = 10 * 60
RECOVERY_CODES = 10
NOT_ME_GRACE_SECONDS = 120          # a sign-in ended by "🚫 Not me" may still switch the lock ON this long (R2)
_GRACE_ROUTES = {"settings/lock", "2fa/passkey/options", "2fa/passkey/verify", "2fa/totp", "factors"}
LOCK_META = "admin_panel_tg_lock"
RESET_META = "admin_panel_reset_used"
LOCK_TEXT = "🔒 Admin actions from Telegram are locked — unlock in the panel."
PANEL_KEYS = {   # bot-to-bot keys of the panel (never CATALOG_API_KEY): which paths each may call on this bot
    "PANEL_UTDREG_KEY": frozenset(("/api/panel/lock", "/api/panel/inbox")),
    "PANEL_TOOLKIT_KEY": frozenset(("/api/panel/lock", "/api/panel/inbox")),
    "PANEL_CHATBOT_KEY": frozenset(("/api/panel/lock", "/api/panel/chatbot_stats", "/api/panel/inbox",
                                    "/api/panel/commands", "/api/panel/chatbot_state")),
}
_STATIC = {"panel.js": "text/javascript; charset=utf-8", "panel.css": "text/css; charset=utf-8",
           "mark.svg": "image/svg+xml", "shop.js": "text/javascript; charset=utf-8",
           "stock.js": "text/javascript; charset=utf-8", "orders.js": "text/javascript; charset=utf-8",
           "sheet.js": "text/javascript; charset=utf-8", "cwprices.js": "text/javascript; charset=utf-8",
           "coworkers.js": "text/javascript; charset=utf-8",
           "payments.js": "text/javascript; charset=utf-8",
           "toolkit.js": "text/javascript; charset=utf-8", "toolkit.png": "image/png",
           "tabs.js": "text/javascript; charset=utf-8", "push.js": "text/javascript; charset=utf-8",
           "icon-180.png": "image/png", "icon-192.png": "image/png", "icon-512.png": "image/png"}
_DIR = os.path.join(os.path.dirname(os.path.abspath(__file__)), "admin_panel")
_TOKEN_RE = re.compile(r"[A-Za-z0-9_-]{20,128}")
_RECOVERY_ALPHABET = "ABCDEFGHJKMNPQRSTUVWXYZ23456789"   # no 0/O, 1/I/L
_LOCK_CACHE = {"at": -1e9, "v": False}
_WARNED: dict = {}
_TASKS: set = set()

CSP = ("default-src 'none'; script-src 'self'; style-src 'self'; img-src 'self' blob:; connect-src 'self'; "
       "font-src 'self'; manifest-src 'self'; worker-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'self'")


def _url_origin(url: str) -> str:
    """scheme://host[:port] of a URL, or "" when it isn't an http(s) URL."""
    from urllib.parse import urlsplit
    try:
        u = urlsplit((url or "").strip())
    except ValueError:
        return ""
    if u.scheme not in ("https", "http") or not u.netloc or any(c in u.netloc for c in " ;'\"\\"):
        return ""
    return f"{u.scheme}://{u.netloc}".lower()


def toolkit_frame_url() -> str:
    return _env("ADMIN_PANEL_TOOLKIT_URL", "https://medicaltoolkit.app")


def _csp() -> str:
    """CSP plus frame-src: the Shop tab's preview frames the website (S._web_site_url) and the Medical Toolkit (G11)."""
    frames = [o for o in dict.fromkeys((_url_origin(S._web_site_url() if S is not None else ""),
                                        _url_origin(toolkit_frame_url()))) if o]
    return CSP + ("; frame-src " + " ".join(frames) if frames else "")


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
    return (request.host or "").split(":")[0].strip().lower().rstrip(".") == rp_id().rstrip(".")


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
    revoked_why TEXT,
    grace_until REAL,                 -- ended by "🚫 Not me": until then it may only switch the lock ON (R2)
    trust_id INTEGER,                 -- the trusted device it runs on (admin_trusted_devices.id), if any
    full_at REAL,                     -- when it became a full session
    stepup_method TEXT                -- the factor of its last check (passkey / authenticator / …)
);
CREATE TABLE IF NOT EXISTS admin_trusted_devices (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    token_hash TEXT UNIQUE NOT NULL,  -- SHA-256 of the __Host-ma_trust cookie (never the value)
    tg_id INTEGER NOT NULL,
    label TEXT,
    device TEXT,
    ua_hash TEXT,                     -- bound to the User-Agent, as sessions are
    ip TEXT,
    created_session INTEGER,
    created_at REAL NOT NULL,
    last_used REAL,
    expires_at REAL NOT NULL,         -- slides to last use + 30 days, capped at created_at + 180 days
    revoked_at REAL,
    revoked_why TEXT,
    noted_at REAL                     -- the owner's last "new sign-in (trusted device)" note (≤ 1 a day, automatic)
);
CREATE TABLE IF NOT EXISTS admin_passkeys (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    created_session INTEGER,          -- the sign-in that added it (a reset keeps only those of its own session)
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
    created_session INTEGER,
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
CREATE TABLE IF NOT EXISTS panel_meta (
    key TEXT PRIMARY KEY,
    value TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS panel_inbox (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    bot TEXT NOT NULL,                -- shop / utdreg / chatbot / toolkit
    source_id TEXT,                   -- the sending bot's own id for the item (a retried push is stored once)
    kind TEXT NOT NULL,
    title TEXT NOT NULL,
    body TEXT NOT NULL,               -- secrets masked (bot._mask_secrets)
    buttons TEXT,                     -- JSON list of the Telegram buttons' labels
    media_kind TEXT,                  -- photo / document / video / …
    media_file_id TEXT,               -- the shop's own Telegram file id (shop items only)
    ref TEXT,                         -- what it is about, e.g. "order:123", "ticket:45"
    tg_message_id INTEGER,
    created_at REAL NOT NULL,
    read_at REAL
);
CREATE UNIQUE INDEX IF NOT EXISTS panel_inbox_src ON panel_inbox (bot, source_id);
CREATE INDEX IF NOT EXISTS panel_inbox_at ON panel_inbox (created_at);
CREATE TABLE IF NOT EXISTS panel_push_subs (   -- 🔔 phone notifications (owner, 11 Dec 2026): Web Push subscriptions
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    endpoint_hash TEXT UNIQUE NOT NULL, -- SHA-256 hex of the endpoint (the page finds "this device" with it)
    sub_enc TEXT NOT NULL,             -- {endpoint, p256dh, auth} AES-GCM-encrypted with a key from ADMIN_PANEL_SECRET
    host TEXT,                         -- the push service's host name (shown, logged)
    label TEXT,
    device TEXT,                       -- "iPhone · Safari", like the trusted devices
    trust_id INTEGER,                  -- the trusted device it was made on: removing that device removes it
    session_id INTEGER,                -- the sign-in that made it (🚫 Not me on that sign-in removes it)
    created_at REAL NOT NULL,
    last_ok REAL,
    fails INTEGER NOT NULL DEFAULT 0
);
CREATE TABLE IF NOT EXISTS panel_bot_stats (
    bot TEXT PRIMARY KEY,
    at REAL NOT NULL,
    json TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS panel_commands (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    cid TEXT UNIQUE NOT NULL,         -- random; the only id the browser and the chatbot see
    action TEXT NOT NULL,             -- tg_reply / tg_resume / order / pause / chat_read / web_sync
    args TEXT,                        -- JSON; NULL once the command is over (a reply's text is never kept)
    state TEXT NOT NULL,              -- queued / leased / done / failed / expired / lost
    created_at REAL NOT NULL,
    expires_at REAL NOT NULL,         -- queued: taken by then or expired; leased: answered by then or lost
    leased_at REAL,
    done_at REAL,
    result TEXT,                      -- JSON {ok, code, note, data?}; data dropped 10 minutes after done_at
    session_id INTEGER,
    idem TEXT,
    audit TEXT                        -- JSON [event, detail] written to admin_audit once the command is over
);
CREATE UNIQUE INDEX IF NOT EXISTS panel_commands_idem ON panel_commands (session_id, idem) WHERE idem IS NOT NULL;
CREATE TABLE IF NOT EXISTS panel_previews (   -- G11: the Shop tab's previews (one-use ticket → read-only pv_ token)
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    ticket_hash TEXT UNIQUE NOT NULL,  -- SHA-256 of the one-use ticket (60 s, in the frame's #fragment only)
    token_hash TEXT UNIQUE,            -- SHA-256 of the pv_ token (customer / coworker previews), set when opened
    mode TEXT NOT NULL,                -- visitor / customer / coworker
    flavour TEXT NOT NULL,             -- site / app
    subject INTEGER,                   -- the customer's user id or the coworker id
    session_id INTEGER NOT NULL,       -- the panel sign-in that made it: the token dies with it
    pending_json TEXT,                 -- S5 (later): a change to preview
    sample_json TEXT,                  -- 🧪 sample orders shown only in this preview (never in the shop DB)
    ticket_expires REAL NOT NULL,
    expires_at REAL NOT NULL,          -- the token's end (15 minutes after it was made)
    opened_at REAL,
    created_at REAL NOT NULL
);
"""

_SCHEMA_DONE: dict = {}
PANEL_TABLES = ("admin_sessions", "admin_passkeys", "admin_totp", "admin_recovery_codes", "admin_challenges",
                "admin_audit", "panel_bot_stats", "panel_inbox", "panel_commands", "panel_previews", "admin_trusted_devices",
                "panel_push_subs")
PANEL_META_KEYS = (LOCK_META, RESET_META, "admin_panel_user_handle")


def db_path() -> str:
    """The panel's OWN SQLite file, next to the shop's DB_PATH (security review H1, 8 Dec 2026): the nightly backup,
    🗄 Backup, /restore and every DB export only ever touch DB_PATH, so restoring a (doctored or old) backup can never
    add or bring back a passkey, a recovery code, the set-up state, the lock or the reset marker.
    ADMIN_PANEL_DB_PATH overrides it."""
    custom = _env("ADMIN_PANEL_DB_PATH")
    if custom:
        return custom
    shop = os.path.abspath(S.DB_PATH)
    path = os.path.join(os.path.dirname(shop), "admin_panel.db")
    return path if path != shop else os.path.join(os.path.dirname(shop), "admin_panel_store.db")


def _migrate(conn) -> None:
    """Once per panel file: panel tables and meta keys found in the shop DB are DROPPED there, never imported (no real
    panel data was ever live in the shop DB, and anything there could have come from a restored backup). Marked done in
    panel_meta, so tables a later /restore brings back are ignored for good."""
    if conn.execute("SELECT 1 FROM panel_meta WHERE key = 'migrated_from_shop_db'").fetchone():
        return
    dropped = 0
    try:
        shop = sqlite3.connect(S.DB_PATH, timeout=10)
        try:
            have = {r[0] for r in shop.execute("SELECT name FROM sqlite_master WHERE type = 'table'")}
            for table in PANEL_TABLES:
                if table in have:
                    shop.execute(f"DROP TABLE {table}")
                    dropped += 1
            if "app_meta" in have:
                dropped += shop.execute(f"DELETE FROM app_meta WHERE key IN ({', '.join('?' * len(PANEL_META_KEYS))})",
                                        PANEL_META_KEYS).rowcount
            shop.commit()
        finally:
            shop.close()
    except Exception:
        logger.exception("panel: removing old panel tables from the shop DB failed")
    conn.execute("INSERT OR REPLACE INTO panel_meta (key, value) VALUES ('migrated_from_shop_db', ?)", (_now_iso(),))
    conn.commit()
    if dropped:
        logger.warning("panel: removed %d old panel tables / keys from the shop DB (not imported)", dropped)


def _db():
    path = db_path()
    first = _SCHEMA_DONE.get("path") != path
    if first:   # owner-only file (0600), made so before SQLite opens it; an existing one is tightened
        try:
            os.close(os.open(path, os.O_RDWR | os.O_CREAT, 0o600))
            os.chmod(path, 0o600)
        except OSError:
            logger.exception("panel: could not set the panel file's permissions")
    conn = sqlite3.connect(path, timeout=10)
    conn.row_factory = sqlite3.Row
    if first:
        conn.executescript(SCHEMA)
        for table, col, kind in (("admin_passkeys", "created_session", "INTEGER"),
                                 ("admin_totp", "created_session", "INTEGER"),
                                 ("admin_sessions", "grace_until", "REAL"),
                                 ("admin_sessions", "trust_id", "INTEGER"),
                                 ("admin_sessions", "full_at", "REAL"),
                                 ("admin_sessions", "stepup_method", "TEXT"),
                                 ("admin_trusted_devices", "noted_at", "REAL"),
                                 ("panel_inbox", "cb", "TEXT"),   # cb: the Telegram buttons' callback data (phase 1c)
                                 ("panel_previews", "sample_json", "TEXT")):   # 🧪 the preview's sample orders
            if col not in [r[1] for r in conn.execute(f"PRAGMA table_info({table})")]:
                conn.execute(f"ALTER TABLE {table} ADD COLUMN {col} {kind}")
        conn.execute("CREATE INDEX IF NOT EXISTS panel_inbox_ref ON panel_inbox (ref)")
        conn.commit()
        _migrate(conn)
        _SCHEMA_DONE["path"] = path
    return conn


def db_init() -> None:
    _SCHEMA_DONE.pop("path", None)
    _db().close()


def _meta_get(key: str):
    row = _q("SELECT value FROM panel_meta WHERE key = ?", (key,), one=True)
    return row["value"] if row else None


def _meta_set(key: str, value: str) -> None:
    _x("INSERT INTO panel_meta (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value",
       (key, value))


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
    _x("DELETE FROM admin_trusted_devices WHERE (revoked_at IS NOT NULL AND revoked_at < ?) OR expires_at < ?",
       (cutoff, cutoff))
    _x("DELETE FROM admin_audit WHERE at < ?", ((datetime.utcnow() - timedelta(days=400)).isoformat(),))
    _x("DELETE FROM panel_inbox WHERE created_at < ?", (time.time() - INBOX_DAYS * 86400,))
    _x("DELETE FROM panel_commands WHERE created_at < ?", (time.time() - 7 * 86400,))
    _x("DELETE FROM panel_push_subs WHERE trust_id IS NOT NULL AND trust_id NOT IN (SELECT id FROM "
       "admin_trusted_devices WHERE revoked_at IS NULL AND expires_at > ?)", (time.time(),))   # 🔔 its trusted device ended
    try:   # review L4: texts and chat data don't outlive their window while the chatbot isn't polling
        _cmd_housekeeping()
    except Exception:
        logger.exception("panel: command housekeeping failed")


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


def _ua_family_hash(request) -> str:
    """A trusted device is bound to the OS and browser family only (e.g. "iPhone · Safari", no versions), so a browser
    update doesn't silently drop the trust; sessions keep their exact User-Agent binding."""
    return _hash(_device(request.headers.get("User-Agent", "")), "uafam:")[:32]


def _ip(request) -> str:
    return S._web_mask_ip(S._web_client_ip(request))


# --- Telegram messages to the owner ----------------------------------------------------------------------------------

def _bot(request=None):
    bot = None
    if request is not None:
        bot = getattr(request.app.get("application"), "bot", None)
    return bot or S._WEB_BOT.get("bot")


def _tell_owner(request, text: str, notme_session: int = None, notme_seconds: float = None) -> None:
    """A message to ADMIN_CHAT_ID from this bot, fire and forget (never blocks or fails a panel request).
    notme_session: a "🚫 Not me" button that signs out THAT sign-in only, works once (security review H2)."""
    bot = _bot(request)
    if bot is None or not _admin_id():
        return
    markup = None
    if notme_session:
        try:
            from telegram import InlineKeyboardButton, InlineKeyboardMarkup
            nonce = secrets.token_urlsafe(12)
            now = time.time()
            _x("INSERT INTO admin_challenges (session_id, kind, value, created_at, expires_at) VALUES (?, 'notme', ?, ?, ?)",
               (notme_session, _hash(nonce, "notme:"), now, now + (notme_seconds or ABSOLUTE_SECONDS) + 3600))
            markup = InlineKeyboardMarkup([[InlineKeyboardButton("🚫 Not me: sign out this sign-in",
                                                                 callback_data=f"apanel:nm:{notme_session}:{nonce}")]])
        except Exception:
            logger.exception("panel: Not me button not made")

    async def run():
        try:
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
        value = enabled() and _meta_get(LOCK_META) == "1"
    except Exception:
        logger.exception("panel: lock state unreadable; treated as unlocked")
    _LOCK_CACHE.update(at=now, v=value)
    return value


def _set_lock(on: bool) -> None:
    _meta_set(LOCK_META, "1" if on else "0")
    _LOCK_CACHE.update(at=-1e9)
    if on and S is not None and hasattr(S, "admin_shop_sessions_revoke"):
        S.admin_shop_sessions_revoke()   # G5: every open Admin Shop ends; unlocking doesn't bring them back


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


async def tg_notme_callback(update, context):
    """🚫 Not me (under a sign-in alert): signs out the sign-in it was sent for (a session keeps its id across its steps,
    so that is the whole sign-in), once. An old or used button, or one for a session already ended, does nothing; the
    owner's other sessions are never touched, so someone holding his Telegram can't use it to keep him out (security
    review H2). Runs before the lock gate (same group), so it checks the lock itself; it always ends the update."""
    from telegram.ext import ApplicationHandlerStop
    q = update.callback_query
    if q is None or q.from_user is None or q.from_user.id != _admin_id():
        if q is not None:
            await q.answer("Not authorized.", show_alert=True)
        raise ApplicationHandlerStop
    if tg_admin_locked():
        await q.answer(LOCK_TEXT, show_alert=True)
        raise ApplicationHandlerStop
    m = re.fullmatch(r"apanel:nm:(\d{1,12}):([A-Za-z0-9_-]{8,40})", q.data or "")
    row = None
    if m:
        row = _q("SELECT id FROM admin_challenges WHERE kind = 'notme' AND session_id = ? AND value = ? AND "
                 "used_at IS NULL AND expires_at > ?", (int(m.group(1)), _hash(m.group(2), "notme:"), time.time()), one=True)
    if row is None or _x("UPDATE admin_challenges SET used_at = ? WHERE id = ? AND used_at IS NULL",
                         (time.time(), row["id"])) != 1:
        await q.answer("This button no longer works.", show_alert=True)
        raise ApplicationHandlerStop
    sid = int(m.group(1))
    srow = _q("SELECT trust_id FROM admin_sessions WHERE id = ?", (sid,), one=True)
    n = _x("UPDATE admin_sessions SET revoked_at = ?, revoked_why = 'not me (Telegram)', grace_until = ? WHERE id = ? "
           "AND revoked_at IS NULL", (time.time(), time.time() + NOT_ME_GRACE_SECONDS, sid))
    trust_n = 0
    if n == 1:   # only when it ended a live sign-in: an old button in the chat can't strip trust from an idle device
        trust_n = _x("UPDATE admin_trusted_devices SET revoked_at = ?, revoked_why = 'not me (Telegram)' WHERE "
                     "revoked_at IS NULL AND (id = ? OR created_session = ?)",
                     (time.time(), (srow or {}).get("trust_id") or -1, sid))
        for tid in [r["id"] for r in _q("SELECT id FROM admin_trusted_devices WHERE id = ? OR created_session = ?",
                                         ((srow or {}).get("trust_id") or -1, sid))]:
            push_drop("not me (Telegram)", trust_id=tid)
        push_drop("not me (Telegram)", session_id=sid)
    audit("notme_from_telegram", detail={"session": sid, "ended": n, "trust_removed": trust_n})
    await q.answer("That sign-in is signed out." if n else "That sign-in had already ended.", show_alert=True)
    try:
        await q.edit_message_reply_markup(reply_markup=None)
        if n:
            await q.message.reply_text("🚫 That admin panel sign-in is signed out. If it wasn't you, someone has your "
                                       "Telegram: open the panel with your passkey and switch on 🔒 Lock Telegram admin.")
    except Exception:
        pass
    raise ApplicationHandlerStop


def revoke_all(why: str, keep_id: int = None) -> int:
    _x("UPDATE admin_sessions SET grace_until = NULL" + (" WHERE id != ?" if keep_id else ""),
       tuple([keep_id] if keep_id else []))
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
    """GET /api/panel/lock: {"locked": bool, "panel": "on"|"off"} for the other bots' admin gates (their own
    PANEL_*_KEY). Answers 200 even while the panel is switched off ({"locked": false, "panel": "off"}): the bots treat
    every non-200 (a 404 from Railway's edge, an old build) as no answer and keep their last known value (re-review R1)."""
    from aiohttp import web
    if on_admin_host(request):
        raise web.HTTPNotFound()
    if request.method != "GET":
        raise web.HTTPMethodNotAllowed(request.method, ["GET"])
    if panel_key_caller(request) is None:
        return _key_refused(request)
    on = enabled()
    return web.json_response({"locked": tg_admin_locked() if on else False, "panel": "on" if on else "off"},
                             headers={"Cache-Control": "no-store"})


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
    for p in ("today", "7", "30", "all"):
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
    h["Content-Security-Policy"] = _csp()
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
        except Exception:   # anything else still leaves with the panel's headers (no default error page)
            logger.exception("panel: request on the admin host failed (%s)", path[:60])
            resp = web.Response(status=500, text="Something went wrong", content_type="text/plain")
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


def _set_cookie(resp, raw: str, max_age: float = None) -> None:
    """The session cookie: a browser-session cookie (no Max-Age), except on a trusted device (Max-Age = what is left)."""
    kw = {"max_age": max(1, int(max_age))} if max_age else {}
    resp.set_cookie(COOKIE, raw, path="/", secure=True, httponly=True, samesite="Strict", **kw)


def _drop_cookie(resp, name: str = COOKIE) -> None:
    """An expired copy with the same attributes (a __Host- cookie is only replaced by a Secure one)."""
    resp.set_cookie(name, "", path="/", secure=True, httponly=True, max_age=0,
                    samesite="Lax" if name == OAUTH_COOKIE else "Strict")


# --- trusted devices (owner, 9 Dec 2026; widened 10 Dec 2026, branch trusted-device-2) --------------------------------
# A device the owner trusted (with a fresh passkey OR authenticator check, never a recovery code) carries __Host-ma_trust
# (30 days, sliding, ≤ 180 days). Opening the panel there signs straight in (login/trusted: no Telegram, no code, no
# passkey; factor trusted_device, no fresh check, so every write that needs one still asks for the passkey or the
# authenticator); "Sign in with passkey" alone still works too. Its sessions last as long as the trust (30 days idle,
# ≤ the trust's 180-day cap). Only the cookie's SHA-256 is stored; bound to the OS + browser family.

def _trust_hash(raw: str) -> str:
    return _hash(raw, "trust:")


def _set_trust_cookie(resp, raw: str, max_age: float) -> None:
    resp.set_cookie(TRUST_COOKIE, raw, path="/", secure=True, httponly=True, samesite="Strict",
                    max_age=max(1, int(max_age)))


def _trust(request):
    """The live trust record behind this browser's __Host-ma_trust cookie, or None. A missing, forged, expired,
    revoked or other-browser cookie is simply no trust (the normal login), never an error."""
    raw = request.cookies.get(TRUST_COOKIE, "")
    if not isinstance(raw, str) or not _TOKEN_RE.fullmatch(raw):
        return None
    row = _q("SELECT * FROM admin_trusted_devices WHERE token_hash = ?", (_trust_hash(raw),), one=True)
    now = time.time()
    if row is None or row["revoked_at"] is not None or now >= row["expires_at"] \
            or now >= row["created_at"] + TRUST_MAX_SECONDS or not _admin_id() or row["tg_id"] != _admin_id() \
            or not hmac.compare_digest(row["ua_hash"] or "", _ua_family_hash(request)):
        return None
    row["raw"] = raw
    return row


def push_drop(why: str, trust_id: int = None, session_id: int = None, every: bool = False, request=None,
              sess=None) -> int:
    """🔔 Removes Web Push subscriptions (owner, 11 Dec 2026): every one, those made on a trusted device, or those made by
    one sign-in. They go with the same revoke paths as the trusted devices. Audited as push_removed (no endpoint)."""
    try:
        if every:
            n = _x("DELETE FROM panel_push_subs")
        elif trust_id is not None:
            n = _x("DELETE FROM panel_push_subs WHERE trust_id = ?", (trust_id,))
        elif session_id is not None:
            n = _x("DELETE FROM panel_push_subs WHERE session_id = ? AND trust_id IS NULL", (session_id,))
        else:
            return 0
    except sqlite3.Error:
        logger.exception("panel: push subscriptions not removed (%s)", why)
        return 0
    if n:
        audit("push_removed", request, sess, {"why": why[:40], "count": n})
    return n


def _trust_revoke(why: str, trust_id: int = None, push: bool = True) -> int:
    """Ends one trusted device (trust_id) or all of them (and, unless push=False, their phone notifications; all of
    them when every trust ends)."""
    if push:
        push_drop(why, trust_id=trust_id, every=trust_id is None)
    if trust_id is None:
        return _x("UPDATE admin_trusted_devices SET revoked_at = ?, revoked_why = ? WHERE revoked_at IS NULL",
                  (time.time(), why[:40]))
    return _x("UPDATE admin_trusted_devices SET revoked_at = ?, revoked_why = ? WHERE id = ? AND revoked_at IS NULL",
              (time.time(), why[:40], trust_id))


def _trusted_list(current_id: int = None) -> list:
    now = time.time()
    rows = _q("SELECT id, label, device, ip, created_at, last_used, expires_at FROM admin_trusted_devices WHERE "
              "revoked_at IS NULL AND expires_at > ? AND created_at > ? ORDER BY created_at DESC",
              (now, now - TRUST_MAX_SECONDS))
    return [{**r, "current": r["id"] == current_id} for r in rows]


def _trustable_factor(sess: dict) -> bool:
    """A sign-in that may run on (or make) a trusted device: a passkey or authenticator one, or the device's own
    automatic sign-in; never a recovery-code or set-up-code one (owner, 10 Dec 2026: the authenticator counts too)."""
    return (sess.get("factor") or "") in _TRUSTABLE_FACTORS


def _trust_slide(trust: dict, now: float = None) -> float:
    """The trust's new end: 30 days from now, never past created_at + 180 days. Written; returns it."""
    now = now or time.time()
    expires = min(now + TRUST_SECONDS, trust["created_at"] + TRUST_MAX_SECONDS)
    _x("UPDATE admin_trusted_devices SET expires_at = ? WHERE id = ?", (expires, trust["id"]))
    trust["expires_at"] = expires
    return expires


def _trust_attach(sess: dict, trust: dict) -> None:
    """The session runs on a trusted device: it lasts as long as the trust (30 days idle, ≤ the trust's 180-day cap)."""
    if not _trustable_factor(sess):   # the long limits only for a passkey / authenticator sign-in
        return
    exp = trust["created_at"] + TRUST_MAX_SECONDS
    _x("UPDATE admin_sessions SET trust_id = ?, expires_at = ? WHERE id = ?", (trust["id"], exp, sess["id"]))
    sess.update(trust_id=trust["id"], expires_at=exp, trusted=True)


def _session_cookie_age(sess: dict):
    """Max-Age for the session cookie: what is left on a trusted device, None (browser session) otherwise."""
    return max(1, sess["expires_at"] - time.time()) if sess.get("trusted") else None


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
    now = time.time()
    if row is not None and row["revoked_at"] is not None:
        # re-review R2: a full session ended by "🚫 Not me" keeps NOT_ME_GRACE_SECONDS in which it may only switch
        # the lock ON (http_api lets nothing else through), so a userbot pressing every fresh button can't keep the
        # owner from locking
        if (row.get("grace_until") or 0) > now and row["stage"] == "full" and row["tg_id"] == _admin_id() \
                and _admin_id() and now < row["expires_at"] and hmac.compare_digest(row["ua_hash"] or "", _ua_hash(request)):
            row["raw"], row["grace"] = raw, True
            return row
        return None
    if row is None:
        return None
    # a session on a trusted device (its trust still live, and this browser still carrying it) gets the longer limits;
    # once the trust is gone it falls back to the normal ones (30 min idle, 12 h from when it became full)
    trust = _trust(request) if row["stage"] == "full" and row.get("trust_id") else None
    trusted = trust is not None and trust["id"] == row["trust_id"] and _trustable_factor(row)
    limit = row["expires_at"]
    if row.get("trust_id") and not trusted:
        limit = min(limit, (row.get("full_at") or row["created_at"]) + ABSOLUTE_SECONDS)
    why = ""
    if row["tg_id"] != _admin_id() or not _admin_id():
        why = "not the admin"
    elif now >= limit:
        why = "expired"
    elif row["factor"] == "trusted_device" and not trusted and not row.get("stepup_at"):
        why = "trust ended"   # an automatic sign-in that never proved a factor lives only as long as its trust
    elif row["stage"] == "full" and now - row["last_seen"] > (TRUSTED_IDLE_SECONDS if trusted else IDLE_SECONDS):
        why = "idle"
    elif not hmac.compare_digest(row["ua_hash"] or "", _ua_hash(request)):
        why = "other browser"
    if why:
        _x("UPDATE admin_sessions SET revoked_at = ?, revoked_why = ? WHERE id = ?", (now, why, row["id"]))
        audit("session_end", request, row, {"why": why})
        return None
    if now - row["last_seen"] > 15:
        _x("UPDATE admin_sessions SET last_seen = ? WHERE id = ?", (now, row["id"]))
    row["raw"], row["trusted"] = raw, trusted
    if trusted and not why:   # daily use keeps the device trusted: slide its end (at most once a day) + a new cookie
        if min(now + TRUST_SECONDS, trust["created_at"] + TRUST_MAX_SECONDS) - trust["expires_at"] > 86400:
            row["trust_cookie"] = (trust["raw"], _trust_slide(trust, now) - now)
    return row


def _rotate(request, sess: dict, stage: str, seconds: float, **fields) -> str:
    """A new cookie value at each step up (the old one stops working)."""
    raw = secrets.token_urlsafe(32)
    now = time.time()
    sets = {"token_hash": _hash(raw), "stage": stage, "expires_at": now + seconds, "last_seen": now, **fields}
    _x(f"UPDATE admin_sessions SET {', '.join(k + ' = ?' for k in sets)} WHERE id = ?", (*sets.values(), sess["id"]))
    sess.update(sets, raw=raw)
    return raw


def _sessions_list(current_id: int, mine: tuple = ()) -> list:
    now = time.time()
    rows = _q("SELECT id, device, ip, created_at, last_seen, factor, trust_id FROM admin_sessions WHERE stage = 'full' "
              "AND revoked_at IS NULL AND expires_at > ? AND last_seen > ? ORDER BY last_seen DESC",
              (now, now - TRUSTED_IDLE_SECONDS))
    live = {t["id"] for t in _trusted_list()}
    out = []
    for r in rows:
        tid = r.pop("trust_id")
        trusted = tid in live
        if trusted or r["last_seen"] > now - IDLE_SECONDS:   # other_trust: signing it out also ends its trust
            out.append({**r, "trusted": trusted, "current": r["id"] == current_id,
                        "other_trust": trusted and r["id"] != current_id and tid not in mine})
    return out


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
    return bool(v) and _meta_get(RESET_META) != _hash(v, "reset:")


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


GUESS_PER_SESSION = 5        # wrong authenticator / recovery codes in one sign-in (15 minutes) ...
GUESS_PER_HOUR = 20          # ... and over every sign-in together: 20 an hour, 60 a day
GUESS_PER_DAY = 60


def _guess_allowed(request, sess) -> None:
    """Security review H2: only the GUESSABLE factors (6-digit authenticator codes, recovery codes) are limited: per
    sign-in, plus a slow cap over all sign-ins. A passkey is never refused by these counters (an assertion can't be
    guessed), so someone holding the owner's Telegram can't keep him from signing in or switching the lock on."""
    if not S._web_rate(f"apanel:guess:s:{sess['id']}", GUESS_PER_SESSION, 900, record=False):
        raise PanelError(429, "Too many wrong codes in this sign-in. Use your passkey, or sign in again later.",
                         "locked_out")
    if not S._web_rate("apanel:guess:h", GUESS_PER_HOUR, 3600, record=False) or \
            not S._web_rate("apanel:guess:d", GUESS_PER_DAY, 86400, record=False):
        raise PanelError(429, "Too many wrong codes lately. Use your passkey (it always works), or try later.",
                         "locked_out")


def _guess_failed(request, sess, method: str) -> None:
    for key, n, sec in ((f"apanel:guess:s:{sess['id']}", GUESS_PER_SESSION, 900), ("apanel:guess:h", GUESS_PER_HOUR, 3600),
                        ("apanel:guess:d", GUESS_PER_DAY, 86400)):
        S._web_rate(key, n, sec)
    audit("second_factor_failed", request, sess, {"method": method}, "refused")
    capped = not S._web_rate("apanel:guess:h", GUESS_PER_HOUR, 3600, record=False) or \
        not S._web_rate("apanel:guess:d", GUESS_PER_DAY, 86400, record=False)
    if not S._web_rate(f"apanel:guess:s:{sess['id']}", GUESS_PER_SESSION, 900, record=False) or capped:
        if S._web_rate("apanel:guess:alert", 1, 3600):
            _tell_owner(request, f"⚠️ Admin panel: wrong {method} codes from {_device(request.headers.get('User-Agent', ''))}, "
                                 f"network {_ip(request)}" + (": codes are paused for everyone for a while" if capped else "")
                                 + ". Your passkey always works. If this wasn't you, someone has your Telegram login: "
                                 "switch on 🔒 Lock Telegram admin in the panel.", notme_session=sess["id"])


def _passkey_failed(request, sess, why: str) -> None:
    audit("second_factor_failed", request, sess, {"method": "passkey", "why": why[:60]}, "refused")


# --- WebAuthn (py_webauthn, Duo Labs) --------------------------------------------------------------------------------

def _wa_user_handle() -> bytes:
    v = _meta_get("admin_panel_user_handle")
    if not v:
        v = base64.urlsafe_b64encode(secrets.token_bytes(32)).decode().rstrip("=")
        _meta_set("admin_panel_user_handle", v)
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
        _x("INSERT INTO admin_passkeys (credential_id, public_key, sign_count, label, transports, created_at, "
           "created_session) VALUES (?, ?, ?, ?, ?, ?, ?)",
           (bytes_to_base64url(v.credential_id), v.credential_public_key, v.sign_count, label,
            json.dumps(transports if isinstance(transports, list) else [])[:200], time.time(), sess["id"]))
    except sqlite3.IntegrityError:
        raise PanelError(409, "This passkey is already added.", "duplicate")


def _wa_auth_options(sess, trust_id: int = None) -> dict:
    """Assertion options for any enrolled passkey (user verification required). trust_id: the passkey-only sign-in on
    a trusted device (no session yet): the challenge is kept for that trust record instead of a session."""
    import webauthn
    from webauthn.helpers import options_to_json, bytes_to_base64url, base64url_to_bytes
    from webauthn.helpers.structs import PublicKeyCredentialDescriptor, UserVerificationRequirement
    creds = [PublicKeyCredentialDescriptor(id=base64url_to_bytes(r["credential_id"]))
             for r in _q("SELECT credential_id FROM admin_passkeys")]
    if not creds:
        raise PanelError(400, "No passkey is set up.", "none")
    opts = webauthn.generate_authentication_options(rp_id=rp_id(), allow_credentials=creds, timeout=120000,
                                                    user_verification=UserVerificationRequirement.REQUIRED)
    if trust_id is None:
        _challenge_put(sess, "wa_auth", bytes_to_base64url(opts.challenge))
    else:
        now = time.time()
        _x("UPDATE admin_challenges SET used_at = ? WHERE session_id IS NULL AND kind = 'wa_trust' AND payload = ? AND "
           "used_at IS NULL", (now, json.dumps({"t": trust_id})))
        _x("INSERT INTO admin_challenges (session_id, kind, value, payload, created_at, expires_at) VALUES "
           "(NULL, 'wa_trust', ?, ?, ?, ?)", (bytes_to_base64url(opts.challenge), json.dumps({"t": trust_id}), now,
                                              now + CHALLENGE_SECONDS))
    return json.loads(options_to_json(opts))


def _trust_challenge_take(trust_id: int):
    row = _q("SELECT * FROM admin_challenges WHERE session_id IS NULL AND kind = 'wa_trust' AND payload = ? AND "
             "used_at IS NULL AND expires_at > ? ORDER BY id DESC LIMIT 1", (json.dumps({"t": trust_id}), time.time()),
             one=True)
    if row is None or _x("UPDATE admin_challenges SET used_at = ? WHERE id = ? AND used_at IS NULL",
                         (time.time(), row["id"])) != 1:
        return None
    return row


def _wa_authenticate(sess, credential, trust_id: int = None) -> dict:
    import webauthn
    from webauthn.helpers import base64url_to_bytes
    ch = _challenge_take(sess, "wa_auth") if trust_id is None else _trust_challenge_take(trust_id)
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
        if sess.get("grace") and name not in _GRACE_ROUTES:
            return _j({"ok": False, "error": "This sign-in was ended from Telegram. You can only lock Telegram admin now.",
                       "code": "grace"}, 403)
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
    if name.startswith(("shop/", "chat/", "utd/", "toolkit/")):
        # the shop actions (phase 1c) answer the owner himself: what this very task sends him isn't an inbox item
        mark_from_owner(True)
    try:
        out = await fn(request, sess)
        if sess is not None and sess.get("trust_cookie") and hasattr(out, "set_cookie") \
                and not any(c == TRUST_COOKIE for c in getattr(out, "cookies", {})):
            _set_trust_cookie(out, *sess["trust_cookie"])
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
        here = _trust(request) is not None
        trusted = here and bool(_factors()["passkeys"])
        # auto_login (owner, 10 Dec 2026): a live trusted device signs straight in (the page POSTs login/trusted)
        return _j({"ok": True, "stage": "login", "telegram": bool(cfg["client_id"] and cfg["secret"]),
                   "trusted_device": trusted, "auto_login": here and _has_factor()})
    out = {"ok": True, "csrf": _csrf(sess["raw"]), "device": sess["device"]}
    if sess.get("grace"):
        f = _factors()
        out.update(stage="grace", locked=tg_admin_locked(), grace_left=max(0, int(sess["grace_until"] - time.time())),
                   passkey=bool(f["passkeys"]), totp=f["totp"])
        return _j(out)
    if sess["stage"] == "tg":
        f = _factors()
        out.update(stage="verify", passkey=bool(f["passkeys"]), totp=f["totp"], recovery=f["recovery_left"] > 0,
                   bootstrap=_bootstrap_available(), reset=_reset_pending() and _has_factor())
    elif sess["stage"] == "enroll":
        out.update(stage="enroll", mode=sess["mode"], factors=_factors(), added=bool(sess["added_factor"]))
    else:
        out.update(stage="ready", locked=tg_admin_locked(), expires_at=sess["expires_at"],
                   idle_seconds=TRUSTED_IDLE_SECONDS if sess.get("trusted") else IDLE_SECONDS,
                   trusted_device=_trust(request) is not None, long_session=bool(sess.get("trusted")))
    resp = _j(out)
    if sess.get("trust_cookie"):   # the trust slid (daily use): its cookie too
        _set_trust_cookie(resp, *sess["trust_cookie"])
    return resp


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


@route("login/passkey/options", "POST", ())
async def api_login_passkey_options(request, _):
    """The passkey-only sign-in, only on a trusted device (its __Host-ma_trust cookie, this User-Agent) and only while
    at least one passkey exists. Rate-limited like the Telegram login start."""
    trust = _trust(request)
    if trust is None:   # under the anonymous limit only; no audit row when there is no cookie at all
        if request.cookies.get(TRUST_COOKIE):
            audit("trusted_login_refused", request, None, {"why": "no trusted device"}, "refused")
        raise PanelError(403, "This device isn't trusted. Log in with Telegram.", "not_trusted")
    if not S._web_rate(f"apanel:tlogin:{trust['id']}", 10, 3600):   # per trusted device: others can't use it up
        audit("login_rate_limited", request, None, {"path": "trusted", "trust": trust["id"]}, "refused")
        raise PanelError(429, "Too many sign-in attempts. Try again later.", "busy")
    audit("login_start", request, None, {"via": "trusted device", "trust": trust["id"]})
    return _j({"ok": True, "options": _wa_auth_options(None, trust_id=trust["id"])})


@route("login/passkey/verify", "POST", ())
async def api_login_passkey_verify(request, _):
    trust = _trust(request)
    if trust is None:
        audit("trusted_login_refused", request, None, {"why": "no trusted device"}, "refused")
        raise PanelError(403, "This device isn't trusted. Log in with Telegram.", "not_trusted")
    data = await _body(request)
    try:
        _wa_authenticate(None, data.get("credential"), trust_id=trust["id"])
    except PanelError as e:
        audit("second_factor_failed", request, None, {"method": "passkey_trusted", "why": e.code}, "refused")
        raise
    again = _trust(request)   # revoked while the passkey prompt was open?
    if again is None or again["id"] != trust["id"]:
        audit("trusted_login_refused", request, None, {"why": "trust ended during sign-in"}, "refused")
        raise PanelError(403, "This device isn't trusted any more. Log in with Telegram.", "not_trusted")
    return _trusted_sign_in(request, trust, "passkey_trusted")


def _trusted_sign_in(request, trust: dict, factor: str):
    """A full session on a live trusted device, at once (no Telegram step). factor passkey_trusted: a passkey was just
    checked (a fresh check, the note every time); trusted_device (owner, 10 Dec 2026): the trust cookie alone, no fresh
    check (writes still ask for one), the owner's note at most once a day per device (always the device's first)."""
    now = time.time()
    old = request.cookies.get(COOKIE, "")   # an earlier sign-in step in this browser ends here
    if isinstance(old, str) and _TOKEN_RE.fullmatch(old):
        _x("UPDATE admin_sessions SET revoked_at = ?, revoked_why = 'replaced' WHERE token_hash = ? AND revoked_at IS NULL",
           (now, _hash(old)))
    cap = trust["created_at"] + TRUST_MAX_SECONDS   # the session lasts as long as the trust, never past its cap
    raw = _new_session(request, _admin_id(), "full", cap - now, factor=factor)
    sess = _q("SELECT * FROM admin_sessions WHERE token_hash = ?", (_hash(raw),), one=True)
    passkey = factor == "passkey_trusted"
    _x("UPDATE admin_sessions SET full_at = ?, stepup_at = ?, stepup_method = ?, trust_id = ? WHERE id = ?",
       (now, now if passkey else None, "passkey" if passkey else None, trust["id"], sess["id"]))
    expires = _trust_slide(trust, now)   # sliding, capped at 180 days
    note = passkey or not trust.get("noted_at") or now - trust["noted_at"] >= TRUST_NOTE_SECONDS
    _x("UPDATE admin_trusted_devices SET last_used = ?" + (", noted_at = ?" if note else "") + " WHERE id = ?",
       (now, now, trust["id"]) if note else (now, trust["id"]))
    audit("login_ok", request, sess, {"factor": factor, "trust": trust["id"], "noted": bool(note)})
    if note:
        _tell_owner(request, f"🔐 Admin panel: new sign-in ({'passkey, ' if passkey else ''}trusted device) · "
                             f"{_device(request.headers.get('User-Agent', ''))} · {_when()} · network {_ip(request)}."
                             + ("" if passkey else " (Automatic sign-ins on this device: at most one note a day.)")
                             + "\nNot you? Tap below (it also removes this trusted device), then switch on 🔒 Lock "
                               "Telegram admin from the panel.", notme_session=sess["id"], notme_seconds=cap - now)
    S._web_rate_cleanup()
    try:
        _prune()
    except Exception:
        logger.exception("panel: prune failed")
    resp = _j({"ok": True, "stage": "ready", "csrf": _csrf(raw)})
    _set_cookie(resp, raw, cap - now)
    _set_trust_cookie(resp, trust["raw"], expires - now)
    return resp


@route("login/trusted", "POST", ())
async def api_login_trusted(request, _):
    """Sign straight in on a trusted device (owner, 10 Dec 2026): a live __Host-ma_trust cookie (not revoked, not
    expired, same OS + browser family, ADMIN_CHAT_ID unchanged) and at least one way in still enrolled → a full session,
    no Telegram, no code. 20 an hour per trusted device (others on the address can't use it up)."""
    trust = _trust(request)
    if trust is None or not _has_factor():
        if request.cookies.get(TRUST_COOKIE):
            audit("trusted_login_refused", request, None, {"why": "no trusted device", "via": "auto"}, "refused")
        raise PanelError(403, "This device isn't trusted. Log in with Telegram.", "not_trusted")
    if not S._web_rate(f"apanel:tauto:{trust['id']}", 20, 3600):
        audit("login_rate_limited", request, None, {"path": "trusted_auto", "trust": trust["id"]}, "refused")
        raise PanelError(429, "Too many sign-in attempts. Try again later.", "busy")
    return _trusted_sign_in(request, trust, "trusted_device")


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
    raw = _rotate(request, sess, "full", ABSOLUTE_SECONDS, factor=factor, stepup_at=time.time(),
                  full_at=time.time(), stepup_method=factor)
    trust = _trust(request)
    if trust is not None:   # signed in the long way on a trusted device: its sessions get the longer limits too
        _trust_attach(sess, trust)
    audit("login_ok", request, sess, {"factor": factor, **({"trust": trust["id"]} if trust else {})})
    _tell_owner(request, f"🔐 Admin panel: new sign-in ({factor}) · {_device(request.headers.get('User-Agent', ''))} · "
                         f"{_when()} · network {_ip(request)}.\nNot you? Tap below, then switch on 🔒 Lock Telegram "
                         "admin from the panel.", notme_session=sess["id"],
                notme_seconds=max(0, sess["expires_at"] - time.time()) if sess.get("trusted") else None)
    S._web_rate_cleanup()
    try:
        _prune()
    except Exception:
        logger.exception("panel: prune failed")
    # the one-time "Trust this device?" after a passkey or (owner, 10 Dec 2026) authenticator sign-in; never a recovery code
    offer = factor in ("passkey", "authenticator") and trust is None
    resp = _j({"ok": True, "stage": "ready", "csrf": _csrf(raw), "offer_trust": offer, **(extra or {})})
    _set_cookie(resp, raw, _session_cookie_age(sess))
    return resp


def _stepped_up(request, sess, method: str):
    _x("UPDATE admin_sessions SET stepup_at = ?, stepup_method = ? WHERE id = ?", (time.time(), method, sess["id"]))
    audit("stepup_ok", request, sess, {"method": method})
    return _j({"ok": True, "stepup": True})


# second factor (sign-in in stage tg, a fresh check in stage full) -----------------------------------------------

@route("2fa/passkey/options", "POST", ("tg", "full"))
async def api_2fa_passkey_options(request, sess):
    return _j({"ok": True, "options": _wa_auth_options(sess)})


@route("2fa/passkey/verify", "POST", ("tg", "full"))
async def api_2fa_passkey_verify(request, sess):
    data = await _body(request)
    try:
        _wa_authenticate(sess, data.get("credential"))
    except PanelError as e:
        _passkey_failed(request, sess, e.code)
        raise
    return _promote(request, sess, "passkey") if sess["stage"] == "tg" else _stepped_up(request, sess, "passkey")


@route("2fa/totp", "POST", ("tg", "full"))
async def api_2fa_totp(request, sess):
    _guess_allowed(request, sess)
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
        _guess_failed(request, sess, "authenticator")
        raise PanelError(400, "That code isn't right (or was already used). Wait for the next one.", "invalid")
    return _promote(request, sess, "authenticator") if sess["stage"] == "tg" \
        else _stepped_up(request, sess, "authenticator")


@route("2fa/recovery", "POST", ("tg",))
async def api_2fa_recovery(request, sess):
    _guess_allowed(request, sess)
    data = await _body(request)
    code = _norm_code(data.get("code"))
    ok = len(code) == 12 and _x("UPDATE admin_recovery_codes SET used_at = ? WHERE code_hash = ? AND used_at IS NULL",
                                (time.time(), _recovery_hash(code))) == 1
    if not ok:
        _guess_failed(request, sess, "recovery code")
        raise PanelError(400, "That recovery code isn't valid (or was already used).", "invalid")
    left = _factors()["recovery_left"]
    raw = _rotate(request, sess, "enroll", ENROLL_STAGE_SECONDS, mode="recovery", factor="recovery code")
    audit("recovery_code_used", request, sess, {"left": left})
    _tell_owner(request, f"🔑 Admin panel: a recovery code was used ({left} left) · "
                         f"{_device(request.headers.get('User-Agent', ''))} · {_when()} · network {_ip(request)}. A new "
                         "passkey or authenticator must be added now.", notme_session=sess["id"])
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
    _challenge_put(sess, "boot", _boot_hash(code), BOOT_SECONDS)
    bot = _bot(request)
    if bot is None:
        raise PanelError(503, "The bot can't send messages right now.", "no_bot")
    reset = _reset_pending() and _has_factor()
    text = (f"🔐 Admin panel {'RESET' if reset else 'set-up'} code: {code[:4]}-{code[4:]}\n\nValid 10 minutes, once, "
            f"only in the browser that asked for it ({_device(request.headers.get('User-Agent', ''))}, network "
            f"{_ip(request)}). Type it only on {origin()}.\n"
            + ("Finishing the set-up with it removes every old passkey, authenticator and recovery code.\n" if reset else "")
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
    if len(code) != 8 or not hmac.compare_digest(_boot_hash(code), row["value"]):
        audit("setup_code_failed", request, sess, {"attempt": attempts}, "refused")
        if attempts >= 5:   # five wrong tries spend the code
            _x("UPDATE admin_challenges SET used_at = ? WHERE id = ?", (time.time(), row["id"]))
        raise PanelError(400, "That code isn't right." + (" Send a new one." if attempts >= 5 else ""), "invalid")
    if _x("UPDATE admin_challenges SET used_at = ? WHERE id = ? AND used_at IS NULL", (time.time(), row["id"])) != 1:
        raise PanelError(400, "No live set-up code: send a new one.", "expired")
    # ADMIN_PANEL_RESET: the old ways in are removed only at enroll/finish, once this session's new factor exists
    # (security review M3: an abandoned reset must never leave zero factors, which would reopen the set-up code)
    mode = "reset" if _has_factor() else "bootstrap"
    raw = _rotate(request, sess, "enroll", ENROLL_STAGE_SECONDS, mode=mode, factor="setup-code")
    audit("setup_code_ok", request, sess, {"mode": mode})
    resp = _j({"ok": True, "stage": "enroll", "csrf": _csrf(raw)})
    _set_cookie(resp, raw)
    return resp


# enrolment (stage enroll; or stage full after a fresh check) -----------------------------------------------------

def _boot_hash(code: str) -> str:
    """Keyed with ADMIN_PANEL_SECRET, like the recovery codes."""
    return hmac.new(_secret().encode(), ("boot:" + code).encode(), hashlib.sha256).hexdigest()


def _need_stepup(sess, seconds: float = STEPUP_SECONDS) -> None:
    if sess["stage"] == "full" and time.time() - (sess["stepup_at"] or 0) > seconds:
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
        _tell_owner(request, f"🔐 Admin panel: a passkey was added ({label}) · {_when()}.", notme_session=sess["id"])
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
    replaced = _q("SELECT 1 FROM admin_totp WHERE id = 1", one=True) is not None
    _x("INSERT INTO admin_totp (id, secret_enc, created_at, last_step, created_session) VALUES (1, ?, ?, ?, ?) "
       "ON CONFLICT(id) DO UPDATE SET secret_enc = excluded.secret_enc, created_at = excluded.created_at, "
       "last_step = excluded.last_step, created_session = excluded.created_session",
       (_enc(secret), time.time(), step, sess["id"]))
    _x("UPDATE admin_sessions SET added_factor = 1 WHERE id = ?", (sess["id"],))
    audit("authenticator_set", request, sess, {"replaced": replaced})
    if sess["stage"] == "full":
        _tell_owner(request, f"🔐 Admin panel: the authenticator app was set up again · {_when()}.", notme_session=sess["id"])
    resp = _j({"ok": True, **_factors()})
    # final review (10 Dec 2026): replacing the authenticator is what the owner does when he fears a code leaked, and a
    # device can be trusted with it, so it ends every trusted device too (like removing it)
    t = _trust_revoke("authenticator replaced") if replaced else 0
    if t:
        audit("trust_removed", request, sess, {"all": True, "devices": t, "why": "authenticator replaced"})
        _drop_cookie(resp, TRUST_COOKIE)
        if sess.get("trusted"):
            _set_cookie(resp, sess["raw"])
    return resp


@route("enroll/passkey/remove", "POST", ("enroll", "full"))
async def api_passkey_remove(request, sess):
    _need_stepup(sess)
    data = await _body(request)
    pid = data.get("id")
    f = _factors()
    if not isinstance(pid, int) or pid not in [p["id"] for p in f["passkeys"]]:
        raise PanelError(404, "No such passkey.", "unknown")
    if len(f["passkeys"]) - 1 + (1 if f["totp"] else 0) < 1:   # never zero factors: that would reopen the set-up code (M3)
        raise PanelError(409, "That's your only way in: add another passkey or the authenticator first.", "last")
    _x("DELETE FROM admin_passkeys WHERE id = ?", (pid,))
    audit("passkey_removed", request, sess, {"id": pid})
    t = _trust_revoke("passkey removed")   # removing a way in ends every trusted device (they sign in on their own)
    if t:
        audit("trust_removed", request, sess, {"all": True, "devices": t, "why": "passkey removed"})
    resp = _j({"ok": True, **_factors()})
    if t:
        _drop_cookie(resp, TRUST_COOKIE)
        if sess.get("trusted"):
            _set_cookie(resp, sess["raw"])
    return resp


@route("enroll/totp/remove", "POST", ("full",))
async def api_totp_remove(request, sess):
    _need_stepup(sess)
    if not _factors()["passkeys"]:
        raise PanelError(409, "That's your only way in: add a passkey first.", "last")
    _x("DELETE FROM admin_totp WHERE id = 1")
    audit("authenticator_removed", request, sess)
    # owner, 10 Dec 2026: a device can now be trusted with the authenticator, so removing it ends every trust too
    t = _trust_revoke("authenticator removed")
    if t:
        audit("trust_removed", request, sess, {"all": True, "devices": t, "why": "authenticator removed"})
    resp = _j({"ok": True, **_factors()})
    if t:
        _drop_cookie(resp, TRUST_COOKIE)
        if sess.get("trusted"):
            _set_cookie(resp, sess["raw"])
    return resp


@route("enroll/finish", "POST", ("enroll",))
async def api_enroll_finish(request, sess):
    mine = _q("SELECT (SELECT COUNT(*) FROM admin_passkeys WHERE created_session = ?) + "
              "(SELECT COUNT(*) FROM admin_totp WHERE created_session = ?) AS n", (sess["id"], sess["id"]), one=True)["n"]
    if not sess["added_factor"] or not _has_factor() or not mine:
        raise PanelError(409, "Add a passkey or the authenticator app first.", "none")
    if sess["mode"] == "reset":   # ADMIN_PANEL_RESET: now that the new factor exists, every old way in goes
        conn = _db()
        try:
            conn.execute("DELETE FROM admin_passkeys WHERE created_session IS NULL OR created_session != ?", (sess["id"],))
            conn.execute("DELETE FROM admin_totp WHERE created_session IS NULL OR created_session != ?", (sess["id"],))
            conn.commit()
        finally:
            conn.close()
        revoke_all("reset", keep_id=sess["id"])
        _tell_owner(request, "♻️ Admin panel: RESET done. Every old passkey, authenticator and recovery code was removed "
                             "and every other session signed out. Remove ADMIN_PANEL_RESET from Railway.")
    trust_n = _trust_revoke("re-enrolment (" + str(sess["mode"]) + ")")   # a reset / recovery / set-up clears every trust
    if trust_n:
        audit("trust_removed", request, sess, {"all": True, "devices": trust_n, "why": "enrolment"})
    if _reset_value():   # a reset value set during any set-up counts as used (M3)
        _meta_set(RESET_META, _hash(_reset_value(), "reset:"))
    codes = _new_recovery_codes()
    audit("recovery_codes_made", request, sess, {"mode": sess["mode"]})
    resp = _promote(request, sess, sess["factor"] or "setup-code", {"recovery_codes": codes})
    _drop_cookie(resp, TRUST_COOKIE)
    return resp


@route("recovery/regenerate", "POST", ("full",))
async def api_recovery_regenerate(request, sess):
    _need_stepup(sess)
    codes = _new_recovery_codes()
    audit("recovery_codes_made", request, sess, {"mode": "regenerate"})
    return _j({"ok": True, "recovery_codes": codes})


# sessions, settings, activity -------------------------------------------------------------------------------------

@route("sessions", "GET")
async def api_sessions(request, sess):
    here = _trust(request)   # the trust this browser carries (its session may still have the normal limits)
    return _j({"ok": True, "sessions": _sessions_list(sess["id"], (sess.get("trust_id"), here["id"] if here else None)), "trusted": _trusted_list(here["id"] if here else None),
               "this_trusted": here is not None, "long_session": bool(sess.get("trusted")),
               "max_trusted": TRUST_MAX_DEVICES})


@route("sessions/revoke", "POST")
async def api_sessions_revoke(request, sess):
    data = await _body(request)
    if data.get("all") is True:
        n = revoke_all("signed out everywhere")
        t = _trust_revoke("signed out everywhere")   # every trusted device too
        audit("revoke_all", request, sess, {"sessions": n, "trusted_devices": t})
        resp = _j({"ok": True, "signed_out": True})
        _drop_cookie(resp)
        _drop_cookie(resp, TRUST_COOKIE)
        return resp
    sid = data.get("id")
    if not isinstance(sid, int) or isinstance(sid, bool):
        raise PanelError(400, "Invalid request.", "bad_request")
    _x("UPDATE admin_sessions SET grace_until = NULL WHERE id = ?", (sid,))
    target = _q("SELECT trust_id FROM admin_sessions WHERE id = ? AND revoked_at IS NULL", (sid,), one=True)
    n = _x("UPDATE admin_sessions SET revoked_at = ?, revoked_why = 'signed out from the panel' WHERE id = ? AND "
           "revoked_at IS NULL", (time.time(), sid))
    # final review (10 Dec 2026): another device's session on a trusted device would just sign itself in again
    # (login/trusted), so signing it out from here also ends that device's trust (and its other sessions). A session on
    # this browser's own trust (an older one of this device) keeps the trust: "Sign out and forget this device" ends it.
    t = 0
    here = _trust(request)
    if n and sid != sess["id"] and target and target.get("trust_id") \
            and target["trust_id"] not in (sess.get("trust_id"), (here or {}).get("id")):
        t = _trust_revoke("signed out from the panel", trust_id=target["trust_id"])
        if t:
            _x("UPDATE admin_sessions SET revoked_at = ?, revoked_why = 'trusted device signed out' WHERE trust_id = ? "
               "AND id != ? AND revoked_at IS NULL", (time.time(), target["trust_id"], sess["id"]))
    if n and sid != sess["id"]:   # 🔔 its own (untrusted) notification subscriptions go with it
        push_drop("signed out from the panel", session_id=sid, request=request, sess=sess)
    audit("session_revoked", request, sess, {"id": sid, **({"trust_removed": target["trust_id"]} if t else {})})
    resp = _j({"ok": True, "signed_out": sid == sess["id"], "changed": n, "trust_removed": bool(t)})
    if sid == sess["id"]:
        _drop_cookie(resp)
    return resp


@route("trust/add", "POST")
async def api_trust_add(request, sess):
    """Trust this device: needs a passkey or (owner, 10 Dec 2026) authenticator check in the last STEPUP_SECONDS, in a
    sign-in that used one of them (never a recovery-code / set-up-code sign-in: that is the lost-phone path). Sets
    __Host-ma_trust (30 days, sliding, ≤ 180); at most TRUST_MAX_DEVICES, the oldest dropped."""
    if not _trustable_factor(sess):
        raise PanelError(403, "A sign-in with a recovery or set-up code can't trust a device. Sign in again with "
                              "your passkey or authenticator.", "untrustable")
    if sess.get("stepup_method") not in ("passkey", "authenticator") or \
            time.time() - (sess["stepup_at"] or 0) > STEPUP_SECONDS:
        raise PanelError(403, "Confirm it's you first.", "stepup")
    data = await _body(request)
    label = re.sub(r"[\x00-\x1f\x7f<>]", "", str(data.get("label") or "")).strip()[:40] \
        or _device(request.headers.get("User-Agent", ""))
    old = _trust(request)
    mine = _q("SELECT id FROM admin_trusted_devices WHERE created_session = ? AND revoked_at IS NULL AND id != ?",
              (sess["id"], old["id"] if old else -1))
    if mine:   # one trust per sign-in, unless it replaces the one this browser carries (🚫 Not me ends it whole)
        raise PanelError(409, "This sign-in already trusted a device.", "already_trusted")
    if old is not None:   # trusting it again replaces its record (and its cookie); its notifications move to the new one
        _trust_revoke("replaced", trust_id=old["id"], push=False)
    raw = secrets.token_urlsafe(32)
    now = time.time()
    _x("INSERT INTO admin_trusted_devices (token_hash, tg_id, label, device, ua_hash, ip, created_session, created_at, "
       "last_used, expires_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
       (_trust_hash(raw), _admin_id(), label, _device(request.headers.get("User-Agent", "")), _ua_family_hash(request),
        _ip(request), sess["id"], now, now, now + TRUST_SECONDS))
    trust = _q("SELECT * FROM admin_trusted_devices WHERE token_hash = ?", (_trust_hash(raw),), one=True)
    if old is not None:
        _x("UPDATE panel_push_subs SET trust_id = ? WHERE trust_id = ?", (trust["id"], old["id"]))
    dropped = [r["id"] for r in _trusted_list()][TRUST_MAX_DEVICES:]   # newest first: the oldest go
    for tid in dropped:
        _trust_revoke("more than %d devices" % TRUST_MAX_DEVICES, trust_id=tid)
    _trust_attach(sess, trust)
    audit("device_trusted", request, sess, {"label": label, "trust": trust["id"], "dropped": len(dropped)})
    _tell_owner(request, f"🔐 Admin panel: a device is now trusted ({label}) · "
                         f"{_device(request.headers.get('User-Agent', ''))} · {_when()} · network {_ip(request)}. It stays "
                         "signed in (up to 6 months) until you remove it in Security.", notme_session=sess["id"],
                notme_seconds=TRUSTED_ABSOLUTE_SECONDS)
    resp = _j({"ok": True, "trusted": _trusted_list(trust["id"])})
    _set_trust_cookie(resp, raw, TRUST_SECONDS)
    _set_cookie(resp, sess["raw"], _session_cookie_age(sess))
    return resp


@route("trust/remove", "POST")
async def api_trust_remove(request, sess):
    """Remove a trusted device (a fresh check): its passkey-only sign-in ends, and so do its other sessions; this
    browser's own session (if it was that device) goes back to the normal limits."""
    _need_stepup(sess)
    data = await _body(request)
    tid = data.get("id")
    if not isinstance(tid, int) or isinstance(tid, bool) or tid not in [t["id"] for t in _trusted_list()]:
        raise PanelError(404, "No such trusted device.", "unknown")
    _trust_revoke("removed in the panel", trust_id=tid)
    n = _x("UPDATE admin_sessions SET revoked_at = ?, revoked_why = 'trusted device removed' WHERE trust_id = ? AND "
           "id != ? AND revoked_at IS NULL", (time.time(), tid, sess["id"]))
    audit("trust_removed", request, sess, {"trust": tid, "sessions": n})
    resp = _j({"ok": True, "trusted": _trusted_list()})
    if sess.get("trusted") and sess.get("trust_id") == tid:
        sess["trusted"] = False
        _drop_cookie(resp, TRUST_COOKIE)
        _set_cookie(resp, sess["raw"])   # a browser-session cookie again
    return resp


@route("trust/forget", "POST")
async def api_trust_forget(request, sess):
    """Sign out and forget this device (owner, 10 Dec 2026): ends the trust this browser carries and every session on
    it (this one included), and drops both cookies. No fresh check: it only takes access away."""
    here = _trust(request)
    tids = sorted({t for t in ((here or {}).get("id"), sess.get("trust_id")) if t})   # the cookie's and the session's
    n = 0
    for tid in tids:
        _trust_revoke("forgotten on the device", trust_id=tid)
        n += _x("UPDATE admin_sessions SET revoked_at = ?, revoked_why = 'device forgotten' WHERE trust_id = ? AND "
                "revoked_at IS NULL", (time.time(), tid))
    tid = tids[0] if len(tids) == 1 else (tids or None)
    _x("UPDATE admin_sessions SET revoked_at = ?, revoked_why = 'device forgotten' WHERE id = ? AND revoked_at IS NULL",
       (time.time(), sess["id"]))
    audit("trust_forgotten", request, sess, {"trust": tid, "sessions": n})
    resp = _j({"ok": True, "signed_out": True})
    _drop_cookie(resp)
    _drop_cookie(resp, TRUST_COOKIE)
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
    if sess.get("grace") and not on:
        audit("notme_grace_refused", request, sess, {"locked": on}, "refused")
        raise PanelError(403, "This sign-in was ended from Telegram: it can only lock, not unlock.", "grace")
    _set_lock(on)
    audit("setting_tg_lock", request, sess, {"locked": on, "grace": bool(sess.get("grace"))})
    if sess.get("grace"):   # done: the grace ends here
        _x("UPDATE admin_sessions SET grace_until = NULL WHERE id = ?", (sess["id"],))
        audit("notme_grace_lock", request, sess)
    _tell_owner(request, ("🔒 Telegram admin is now LOCKED from the panel: the four bots refuse admin commands and "
                          "buttons in Telegram until you unlock it in the panel." if on else
                          "🔓 Telegram admin is unlocked again (from the panel).") + f" · {_when()}")
    if sess.get("grace"):
        resp = _j({"ok": True, "tg_lock": tg_admin_locked(), "signed_out": True})
        _drop_cookie(resp)
        return resp
    return _j({"ok": True, "tg_lock": tg_admin_locked()})


@route("audit", "GET")
async def api_audit(request, sess):
    rows = _q("SELECT id, at, session_id, ip, device, event, detail, result FROM admin_audit ORDER BY id DESC LIMIT 150")
    return _j({"ok": True, "rows": rows})


# --- inbox (phase 1b) -------------------------------------------------------------------------------------------------
# Every message a bot sends the owner on Telegram is also kept here (Telegram sending is unchanged). The shop records its
# own at its one sending point (bot.ChatLoggingRequest.post → capture_shop_send); the other bots push theirs to
# POST /api/panel/inbox with their PANEL_*_KEY. Replies to the owner's own taps and commands are menu traffic, not
# notifications: a first-group handler (mark_update) marks updates from the owner, and the Mini App's admin calls are
# marked too (mark_admin_request). Kept INBOX_DAYS; secrets masked like the chat log.
import contextvars  # noqa: E402

INBOX_DAYS = 90
INBOX_BOTS = ("shop", "utdreg", "chatbot", "toolkit")
INBOX_MAX_BODY = 4000
# The task answering the owner's own update or Mini App call (review M2/M3): only sends made by that very task are menu
# traffic. Work it starts on its own (create_task, a job, a delivery that finishes minutes later) runs in other tasks,
# so its messages are notifications, even though they inherit this variable.
_OWNER_TASK = contextvars.ContextVar("panel_owner_task", default=None)
_INBOX_ADDS = {"n": 0}
INBOX_HOOKS: list = []   # called with (bot, kind, text, ref, callbacks, item id) for every new unread item (panel_push)
_SEND_ENDPOINTS = {"sendMessage": None, "sendPhoto": "photo", "sendDocument": "document", "sendVideo": "video",
                   "sendAnimation": "animation", "sendVoice": "voice", "sendAudio": "audio", "sendMediaGroup": "album"}
_KEY_CALLER_BOT = {"PANEL_UTDREG_KEY": "utdreg", "PANEL_TOOLKIT_KEY": "toolkit", "PANEL_CHATBOT_KEY": "chatbot"}
# (kind, words in the first lines). First match wins; "other" otherwise.
_KINDS = (
    ("receipt", ("receipt", "payment proof", "i've paid", "ive paid", "paid order", "proof of payment")),
    ("ticket", ("ticket", "🎫")),
    ("handover", ("🙋", "hand over", "handover", "wants a human", "talk to a human", "needs you")),
    ("problem", ("🆘", "problem", "not working", "bug", "error", "failed", "❌")),
    ("renewal", ("renew", "renewal")),
    ("book", ("book request", "📚")),
    ("order", ("order", "🛒", "🧾")),
    ("message", ("message", "wrote", "✉️", "📥")),
    ("security", ("🔐", "sign-in", "login", "log in", "security", "⚠️")),
    ("backup", ("backup",)),
    ("stock", ("stock", "pool", "out of")),
)
_REF_RES = (("order", re.compile(r"(?i)\border\s*(?:no\.?|number|#)?\s*#?(\d{1,9})\b")),
            ("ticket", re.compile(r"(?i)\bticket\s*#?(\d{1,9})\b")),
            ("renewal", re.compile(r"(?i)\b(?:renewal|R)\s*#?(\d{1,9})\b")),
            ("problem", re.compile(r"\bP(\d{1,9})\b")))


def _current_task():
    try:
        return asyncio.current_task()
    except RuntimeError:
        return None


def mark_from_owner(value: bool = True) -> None:
    """The task running now answers the owner himself (menu traffic): its own messages to him aren't inbox items."""
    _OWNER_TASK.set(_current_task() if value else None)


def _from_owner() -> bool:
    task = _OWNER_TASK.get()
    return task is not None and task is _current_task()


async def tg_mark_update(update, context):
    """First handler group (before the lock gate): marks whether this update comes from the owner."""
    user = getattr(update, "effective_user", None)
    mark_from_owner(bool(user is not None and _admin_id() and user.id == _admin_id()))


def _kind_of(text: str) -> str:
    head = (text or "")[:300].lower()
    for kind, words in _KINDS:
        if any(w in head for w in words):
            return kind
    return "other"


def _ref_of(text: str) -> str:
    for name, rx in _REF_RES:
        m = rx.search(text or "")
        if m:
            return f"{name}:{m.group(1)}"
    return ""


# The Telegram buttons' callback data that tell for sure what a shop message is about (phase 1c): a receipt's
# ✅ Confirm / ❌ Reject / 💬 Send Comment, 💬 Message Customer, ✅ Confirm without the credits → its order; a ticket's
# ✅ Mark Resolved → the ticket. The guessed ref (_ref_of) can be wrong: "⚠️ Same receipt image as Order #12" heads the
# receipt of order 55 (review finding 3), so actions and Telegram edits only ever go by these.
_CB_REFS = ((re.compile(r"^(?:admin_confirm|admin_reject|admin_comment|admin_msg|confirm_nocredits|rcpt_again):(\d{1,18})$"), "order"),
            (re.compile(r"^ticketresolve:(\d{1,18})$"), "ticket"))


def _markup_rows(markup) -> list:
    if isinstance(markup, str):
        markup = json.loads(markup)
    return (markup or {}).get("inline_keyboard") or []


def _callbacks(markup) -> list:
    try:
        return [str(b["callback_data"])[:64] for row in _markup_rows(markup) for b in row
                if isinstance(b, dict) and b.get("callback_data")][:12]
    except Exception:
        return []


def _ref_of_callbacks(cbs) -> str:
    for cb in cbs or ():
        for rx, name in _CB_REFS:
            m = rx.match(cb)
            if m:
                return f"{name}:{m.group(1)}"
    return ""


def _labels(markup) -> list:
    try:
        if isinstance(markup, str):
            markup = json.loads(markup)
        rows = (markup or {}).get("inline_keyboard") or []
        return [str(b.get("text", ""))[:60] for row in rows for b in row if isinstance(b, dict)][:12]
    except Exception:
        return []


def inbox_add(bot: str, text: str, buttons=None, media_kind: str = None, media_file_id: str = None,
              tg_message_id: int = None, source_id: str = None, kind: str = None, at: float = None,
              cb=None, ref: str = None, read: bool = False) -> int:
    """Stores one inbox item (secrets masked); returns its id, or 0 when it was already stored (same bot + source_id).
    cb: the Telegram buttons' callback data (shop items); ref: the exact reference they give, instead of a guess;
    read: stored already read (what a panel action of the owner's made a bot send him, part B)."""
    if bot not in INBOX_BOTS:
        raise ValueError("bot")
    text = S._mask_secrets(str(text or "")[:20000].strip())[:INBOX_MAX_BODY]
    if not text and not media_kind:
        return 0
    title = (text.split("\n", 1)[0] if text else f"[{media_kind}]")[:200]
    kind = kind if isinstance(kind, str) and kind in {k for k, _ in _KINDS} | {"other"} else _kind_of(text)
    now = time.time()
    at = at if isinstance(at, (int, float)) and now - 7 * 86400 < at <= now + 60 else now
    conn = _db()
    try:
        cur = conn.execute(
            "INSERT OR IGNORE INTO panel_inbox (bot, source_id, kind, title, body, buttons, media_kind, media_file_id, "
            "ref, tg_message_id, created_at, cb, read_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
            (bot, (str(source_id)[:80] if source_id else None), kind, title, text,
             json.dumps([str(b)[:60] for b in (buttons or [])][:12], ensure_ascii=False), media_kind,
             media_file_id, ref if ref else _ref_of(text), tg_message_id, at,
             json.dumps([str(c)[:64] for c in cb][:12]) if cb else None, at if read else None))
        conn.commit()
        new_id = cur.lastrowid if cur.rowcount else 0
    finally:
        conn.close()
    if new_id and not read:   # 🔔 a phone notification for what the owner must act on (panel_push, 11 Dec 2026)
        for hook in INBOX_HOOKS:
            try:
                hook(bot, kind, text, ref if ref else _ref_of(text), list(cb or ()), new_id)
            except Exception:
                logger.exception("panel: inbox hook failed")
    _INBOX_ADDS["n"] += 1
    if _INBOX_ADDS["n"] % 200 == 1:   # the 90 days are kept also while nobody signs in (review M1)
        try:
            _x("DELETE FROM panel_inbox WHERE created_at < ?", (time.time() - INBOX_DAYS * 86400,))
        except Exception:
            logger.exception("panel: old inbox items not removed")
    return new_id


def capture_shop_send(endpoint: str, params: dict, result) -> None:
    """Called by bot.ChatLoggingRequest.post after a send went out: a message to the owner that wasn't an answer to his
    own update becomes an inbox item. Never raises (the caller wraps it too)."""
    if endpoint not in _SEND_ENDPOINTS or S is None or _from_owner() or not enabled():
        return
    try:
        if not _admin_id() or int(params.get("chat_id")) != _admin_id():
            return
    except (TypeError, ValueError):
        return
    media_kind = _SEND_ENDPOINTS[endpoint]
    if endpoint == "sendMediaGroup":
        album = params.get("media") or []
        first = album[0] if album and isinstance(album[0], dict) else {}
        text = first.get("caption") or ""
    else:
        text = params.get("text") if endpoint == "sendMessage" else (params.get("caption") or "")
    msg = result[0] if isinstance(result, list) and result else result
    msg = msg if isinstance(msg, dict) else {}
    file_id = None
    if media_kind == "photo" and msg.get("photo"):
        file_id = (msg["photo"][-1] or {}).get("file_id")
    elif media_kind in ("document", "video", "animation", "voice", "audio") and isinstance(msg.get(media_kind), dict):
        file_id = msg[media_kind].get("file_id")
    cbs = _callbacks(params.get("reply_markup"))
    inbox_add("shop", text or "", _labels(params.get("reply_markup")), media_kind, file_id, msg.get("message_id"),
              cb=cbs, ref=_ref_of_callbacks(cbs) or None)


async def http_panel_inbox(request):
    """POST /api/panel/inbox (utdreg / chatbot / toolkit, each with its own PANEL_*_KEY): {items: [{id, text, kind?,
    buttons?, media?, at?}]} (at most 50 a call). A repeated id is stored once, so a bot may retry freely."""
    from aiohttp import web
    if on_admin_host(request):
        raise web.HTTPNotFound()
    if request.method != "POST":
        raise web.HTTPMethodNotAllowed(request.method, ["POST"])
    caller = panel_key_caller(request)
    if caller is None:
        return _key_refused(request)
    if not enabled():
        return web.json_response({"ok": False, "panel": "off"}, status=503)
    if not S._web_rate(f"apanel:inbox:{caller}", 120, 60):   # review L2: a leaked key can't fill the volume
        return web.json_response({"ok": False, "error": "Too many requests"}, status=429)
    try:
        data = await S._web_body(request, 256 * 1024)
        items = data.get("items")
        assert isinstance(items, list) and len(items) <= 50
    except Exception:
        return web.json_response({"ok": False, "error": "Invalid request"}, status=400)
    bot, stored = _KEY_CALLER_BOT[caller], 0
    for it in items:
        if not isinstance(it, dict) or not str(it.get("id") or "").strip():
            continue
        media = it.get("media") if it.get("media") in ("photo", "document", "video", "voice", "audio", "album") else None
        buttons = it.get("buttons") if isinstance(it.get("buttons"), list) else []
        ref = it.get("ref") if isinstance(it.get("ref"), str) and (
            (bot == "chatbot" and _CB_REF_RE.fullmatch(it["ref"])) or (bot == "utdreg" and _UTD_REF_RE.fullmatch(it["ref"]))) else None
        if inbox_add(bot, str(it.get("text") or ""), buttons, media, None, None, str(it["id"]), it.get("kind"),
                     it.get("at"), ref=ref, read=it.get("read") is True):
            stored += 1
    return web.json_response({"ok": True, "stored": stored}, headers={"Cache-Control": "no-store"})


# part B: what a chatbot alert is about (a Telegram chat, a website chat, a paid-order confirmation)
_CB_REF_RE = re.compile(r"cbchat:\d{1,15}|cbweb:\d{1,15}|cborder:[0-9a-f]{12}")
# part C: what an @Utdreg_bot message is about (from its first button: a renewal, a registration, a 🆘 report, an order)
_UTD_REF_RE = re.compile(r"(?:renewal|registration|problem|utdorder):\d{1,9}")


def _inbox_row(r: dict) -> dict:
    try:
        buttons = json.loads(r.get("buttons") or "[]")
    except ValueError:
        buttons = []
    return {"id": r["id"], "bot": r["bot"], "kind": r["kind"], "title": r["title"], "body": r["body"],
            "buttons": buttons, "media": r["media_kind"] or "", "has_image": bool(r["media_file_id"] and
                                                                               r["media_kind"] == "photo"),
            "ref": r["ref"] or "", "at": r["created_at"], "read": bool(r["read_at"]),
            "actionable": bool(r.get("cb"))}


@route("inbox", "GET")
async def api_inbox(request, sess):
    q = request.query
    where, args = ["1=1"], []
    if q.get("bot") in INBOX_BOTS:
        where.append("bot = ?"); args.append(q["bot"])
    if q.get("unread") == "1":
        where.append("read_at IS NULL")
    text = (q.get("q") or "").strip()[:80]
    if text:
        where.append("(title LIKE ? ESCAPE '\\' OR body LIKE ? ESCAPE '\\')")
        like = "%" + text.replace("\\", "\\\\").replace("%", "\\%").replace("_", "\\_") + "%"
        args += [like, like]
    try:
        before = min(max(int(q.get("before") or 0), 0), 2 ** 62)
    except ValueError:
        before = 0
    if before > 0:
        where.append("id < ?"); args.append(before)
    rows = _q(f"SELECT * FROM panel_inbox WHERE {' AND '.join(where)} ORDER BY id DESC LIMIT 41", tuple(args))
    counts = {r["bot"]: r["n"] for r in _q("SELECT bot, COUNT(*) AS n FROM panel_inbox WHERE read_at IS NULL "
                                           "GROUP BY bot")}
    out = [_inbox_row(r) for r in rows[:40]]
    try:   # phase 1c: what the shop item is about, as it stands now (an order's status, a ticket's)
        live = _shop_live([i["ref"] for i in out if i["bot"] == "shop" and i["ref"]])
    except Exception:
        logger.exception("panel: the inbox's live states couldn't be read")
        live = {}
    for i in out:
        if i["bot"] == "shop" and i["ref"] in live:
            i["live"] = live[i["ref"]]
    return _j({"ok": True, "items": out, "more": len(rows) > 40,
               "unread": {b: counts.get(b, 0) for b in INBOX_BOTS}, "unread_total": sum(counts.values())})


@route("inbox/read", "POST")
async def api_inbox_read(request, sess):
    data = await _body(request)
    now = time.time()
    if data.get("all"):
        bot = data.get("bot")
        if bot in INBOX_BOTS:
            n = _x("UPDATE panel_inbox SET read_at = ? WHERE read_at IS NULL AND bot = ?", (now, bot))
        else:
            n = _x("UPDATE panel_inbox SET read_at = ? WHERE read_at IS NULL", (now,))
        audit("inbox_read_all", request, sess, {"bot": bot if bot in INBOX_BOTS else "all", "items": n})
        return _j({"ok": True, "marked": n})
    ids = [i for i in (data.get("ids") or []) if isinstance(i, int) and not isinstance(i, bool) and 0 < i < 2 ** 62][:200]
    unread = bool(data.get("unread"))
    if not ids:
        raise PanelError(400, "Nothing to mark.", "bad_request")
    marks = ",".join("?" * len(ids))
    n = _x(f"UPDATE panel_inbox SET read_at = ? WHERE id IN ({marks})", (None if unread else now, *ids))
    return _j({"ok": True, "marked": n})


@route("inbox/image", "GET")
async def api_inbox_image(request, sess):
    """The photo of a shop inbox item (a receipt, …), fetched from Telegram by the shop bot. Images only."""
    from aiohttp import web
    try:
        item = _q("SELECT media_kind, media_file_id FROM panel_inbox WHERE id = ?",
                  (min(max(int(request.query.get("id", "0")), 0), 2 ** 62),), one=True)
    except ValueError:
        item = None
    if not item or item["media_kind"] != "photo" or not item["media_file_id"]:
        raise PanelError(404, "No picture.", "not_found")
    return await _tg_image(request, item["media_file_id"])


async def _tg_image(request, file_id: str):
    """A picture kept in Telegram (an inbox item's photo, a receipt, a ticket's screenshot), fetched by the shop bot.
    10 MB at most; its type sniffed (png / webp, else jpeg)."""
    from aiohttp import web
    bot = _bot(request)
    if bot is None:
        raise PanelError(503, "The bot isn't ready.", "unavailable")
    try:
        tg_file = await bot.get_file(file_id)
    except Exception:
        logger.exception("panel: a picture couldn't be fetched from Telegram")
        raise PanelError(502, "Telegram didn't give the picture. Open it in Telegram.", "unavailable")
    if (tg_file.file_size or 0) > 10 * 1024 * 1024:
        raise PanelError(413, "The picture is too large to show here.", "too_large")
    return _image_response(bytes(await tg_file.download_as_bytearray()))


def _image_response(data: bytes):
    """A picture's bytes as the answer: its type sniffed (png / webp, else jpeg), never cached."""
    from aiohttp import web
    kind = "image/png" if data[:8] == b"\x89PNG\r\n\x1a\n" else "image/webp" if data[8:12] == b"WEBP" else "image/jpeg"
    return web.Response(body=data, content_type=kind, headers={"Cache-Control": "no-store", "X-Content-Type-Options":
                                                                "nosniff"})


# --- shop actions (phase 1c, part A) ---------------------------------------------------------------------------------
# The owner works the shop's queue from here: receipts (✅ confirm / ❌ reject an unpaid order), units to deliver,
# tickets, customers' messages on an order, and a customer search. Every action calls the same core the Telegram
# buttons use (in-process, bot.py), so both stay consistent; the Telegram message it answers loses its buttons.
# Switch: ADMIN_PANEL_ACTIONS (default: all five on; a subset like "tickets,messages", or "none"). Confirm, reject,
# deliver and showing a hidden detail need a passkey / authenticator check in the last SHOP_STEPUP_SECONDS. Every POST
# carries "idem" (made when its form opens): a repeat of the same one gets the first answer, nothing is done twice.
SHOP_ACTIONS = ("tickets", "messages", "deliver", "confirm", "reject")
CHAT_ACTIONS = ("chat", "chatorder", "chatpause")   # part B: the support chatbot's chats, paid orders, pause
UTD_ACTIONS = ("utdapprove", "utdrun", "utdproblem")   # part C: @Utdreg_bot's approvals, runs and 🆘 reports
SHOPTAB_ACTIONS = ("shopedit", "preview", "stock", "stocksync", "coworker", "payedit", "toolkit")   # G11 editor + preview; G12
# Stock: serials, reseller sync; G11 👥 Coworker prices (own prices and the default discount); G11 💳 Payments (payedit)
PUSH_ACTIONS = ("push",)   # 🔔 phone notifications (panel_push, 11 Dec 2026)
ORDER_ACTIONS = ("orders", "delivered", "sheet")   # G13–G15 Orders tab: Pending, Delivered, 📑 Excel (panel_orders.can())
SHOP_STEPUP_SECONDS = 15 * 60       # the owner works through a queue; the lock switch keeps its 5 minutes
IDEM_SECONDS = 10 * 60
MAX_TEXT = 3500
_IDEM: dict = {}                     # (session id, idem) -> (expires, status, payload); payload None = still running
_IDEM_RE = re.compile(r"[A-Za-z0-9_-]{16,40}")
_SECRET_LABEL_RE = re.compile(r"(?i)pass|serial|code|otp|pin\b|key|token|pwd|secret")
HIDDEN = "•••••• (hidden)"


def shop_actions_on() -> set:
    """The actions switched on: the shop's (part A), the support chatbot's (CHAT_ACTIONS, part B), @Utdreg_bot's
    (UTD_ACTIONS, part C) and the Shop tab's (SHOPTAB_ACTIONS, G11), one setting."""
    every = set(SHOP_ACTIONS) | set(CHAT_ACTIONS) | set(UTD_ACTIONS) | set(SHOPTAB_ACTIONS) | set(ORDER_ACTIONS) \
        | set(PUSH_ACTIONS)
    raw = _env("ADMIN_PANEL_ACTIONS").lower()
    if not raw or raw == "all":
        return every
    if raw in ("none", "off", "0"):
        return set()
    return {a.strip() for a in raw.split(",")} & every


def _can() -> dict:
    on = shop_actions_on()
    return {a: a in on for a in SHOP_ACTIONS}


def _int_id(x) -> int:
    """A positive whole-number id from JSON (never a bool), else 400."""
    if isinstance(x, bool) or not isinstance(x, int) or not 0 < x < 2 ** 62:
        raise PanelError(400, "Invalid request.", "bad_request")
    return x


def _q_id(request, key: str = "id") -> int:
    try:
        v = int(request.query.get(key, ""))
    except ValueError:
        raise PanelError(400, "Invalid request.", "bad_request")
    if not 0 < v < 2 ** 62:
        raise PanelError(400, "Invalid request.", "bad_request")
    return v


def _text(data: dict, key: str, limit: int = MAX_TEXT, required: bool = True) -> str:
    v = data.get(key)
    if v is None and not required:
        return ""
    if not isinstance(v, str):
        raise PanelError(400, "Invalid request.", "bad_request")
    v = v.strip()
    if required and not v:
        raise PanelError(400, "Type the text first.", "empty")
    if len(v) > limit:
        raise PanelError(400, f"That's too long (at most {limit} characters).", "too_long")
    return v


def _shop_db():
    return sqlite3.connect(S.DB_PATH, timeout=10)


def _plain_fields(fields) -> list:
    """What the customer filled in, in full (owner, 9 Dec 2026: "Dont hide passwords in the admin panel"): the panel's
    lists show passwords, serials and codes; they still never go into an audit row, a log, the idem cache or the Inbox."""
    return [{"label": str(f.get("label", "")), "value": str(f.get("value", ""))} for f in (fields or []) if isinstance(f, dict)]


def _mask_fields(fields) -> list:
    """Masked fields: only for the Shop tab's preview of the customer's page (panel_shop.mask)."""
    return [{"label": f.get("label", ""), "value": HIDDEN if _SECRET_LABEL_RE.search(str(f.get("label", ""))) else
             S._mask_secrets(str(f.get("value", "")))} for f in (fields or [])]


def _order_can(status: str, paid: bool) -> list:
    on, can = shop_actions_on(), []
    if "confirm" in on and not paid and status in ("awaiting_confirmation", "rejected"):
        can.append("confirm")
    if "reject" in on and status == "awaiting_confirmation":
        can.append("reject")
    if "messages" in on:
        can.append("message")
    return can


def _shop_live(refs) -> dict:
    """{"order:55": {status, paid, can}, "ticket:7": {status}} as they stand now in the shop DB (two queries)."""
    orders, tickets = set(), set()
    for ref in refs or ():
        kind, _, n = str(ref).partition(":")
        if n.isdigit() and len(n) <= 18:
            (orders if kind == "order" else tickets if kind == "ticket" else set()).add(int(n))
    out = {}
    conn = _shop_db()
    try:
        if orders:
            ids = sorted(orders)[:500]
            for oid, status, paid_at in conn.execute(
                    f"SELECT id, status, paid_at FROM orders WHERE id IN ({','.join('?' * len(ids))})", ids):
                paid = status == "paid" or (status == "delivered" and bool(paid_at))   # = db_order_payment_confirmed
                out[f"order:{oid}"] = {"status": status, "paid": paid, "can": _order_can(status, paid)}
        if tickets:
            ids = sorted(tickets)[:500]
            for tid, status in conn.execute(
                    f"SELECT id, status FROM tickets WHERE id IN ({','.join('?' * len(ids))})", ids):
                out[f"ticket:{tid}"] = {"status": status}
    finally:
        conn.close()
    return out


def _live_order(order_id: int) -> dict:
    return _shop_live([f"order:{order_id}"]).get(f"order:{order_id}", {"status": "missing", "paid": False, "can": []})


_ORDER_COLS = ("id, user_id, username, items_json, total, status, created_at, payment_method, payer_name, "
               "receipt_photo_file_id, credits_applied, discount_code, paid_at, source")


def _order_card(r) -> dict:
    (oid, uid, uname, items_json, total, status, created, method, payer, photo, credits, code, paid_at, source) = r
    try:
        items = [{"name": S.MENU.get(i, (i,))[0], "qty": q} for i, q in json.loads(items_json or "{}").items()]
    except (TypeError, ValueError, AttributeError):
        items = []
    return {"order_id": oid, "user_id": uid, "customer": S._who_id(uid, uname) if uid else "🧾 by admin",
            "items": items, "total": round(float(total or 0), 2), "method": method or "", "payer": payer or "",
            "created": (created or "")[:16].replace("T", " "), "has_photo": bool(photo),
            "credits_applied": credits or 0, "discount_code": code or "", "status": status,
            "paid": status == "paid" or (status == "delivered" and bool(paid_at)), "by_admin": source == "admin"}


def _orders(where: str, args=()) -> list:
    conn = _shop_db()
    try:
        rows = conn.execute(f"SELECT {_ORDER_COLS} FROM orders WHERE {where}", args).fetchall()
    finally:
        conn.close()
    return [_order_card(r) for r in rows]


async def _tg_mark_handled(bot, needle: str, text: str = None) -> str:
    """The shop's Telegram message(s) to the owner whose buttons carry `needle` (e.g. "admin_confirm:55"): with text,
    their caption / text becomes it (the buttons go, like a tap in Telegram does); without, only the buttons are
    removed. Only messages the inbox captured with their callback data (newest 5). Returns "updated" (at least one
    edited), "not_updated" (none could be) or "none" (no such message known). Never raises; marks those items read."""
    try:
        like = '%"' + needle.replace("\\", "\\\\").replace("%", "\\%").replace("_", "\\_") + '"%'
        rows = _q("SELECT id, tg_message_id FROM panel_inbox WHERE bot = 'shop' AND tg_message_id IS NOT NULL AND "
                  "cb LIKE ? ESCAPE '\\' ORDER BY id DESC LIMIT 5", (like,))
    except Exception:
        logger.exception("panel: the Telegram messages for %s couldn't be looked up", needle)
        return "not_updated"
    if not rows:
        return "none"
    if bot is None:
        return "not_updated"
    done = 0
    for r in rows:
        mid = r["tg_message_id"]
        try:
            if text is None:
                await bot.edit_message_reply_markup(chat_id=_admin_id(), message_id=mid, reply_markup=None)
            else:
                try:   # a receipt photo's caption, else a text message (like bot._safe_edit_confirmation)
                    await bot.edit_message_caption(chat_id=_admin_id(), message_id=mid, caption=text)
                except Exception:
                    await bot.edit_message_text(chat_id=_admin_id(), message_id=mid, text=text)
            done += 1
        except Exception as e:
            logger.info("panel: Telegram message %s not updated (%s)", mid, type(e).__name__)
    try:
        _x(f"UPDATE panel_inbox SET read_at = COALESCE(read_at, ?) WHERE id IN ({','.join('?' * len(rows))})",
           (time.time(), *[r["id"] for r in rows]))
    except Exception:
        logger.exception("panel: inbox items not marked read")
    return "updated" if done else "not_updated"


def _pop_waiting(request, key: str, value) -> None:
    """The owner had tapped the same thing in Telegram and the bot waits for his text: that wait ends (only when it is
    for this very order / ticket / unit, like bot.http_admin_delete_order does)."""
    try:
        ud = request.app["application"].user_data[_admin_id()]
        if ud.get(key) == value:
            ud.pop(key, None)
    except Exception:
        logger.exception("panel: the Telegram prompt %s couldn't be cleared", key)


def _ctx(request):
    return S._HttpContext(request.app["application"], _admin_id())


async def _shop_action(request, sess, action: str, stepup: bool = False, data: dict = None):
    """Switch → fresh check (if needed) → body (unless already read: `data`) → idempotency → rate. Returns (data, replay
    response or None)."""
    if action not in shop_actions_on():
        raise PanelError(404, "This action is switched off.", "off")
    if stepup:
        _need_stepup(sess, SHOP_STEPUP_SECONDS)
    if data is None:
        data = await _body(request)
    idem = data.get("idem")
    if not isinstance(idem, str) or not _IDEM_RE.fullmatch(idem):
        raise PanelError(400, "Invalid request.", "bad_request")
    now = time.time()
    for k in [k for k, v in _IDEM.items() if v[0] < now]:
        _IDEM.pop(k, None)
    key = (sess["id"], idem)
    hit = _IDEM.get(key)
    if hit is not None:
        if hit[2] is None:
            raise PanelError(409, "Still working on it…", "busy")
        return data, _j(hit[2], hit[1])
    if not S._web_rate(f"apanel:act:{sess['id']}", 30, 60):
        raise PanelError(429, "Too many actions. Wait a minute.", "rate")
    _IDEM[key] = (now + 120, 0, None)   # running; a crash mid-way frees the key after 2 minutes
    data["_idem_key"] = key
    return data, None


def _done(data: dict, payload: dict, status: int = 200):
    """The answer of an action, kept for a repeat of the same idem."""
    key = data.get("_idem_key")
    if key is not None:
        _IDEM[key] = (time.time() + IDEM_SECONDS, status, payload)
    return _j(payload, status)


def _idem_drop(data: dict) -> None:
    """The action failed before anything was done (a bad request): the same idem may be tried again."""
    key = data.get("_idem_key")
    if key is not None:
        _IDEM.pop(key, None)


def _low_pools() -> list:
    """G12: the serial pools that are low or empty; [] if that can't be worked out (never breaks the page)."""
    try:
        return S.serial_low_summary()
    except Exception:
        logger.exception("panel: low pools not counted")
        return []


@route("shop/work", "GET")
async def api_shop_work(request, sess):
    receipts = _orders("status = 'awaiting_confirmation' ORDER BY id LIMIT 100")
    counts = {"receipts": len(receipts), "pending": S.db_pending_order_count(), "tickets": S.db_unresolved_ticket_count(),
              "messages": S.db_unread_inbox_count(), "chat": _chat_count(), "utd": _utd_count(),
              "stock": len(_low_pools())}   # G12: low / empty serial pools (the Shop tab's badge, not Work's)
    return _j({"ok": True, "counts": counts, "can": _can(), "receipts": receipts})


@route("shop/order", "GET")
async def api_shop_order(request, sess):
    oid = _q_id(request)
    cards = _orders("id = ?", (oid,))
    if not cards:
        raise PanelError(404, "That order no longer exists.", "not_found")
    conn = _shop_db()
    try:
        units = [{"fid": f, "name": S.fid_title(f, i), "unit": n, "state": st}
                 for f, i, n, st in conn.execute("SELECT id, item_id, unit_no, state FROM fulfilment WHERE order_id = ? "
                                                 "ORDER BY id", (oid,))]
        thread = [{"id": m, "direction": d, "body": S._mask_secrets(b or "")[:3000], "at": (a or "")[:16].replace("T", " "),
                   "read": bool(r), "delivered": bool(dl)}
                  for m, d, b, a, r, dl in conn.execute("SELECT id, direction, body, created_at, is_read, delivered "
                                                        "FROM messages WHERE order_id = ? ORDER BY id DESC LIMIT 50",
                                                        (oid,))]
    finally:
        conn.close()
    return _j({"ok": True, "order": cards[0], "units": units, "messages": thread[::-1], "live": _live_order(oid)})


@route("shop/receipt", "GET")
async def api_shop_receipt(request, sess):
    oid = _q_id(request, "order")
    file_id = S.db_get_payment_record(oid)[2]
    if not file_id:
        raise PanelError(404, "No picture (a PDF or several files: see Telegram).", "not_found")
    return await _tg_image(request, file_id)


@route("shop/pending", "GET")
async def api_shop_pending(request, sess):
    keep = ("fid", "order_id", "name", "unit", "customer", "state", "date", "imd", "template", "admin_note",
            "order_done")
    items = []
    for it in S.db_admin_pending():
        row = {k: it.get(k) for k in keep}
        row["fields"] = _plain_fields(it.get("fields"))
        row["by_admin"] = bool(it.get("admin") and not it["admin"].get("customer"))
        items.append(row)
    return _j({"ok": True, "items": items, "can": _can()})


@route("shop/tickets", "GET")
async def api_shop_tickets(request, sess):
    status = "resolved" if request.query.get("status") == "resolved" else "unresolved"
    tickets = S.db_admin_tickets(status, 60)
    for t in tickets if isinstance(tickets, list) else []:   # review L2: customers type passwords into tickets
        for k in ("message", "answer", "resolution", "resolution_message"):
            if isinstance(t, dict) and isinstance(t.get(k), str):
                t[k] = S._mask_secrets(t[k])
        for e in (t.get("thread") or []) if isinstance(t, dict) else []:
            if isinstance(e, dict) and isinstance(e.get("text"), str):
                e["text"] = S._mask_secrets(e["text"])
    return _j({"ok": True, "tickets": tickets, "open": S.db_unresolved_ticket_count(), "can": _can()})


@route("shop/ticket/photo", "GET")
async def api_shop_ticket_photo(request, sess):
    ticket = S.db_get_ticket(_q_id(request))
    file_id = ticket[8] if ticket else None
    if ticket and request.query.get("photo"):   # a screenshot sent with the customer's ✍️ Reply (owner, 18 Dec 2026)
        pid = request.query.get("photo")
        file_id = S.db_ticket_photo_file(ticket[0], int(pid)) if pid.isdigit() and len(pid) < 12 else None
    if not file_id:
        raise PanelError(404, "No screenshot.", "not_found")
    return await _tg_image(request, file_id)


@route("shop/messages", "GET")
async def api_shop_messages(request, sess):
    rows = S.db_inbox_messages(read=False)[:100]
    return _j({"ok": True, "can": _can(), "messages": [
        {"id": m, "order_id": o, "customer": f"@{u}" if u else "", "body": S._mask_secrets(b or "")[:3000],
         "at": (a or "")[:16].replace("T", " "), "delivered": bool(d)} for m, o, u, b, a, d in rows]})


@route("shop/customers", "GET")
async def api_shop_customers(request, sess):
    q = request.query.get("q", "")
    if len(q) > 64:
        raise PanelError(400, "Search is too long.", "bad_request")
    return _j({"ok": True, "customers": S.db_admin_customer_search(q)})


def _masked_info(text: str) -> str:
    """A unit's "Label: value" lines with passwords, serials and codes hidden: only for the Shop tab's preview of the
    customer's page (panel_shop); the panel's own lists show them in full (owner, 9 Dec 2026)."""
    out = []
    for line in str(text or "").split("\n"):
        label, sep, _ = line.partition(":")
        out.append(f"{label}: {HIDDEN}" if sep and _SECRET_LABEL_RE.search(label) else S._mask_secrets(line))
    return "\n".join(out)


@route("shop/customer", "GET")
async def api_shop_customer(request, sess):
    uid = _q_id(request)
    c = S.db_admin_customer(uid)
    if not c:
        raise PanelError(404, "No record of that customer.", "not_found")
    orders = [{"order_id": o, "items": [S.MENU.get(i, (i,))[0] + (f" ×{q}" if q != 1 else "")
                                        for i, q in (json.loads(j or "{}") or {}).items()],
               "total": round(float(t or 0), 2), "status": st, "created": (a or "")[:10]}
              for o, j, t, st, a in S.db_user_orders(uid, 20)]
    conn = _shop_db()
    try:
        deliveries = [{"id": d, "order_id": o, "item_id": i, "name": S.MENU.get(i, (i,))[0] if i else "",
                       "text": (m or "")[:MAX_TEXT], "at": (a or "")[:16].replace("T", " ")}
                      for d, o, i, m, a in conn.execute("SELECT id, order_id, item_id, message, delivered_at FROM "
                                                        "deliveries WHERE user_id = ? ORDER BY id DESC LIMIT 50", (uid,))]
    finally:
        conn.close()
    for d in deliveries:   # 🔒 the iMD serial(s) the unit used: this panel is the owner's only (9 Dec 2026)
        iid = d.pop("item_id")
        fid = S._fulfilment_for_delivery(d["id"]) if iid in S.IMD_TRIGGER_ITEMS else None
        if fid:
            d["fid"] = fid
            d["serial"] = S.imd_unit_serials(fid, d["order_id"], iid)
    return _j({"ok": True, "customer": c, "orders": orders, "deliveries": deliveries})


@route("shop/delivery/imd_serial", "POST")
async def api_shop_delivery_imd_serial(request, sess):
    """{fid, serial, idem}: ✏️ the serial a delivered iMD unit used (admin only; never shown to the customer). Follows
    the deliver switch and its fresh check; the audit keeps the unit and order, not the serial."""
    data, replay = await _shop_action(request, sess, "deliver", stepup=True)
    if replay is not None:
        return replay
    try:
        fid = _int_id(data.get("fid"))
    except PanelError:
        _idem_drop(data)
        raise
    problem, note = S.imd_set_unit_serial(fid, data.get("serial"))
    row = S.db_get_fulfilment(fid)
    audit("shop_imd_serial", request, sess, {"fid": fid, "order": row[1] if row else None},
          "refused" if problem else "ok")
    if problem:
        _idem_drop(data)
        return _j({"ok": False, "error": problem, "code": "bad_request"}, 400)
    # the idem cache keeps no serial (G14 review): a replay answers "saved" and the page keeps what was typed; the
    # serial(s) and the core's note (which names codes) go to this answer only
    _done(data, {"ok": True, "saved": True})   # (never the codes)
    return _j({"ok": True, "saved": True, "serial": S.imd_unit_serials(fid, row[1], row[3]), "note": note})


@route("shop/customer/chat", "GET")
async def api_shop_customer_chat(request, sess):
    uid = _q_id(request)
    try:
        limit = min(max(int(request.query.get("limit", "60")), 1), 200)
    except ValueError:
        limit = 60
    before = _q_id(request, "before") if request.query.get("before") else None   # G11: older lines (paging)
    audit("chat_view", request, sess, {"channel": "shop", "chat": uid})
    rows = S.db_customer_chat(uid, limit, before=before, with_ids=True)
    return _j({"ok": True, "chat": [{"id": i, "direction": d, "body": (b or "")[:2000],
                                     "at": (a or "")[:16].replace("T", " ")} for i, d, b, a in rows],
               "more": len(rows) == limit})


# S2: tickets and customers' messages on an order (no fresh check: nothing irreversible about money or accounts) -----

def _live_ticket(ticket_id: int) -> dict:
    return _shop_live([f"ticket:{ticket_id}"]).get(f"ticket:{ticket_id}", {"status": "missing"})


@route("shop/ticket/answer", "POST")
async def api_shop_ticket_answer(request, sess):
    """{id, mode: "resolve" | "edit" | "ask", message?, idem}: resolve an open ticket with the typed answer (or the
    standard one), correct the answer of a resolved one, or 💬 ask the customer for more details (an open ticket stays
    open; owner, 18 Dec 2026). An explicit mode: a resolve that crosses a resolve in Telegram is
    "already", never an unasked correction."""
    data, replay = await _shop_action(request, sess, "tickets")
    if replay is not None:
        return replay
    try:
        tid, mode = _int_id(data.get("id")), data.get("mode")
        if mode not in ("resolve", "edit", "ask"):
            raise PanelError(400, "Invalid request.", "bad_request")
        message = _text(data, "message", required=mode in ("edit", "ask"))
        silent = data.get("silent") is True   # owner, 8 Dec 2026: resolve without telling the customer
        if silent and (mode != "resolve" or message):
            raise PanelError(400, "Invalid request.", "bad_request")
    except PanelError:
        _idem_drop(data)
        raise
    ticket = S.db_get_ticket(tid)
    if not ticket:
        audit("shop_ticket", request, sess, {"ticket": tid, "mode": mode, "result": "missing"}, "refused")
        return _done(data, {"ok": False, "error": "That ticket no longer exists.", "code": "missing",
                            "live": {"status": "missing"}}, 404)
    ctx = _ctx(request)
    if mode == "ask":
        if ticket[9] == "resolved":
            audit("shop_ticket", request, sess, {"ticket": tid, "mode": mode, "result": "already"}, "refused")
            return _done(data, {"ok": False, "error": f"Ticket #{tid} is already resolved.", "code": "already",
                                "live": _live_ticket(tid)}, 409)
        ok, note = await S.ticket_ask_details_core(ctx, tid, message)
        audit("shop_ticket", request, sess, {"ticket": tid, "mode": mode, "len": len(message),
                                             "result": "ok" if ok else "failed"}, "ok" if ok else "refused")
        if not ok:
            return _done(data, {"ok": False, "error": note, "code": "failed", "live": _live_ticket(tid)}, 409)
        return _done(data, {"ok": True, "note": note, "live": _live_ticket(tid)})
    if mode == "resolve":
        if ticket[9] == "resolved":
            audit("shop_ticket", request, sess, {"ticket": tid, "mode": mode, "result": "already"}, "refused")
            return _done(data, {"ok": False, "error": f"Ticket #{tid} was already resolved.", "code": "already",
                                "live": _live_ticket(tid)}, 409)
        if silent:
            note = await S._close_ticket(ctx, tid, S.TICKET_SILENT_RESOLUTION, notify=False)
        else:
            note = await S._close_ticket(ctx, tid, message or S.TICKET_STANDARD_RESOLUTION)
        _pop_waiting(request, "awaiting_ticket_resolution", tid)
    else:
        if ticket[9] != "resolved":
            audit("shop_ticket", request, sess, {"ticket": tid, "mode": mode, "result": "changed"}, "refused")
            return _done(data, {"ok": False, "error": f"Ticket #{tid} isn't resolved yet: resolve it instead.",
                                "code": "changed", "live": _live_ticket(tid)}, 409)
        await S._edit_ticket_answer(ctx, ticket, message)
        note = f"✅ Updated the answer for ticket #{tid}."
        _pop_waiting(request, "awaiting_ticket_edit_answer", tid)
    tg = await _tg_mark_handled(_bot(request), f"ticketresolve:{tid}") if mode == "resolve" else "none"
    audit("shop_ticket", request, sess, {"ticket": tid, "mode": mode, "silent": silent, "len": len(message),
                                         "result": "ok", "tg": tg})
    return _done(data, {"ok": True, "note": note, "tg": tg, "live": _live_ticket(tid)})


@route("shop/order/message", "POST")
async def api_shop_order_message(request, sess):
    """{order_id, text, idem}: 💬 a message to the order's customer (with ↩️ Reply), like 💬 Message Customer."""
    data, replay = await _shop_action(request, sess, "messages")
    if replay is not None:
        return replay
    try:
        oid, text = _int_id(data.get("order_id")), _text(data, "text")
    except PanelError:
        _idem_drop(data)
        raise
    order = S.db_get_order(oid)
    if not order:
        _idem_drop(data)
        raise PanelError(404, "That order no longer exists.", "missing")
    if order[1] == S.ADMIN_ORDER_USER_ID:   # the same refusal as admin_msg_start
        _idem_drop(data)
        audit("shop_message", request, sess, {"order": oid, "len": len(text), "result": "by_admin"}, "refused")
        raise PanelError(409, f"Order #{oid} is 🧾 by admin (a sale outside the bot): no customer to message.", "by_admin")
    if not S._web_rate(f"apanel:msg:{oid}", 10, 60):
        _idem_drop(data)
        raise PanelError(429, "Too many messages on this order. Wait a minute.", "rate")
    result = await S.admin_message_core(_ctx(request), oid, text)
    if result == "sent":   # review L5: an undelivered answer leaves the customer's message unread
        S.db_mark_order_messages_read(oid)
    _pop_waiting(request, "awaiting_admin_message_for_order", oid)
    await S.refresh_admin_keyboard(_ctx(request))
    audit("shop_message", request, sess, {"order": oid, "len": len(text), "result": result})
    if result == "missing":
        return _done(data, {"ok": False, "error": "That order no longer exists.", "code": "missing"}, 404)
    return _done(data, {"ok": True, "result": result, "note": (
        f"✅ Message sent to the customer for order #{oid}." if result == "sent" else
        f"⚠️ Saved, but it couldn't be delivered to the customer of order #{oid} (they may have blocked the bot).")})


@route("shop/messages/read", "POST")
async def api_shop_messages_read(request, sess):
    """{ids}: customers' messages marked read without answering (like opening them in the bot's ✉️ Inbox)."""
    if "messages" not in shop_actions_on():
        raise PanelError(404, "This action is switched off.", "off")
    data = await _body(request)
    ids = [i for i in (data.get("ids") or []) if isinstance(i, int) and not isinstance(i, bool) and 0 < i < 2 ** 62][:200]
    if not ids:
        raise PanelError(400, "Nothing to mark.", "bad_request")
    conn = _shop_db()
    try:
        n = conn.execute(f"UPDATE messages SET is_read = 1 WHERE direction = 'from_customer' AND id IN "
                         f"({','.join('?' * len(ids))})", ids).rowcount
        conn.commit()
    finally:
        conn.close()
    try:   # review L5: the Telegram keyboard's unread count follows
        await S.refresh_admin_keyboard(_ctx(request))
    except Exception:
        logger.exception("panel: keyboard not refreshed")
    return _j({"ok": True, "marked": n})


# S3: delivering a unit; a form that loads a customer's details (a fresh check for both) ---------------------------------

def _reveal_allowed(request, sess) -> None:
    """For the forms that load customers' details (🔁 Register again's form): a fresh check, 30 per 5 minutes."""
    _need_stepup(sess, SHOP_STEPUP_SECONDS)
    if not S._web_rate(f"apanel:reveal:{sess['id']}", 30, 300):
        raise PanelError(429, "Too many details shown. Wait a few minutes.", "rate")


@route("shop/unit/deliver", "POST")
async def api_shop_unit_deliver(request, sess):
    """{fid, text, access, idem}: 📤 the account details to the customer, exactly like the admin Shop's Pending Orders
    (bot.admin_deliver_core: one delivery per unit, a rejected order's units stay closed, iMD stays in Telegram)."""
    data, replay = await _shop_action(request, sess, "deliver", stepup=True)
    if replay is not None:
        return replay
    fid = data.get("fid")
    text, access = data.get("text"), data.get("access")
    row = S.db_get_fulfilment(fid) if isinstance(fid, int) and not isinstance(fid, bool) and 0 < fid < 2 ** 62 else None
    status, payload = await S.admin_deliver_core(request.app["application"], fid, text, access)
    if status == 409 and row and row[3] in S.IMD_TRIGGER_ITEMS and "lready" not in str(payload.get("error", "")):
        payload = {"ok": False, "error": "iMD is renewed or registered from Telegram: deliver it there."}
    detail = {"fid": fid if isinstance(fid, int) else None, "order": row[1] if row else None,
              "delivery": payload.get("delivery_id"), "text_len": len(text) if isinstance(text, str) else 0,
              "result": "ok" if status == 200 else str(status)}
    audit("shop_deliver", request, sess, detail, "ok" if status == 200 else "refused")
    if status == 400:
        _idem_drop(data)
        return _j({**payload, "code": "bad_request"}, 400)
    if status == 200:
        _pop_waiting(request, "awaiting_credentials_fulfilment", fid)
        payload["note"] = f"📤 Sent to the customer: {payload['name']} (order #{payload['order_id']})."
    elif status in (404, 409):
        payload["code"] = "missing" if status == 404 else "changed"
    elif status == 502:
        _idem_drop(data)   # nothing was marked delivered: the same form may try again
        return _j(payload, status)
    return _done(data, payload, status)


# S4 / S5: ✅ confirm and ❌ reject a receipt (a fresh check for both) ---------------------------------------------------

def _order_body(data: dict) -> tuple:
    try:
        oid = _int_id(data.get("order_id"))
        expect = data.get("expect_status")
        if not isinstance(expect, str) or expect not in S.ORDER_STATUSES:
            raise PanelError(400, "Invalid request.", "bad_request")
    except PanelError:
        _idem_drop(data)
        raise
    return oid, expect


@route("shop/order/confirm", "POST")
async def api_shop_order_confirm(request, sess):
    """{order_id, expect_status, idem}: ✅ the payment is confirmed (bot.panel_confirm_order → the same
    finalize_order_confirmation as the receipt's button: credits, discount, referral, delivery, once)."""
    data, replay = await _shop_action(request, sess, "confirm", stepup=True)
    if replay is not None:
        return replay
    oid, expect = _order_body(data)
    result = await S.panel_confirm_order(_ctx(request), oid, expect)
    if result in ("ok", "already"):   # review M1: a reason typed later in Telegram must not reverse the now-paid order
        _pop_waiting(request, "awaiting_reject_comment_for_order", oid)
    bot, tg = _bot(request), "none"
    if result == "ok":
        tg = await _tg_mark_handled(bot, f"admin_confirm:{oid}", f"✅ Order #{oid} confirmed as paid. (from the panel)")
    elif result == "already":
        tg = await _tg_mark_handled(bot, f"admin_confirm:{oid}",
                                    f"✅ Order #{oid} was already confirmed as paid. Nothing was done twice.")
    audit("shop_confirm", request, sess, {"order": oid, "result": result, "tg": tg},
          "ok" if result == "ok" else "refused")
    live = _live_order(oid)
    if result == "ok":
        return _done(data, {"ok": True, "tg": tg, "live": live, "note": f"✅ Order #{oid} confirmed as paid."})
    status, error = {
        "missing": (404, "That order no longer exists."),
        "already": (409, f"Order #{oid} was already confirmed as paid. Nothing was done twice."),
        "changed": (409, f"Order #{oid} changed meanwhile (now: {live['status'].replace('_', ' ')}). Look again."),
        "credits_short": (409, "Not confirmed: the credits reserved on it are no longer in the customer's balance. "
                               "See the message in Telegram."),
    }[result]
    return _done(data, {"ok": False, "error": error, "code": result, "tg": tg, "live": live}, status)


@route("shop/order/reject", "POST")
async def api_shop_order_reject(request, sess):
    """{order_id, expect_status: "awaiting_confirmation", reason | standard: true, idem}: ❌ an UNPAID order's receipt
    is rejected and the customer told (bot.reject_order_core with unpaid_only). Reversing a paid order stays in
    Telegram (🚩 Flag as fraudulent / reverse)."""
    data, replay = await _shop_action(request, sess, "reject", stepup=True)
    if replay is not None:
        return replay
    oid, expect = _order_body(data)
    try:
        if expect != "awaiting_confirmation":
            raise PanelError(400, "Invalid request.", "bad_request")
        standard = data.get("standard") is True
        silent = data.get("silent") is True   # owner, 8 Dec 2026: reject without telling the customer
        if silent and (standard or data.get("reason") not in (None, "")):
            raise PanelError(400, "Invalid request.", "bad_request")
        reason = None if (standard or silent) else _text(data, "reason", 1000)
        if standard and data.get("reason") not in (None, ""):
            raise PanelError(400, "Invalid request.", "bad_request")
    except PanelError:
        _idem_drop(data)
        raise
    result = await S.reject_order_core(_ctx(request), oid, reason, unpaid_only=True, expect_status=expect,
                                       notify=not silent)
    code, tg = result["code"], "none"
    if code in ("ok", "already"):
        _pop_waiting(request, "awaiting_reject_comment_for_order", oid)
    if code == "ok":
        tg = await _tg_mark_handled(_bot(request), f"admin_reject:{oid}", f"❌ Order #{oid} rejected. (from the panel)")
    audit("shop_reject", request, sess, {"order": oid, "standard": standard, "silent": silent, "reason_len": len(reason or ""),
                                         "result": code, "tg": tg}, "ok" if code == "ok" else "refused")
    live = _live_order(oid)
    if code == "ok":
        return _done(data, {"ok": True, "tg": tg, "live": live, "notified": result["notified"], "note": (
            f"❌ Order #{oid} rejected, without a message to the customer." if silent else
            f"❌ Order #{oid} rejected — customer notified." if result["notified"] else
            f"⚠️ Order #{oid} marked rejected, but couldn't reach the customer live.")})
    status, error = {
        "missing": (404, "That order no longer exists."),
        "paid": (409, "This order is already paid. Reversing a paid order stays in Telegram."),
        "already": (409, f"Order #{oid} was already rejected."),
        "changed": (409, f"Order #{oid} changed meanwhile (now: {live['status'].replace('_', ' ')}). Look again."),
    }[code]
    return _done(data, {"ok": False, "error": error, "code": code, "live": live}, status)


# --- chatbot actions (phase 1c, part B) --------------------------------------------------------------------------------
# Work → Chatbot: the support chatbot's customers waiting for the owner, its paid-order confirmations and its pause
# switch. Website chats live in this shop's DB: the panel answers them in-process (bot.web_chat_apply, the core of
# POST /api/webchat/reply). Switches: "chat" (reply / bot continues / read a chat), "chatorder" (✅ / ❌ a paid order),
# "chatpause", in ADMIN_PANEL_ACTIONS like the shop's.
CHAT_THREAD = 30


def _chat_can() -> dict:
    on = shop_actions_on()
    return {a: a in on for a in CHAT_ACTIONS}


def _web_chat_on() -> bool:
    try:
        return bool(S._web_chat_enabled())
    except Exception:
        return False


def _web_who(user_id: int) -> str:
    try:
        return S._web_account_label(S.db_web_account(user_id=user_id))[2:][:80]
    except Exception:
        return f"website customer {user_id}"


def _web_waiting() -> list:
    """Website chats waiting for the owner (the assistant handed over) or with him (he answered and the assistant stays
    quiet until ▶️ Bot continues): newest first, 50 at most."""
    if not _web_chat_on():
        return []
    conn = S._web_db()
    try:
        rows = conn.execute(
            "SELECT s.user_id, s.waiting_since, s.owner_since, (SELECT body FROM web_chat_messages m WHERE m.user_id = "
            "s.user_id AND m.role = 'customer' ORDER BY m.id DESC LIMIT 1) AS last, (SELECT created_at FROM "
            "web_chat_messages m WHERE m.user_id = s.user_id AND m.role = 'customer' ORDER BY m.id DESC LIMIT 1) AS "
            "last_at FROM web_chat_state s WHERE s.waiting_since IS NOT NULL OR s.owner_since IS NOT NULL "
            "ORDER BY COALESCE(s.waiting_since, s.owner_since) DESC LIMIT 50").fetchall()
    except sqlite3.OperationalError:   # the website chat's tables don't exist yet
        return []
    finally:
        conn.close()
    return [{"uid": r["user_id"], "name": _web_who(r["user_id"]), "since": (r["waiting_since"] or "")[:19],
             "with_owner": bool(r["owner_since"]), "waiting": bool(r["waiting_since"]),
             "last": S._mask_secrets(" ".join((r["last"] or "").split()))[:200], "last_at": (r["last_at"] or "")[:19]}
            for r in rows]


def _chat_count() -> int:
    """For the Work badge: customers waiting for the owner (Telegram and website) + paid orders to confirm."""
    try:
        if not set(CHAT_ACTIONS) & shop_actions_on():
            return 0
        snap = _chat_snapshot()
        n = sum(1 for w in (snap or {}).get("waiting", []) if w.get("since"))
        n += sum(1 for o in (snap or {}).get("orders", []) if o.get("state") == "pending")
        return n + sum(1 for w in _web_waiting() if w["waiting"])
    except Exception:
        logger.exception("panel: chatbot count")
        return 0


def _chat_snapshot():
    """The chatbot's last pushed state, or None: none yet, older than CHAT_STATE_MAX_AGE, or the chatbot not polling."""
    if not _chat_alive():
        return None
    row = _q("SELECT at, json FROM panel_bot_stats WHERE bot = 'chatbot_state'", one=True)
    if row is None or time.time() - row["at"] > CHAT_STATE_MAX_AGE:
        return None
    try:
        return dict(json.loads(row["json"]), _at=row["at"])
    except ValueError:
        return None


def _web_customer(uid) -> int:
    uid = _int_id(uid)
    if not _web_chat_on():
        raise PanelError(404, "The website chat is off.", "off")
    if S._web_chat_customer(uid) is None:
        raise PanelError(404, "That website customer no longer exists.", "missing")
    return uid


def _web_thread(uid: int) -> list:
    conn = S._web_db()
    try:
        rows = conn.execute("SELECT role, body, created_at FROM web_chat_messages WHERE user_id = ? ORDER BY id DESC "
                            "LIMIT ?", (uid, CHAT_THREAD)).fetchall()[::-1]
    finally:
        conn.close()
    roles = {"customer": "customer", "bot": "bot", "owner": "owner"}
    return [{"role": roles.get(r["role"], "system"), "text": S._mask_secrets(r["body"] or "")[:1000],
             "at": (r["created_at"] or "")[:19]} for r in rows]


@route("chat/state", "GET")
async def api_chat_state(request, sess):
    _cmd_housekeeping()
    out = {"ok": True, "can": _chat_can(), "web_on": _web_chat_on(), "web_waiting": _web_waiting()}
    out.update(_chat_tg_state())
    return _j(out)


def _chat_tg_state() -> dict:
    snap = _chat_snapshot()
    at = snap.pop("_at") if snap else 0
    return {"alive": _chat_alive(), "at": at, "snapshot": snap}


@route("chat/thread", "GET")
async def api_chat_thread(request, sess):
    """?channel=tg|web&chat=<id>: the last 30 messages of one chat (secrets masked; nothing of it is stored here)."""
    if "chat" not in shop_actions_on():
        raise PanelError(404, "This action is switched off.", "off")
    if not S._web_rate(f"apanel:thread:{sess['id']}", 30, 60):
        raise PanelError(429, "Too many requests. Wait a minute.", "rate")
    channel, chat = request.query.get("channel"), _q_id(request, "chat")
    if channel == "web":
        uid = _web_customer(chat)
        audit("chat_view", request, sess, {"channel": "web", "chat": uid})
        conn = S._web_db()
        try:
            state = S._web_chat_state(conn, uid)
        finally:
            conn.close()
        return _j({"ok": True, "messages": _web_thread(uid), "name": _web_who(uid),
                   "state": S._web_chat_state_name(state), "seen_at": time.time()})
    if channel == "tg":
        return await _chat_tg_thread(request, sess, chat)
    raise PanelError(400, "Invalid request.", "bad_request")


async def _chat_tg_thread(request, sess, chat: int):
    audit("chat_view", request, sess, {"channel": "tg", "chat": chat})
    return await _chat_cmd(request, sess, None, "chat_read", {"chat": chat}, wait=10)


def _chat_body(data: dict) -> tuple:
    channel = data.get("channel")
    if channel not in ("tg", "web"):
        raise PanelError(400, "Invalid request.", "bad_request")
    return channel, _int_id(data.get("chat"))


@route("chat/reply", "POST")
async def api_chat_reply(request, sess):
    """{channel: tg|web, chat, text, seen_at, force?, idem}: 💬 the owner's own answer in a customer's chat. Website:
    posted in-process like his Telegram reply to the website alert (emailed unless the customer is looking; the
    assistant then stays quiet there until ▶️ Bot continues)."""
    data, replay = await _shop_action(request, sess, "chat")
    if replay is not None:
        return replay
    try:
        channel, chat = _chat_body(data)
        text = _text(data, "text")
        if channel == "web":
            uid = _web_customer(chat)
    except PanelError:
        _idem_drop(data)
        raise
    if channel == "tg":
        return await _chat_tg_reply(request, sess, data, chat, text)
    status, out = S.web_chat_apply(uid, "owner", text)
    ok = status == 200 and out.get("ok") is True
    audit("chat_reply", request, sess, {"channel": "web", "chat": uid, "len": len(text), "result": "ok" if ok else "failed"},
          "ok" if ok else "refused")
    if not ok:
        return _done(data, {"ok": False, "error": "Not sent: the website chat refused it.", "code": "failed"}, 409)
    _web_synced(uid, "reply")
    return _done(data, {"ok": True, "note": f"✅ Sent to {_web_who(uid)} on the website. The assistant stays quiet in "
                                             "that chat until you tap ▶️ Bot continues.", "state": out.get("state")})


async def _chat_tg_reply(request, sess, data, chat, text):
    seen_at = data.get("seen_at")
    if isinstance(seen_at, bool) or not isinstance(seen_at, (int, float)) or not 0 <= seen_at < 10 ** 11:
        _idem_drop(data)
        raise PanelError(400, "Invalid request.", "bad_request")
    return await _chat_cmd(request, sess, data, "tg_reply",
                           {"chat": chat, "text": text, "seen_at": float(seen_at), "force": data.get("force") is True},
                           audit_as=("chat_reply", {"channel": "tg", "chat": chat, "len": len(text)}))


@route("chat/resume", "POST")
async def api_chat_resume(request, sess):
    """{channel, chat, idem}: ▶️ Bot continues: the assistant answers that customer again (from their next message)."""
    data, replay = await _shop_action(request, sess, "chat")
    if replay is not None:
        return replay
    try:
        channel, chat = _chat_body(data)
        if channel == "web":
            uid = _web_customer(chat)
    except PanelError:
        _idem_drop(data)
        raise
    if channel == "tg":
        return await _chat_tg_resume(request, sess, data, chat)
    status, out = S.web_chat_apply(uid, "bot", "", resume=True)
    ok = status == 200 and out.get("ok") is True
    audit("chat_resume", request, sess, {"channel": "web", "chat": uid, "result": "ok" if ok else "failed"},
          "ok" if ok else "refused")
    if not ok:
        return _done(data, {"ok": False, "error": "Nothing changed: the website chat refused it.", "code": "failed"}, 409)
    _web_synced(uid, "resume")
    return _done(data, {"ok": True, "note": f"▶️ The assistant answers {_web_who(uid)} in the website chat again.",
                        "state": out.get("state")})


async def _chat_tg_resume(request, sess, data, chat):
    return await _chat_cmd(request, sess, data, "tg_resume", {"chat": chat},
                           audit_as=("chat_resume", {"channel": "tg", "chat": chat}))


def _web_synced(uid: int, what: str) -> None:
    """The chatbot is told (fire and forget): it clears its "waiting" flag for that website customer (only one older
    than now) and adds a quiet note under its Telegram alert. Not connected: skipped (its wait ends by itself)."""
    if not _chat_alive():
        return
    try:
        _cmd_insert("web_sync", {"uid": uid, "what": what, "at": time.time()}, None, None, None)
        _cmd_event().set()
    except Exception:
        logger.exception("panel: web_sync not queued")
    try:   # its inbox items about that website chat are read
        _x("UPDATE panel_inbox SET read_at = COALESCE(read_at, ?) WHERE bot = 'chatbot' AND ref = ?",
           (time.time(), f"cbweb:{uid}"))
    except Exception:
        logger.exception("panel: chatbot inbox items not marked read")


@route("chat/order", "POST")
async def api_chat_order(request, sess):
    """{token, action: ok|no, idem}: ✅ Create paid order / ❌ Cancel under one of the chatbot's paid-order confirmations
    (the same core as its Telegram buttons). ✅ needs a fresh check (SHOP_STEPUP_SECONDS)."""
    data, replay = await _shop_action(request, sess, "chatorder")
    if replay is not None:
        return replay
    try:
        token, action = data.get("token"), data.get("action")
        if not isinstance(token, str) or not _ORDER_TOKEN_RE.fullmatch(token) or action not in ("ok", "no"):
            raise PanelError(400, "Invalid request.", "bad_request")
        if action == "ok":
            _need_stepup(sess, SHOP_STEPUP_SECONDS)
    except PanelError:
        _idem_drop(data)
        raise
    chat = next((o.get("chat") for o in (_chat_snapshot() or {}).get("orders", []) if o.get("token") == token), None)
    return await _chat_cmd(request, sess, data, "order", {"token": token, "action": action},
                           audit_as=("chat_order", {"chat": chat, "action": action, "token": token[:4]}))


@route("chat/pause", "POST")
async def api_chat_pause(request, sess):
    """{on: bool, idem}: ⏸ / ▶️ auto-replies in every chat, like /pause and /resume (resume also hands back every chat
    paused one by one)."""
    data, replay = await _shop_action(request, sess, "chatpause")
    if replay is not None:
        return replay
    if not isinstance(data.get("on"), bool):
        _idem_drop(data)
        raise PanelError(400, "Invalid request.", "bad_request")
    return await _chat_cmd(request, sess, data, "pause", {"on": data["on"]}, audit_as=("chat_pause", {"on": data["on"]}))


@route("chat/cmd", "GET")
async def api_chat_cmd(request, sess):
    """?id=<cmd>: where a command of this sign-in stands (the page asks every 1.5 s while it is pending)."""
    cid = request.query.get("id", "")
    if not _CID_RE.fullmatch(cid):
        raise PanelError(400, "Invalid request.", "bad_request")
    _cmd_housekeeping()
    row = _q("SELECT * FROM panel_commands WHERE cid = ? AND session_id = ?", (cid, sess["id"]), one=True)
    if row is None:
        raise PanelError(404, "Not found.", "missing")
    status, payload = _cmd_payload(row)
    return _j(payload, status)


# --- the command queue between the panel and the support chatbot (part B2) -----------------------------------------
# The chatbot has no HTTP server: it long-polls GET /api/panel/commands (PANEL_CHATBOT_KEY) and posts each result to
# POST /api/panel/commands. A command is handed out once (no redelivery); one not taken within its TTL is "expired"
# (nothing was done), one taken but never answered is "lost" (the owner checks Telegram). The panel refuses to queue
# anything while the chatbot isn't polling (alive = a poll in the last CHAT_ALIVE_SECONDS). No signature: only this
# shop could sign; the chatbot checks every command itself (allowlist, arguments, age, its own data and caps).
CHAT_ALIVE_SECONDS = 60
CHAT_STATE_MAX_AGE = 3 * 60
CMD_TTL = {"tg_reply": 45, "tg_resume": 45, "order": 45, "pause": 45, "chat_read": 20, "web_sync": 600,
           "stats_range": 20}
CMD_LEASE = 90                       # taken and not answered in this long: lost
CMD_LEASE_ORDER_OK = 150             # creating a paid order can take a while
CMD_DATA_SECONDS = 10 * 60           # a result's data (e.g. a chat's messages) is dropped after this
_CHATBOT_SEEN = {"poll": 0.0}
_STARTED = time.time()
_CMD_WAIT: dict = {}                 # cid -> asyncio.Event set when its result comes
_CMD_WAKE: dict = {}                 # loop -> asyncio.Event set when a command is queued
_CID_RE = re.compile(r"[0-9a-f]{32}")
_ORDER_TOKEN_RE = re.compile(r"[0-9a-f]{12}")
_CMD_NOTES = {
    "expired": "Not done: the chatbot didn't pick it up. Nothing was sent.",
    "lost": "The chatbot took it but didn't answer. Check Telegram before trying again.",
}


def _chat_alive() -> bool:
    return time.time() - _CHATBOT_SEEN["poll"] < CHAT_ALIVE_SECONDS


def _cmd_event() -> asyncio.Event:
    loop = asyncio.get_running_loop()
    event = _CMD_WAKE.get(loop)
    if event is None:
        _CMD_WAKE.clear()
        event = _CMD_WAKE[loop] = asyncio.Event()
    return event


def _cmd_audit(row: dict, state: str, result: dict = None) -> None:
    """The command's audit row, once it is over (never its text or arguments)."""
    try:
        event, detail = json.loads(row.get("audit") or "null") or (None, None)
    except (ValueError, TypeError):
        return
    if not event:
        return
    detail = dict(detail or {}, cmd=row["cid"][:8], result=(result or {}).get("code") or state)
    if row["action"] == "order" and isinstance((result or {}).get("data"), dict):
        detail["order_id"] = result["data"].get("order_id")
    audit(event, None, {"id": row["session_id"]}, detail, "ok" if (result or {}).get("ok") else "refused")


def _cmd_housekeeping() -> None:
    """Overdue commands: queued past their TTL → expired; taken and not answered in time → lost (audited once).
    Finished ones keep no arguments, and lose their data after CMD_DATA_SECONDS."""
    now = time.time()
    for row in _q("SELECT * FROM panel_commands WHERE state IN ('queued', 'leased') AND expires_at < ?", (now,)):
        state = "expired" if row["state"] == "queued" else "lost"
        if _x("UPDATE panel_commands SET state = ?, done_at = ?, args = NULL WHERE id = ? AND state = ?",
              (state, now, row["id"], row["state"])):
            _cmd_audit(row, state)
            ev = _CMD_WAIT.get(row["cid"])
            if ev is not None:
                ev.set()
    for row in _q("SELECT id, result FROM panel_commands WHERE done_at < ? AND result LIKE '%\"data\":%'",
                  (now - CMD_DATA_SECONDS,)):
        try:
            res = json.loads(row["result"])
            res.pop("data", None)
        except (ValueError, AttributeError):
            res = None
        _x("UPDATE panel_commands SET result = ? WHERE id = ?", (json.dumps(res) if res else None, row["id"]))


def _cmd_insert(action: str, args: dict, session_id, idem, audit_as) -> str:
    raw = json.dumps(args, ensure_ascii=False)
    if len(raw.encode()) > 8 * 1024:
        raise PanelError(400, "That's too long.", "too_long")
    now, cid = time.time(), secrets.token_hex(16)
    _x("INSERT OR IGNORE INTO panel_commands (cid, action, args, state, created_at, expires_at, session_id, idem, audit) "
       "VALUES (?, ?, ?, 'queued', ?, ?, ?, ?, ?)", (cid, action, raw, now, now + CMD_TTL[action], session_id, idem,
                                                     json.dumps(audit_as, ensure_ascii=False) if audit_as else None))
    return cid


def _cmd_payload(row: dict) -> tuple:
    """(HTTP status, the page's answer) for a command as it stands."""
    base = {"cmd": row["cid"], "state": row["state"]}
    if row["state"] in ("queued", "leased"):
        return 202, dict(base, ok=True, pending=True)
    if row["state"] in _CMD_NOTES:
        return 504, dict(base, ok=False, code=row["state"], error=_CMD_NOTES[row["state"]])
    try:
        res = json.loads(row["result"] or "{}")
    except ValueError:
        res = {}
    out = dict(base, ok=res.get("ok") is True, code=str(res.get("code") or ""))
    if "data" in res:
        out["data"] = res["data"]
    if out["ok"]:
        out["note"] = res.get("note") or "Done."
        return 200, out
    out["error"] = res.get("note") or "The chatbot couldn't do it."
    return 409, out


async def _chat_cmd(request, sess, data, action: str, args: dict, wait: float = 12, audit_as=None):
    """Queues one command for the chatbot and waits up to `wait` seconds for its result: the final answer, or 202
    {pending, cmd} (the page then asks chat/cmd). The same idem of this sign-in is the same command (one row)."""
    if not _chat_alive():
        if data is not None:
            _idem_drop(data)
        soon = time.time() - _STARTED < 2 * CHAT_ALIVE_SECONDS
        raise PanelError(503, "The chatbot isn't connected to the panel right now" + (
            " (the shop has just restarted): try again in a few seconds." if soon else ". Nothing was sent."),
            "chatbot_off")
    _cmd_housekeeping()
    idem = data.get("idem") if data is not None else None
    if idem is not None:
        row = _q("SELECT * FROM panel_commands WHERE session_id = ? AND idem = ?", (sess["id"], idem), one=True)
        if row is not None:   # the same form sent again (after the in-memory answer expired): the same command
            status, payload = _cmd_payload(row)
            return _done(data, payload, status)
    try:
        status, payload = await _chat_query(sess, action, args, wait, idem, audit_as)
    except PanelError:
        if data is not None:
            _idem_drop(data)
        raise
    return _done(data, payload, status) if data is not None else _j(payload, status)


async def _chat_query(sess, action: str, args: dict, wait: float, idem=None, audit_as=None) -> tuple:
    """Queues one command and waits up to `wait` seconds: (HTTP status, payload) as _cmd_payload gives them. Raises
    PanelError only when it can't be queued."""
    cid = _cmd_insert(action, args, sess["id"], idem, audit_as)
    ev = _CMD_WAIT.setdefault(cid, asyncio.Event())
    _cmd_event().set()
    try:
        await asyncio.wait_for(ev.wait(), wait)
    except asyncio.TimeoutError:
        pass
    finally:
        _CMD_WAIT.pop(cid, None)
    row = _q("SELECT * FROM panel_commands WHERE cid = ?", (cid,), one=True)
    return _cmd_payload(row)


def _cmd_lease(limit: int = 10) -> list:
    """Takes up to `limit` queued commands still within their TTL (oldest first), in one transaction."""
    now = time.time()
    conn = _db()
    try:
        conn.execute("BEGIN IMMEDIATE")
        rows = conn.execute("SELECT * FROM panel_commands WHERE state = 'queued' AND expires_at > ? ORDER BY id LIMIT ?",
                            (now, limit)).fetchall()
        out = []
        for r in rows:
            try:
                args = json.loads(r["args"] or "{}")
            except ValueError:
                args = {}
            lease = CMD_LEASE_ORDER_OK if r["action"] == "order" and args.get("action") == "ok" else CMD_LEASE
            conn.execute("UPDATE panel_commands SET state = 'leased', leased_at = ?, expires_at = ? WHERE id = ?",
                         (now, now + lease, r["id"]))
            out.append({"id": r["cid"], "action": r["action"], "args": args, "age": round(now - r["created_at"], 3),
                        "ttl": round(r["expires_at"] - now, 3)})
        conn.commit()
        return out
    finally:
        conn.close()


async def http_panel_commands(request):
    """GET ?wait=0..25: the chatbot takes the queued commands (long poll, at most 10; each handed out once).
    POST {results: [{id, ok, code, note, data?}]}: what came of them (only commands it took; the first answer wins)."""
    from aiohttp import web
    if on_admin_host(request):
        raise web.HTTPNotFound()
    if request.method not in ("GET", "POST"):
        raise web.HTTPMethodNotAllowed(request.method, ["GET", "POST"])
    if panel_key_caller(request) != "PANEL_CHATBOT_KEY":
        return _key_refused(request)
    if not enabled():
        return web.json_response({"ok": False, "panel": "off"}, status=503)
    if request.method == "POST":
        return await _cmd_results(request)
    if not S._web_rate("apanel:cmdpoll", 120, 60):
        return web.json_response({"ok": False, "error": "Too many requests"}, status=429)
    try:
        wait = min(max(float(request.query.get("wait", "0")), 0.0), 25.0)
    except ValueError:
        return web.json_response({"ok": False, "error": "wait must be a number"}, status=400)
    _CHATBOT_SEEN["poll"] = time.time()
    deadline = time.monotonic() + wait
    try:
        while True:
            event = _cmd_event()
            event.clear()
            _cmd_housekeeping()
            commands = _cmd_lease()
            left = deadline - time.monotonic()
            if commands or left <= 0:
                return web.json_response({"commands": commands}, headers={"Cache-Control": "no-store"})
            try:
                await asyncio.wait_for(event.wait(), timeout=min(left, 5.0))
            except asyncio.TimeoutError:
                pass
    finally:
        _CHATBOT_SEEN["poll"] = time.time()


async def _cmd_results(request):
    from aiohttp import web
    try:
        data = await S._web_body(request, 64 * 1024)
        results = data.get("results")
        assert isinstance(results, list) and len(results) <= 20
    except Exception:
        return web.json_response({"ok": False, "error": "Invalid request"}, status=400)
    stored = 0
    for it in results:
        if not isinstance(it, dict) or not isinstance(it.get("id"), str) or not _CID_RE.fullmatch(it["id"]):
            continue
        res = {"ok": it.get("ok") is True, "code": str(it.get("code") or "")[:40],
               "note": S._mask_secrets(str(it.get("note") or ""))[:500]}
        if isinstance(it.get("data"), dict):
            res["data"] = it["data"]
        raw = json.dumps(res, ensure_ascii=False)
        if len(raw.encode()) > 48 * 1024:
            res.pop("data", None)
            raw = json.dumps(res, ensure_ascii=False)
        row = _q("SELECT * FROM panel_commands WHERE cid = ? AND state = 'leased'", (it["id"],), one=True)
        if row is None:
            continue
        if row["action"] == "order" and res["ok"] and res["code"] == "created" and not _shop_order_exists(
                (res.get("data") or {}).get("order_id")):   # review L1: only an order this shop really has is shown
            res = {"ok": False, "code": "failed", "note": "The chatbot reported an order that doesn't exist.",
                   "data": {"state": "failed", "order_id": None}}
            raw = json.dumps(res, ensure_ascii=False)
        if _x("UPDATE panel_commands SET state = ?, done_at = ?, result = ?, args = NULL WHERE id = ? AND state = "
              "'leased'", ("done" if res["ok"] else "failed", time.time(), raw, row["id"])):
            stored += 1
            _cmd_audit(row, "done", res)
            if res["ok"]:
                _chat_mark_read(row, res)
            ev = _CMD_WAIT.get(it["id"])
            if ev is not None:
                ev.set()
    return web.json_response({"ok": True, "stored": stored}, headers={"Cache-Control": "no-store"})


def _shop_order_exists(order_id) -> bool:
    if isinstance(order_id, bool) or not isinstance(order_id, int) or not 0 < order_id < 2 ** 62:
        return False
    conn = _shop_db()
    try:
        return conn.execute("SELECT 1 FROM orders WHERE id = ?", (order_id,)).fetchone() is not None
    finally:
        conn.close()


def _chat_mark_read(row: dict, res: dict) -> None:
    """A chat answered / handed back, or a paid order decided, from the panel: the chatbot's inbox items about it are
    read (part B6)."""
    try:
        ref = None
        if row["action"] in ("tg_reply", "tg_resume"):
            detail = (json.loads(row.get("audit") or "null") or [None, {}])[1] or {}
            ref = f"cbchat:{int(detail['chat'])}" if detail.get("chat") else None
        elif row["action"] == "order":
            token = str((json.loads(row.get("args") or "{}") or {}).get("token") or "")
            ref = f"cborder:{token}" if _ORDER_TOKEN_RE.fullmatch(token) else None
        if ref:
            _x("UPDATE panel_inbox SET read_at = COALESCE(read_at, ?) WHERE bot = 'chatbot' AND ref = ?",
               (time.time(), ref))
    except Exception:
        logger.exception("panel: chatbot inbox items not marked read")


def _ts(v) -> float:
    return float(v) if isinstance(v, (int, float)) and not isinstance(v, bool) and 0 <= v < 10 ** 11 else 0.0


def _clean_chat_state(data: dict) -> dict:
    """The chatbot's pushed state, type- and length-checked, every text masked."""
    st = lambda v, n: S._mask_secrets(v)[:n] if isinstance(v, str) else ""
    num = lambda v: v if isinstance(v, int) and not isinstance(v, bool) and 0 < v < 2 ** 62 else None
    out = {k: data.get(k) is True for k in ("paused", "web_off", "connected", "can_reply")}
    hm = data.get("handoff_minutes")
    out["handoff_minutes"] = hm if isinstance(hm, int) and not isinstance(hm, bool) and 0 <= hm <= 100000 else 30
    out["waiting"] = []
    for w in (data.get("waiting") if isinstance(data.get("waiting"), list) else [])[:50]:
        if isinstance(w, dict) and num(w.get("chat")):
            out["waiting"].append({"chat": w["chat"], "name": st(w.get("name"), 80), "username": st(w.get("username"), 40),
                                   "since": _ts(w.get("since")), "with_owner_until": _ts(w.get("with_owner_until")),
                                   "last": st(w.get("last"), 200), "last_at": _ts(w.get("last_at"))})
    out["orders"] = []
    states = ("pending", "creating", "created", "cancelled", "superseded", "expired", "failed")
    for o in (data.get("orders") if isinstance(data.get("orders"), list) else [])[:20]:
        if isinstance(o, dict) and isinstance(o.get("token"), str) and _ORDER_TOKEN_RE.fullmatch(o["token"]) \
                and num(o.get("chat")) and o.get("state") in states:
            out["orders"].append({"token": o["token"], "chat": o["chat"], "name": st(o.get("name"), 80),
                                  "text": st(o.get("text"), 1500), "at": _ts(o.get("at")), "state": o["state"],
                                  "order_id": num(o.get("order_id"))})
    return out


async def http_panel_chatbot_state(request):
    """POST /api/panel/chatbot_state (PANEL_CHATBOT_KEY): the chatbot's live state for Work → Chatbot (who waits, its
    paid-order confirmations, paused), pushed when it changes. One row, overwritten."""
    from aiohttp import web
    if on_admin_host(request):
        raise web.HTTPNotFound()
    if request.method != "POST":
        raise web.HTTPMethodNotAllowed(request.method, ["POST"])
    if panel_key_caller(request) != "PANEL_CHATBOT_KEY":
        return _key_refused(request)
    if not enabled():
        return web.json_response({"ok": False, "panel": "off"}, status=503)
    if not S._web_rate("apanel:cbstate", 60, 60):
        return web.json_response({"ok": False, "error": "Too many requests"}, status=429)
    try:
        data = await S._web_body(request, 64 * 1024)
        clean = _clean_chat_state(data)
    except Exception:
        return web.json_response({"ok": False, "error": "Invalid request"}, status=400)
    _x("INSERT INTO panel_bot_stats (bot, at, json) VALUES ('chatbot_state', ?, ?) ON CONFLICT(bot) DO UPDATE SET "
       "at = excluded.at, json = excluded.json", (time.time(), json.dumps(clean, ensure_ascii=False)))
    return web.json_response({"ok": True})


# --- utdreg actions (phase 1c, part C) ---------------------------------------------------------------------------------
# Work → Utdreg: @Utdreg_bot's renewals and registrations waiting for approval, its pending orders and 🆘 problem reports.
# The panel calls the bot's own routes (/api/panel/work*, MAP G9) with PANEL_UTDREG_KEY; the bot runs the same cores as
# its Telegram buttons and tells the owner there too ("🖥 From the panel"). Runs go on in the bot: their questions and
# results come in Telegram and the Inbox; the page looks again every 8 s while one runs. Switches: "utdapprove"
# (approve / fail / decline / deliver again), "utdrun" (▶️ run, start / dismiss an order), "utdproblem" (🆘 answers and
# the changed password), in ADMIN_PANEL_ACTIONS like the others. An open report's changed password is shown in full
# (owner, 9 Dec 2026): it exists here only inside utd/state's answer (asked with pw=1; never in the DB, the audit, the
# idem store, a log or the badge's copy, which asks without it).
UTD_STATE_TIMEOUT = 6
UTD_ACT_TIMEOUT = 30
UTD_SHOT_TIMEOUT = 15
UTD_SHOT_MAX = 6 * 1024 * 1024
UTD_COUNT_SECONDS = 20
_UTD_COUNT = {"at": -1e9, "n": 0, "busy": False}
_UTD_MASKED = ("text", "note", "error", "banner")


def _utd_can() -> dict:
    on = shop_actions_on()
    return {a: a in on for a in UTD_ACTIONS}


class _UtdDown(Exception):
    def __init__(self, timeout: bool):
        super().__init__("timeout" if timeout else "down")
        self.timeout = timeout


async def _utd(method: str, path: str, timeout: float, **kw):
    """A call to @Utdreg_bot (AUTOMATION_API_URL + path) with PANEL_UTDREG_KEY: (status, httpx response). 503 when the
    link isn't set up; _UtdDown when it doesn't answer (timeout: it may still be doing it)."""
    url, key = getattr(S, "AUTOMATION_API_URL", "") or "", _env("PANEL_UTDREG_KEY")
    if not url or len(key) < 16:
        raise PanelError(503, "@Utdreg_bot isn't connected to the panel (address or key not set).", "unavailable")
    import httpx
    try:
        async with httpx.AsyncClient(timeout=timeout, follow_redirects=False) as http:
            r = await http.request(method, url.rstrip("/") + path, headers={"X-Api-Key": key}, **kw)
    except httpx.TimeoutException:
        raise _UtdDown(True)
    except Exception:
        raise _UtdDown(False)
    return r.status_code, r


def _utd_json(r) -> dict:
    try:
        data = r.json()
    except ValueError:
        data = None
    return data if isinstance(data, dict) else {}


def _utd_mask(obj):
    """Every text @Utdreg_bot gives is masked like the chat log before the page sees it."""
    if isinstance(obj, dict):
        return {k: (S._mask_secrets(v) if k in _UTD_MASKED and isinstance(v, str) else _utd_mask(v)) for k, v in obj.items()}
    if isinstance(obj, list):
        return [_utd_mask(v) for v in obj]
    return obj


DOWN_TEXT = "@Utdreg_bot isn't answering; use Telegram."


async def _utd_get(path: str, params: dict) -> dict:
    try:
        st, r = await _utd("GET", path, UTD_STATE_TIMEOUT, params=params)
    except _UtdDown:
        raise PanelError(503, DOWN_TEXT, "unavailable")
    data = _utd_json(r)
    if st != 200 or data.get("ok") is not True:
        if st == 404 and not data:
            raise PanelError(503, "@Utdreg_bot's panel actions are off or not deployed yet; use Telegram.", "unavailable")
        raise PanelError(st if st in (400, 404) else 503, str(data.get("error") or DOWN_TEXT)[:300], "unavailable")
    return data


def _utd_counts(data: dict) -> int:
    c = data.get("counts") or {}
    return sum(int(c.get(k) or 0) for k in ("approvals", "orders", "problems"))


async def _utd_count_refresh() -> None:
    try:
        data = await _utd_get("/api/panel/work", {})
        _UTD_COUNT["n"] = _utd_counts(data)
    except Exception:
        _UTD_COUNT["n"] = 0
    finally:
        _UTD_COUNT.update(at=time.monotonic(), busy=False)


def _utd_count() -> int:
    """For the Work badge: what waits in @Utdreg_bot (approvals + orders not started + open 🆘 reports), from a copy at
    most UTD_COUNT_SECONDS old, refreshed in the background (never delays shop/work; 0 when it doesn't answer)."""
    if not set(UTD_ACTIONS) & shop_actions_on():
        return 0
    if time.monotonic() - _UTD_COUNT["at"] > UTD_COUNT_SECONDS and not _UTD_COUNT["busy"]:
        try:
            _UTD_COUNT["busy"] = True
            asyncio.get_running_loop().create_task(_utd_count_refresh())
        except RuntimeError:
            _UTD_COUNT["busy"] = False
    return _UTD_COUNT["n"]


@route("utd/state", "GET")
async def api_utd_state(request, sess):
    """Everything Work → Utdreg shows, from @Utdreg_bot (?closed=1 adds the latest closed 🆘 reports)."""
    if not set(UTD_ACTIONS) & shop_actions_on():
        raise PanelError(404, "This action is switched off.", "off")
    params = {"closed": "1"} if request.query.get("closed") == "1" else {}
    pw_on = "utdproblem" in shop_actions_on()
    if pw_on:
        params["pw"] = "1"   # 🆘 an open report's changed password, shown in full on its card
    data = await _utd_get("/api/panel/work", params)
    _UTD_COUNT.update(n=_utd_counts(data), at=time.monotonic())
    for key in ("problems", "closed_problems"):
        rows = data.get(key)
        for p in rows if isinstance(rows, list) else []:
            if isinstance(p, dict):
                pw = p.pop("password", None)
                if pw_on and key == "problems" and isinstance(pw, str) and pw:
                    p["password"] = pw[:200]
    templates = data.pop("templates", [])   # the owner's own texts for customers: shown as they are (review L6)
    data = _utd_mask(data)
    data["templates"] = templates if isinstance(templates, list) else []
    data["bot_can"] = data.pop("can", {})
    return _j({**data, "ok": True, "can": _utd_can()})


@route("utd/detail", "GET")
async def api_utd_detail(request, sess):
    """?kind=renewal|problem|order&id=: the 📑 Uni / 🗑 lines, asked live by @Utdreg_bot (up to 12 s)."""
    if not set(UTD_ACTIONS) & shop_actions_on():
        raise PanelError(404, "This action is switched off.", "off")
    kind = request.query.get("kind")
    if kind not in ("renewal", "problem", "order"):
        raise PanelError(400, "Invalid request.", "bad_request")
    try:
        st, r = await _utd("GET", "/api/panel/work/detail", 15, params={"kind": kind, "id": str(_q_id(request))})
    except _UtdDown:
        raise PanelError(503, DOWN_TEXT, "unavailable")
    data = _utd_json(r)
    if st != 200 or data.get("ok") is not True:
        raise PanelError(404 if st == 404 else 503, str(data.get("error") or DOWN_TEXT)[:300], "unavailable")
    return _j({"ok": True, "text": S._mask_secrets(str(data.get("text") or ""))[:4000]})


@route("utd/shot", "GET")
async def api_utd_shot(request, sess):
    """?kind=result|request|regresult|problem&id=: a screenshot @Utdreg_bot keeps in Telegram (only it can fetch it)."""
    if not set(UTD_ACTIONS) & shop_actions_on():
        raise PanelError(404, "This action is switched off.", "off")
    kind = request.query.get("kind")
    if kind not in ("result", "request", "regresult", "problem"):
        raise PanelError(400, "Invalid request.", "bad_request")
    try:
        st, r = await _utd("GET", "/api/panel/work/shot", UTD_SHOT_TIMEOUT, params={"kind": kind, "id": str(_q_id(request))})
    except _UtdDown:
        raise PanelError(503, DOWN_TEXT, "unavailable")
    if st != 200:
        raise PanelError(st if st in (404, 413, 415) else 502, str(_utd_json(r).get("error") or "The picture couldn't be loaded.")[:300],
                         "not_found" if st == 404 else "unavailable")
    data = r.content
    if len(data) > UTD_SHOT_MAX:
        raise PanelError(413, "The picture is too large to show here.", "too_large")
    if not (data[:3] == b"\xff\xd8\xff" or data[:8] == b"\x89PNG\r\n\x1a\n" or (data[:4] == b"RIFF" and data[8:12] == b"WEBP")):
        raise PanelError(415, "That file isn't a picture. Open it in Telegram.", "not_image")
    return _image_response(data)


# decisions (part C5): approve / fail / decline / deliver again, 🆘 answers ----------------------------------------------------

_UTD_ACTS = {   # (kind, action) -> (@Utdreg_bot's action, switch, fresh check, audit event)
    ("renewal", "approve"): ("rnw_approve", "utdapprove", True, "utd_approve"),
    ("renewal", "fail"): ("rnw_fail", "utdapprove", False, "utd_fail"),
    ("renewal", "decline"): ("rnw_decline", "utdapprove", False, "utd_decline"),
    ("renewal", "deliver"): ("rnw_deliver", "utdapprove", True, "utd_deliver"),
    ("renewal", "run"): ("rnw_run", "utdrun", True, "utd_run"),
    ("registration", "run"): ("reg_run", "utdrun", True, "utd_run"),
    ("order", "start"): ("ord_start", "utdrun", True, "utd_order"),
    ("order", "dismiss"): ("ord_dismiss", "utdrun", False, "utd_order"),
    ("registration", "approve"): ("reg_approve", "utdapprove", True, "utd_approve"),
    ("registration", "fail"): ("reg_fail", "utdapprove", False, "utd_fail"),
    ("registration", "deliver"): ("reg_deliver", "utdapprove", True, "utd_deliver"),
    ("problem", "answer"): ("prob_answer", "utdproblem", False, "utd_problem"),
    ("problem", "done"): ("prob_done", "utdproblem", False, "utd_problem"),
    ("problem", "ignore"): ("prob_ignore", "utdproblem", False, "utd_problem"),
    ("problem", "renew"): ("prob_renew", "utdproblem", False, "utd_problem"),
}
UNKNOWN_TEXT = "@Utdreg_bot didn't answer in time. Check the list before trying again."


def _utd_args(data: dict) -> dict:
    """The arguments passed on to @Utdreg_bot, checked here first (types and lengths)."""
    out = {}
    for k in ("id", "fid", "site_id"):
        if data.get(k) is not None:
            out[k] = _int_id(data[k])
    for k in ("force", "deleted_ok", "resolve"):
        if k in data:
            if not isinstance(data[k], bool):
                raise PanelError(400, "Invalid request.", "bad_request")
            out[k] = data[k]
    if data.get("expect") is not None:
        if not isinstance(data["expect"], str) or len(data["expect"]) > 40:
            raise PanelError(400, "Invalid request.", "bad_request")
        out["expect"] = data["expect"]
    return out


def _utd_mark_read(refs) -> None:
    """A successful panel action: the Inbox items about it are read."""
    try:
        now = time.time()
        for ref in refs:
            if ref and _UTD_REF_RE.fullmatch(ref):
                _x("UPDATE panel_inbox SET read_at = COALESCE(read_at, ?) WHERE bot = 'utdreg' AND ref = ?", (now, ref))
    except Exception:
        logger.exception("panel: utdreg inbox items not marked read")


async def _utd_act(request, sess, data: dict, bot_action: str, args: dict):
    """Passes one decision on to @Utdreg_bot (POST /api/panel/work/act, the page's idem with it, so a retry of the same
    form gets its first answer there too). (status, payload); a timeout frees the idem here (504 unknown)."""
    try:
        st, r = await _utd("POST", "/api/panel/work/act", UTD_ACT_TIMEOUT, json={"action": bot_action, "idem": data["idem"], **args})
    except PanelError:
        _idem_drop(data)
        raise
    except _UtdDown as e:
        _idem_drop(data)
        if e.timeout:
            return 504, {"ok": False, "code": "unknown", "error": UNKNOWN_TEXT}
        return 503, {"ok": False, "code": "unavailable", "error": DOWN_TEXT}
    if st in (401, 403, 429):   # the key refused or the bot's wrong-key limit: nothing was done there (review L3)
        _idem_drop(data)
        return 503, {"ok": False, "code": "unavailable",
                     "error": "@Utdreg_bot isn't connected right now (key or rate). Use Telegram."}
    payload = _utd_mask(_utd_json(r))
    payload.pop("pending", None)   # (the page's "pending" means a chatbot command)
    if st == 404 and not payload:
        payload = {"ok": False, "code": "off", "error": "This action is switched off in @Utdreg_bot."}
    elif st >= 500 and st != 502:
        _idem_drop(data)
        payload = {"ok": False, "code": payload.get("code") or "error", "error": payload.get("error") or DOWN_TEXT}
    payload["ok"] = st == 200 and payload.get("ok") is True
    if not payload["ok"] and not payload.get("error"):
        payload["error"] = "That didn't work."
    return st, payload


async def _utd_decide(request, sess, kind: str):
    data = await _body(request)
    spec = _UTD_ACTS.get((kind, data.get("action")))
    if spec is None:
        raise PanelError(400, "Invalid request.", "bad_request")
    bot_action, switch, stepup, event = spec
    data, replay = await _shop_action(request, sess, switch, stepup=stepup, data=data)
    if replay is not None:
        return replay
    try:
        args = _utd_args(data)
        if ("fid" if kind == "order" else "id") not in args:
            raise PanelError(400, "Invalid request.", "bad_request")
        if data["action"] in ("run",) and "site_id" not in args:
            raise PanelError(400, "Choose a website first.", "bad_request")
        if bot_action == "prob_answer":
            args["text"] = _text(data, "text", 2000)
            args["resolve"] = bool(data.get("resolve"))
    except PanelError:
        _idem_drop(data)
        raise
    st, payload = await _utd_act(request, sess, data, bot_action, args)
    result = payload.get("code") or ("ok" if payload["ok"] else "refused")
    row = payload.get("row") if isinstance(payload.get("row"), dict) else {}
    if kind == "order":
        detail = {"fid": args["fid"], "action": data["action"], "site": args.get("site_id"),
                  "deleted_ok": bool(args.get("deleted_ok")), "started": payload.get("started") or "", "result": result}
    elif kind == "problem":
        detail = {"id": args["id"], "action": data["action"], "result": result}
        if bot_action == "prob_answer":
            detail.update(len=len(args["text"]), resolve=args["resolve"])
        if payload.get("renewal"):
            detail["renewal"] = payload["renewal"]
    else:
        detail = {"kind": kind, "id": args["id"], "result": result}
        if data["action"] == "approve":
            detail.update(order=row.get("order_id"), forced=bool(args.get("force")), delivery=payload.get("delivery") or "")
        elif data["action"] == "deliver":
            detail["delivery"] = payload.get("delivery") or ""
        elif data["action"] == "run":
            detail.update(site=args["site_id"], deleted_ok=bool(args.get("deleted_ok")))
    audit(event, request, sess, detail, "ok" if payload["ok"] else ("unknown" if st == 504 else "refused"))
    if payload["ok"]:
        refs = [f"utdorder:{args['fid']}"] if kind == "order" else [f"{kind}:{args['id']}"]
        if payload.get("renewal"):
            refs.append(f"renewal:{payload['renewal']}")
        _utd_mark_read(refs)
    if st in (504, 503) or (st >= 500 and st != 502):
        return _j(payload, st)
    return _done(data, payload, st)


@route("utd/renewal", "POST")
async def api_utd_renewal(request, sess):
    """{id, action: approve|fail|decline|deliver|run, idem, expect?, force?, site_id?, deleted_ok?}: a decision on renewal
    R`id` in @Utdreg_bot (run: ▶️ on that site; its questions and result come in Telegram and the Inbox)."""
    return await _utd_decide(request, sess, "renewal")


@route("utd/registration", "POST")
async def api_utd_registration(request, sess):
    """{id, action: approve|fail|deliver|run, idem, expect?, force?, site_id?, deleted_ok?}: a decision on registration
    N`id` (from an order)."""
    return await _utd_decide(request, sess, "registration")


@route("utd/order", "POST")
async def api_utd_order(request, sess):
    """{fid, action: start|dismiss, idem, site_id?, deleted_ok?}: ▶️ start a pending order (its R / N; with a site it runs
    at once, after the 🗑 check) or ✋ remove it from @Utdreg_bot's list. Start needs the fresh check."""
    return await _utd_decide(request, sess, "order")


@route("utd/problem", "POST")
async def api_utd_problem(request, sess):
    """{id, action: answer|done|ignore|renew, idem, text?, resolve?}: a 🆘 report (no fresh check: like a ticket)."""
    return await _utd_decide(request, sess, "problem")


# --- dashboard --------------------------------------------------------------------------------------------------------

_PERIODS = {"today": 1, "7": 7, "30": 30, "all": None}   # "all" = Overall (owner, 8 Dec 2026): everything kept



def _toolkit_items() -> frozenset:
    """The shop's Toolkit products: TOOLKIT_ITEMS (plans and credits, 8 Dec 2026) or the older TOOLKIT_DAYS."""
    for name in ("TOOLKIT_ITEMS", "TOOLKIT_DAYS"):
        v = getattr(S, name, None)
        if v:
            return frozenset(v)
    return frozenset()

def _period(request) -> str:
    p = request.query.get("period", "today")
    if p not in _PERIODS:
        raise PanelError(400, "Unknown period.", "bad_request")
    return p


def _shop_since(period: str) -> str:
    """UTC start of the shop's local day (REPORT_UTC_OFFSET) N-1 days ago; Overall: from the beginning."""
    if period == "all":
        return "2000-01-01T00:00:00"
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
        units = sum(int(q) for k, q in items.items() if k in _toolkit_items())
        toolkit_units += units
        if units and all(k in _toolkit_items() for k in items):
            toolkit_revenue += float(total or 0)
    return {"ok": True, "basis": f"local days ({_offset_label()})", "revenue": round(revenue, 2),
            "orders": sum(c for _, _, c in methods), "units": sum(q for _, q in counts),
            "top": [[title(k), q] for k, q in counts[:6]],
            "methods": [[m, round(r, 2), c] for m, r, c in methods[:6]],
            "queue": {"pending_units": S.db_pending_order_count(), "awaiting_check": awaiting,
                      "unread_inbox": S.db_unread_inbox_count(), "open_tickets": S.db_unresolved_ticket_count(),
                      "low_pools": _low_pools()},
            "toolkit": {"units": toolkit_units, "revenue": round(toolkit_revenue, 2)}}


def web_card(period: str) -> dict:
    first, last, label = S._web_stats_days("today" if period == "all" else period)
    if period == "all":
        first = "2000-01-01"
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
            r = await http.get(url.rstrip("/") + "/api/panel/stats", params={"days": _PERIODS[period] or "all"},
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
    if period == "all" and not any((data["periods"].get("all") or {}).values()):
        return {"ok": False, "why": "the chatbot hasn't sent its overall numbers yet"}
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


# --- 📊 Statistics (G10, owner 8 Dec 2026) ----------------------------------------------------------------------------
# GET stats/<card>?period=today|7|30|all, ?day=YYYY-MM-DD or ?from=&to= (exactly one form). Days are the shop's local
# days (REPORT_UTC_OFFSET) for the shop, the website, @Utdreg_bot and the chatbot (they get tz= in minutes); the Toolkit
# counts UTC days. Answers are columnar (days + series), cached a minute; counts and sums only, never who.

STATS_MAX_DAYS = 400
STATS_CACHE_SECONDS = 60
STATS_CHAT_WAIT = 10
_STATS_CACHE: dict = {}   # (card, first, last, clamped) -> (monotonic time, payload, seconds kept)
_STATS_INFLIGHT: dict = {}   # the same key -> the asyncio.Task working it out (one at a time per card and range)
STATS_SLOW_SECONDS = 15   # "the chatbot didn't answer in time" is kept this long (review M1)
_DAY_RE = re.compile(r"\d{4}-\d{2}-\d{2}")
_UTD_SERIES = ("renewals_done", "registrations_done", "renewals_failed", "registrations_failed",
               "renewal_requests_new", "problems_new")
_UTD_NOW = ("renewal_requests", "awaiting_approval", "pending_orders", "open_problems")
_TK_SERIES = ("new_users", "visits_bot", "visits_miniapp", "visits_website", "people_bot", "people_miniapp",
              "people_website", "ai_cost_usd", "ai_calls", "ai_cost_customers", "ai_calls_customers",
              "ai_cost_admin", "ai_calls_admin")   # customers vs the admin's own AI use (owner, 14 Dec 2026)
_TK_NOW = ("users_total", "premium_users", "active_7d", "active_30d", "stats_since")
_TK_BREAKDOWNS = ("tk_funnel", "ai_who", "features", "channels", "top_bot", "top_miniapp", "top_website")   # tk_funnel: 17 Dec 2026
NEEDS_UPDATE = "this bot needs its update for date ranges"


def _local_today():
    return (datetime.utcnow() + timedelta(hours=S.REPORT_UTC_OFFSET)).date()


def _utc_today():
    return datetime.utcnow().date()


def _tz_minutes() -> int:
    return int(round(S.REPORT_UTC_OFFSET * 60))


def _stats_range(request) -> tuple:
    """(first, last, preset, clamped): first is None for "all" (the card picks its own first day). 400 on bad input."""
    from datetime import date
    q = request.query
    forms = [f for f, keys in (("period", ("period",)), ("day", ("day",)), ("range", ("from", "to"))) if any(k in q for k in keys)]
    if len(forms) > 1:
        raise PanelError(400, "Use one of period, day or from/to.", "bad_request")
    today = _local_today()

    def day(name):
        v = q.get(name, "")
        if not _DAY_RE.fullmatch(v):
            raise PanelError(400, "Dates are YYYY-MM-DD.", "bad_request")
        try:
            d = date.fromisoformat(v)
        except ValueError:
            raise PanelError(400, "That date doesn't exist.", "bad_request")
        if d < date(2020, 1, 1):
            raise PanelError(400, "Pick a day from 2020 on.", "bad_request")
        return d
    form = forms[0] if forms else "period"
    if form == "period":
        p = q.get("period", "today")
        if p not in _PERIODS:
            raise PanelError(400, "Unknown period.", "bad_request")
        if p == "all":
            return None, today, "all", False
        return today - timedelta(days=_PERIODS[p] - 1), today, p, False
    if form == "day":
        first = last = day("day")
    else:
        if "from" not in q or "to" not in q:
            raise PanelError(400, "Give both from and to.", "bad_request")
        first, last = day("from"), day("to")
        if first > last:
            raise PanelError(400, "From is after To.", "bad_request")
    if first > today:
        raise PanelError(400, "That day hasn't come yet.", "bad_request")
    clamped = last > today
    last = min(last, today)
    if (last - first).days + 1 > STATS_MAX_DAYS:
        raise PanelError(400, f"Pick at most {STATS_MAX_DAYS} days.", "bad_request")
    return first, last, form, clamped


def _stats_envelope(card: str, first, last, preset: str, clamped: bool, body: dict) -> dict:
    """The common answer around a card's days/series: range, basis, truncation to the last 400 days (Overall)."""
    out = dict(body)
    days = out.get("days") or []
    truncated = False
    if len(days) > STATS_MAX_DAYS:   # Overall: totals over everything, the chart over the last 400 days
        cut = len(days) - STATS_MAX_DAYS
        out["days"] = days[cut:]
        out["series"] = {k: v[cut:] for k, v in (out.get("series") or {}).items()}
        truncated = True
    if preset == "all":
        out["prev"] = None
    days = out.get("days") or []
    basis = out.get("basis") or f"local days ({_offset_label()})"
    today = (_utc_today() if basis == "UTC days" else _local_today()).isoformat()
    out.update(ok=True, card=card, basis=basis, days_count=len(days), partial_last=bool(days) and days[-1] == today,
               truncated=truncated or bool(out.get("truncated")), clamped=clamped or bool(out.get("clamped")))
    out.setdefault("from", days[0] if days else first.isoformat() if first else "")
    out.setdefault("to", days[-1] if days else last.isoformat())
    out.setdefault("notes", [])
    out.setdefault("breakdowns", {})
    out.setdefault("unique", [])
    out.setdefault("now", {})
    if "prev" not in out:
        out["prev"] = None
    return out


def _stats_cached(key):
    hit = _STATS_CACHE.get(key)
    if hit and time.monotonic() - hit[0] < hit[2]:
        return hit[1]
    return None


def _stats_keep(key, payload, seconds=None) -> None:
    if len(_STATS_CACHE) >= 64:
        for k in sorted(_STATS_CACHE, key=lambda k: _STATS_CACHE[k][0])[:16]:
            _STATS_CACHE.pop(k, None)
    _STATS_CACHE[key] = (time.monotonic(), payload, seconds or STATS_CACHE_SECONDS)


def _stats_gate(request, sess) -> tuple:
    if not S._web_rate(f"apanel:stats:{sess['id']}", 60, 60):
        raise PanelError(429, "Too many statistics requests. Wait a minute.", "rate")
    return _stats_range(request)


def _shop_queue() -> dict:
    conn = sqlite3.connect(S.DB_PATH, timeout=5)
    try:
        awaiting = conn.execute("SELECT COUNT(*) FROM orders WHERE status = 'awaiting_confirmation'").fetchone()[0]
    finally:
        conn.close()
    return {"pending_units": S.db_pending_order_count(), "awaiting_check": awaiting,
            "unread_inbox": S.db_unread_inbox_count(), "open_tickets": S.db_unresolved_ticket_count()}


def stats_shop(first, last, preset) -> dict:
    import panel_stats as PS
    if first is None:
        first = min(PS.first_sale_day(S) or last, last)
    body = PS.sales_range(S, first, last, with_prev=preset != "all")
    body["now"] = _shop_queue()
    return body


def stats_web(first, last, preset) -> dict:
    import panel_stats as PS
    if first is None:
        first = min(PS.first_web_day(S) or last, last)
    body = PS.web_range(S, first, last, with_prev=preset != "all")
    body["now"] = {"enabled": bool(S._web_enabled())}
    return body


def _snum(v, cap=10 ** 12):
    if isinstance(v, bool) or not isinstance(v, (int, float)) or v != v or not 0 <= v < cap:
        return 0
    return v


def _scell(v):
    if isinstance(v, str):
        return v[:60]
    return _snum(v) if isinstance(v, (int, float)) and not isinstance(v, bool) else ""


def _sanitise_range(data, metrics, now_keys, breakdown_names, group_key=None) -> dict:
    """Only known names, numbers ≥ 0, every list as long as days, labels ≤ 60 characters, ≤ 20 rows a table.
    Raises ValueError when the answer isn't a date-range answer at all."""
    from datetime import date
    days = data.get("days") if isinstance(data, dict) else None
    series = data.get("series") if isinstance(data, dict) else None
    if not isinstance(days, list) or not isinstance(series, dict) or not days or len(days) > STATS_MAX_DAYS:
        raise ValueError(NEEDS_UPDATE)
    if not all(isinstance(d, str) and _DAY_RE.fullmatch(d) for d in days):
        raise ValueError("odd days")
    parsed = [date.fromisoformat(d) for d in days]
    if any((b - a).days != 1 for a, b in zip(parsed, parsed[1:])):
        raise ValueError("odd days")
    n = len(days)
    out = {"days": days, "series": {}, "totals": {}}
    for k in metrics:
        v = series.get(k)
        if not isinstance(v, list) or len(v) != n:
            raise ValueError("odd series")
        out["series"][k] = [_snum(x) for x in v]
    totals = data.get("totals") if isinstance(data.get("totals"), dict) else {}
    out["totals"] = {k: _snum(totals.get(k)) for k in metrics}
    prev = data.get("prev")
    out["prev"] = {k: _snum(prev.get(k)) for k in metrics} if isinstance(prev, dict) else None
    now = data.get("now") if isinstance(data.get("now"), dict) else {}
    out["now"] = {k: _snum(now.get(k), 10 ** 13) for k in now_keys}
    out["breakdowns"] = {}
    bds = data.get("breakdowns") if isinstance(data.get("breakdowns"), dict) else {}
    for name in breakdown_names:
        b = bds.get(name)
        if not isinstance(b, dict) or not isinstance(b.get("cols"), list) or not isinstance(b.get("rows"), list):
            continue
        cols = [str(c)[:60] for c in b["cols"][:8]]
        rows = [[_scell(c) for c in r[:len(cols)]] for r in b["rows"][:20] if isinstance(r, list) and len(r) >= len(cols)]
        out["breakdowns"][name] = {"cols": cols, "rows": rows}
    if group_key:
        g = data.get(group_key) if isinstance(data.get(group_key), dict) else {}
        out["groups"] = {str(k)[:60]: [_snum(x) for x in v] for k, v in list(g.items())[:6]
                         if isinstance(v, list) and len(v) == n}
    unique = data.get("unique") if isinstance(data.get("unique"), list) else []
    out["unique"] = [u for u in unique if u in metrics]
    notes = data.get("notes") if isinstance(data.get("notes"), list) else []
    out["notes"] = [str(x)[:200] for x in notes[:6] if isinstance(x, str)]
    out["clamped"] = data.get("clamped") is True
    return out


async def _remote_range(url: str, key_var: str, first, last, tz_min) -> dict:
    """GET <bot>/api/panel/stats?from=&to=[&tz=] with that bot's key (8 s); the raw JSON or {"ok": False, "why": …}."""
    key = _env(key_var)
    if not url or len(key) < 16:
        return {"ok": False, "why": "not connected yet (address or key not set)"}
    import httpx
    params = {"from": first.isoformat(), "to": last.isoformat()}
    if tz_min is not None:
        params["tz"] = str(tz_min)
    try:
        async with httpx.AsyncClient(timeout=8, follow_redirects=False) as http:
            r = await http.get(url.rstrip("/") + "/api/panel/stats", params=params, headers={"X-Api-Key": key})
    except Exception as e:
        return {"ok": False, "why": f"no answer ({type(e).__name__})"}
    if r.status_code == 400:   # the bot refused these dates: its own reason (an old build answers 200, its old card)
        try:
            why = r.json().get("error") or r.json().get("detail")
        except (ValueError, AttributeError):
            why = None
        return {"ok": False, "why": "answered 400" + (f": {str(why)[:120]}" if why else "")}
    if r.status_code != 200:
        return {"ok": False, "why": f"answered {r.status_code}"}
    try:
        data = r.json()
    except ValueError:
        return {"ok": False, "why": "not JSON"}
    return data if isinstance(data, dict) else {"ok": False, "why": "not JSON"}


def _remote_first(first, last):
    """Overall for the other bots: the last 400 days (they keep their own first day)."""
    return first if first is not None else last - timedelta(days=STATS_MAX_DAYS - 1)


async def _stats_answer(card, request, sess, make):
    first, last, preset, clamped = _stats_gate(request, sess)
    key = (card, first.isoformat() if first else "all", last.isoformat(), clamped)
    hit = _stats_cached(key)
    if hit is not None:
        return _j(hit)

    async def work():
        body = await make(first, last, preset)
        if body.get("ok") is False:
            out = {**body, "card": card}
            if card == "chatbot" and "in time" in str(body.get("why")):
                _stats_keep(key, out, STATS_SLOW_SECONDS)   # review M1: don't queue another one at once
            return out
        out = _stats_envelope(card, first, last, preset, clamped, body)
        if preset == "all" and card in ("utdreg", "chatbot"):
            out["notes"] = out["notes"] + ["Overall shows the last 400 days."]
        _stats_keep(key, out)
        return out
    task = _STATS_INFLIGHT.get(key)
    if task is None:   # review M1: one at a time per card and range; the others wait for its answer
        task = _STATS_INFLIGHT[key] = asyncio.ensure_future(work())
        task.add_done_callback(lambda _t: _STATS_INFLIGHT.pop(key, None))
    return _j(await asyncio.shield(task))


@route("stats/shop", "GET")
async def api_stats_shop(request, sess):
    loop = asyncio.get_running_loop()
    return await _stats_answer("shop", request, sess,
                               lambda f, l, p: loop.run_in_executor(None, stats_shop, f, l, p))


@route("stats/web", "GET")
async def api_stats_web(request, sess):
    loop = asyncio.get_running_loop()
    return await _stats_answer("web", request, sess,
                               lambda f, l, p: loop.run_in_executor(None, stats_web, f, l, p))


@route("stats/utdreg", "GET")
async def api_stats_utdreg(request, sess):
    async def make(first, last, preset):
        first = _remote_first(first, last)
        data = await _remote_range(getattr(S, "AUTOMATION_API_URL", ""), "PANEL_UTDREG_KEY", first, last, _tz_minutes())
        if data.get("ok") is False and "why" in data:
            return data
        try:
            out = _sanitise_range(data, _UTD_SERIES, _UTD_NOW, ("sites",), "by_site")
        except ValueError as e:
            return {"ok": False, "why": NEEDS_UPDATE if str(e) == NEEDS_UPDATE else "an answer the panel can't read"}
        out["basis"] = f"local days ({_offset_label()})"
        return out
    return await _stats_answer("utdreg", request, sess, make)


@route("stats/toolkit", "GET")
async def api_stats_toolkit(request, sess):
    loop = asyncio.get_running_loop()

    async def make(first, last, preset):
        # review M2: the Toolkit counts UTC days; the shop's local day can already be tomorrow there
        tk_last = min(last, _utc_today())
        tk_first = min(_remote_first(first, last), tk_last)
        url = _env("MEDICAL_TOOLKIT_API_URL", "https://medicaltoolkit.app")
        data = await _remote_range(url, "PANEL_TOOLKIT_KEY", tk_first, tk_last, None)
        out = None
        if not (data.get("ok") is False and "why" in data):
            try:
                out = _sanitise_range(data, _TK_SERIES, _TK_NOW, _TK_BREAKDOWNS, "by_feature")
                out["basis"] = "UTC days"
            except ValueError as e:
                data = {"ok": False, "why": NEEDS_UPDATE if str(e) == NEEDS_UPDATE else "an answer the panel can't read"}
        # plans are sold in this shop: its own numbers (local days), whatever the Toolkit answers
        sales = None
        try:
            import panel_stats as PS
            s_first = first if first is not None else min(PS.first_sale_day(S) or last, last)
            s_first = max(s_first, last - timedelta(days=STATS_MAX_DAYS - 1))
            r = await loop.run_in_executor(None, PS.sales_range, S, s_first, last, False)
            sales = {"basis": f"local days ({_offset_label()})", "days": r["days"],
                     "series": {"plans_sold": r["series"]["toolkit_units"],
                                "plans_revenue": r["series"]["toolkit_revenue"]},
                     "totals": {"plans_sold": r["totals"]["toolkit_units"],
                                "plans_revenue": r["totals"]["toolkit_revenue"]}}
        except Exception:
            logger.exception("panel: toolkit sales (statistics)")
        if out is None:
            return {**data, "sales": sales}
        out["sales"] = sales
        return out
    return await _stats_answer("toolkit", request, sess, make)


@route("stats/chatbot", "GET")
async def api_stats_chatbot(request, sess):
    async def make(first, last, preset):
        first = _remote_first(first, last)
        if not _chat_alive():
            return {"ok": False, "why": "the chatbot isn't connected to the panel right now"}
        _cmd_housekeeping()
        status, payload = await _chat_query(sess, "stats_range", {"from": first.isoformat(), "to": last.isoformat(),
                                                                  "tz": _tz_minutes()}, STATS_CHAT_WAIT)
        if payload.get("pending"):
            return {"ok": False, "why": "the chatbot didn't answer in time"}
        if not payload.get("ok"):
            if payload.get("code") == "unknown":
                return {"ok": False, "why": "the chatbot needs its update"}
            return {"ok": False, "why": str(payload.get("error") or "the chatbot couldn't answer")[:120]}
        try:
            out = _sanitise_range(payload.get("data"), _CHATBOT_FIELDS, (), ())
        except ValueError:
            return {"ok": False, "why": "an answer the panel can't read"}
        now = (payload.get("data") or {}).get("now") or {}
        now = now if isinstance(now, dict) else {}
        out["now"] = {"waiting": _snum(now.get("waiting")), "paused": now.get("paused") is True,
                      "connected": now.get("connected") is True}
        out["unique"] = ["customers"]
        out["basis"] = f"local days ({_offset_label()})"
        out["notes"] = ["Hand-overs are counted from 7 Dec 2026 (when the panel began counting them)."]
        return out
    return await _stats_answer("chatbot", request, sess, make)


# --- install --------------------------------------------------------------------------------------------------------

def install(api_app, shop_module) -> None:
    """Called by bot.py's build_api_app: the routes (always registered; they answer only while enabled, on the admin
    host). The host middleware is added by build_api_app as the outermost one."""
    global S
    S = shop_module
    try:
        if enabled():   # the panel's own file (and the one-time move of old rows) only when the panel is on
            db_init()
    except Exception:
        logger.exception("panel: tables not made")
    api_app.router.add_route("*", "/admin", http_page)
    api_app.router.add_route("*", "/admin/static/{name}", http_static)
    api_app.router.add_route("*", "/admin/api/login/tg_callback", http_tg_callback)
    api_app.router.add_route("*", "/admin/api/{name:.+}", http_api)
    api_app.router.add_route("*", "/api/panel/lock", http_panel_lock)
    api_app.router.add_route("*", "/api/panel/chatbot_stats", http_panel_chatbot_stats)
    api_app.router.add_route("*", "/api/panel/inbox", http_panel_inbox)
    api_app.router.add_route("*", "/api/panel/commands", http_panel_commands)
    api_app.router.add_route("*", "/api/panel/chatbot_state", http_panel_chatbot_state)
