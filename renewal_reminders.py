"""🔔 Renewal reminders (owner, 24 Dec 2026) — MAP B5 "Renewal reminders".

Once a day (RUN_AT, the shop's local time) customers whose subscription is about to end get one message with a "Renew"
button: STAGES says when (14 and 3 days before). A website customer gets it in Messages and by email (web_event
"renewal"). Never the login, only the product's name and the day it ends.

Who isn't reminded: orders by the admin without a customer, coworkers (their customers are their own), Medical Toolkit
(it has its own reminders), codes (their time starts when they are redeemed, which we don't see), products with no
duration or no longer sold, deleted deliveries, rejected / cancelled orders, whoever renewed already (_renewed), and
whoever pressed "Stop these reminders". Nothing is sent once a subscription has ended. A message is claimed in
renewal_reminders before it is sent, so a restart or a second run never sends it twice.

/renewals (admin): what is coming, and the on / off switch (app_meta, on by default).
"""
import asyncio
import hashlib
import hmac
import json
import logging
import re
import sqlite3
from datetime import date, datetime, timedelta, time as dt_time

import delivered_sheet as dsheet

logger = logging.getLogger("bot.renewal_reminders")
S = None   # the shop module (bot.py), set by install()

STAGES = {14: (7, 14), 3: (0, 3)}     # stage -> the days left (from, to) in which it is sent
RUN_AT = (11, 10)                     # local time
MAX_PER_RUN = 40                      # customers told in one run; the others the next day, the soonest end first
RENEWED_WINDOW = 60                   # a delivery / order of the same product this many days before the end is its renewal
#                                       (a third of its time for shorter ones: 30 days for 3 months)
UNPAID_COUNTS_DAYS = 3                # an order waiting for payment counts as renewing this long
OFF_KEY = "renewal_reminders_off"

_GROUPS = (("imd", r"^imd_"), ("uptodate", r"^(up_|item1$|item3$)"), ("amboss", r"^(amboss_|item4$)"),
           ("sciencedirect", r"^sciencedirect"), ("dynamed", r"^dynamed"))
# the page or tab of the shop the button opens (index.html ?open=cat-<id>)
_OPEN = {"imd": "imd", "uptodate": "uptodate", "amboss": "amboss", "boardvitals": "boardvitals", "acp mksap 20 (2026)": "mksap"}


def install(shop) -> None:
    global S
    S = shop


def _db():
    conn = sqlite3.connect(S.DB_PATH)
    conn.execute("CREATE TABLE IF NOT EXISTS renewal_reminders (delivery_id INTEGER NOT NULL, stage INTEGER NOT NULL, "
                 "ends TEXT NOT NULL, user_id INTEGER NOT NULL, state TEXT NOT NULL, at TEXT NOT NULL, "
                 "PRIMARY KEY (delivery_id, stage, ends))")
    conn.execute("CREATE TABLE IF NOT EXISTS renewal_optout (user_id INTEGER PRIMARY KEY, at TEXT NOT NULL)")
    return conn


def _now() -> str:
    return datetime.utcnow().isoformat(timespec="seconds")


def today() -> date:
    return (datetime.utcnow() + timedelta(hours=S.REPORT_UTC_OFFSET)).date()


def enabled() -> bool:
    return S.db_get_meta(OFF_KEY) != "1"


def stopped(user_id: int) -> bool:
    conn = _db()
    try:
        return conn.execute("SELECT 1 FROM renewal_optout WHERE user_id = ?", (int(user_id),)).fetchone() is not None
    finally:
        conn.close()


def set_stopped(user_id: int, stop: bool) -> None:
    conn = _db()
    try:
        if stop:
            conn.execute("INSERT OR IGNORE INTO renewal_optout (user_id, at) VALUES (?, ?)", (int(user_id), _now()))
        else:
            conn.execute("DELETE FROM renewal_optout WHERE user_id = ?", (int(user_id),))
        conn.commit()
    finally:
        conn.close()
    logger.info("🔔 renewal reminders %s for customer %s", "stopped" if stop else "on again", user_id)


def group_of(item_id: str) -> str:
    """What counts as the same product: every iMD, every UpToDate plan …; others by their name without the duration."""
    for name, pattern in _GROUPS:
        if re.search(pattern, item_id or ""):
            return name
    return re.sub(r"\s+vip$", "", dsheet.title_only(S.MENU.get(item_id, (item_id or "",))[0]).strip().lower())


def _local_day(text):
    """The local calendar day of a stored UTC time; a plain day (an admin order's own start) as it is."""
    text = str(text or "")
    try:
        if len(text) <= 10:
            return date.fromisoformat(text)
        return (datetime.fromisoformat(text) + timedelta(hours=S.REPORT_UTC_OFFSET)).date()
    except ValueError:
        return None


def _valid_until(message: str):
    """The latest 'Valid until' day in a delivery (an iMD renewal adds its time to what was left)."""
    days = []
    for y, m, d in re.findall(r"(?i)valid\s+(?:until|for)\b[^\n\d]{0,20}(\d{4})[/-](\d{1,2})[/-](\d{1,2})", message or ""):
        try:
            days.append(date(int(y), int(m), int(d)))
        except ValueError:
            pass
    return max(days) if days else None


def _for_sale() -> set:
    """The products (groups) a customer can still order."""
    removed = {i for i, ov in S.ITEM_OVERRIDES.items() if ov[3]}
    return {group_of(i) for i in S.MENU if i not in removed}


def _items_of(raw) -> list:
    try:
        items = json.loads(raw or "{}")
    except ValueError:
        return []
    return list(items) if isinstance(items, dict) else []


def _load():
    """Every live delivery with the day it ends (also those of orders by the admin: they can be a renewal), and the
    orders still on their way."""
    conn = _db()
    try:
        rows = conn.execute(
            "SELECT d.id, d.order_id, d.user_id, d.item_id, d.message, d.addons, " + S._DELIVERY_START_SQL.format(d="d")
            + ", o.status, o.coworker_id FROM deliveries d LEFT JOIN orders o ON o.id = d.order_id "
            "WHERE d.deleted_at IS NULL").fetchall()
        orders = conn.execute("SELECT id, user_id, items_json, status, created_at FROM orders WHERE created_at >= ? AND "
                              "status NOT IN ('rejected', 'cancelled', 'delivered')",
                              ((datetime.utcnow() - timedelta(days=RENEWED_WINDOW + 16)).isoformat(),)).fetchall()
    finally:
        conn.close()
    out = []
    for did, oid, uid, item, message, addons, start, status, coworker in rows:
        day = _local_day(start)
        if not day or status in ("rejected", "cancelled"):
            continue
        end = dsheet.expiry_date(day, dsheet.duration_code(S.MENU.get(item, ("",))[0]))
        until = _valid_until(message)
        out.append({"id": did, "order": oid, "user": uid, "item": item, "group": group_of(item), "addons": addons,
                    "start": day, "end": max(end, until) if end and until else end, "coworker": coworker,
                    "login": dsheet.credentials(message)[0].strip().lower()})
    return out, orders


def _renewed(d: dict, theirs: list, same_login: list, orders: list, delivered: set, now: date) -> bool:
    """This product was renewed already: the customer has a later delivery of it near the end, anyone has a later one on
    the same login (renewed by the admin, or on the website under another account), or an order for it is on its way."""
    near = d["end"] - timedelta(days=min(RENEWED_WINDOW, (d["end"] - d["start"]).days // 3))
    later = lambda o: o["group"] == d["group"] and (o["start"], o["id"]) > (d["start"], d["id"])
    if any(later(o) for o in same_login) or any(later(o) and o["start"] >= near for o in theirs):
        return True
    for oid, _, items, status, created in orders:
        day = _local_day(created)
        if oid == d["order"] or not day or day < near or day < d["start"]:
            continue
        if status in S.UNPAID_ORDER_STATUSES and status != "awaiting_confirmation" and \
                day < now - timedelta(days=UNPAID_COUNTS_DAYS):
            continue   # left unpaid
        if (oid, d["group"]) in delivered:
            continue   # its delivery is judged above, by its own start (a past sale entered late)
        if any(group_of(i) == d["group"] for i in _items_of(items)):
            return True
    return False


def upcoming(now: date = None, within: int = 14) -> list:
    """The subscriptions that end in `within` days and aren't renewed, the soonest first, each with 'left' (days)."""
    now = now or today()
    rows, orders = _load()
    sold, by_user, by_login, orders_of = _for_sale(), {}, {}, {}
    for r in rows:
        by_user.setdefault(r["user"], []).append(r)
        if r["login"]:
            by_login.setdefault((r["group"], r["login"]), []).append(r)
    delivered = {(r["order"], r["group"]) for r in rows}
    for o in orders:
        orders_of.setdefault(o[1], []).append(o)
    coworker = {}
    out = []
    for d in rows:
        uid = d["user"]
        if not d["end"] or not 0 <= (d["end"] - now).days <= within:
            continue
        if d["coworker"] or uid == S.ADMIN_CHAT_ID or uid == S.ADMIN_ORDER_USER_ID:
            continue
        if d["item"] in S.TOOLKIT_ITEMS or d["item"] in S.MANUAL_ACCESS_ITEMS or d["item"] in S.UPTODATE_AI_CODE_POOL or d["item"] not in S.MENU \
                or d["group"] not in sold:
            continue
        if uid not in coworker:
            coworker[uid] = not S.is_web_user(uid) and bool(S.db_get_user_coworker(uid))
        if coworker[uid] or _renewed(d, by_user[uid], by_login.get((d["group"], d["login"]), []) if d["login"] else [],
                                    orders_of.get(uid, []), delivered, now):
            continue
        out.append(dict(d, left=(d["end"] - now).days))
    return sorted(out, key=lambda d: (d["end"], d["id"]))


def _day(d: date) -> str:
    return f"{d.day} {d.strftime('%B %Y')}"


def _in(left: int) -> str:
    return "today" if left == 0 else "tomorrow" if left == 1 else f"in {left} days"


def message_for(due: list) -> str:
    names = {}
    for d in due:
        key = (S.unit_title(d["item"], d["addons"]), d["end"], d["left"])
        names[key] = names.get(key, 0) + 1
    if len(names) == 1:
        (name, end, left), n = next(iter(names.items()))
        head = f"⏳ Your {name}{f' (×{n})' if n > 1 else ''} subscription ends on {_day(end)} ({_in(left)})."
    else:
        head = "⏳ Your subscriptions end soon:\n" + "\n".join(
            f"• {name}{f' (×{n})' if n > 1 else ''}: {_day(end)} ({_in(left)})" for (name, end, left), n in names.items())
    text = head + "\n\nRenew now to keep your access: orders are delivered within 48 hours."
    if any(d["group"] == "imd" for d in due):
        text += "\nFor iMD, choose Renewal when you order to keep your account."
    return text


def _keyboard(user_id: int, due: list):
    if S.is_web_user(user_id):
        return None   # the email and Messages; the website is where they are
    groups = {d["group"] for d in due}
    view = _OPEN.get(next(iter(groups))) if len(groups) == 1 else None
    url = S._shop_url(user_id, open_view=f"cat-{view}" if view else "")
    rows = [[S.InlineKeyboardButton("🔄 Renew", web_app=S.WebAppInfo(url=url))]] if url else []
    return S.InlineKeyboardMarkup(rows + [[S.InlineKeyboardButton("🔕 Stop these reminders", callback_data="rnw:off")]])


def _claim(due: list) -> list:
    """Those not told yet for this stage (and end), now marked as told."""
    conn, mine = _db(), []
    try:
        for d in due:
            stage = next((s for s, (lo, hi) in STAGES.items() if lo <= d["left"] <= hi), None)
            if stage is None:
                continue
            if conn.execute("INSERT OR IGNORE INTO renewal_reminders (delivery_id, stage, ends, user_id, state, at) "
                            "VALUES (?, ?, ?, ?, 'sent', ?)",
                            (d["id"], stage, d["end"].isoformat(), d["user"], _now())).rowcount == 1:
                mine.append(dict(d, stage=stage))
        conn.commit()
    finally:
        conn.close()
    return mine


def _mark(due: list, state) -> None:
    """state None: not told after all (tried again the next day)."""
    conn = _db()
    try:
        for d in due:
            key = (d["id"], d["stage"], d["end"].isoformat())
            if state is None:
                conn.execute("DELETE FROM renewal_reminders WHERE delivery_id = ? AND stage = ? AND ends = ?", key)
            else:
                conn.execute("UPDATE renewal_reminders SET state = ? WHERE delivery_id = ? AND stage = ? AND ends = ?",
                             (state, *key))
        conn.commit()
    finally:
        conn.close()


_LOCK = asyncio.Lock()


async def run_once(bot, now: date = None) -> int:
    """Sends what is due today; the admin gets one summary. Returns how many customers were told."""
    if not enabled() or _LOCK.locked():
        return 0
    async with _LOCK:
        by_user = {}
        for d in await asyncio.to_thread(upcoming, now, max(hi for _, hi in STAGES.values())):
            by_user.setdefault(d["user"], []).append(d)
        told, blocked = [], 0
        for uid, due in by_user.items():
            if len(told) >= MAX_PER_RUN:
                break
            try:
                mine = [] if stopped(uid) else _claim(due)
            except sqlite3.Error:
                logger.exception("🔔 the renewal reminder of %s waits for the next run", uid)
                continue
            if not mine:
                continue
            try:
                with S.web_event("renewal", next((d["order"] for d in mine if d["order"]), None)):
                    await bot.send_message(chat_id=uid, text=message_for(mine), reply_markup=_keyboard(uid, mine))
            except (S.Forbidden, S.BadRequest) as e:
                # blocked the bot, or no chat: not tried again. On the website a BadRequest is a failed write: tried again
                _mark(mine, "blocked" if isinstance(e, S.Forbidden) or not S.is_web_user(uid) else None)
                blocked += 1
                logger.info("🔔 renewal reminder: customer %s can't be reached (%s)", uid, type(e).__name__)
                continue
            except S.TimedOut:   # it may have arrived: never twice
                logger.warning("🔔 renewal reminder to %s timed out", uid)
            except Exception:
                logger.exception("🔔 couldn't send the renewal reminder to %s", uid)
                _mark(mine, None)
                continue
            told.append((uid, mine))
            await asyncio.sleep(0.1)
        if told:
            logger.info("🔔 renewal reminders sent to %d customer(s), %d unreachable", len(told), blocked)
            await _tell_admin(bot, told)
        return len(told)


async def _tell_admin(bot, told: list) -> None:
    lines = [f"• {S._who(uid, _username(uid))}: " + ", ".join(f"{dsheet.title_only(S.MENU[d['item']][0])} ({_in(d['left'])})"
                                                             for d in mine) for uid, mine in told]
    text = f"🔔 Renewal reminders sent today: {len(told)}\n\n" + "\n".join(lines[:30])
    if len(lines) > 30:
        text += f"\n… and {len(lines) - 30} more"
    try:
        await bot.send_message(chat_id=S.ADMIN_CHAT_ID, text=(text + "\n\n/renewals: what is coming, on / off")[:4000])
    except Exception:
        logger.exception("🔔 couldn't tell the admin about the renewal reminders")


def _username(user_id):
    conn = _db()
    try:
        row = conn.execute("SELECT username FROM users WHERE user_id = ?", (user_id,)).fetchone()
        return row[0] if row else None
    finally:
        conn.close()


async def job(context) -> None:
    try:
        await run_once(context.bot)
    except Exception:
        logger.exception("🔔 the renewal reminders job failed")


# ── the customer's stop button, the admin's /renewals ──
async def stop_callback(update, context) -> None:
    q = update.callback_query
    off = q.data == "rnw:off"
    set_stopped(q.from_user.id, off)
    await q.answer("You won't get renewal reminders any more." if off else "Renewal reminders are on again.")
    button = S.InlineKeyboardButton("🔔 Remind me again", callback_data="rnw:on") if off else \
        S.InlineKeyboardButton("🔕 Stop these reminders", callback_data="rnw:off")
    rows = [list(r) for r in (q.message.reply_markup.inline_keyboard if q.message and q.message.reply_markup else [])]
    rows = [r for r in rows if not any((b.callback_data or "").startswith("rnw:") for b in r)]
    try:
        await q.edit_message_reply_markup(reply_markup=S.InlineKeyboardMarkup(rows + [[button]]))
    except S.BadRequest:
        pass


def _admin_view() -> tuple:
    on, due = enabled(), upcoming(within=30)
    lines = [f"🔔 Renewal reminders: {'ON' if on else 'OFF'}",
             "Customers get a message with a Renew button 14 and 3 days before their subscription ends.", "",
             f"Ending in the next 30 days, not renewed yet: {len(due)}"]
    lines += [f"• {_day(d['end'])}: {dsheet.title_only(S.MENU[d['item']][0])}, {S._who(d['user'], _username(d['user']))}"
              + (" (stopped the reminders)" if stopped(d["user"]) else "") for d in due[:30]]
    if len(due) > 30:
        lines.append(f"… and {len(due) - 30} more")
    kb = S.InlineKeyboardMarkup([[S.InlineKeyboardButton("⏸ Turn off" if on else "▶️ Turn on",
                                                         callback_data=f"rnwadm:{'off' if on else 'on'}")]])
    return "\n".join(lines)[:4000], kb


async def admin_command(update, context) -> None:
    if update.effective_user.id != S.ADMIN_CHAT_ID:
        return
    text, kb = _admin_view()
    await update.message.reply_text(text, reply_markup=kb)


async def admin_callback(update, context) -> None:
    q = update.callback_query
    if q.from_user.id != S.ADMIN_CHAT_ID:
        await q.answer()
        return
    S.db_set_meta(OFF_KEY, "1" if q.data == "rnwadm:off" else "0")
    await q.answer("Off: nobody is reminded." if q.data == "rnwadm:off" else "On.")
    text, kb = _admin_view()
    try:
        await q.edit_message_text(text, reply_markup=kb)
    except S.BadRequest:
        pass


# ── the stop link in the emails: a page with a button, so a mail scanner opening the link changes nothing ──
def _token(user_id: int) -> str:
    return hmac.new(S.BOT_TOKEN.encode(), f"renewal-stop:{int(user_id)}".encode(), hashlib.sha256).hexdigest()[:40]


def stop_link(user_id: int) -> str:
    return f"{S._web_site_url()}/api/web/renewal_stop?u={int(user_id)}&t={_token(user_id)}"


async def web_stop(request):
    from aiohttp import web
    u, t = request.query.get("u", ""), request.query.get("t", "")
    ok = u.isascii() and u.isdigit() and len(u) <= 18 and hmac.compare_digest(_token(int(u)).encode(), t.encode())
    if ok and request.method == "POST":
        set_stopped(int(u), True)
        body = "<h1>Done</h1><p>You won't get renewal reminders any more. Emails about your orders still arrive.</p>"
    elif ok:
        body = ("<h1>Stop renewal reminders?</h1><p>We won't tell you before a subscription ends. Emails about your orders "
                "still arrive.</p><form method=\"post\"><button>Stop the reminders</button></form>")
    else:
        body = "<h1>This link isn't valid</h1><p>Please use the link in our latest email.</p>"
    page = ("<!doctype html><html lang=\"en\"><head><meta charset=\"utf-8\"><meta name=\"viewport\" content=\"width=device-width,"
            "initial-scale=1\"><meta name=\"robots\" content=\"noindex\"><title>Renewal reminders | Medic Accounts</title><style>"
            "body{font:16px/1.6 system-ui,sans-serif;background:#fbf7ef;color:#12241d;max-width:480px;margin:0 auto;padding:48px 20px}"
            "h1{font-size:24px}button{font:inherit;font-weight:700;min-height:48px;padding:0 22px;border:0;border-radius:14px;"
            "background:#0f5c47;color:#fff}a{color:#0f5c47}</style></head><body>" + body
            + "<p><a href=\"/\">Medic Accounts</a></p></body></html>")
    return web.Response(text=page, content_type="text/html", charset="utf-8", status=200 if ok else 400, headers={
        "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff", "X-Frame-Options": "DENY",
        "Referrer-Policy": "same-origin",
        "Content-Security-Policy": "default-src 'none'; style-src 'unsafe-inline'; form-action 'self'"})


def register(app) -> None:
    """The handlers and the daily job (called from bot.py main())."""
    app.add_handler(S.CommandHandler("renewals", admin_command))
    app.add_handler(S.CallbackQueryHandler(stop_callback, pattern=r"^rnw:(?:off|on)$"))
    app.add_handler(S.CallbackQueryHandler(admin_callback, pattern=r"^rnwadm:(?:off|on)$"))
    if app.job_queue:
        minutes = int(RUN_AT[0] * 60 + RUN_AT[1] - S.REPORT_UTC_OFFSET * 60) % 1440
        app.job_queue.run_daily(job, time=dt_time(hour=minutes // 60, minute=minutes % 60), name="renewal_reminders")
