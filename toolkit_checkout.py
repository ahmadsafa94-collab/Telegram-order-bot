"""🩺 Buying a Medical Toolkit plan on medicaltoolkit.app itself (owner, 23 Dec 2026) — MAP B10 "Checkout on
medicaltoolkit.app".

The Toolkit's website shows the checkout; this shop stays the only place that prices, takes the receipt, checks it, asks
the owner and delivers. The browser never calls this: the Toolkit's server does, with the key the two already share
(MEDICAL_TOOLKIT_API_KEY, sent as X-Shop-Key):

    GET  /api/toolkit_site/options    what is sold now, its prices, the payment methods (hidden / added ones followed)
    POST /api/toolkit_site/order      {item, payment_method, email, account:{account_type, username, password}, ip,
                                       telegram_id}
    POST /api/toolkit_site/status     {order_id, token}
    POST /api/toolkit_site/method     {order_id, token, payment_method}   another method, before a receipt is sent
    POST /api/toolkit_site/receipt    {order_id, token, payer_name, receipts:[{data}]}
    POST /api/toolkit_site/details    {order_id, token, fulfilment_id, fields}   the owner asked for the details again
    POST /api/toolkit_site/cancel     {order_id, token}
    POST /api/toolkit_site/purchases  {units: [[order_id, fulfilment_id]]}   what the Toolkit applied to one account

Each order gets a customer of its own (a web_accounts row with no login, only tk_email, the address its emails go to):
the email is typed, not confirmed, so an order is never tied to an existing account, nor to another order with the same
email. Who holds the order's token (32 random bytes: the buyer's browser and the links in its emails) sees that order.
Orders are source='toolkit'. Off (404) while the website or the Toolkit's sale is off, or the key isn't set.
"""
import functools
import hmac
import logging
import os
import re
import secrets
import sqlite3

logger = logging.getLogger("bot.toolkit_checkout")
S = None   # the shop module (bot.py), set by install()

SOURCE = "toolkit"
SITE = "https://medicaltoolkit.app"
SUPPORT_TELEGRAM = "uptodate_admin"      # "your country isn't in the list" (owner, 23 Dec 2026)
ORDERS_PER_IP_DAY = 8
ORDERS_PER_EMAIL_DAY = 5
ORDERS_PER_DAY = 300                     # all of them: a flood never fills the shop's database
CRYPTO = "Cryptocurrency"
_PLACING: set = set()
_TOKEN_RE = re.compile(r"[A-Za-z0-9_-]{43}")

_STATUS = {
    "awaiting_payment": "Waiting for your payment and receipt",
    "awaiting_receipt": "Waiting for your payment and receipt",
    "awaiting_confirmation": "Receipt received: we're checking your payment",
    "paid": "Payment confirmed: your plan is being set up",
    "delivered": "Done: your Medical Toolkit account is ready",
    "rejected": "Payment not accepted: please contact us",
    "cancelled": "Cancelled",
}
# kind -> (subject, text). The order page has the rest; an email never carries a login or a text typed by hand.
_EMAILS = {
    "receipt_received": ("We received your receipt for order {o}",
                         "We received your payment receipt for order {o} and are checking it now. We'll email you as "
                         "soon as the payment is confirmed."),
    "payment_ok": ("Payment confirmed for order {o}",
                   "Your payment for order {o} is confirmed. We're setting up your Medical Toolkit plan now."),
    "payment_rejected": ("About your payment for order {o}",
                         "We couldn't confirm the payment for order {o}. Open your order to see why, or contact us."),
    "receipt_again": ("Please send your receipt again for order {o}",
                      "We couldn't verify the receipt for order {o}. Please open your order and upload the full receipt, "
                      "showing the amount and the transaction or reference number."),
    "details_needed": ("We need your account details for order {o}",
                       "We need the account details for order {o} again. Please open your order and fill them in."),
    "login_ready": ("Your Medical Toolkit order {o} is ready",
                    "Your Medical Toolkit order {o} is ready. Open your order to see your login."),
    "delivery": ("Your Medical Toolkit order {o} is ready",
                 "Your Medical Toolkit order {o} is ready. Log in at " + SITE + " or in @Medicaltoolkit_bot with the "
                 "username you gave when you ordered."),
    "order_cancelled": ("Order {o} was cancelled", "Your Medical Toolkit order {o} was cancelled."),
    "message": ("News about your Medical Toolkit order {o}",
                "There is news about your Medical Toolkit order {o}. Open your order to read it."),
}
_EMAILS["delivery_updated"] = _EMAILS["delivery"]
_SHOWN_KINDS = ("message", "payment_rejected", "receipt_again")    # texts from us shown on the order page


def install(shop) -> None:
    global S
    S = shop


def add_routes(app) -> None:
    app.router.add_get("/api/toolkit_site/options", _route(_options, read_body=False))
    for name, fn in (("order", _order), ("status", _status), ("method", _method), ("details", _details),
                     ("cancel", _cancel), ("purchases", _purchases)):
        app.router.add_post(f"/api/toolkit_site/{name}", _route(fn))
    app.router.add_post("/api/toolkit_site/receipt", _route(_receipt, read_body=False))


def db_init(conn) -> None:
    conn.execute("CREATE TABLE IF NOT EXISTS toolkit_site_orders (order_id INTEGER PRIMARY KEY, user_id INTEGER NOT NULL "
                 "UNIQUE, token TEXT NOT NULL, email TEXT, created_at TEXT, tg_id INTEGER)")


# --- who may call -------------------------------------------------------------------------------------------------
def _enabled() -> bool:
    return bool(os.environ.get("MEDICAL_TOOLKIT_API_KEY", "").strip()) and S._web_enabled() and S.toolkit_sales_on()


def _authorized(request) -> bool:
    key = os.environ.get("MEDICAL_TOOLKIT_API_KEY", "").strip()
    given = request.headers.get("X-Shop-Key", "") or ""
    return bool(key) and hmac.compare_digest(given.encode("utf-8", "replace"), key.encode())


def _reply(data: dict, status: int = 200):
    from aiohttp import web
    return web.json_response(data, status=status, headers={"Cache-Control": "no-store"})


def _route(fn, read_body: bool = True):
    async def handler(request):
        from aiohttp import web
        if not _enabled():
            raise web.HTTPNotFound()
        if not _authorized(request):
            return _reply({"ok": False, "error": "Unauthorized"}, 401)
        try:
            return _reply({"ok": True, **await (fn(request, await S._web_body(request)) if read_body else fn(request))})
        except S._WebError as e:
            return _reply({"ok": False, "error": e.message}, e.status)
        except Exception:
            logger.exception("toolkit site: %s failed", request.path)
            return _reply({"ok": False, "error": "Something went wrong. Please try again."}, 500)
    return handler


def _on_site(fn):
    """The payment methods and texts of medicaltoolkit.app's own list (the panel's Toolkit tab), not the shop's."""
    @functools.wraps(fn)
    def run(*args):
        with S.pay_site("toolkit"):
            return fn(*args)
    return run


# --- what can be bought, and how ------------------------------------------------------------------------------------
def _items() -> list:
    out = []
    for item in [*S.TOOLKIT_PLANS, *S.TOOLKIT_CREDITS]:
        if item not in S.MENU or S.item_is_removed(item) or S.db_is_out_of_stock(item) or \
                S.promo_refused_items([item], 0) or not S.customer_price(item) > 0:
            continue
        row = {"id": item, "price": round(float(S.customer_price(item)), 2)}
        if item in S.TOOLKIT_PLANS:
            row.update(kind="plan", tier=S.TOOLKIT_PLANS[item][0], days=S.TOOLKIT_PLANS[item][1])
        else:
            row.update(kind="credits", credits=S.TOOLKIT_CREDITS[item])
        out.append(row)
    return out


@_on_site
def _methods() -> dict:
    """The website's payment methods now (what WEB_PAYMENT_METHODS allows), in the order the shop shows them."""
    allowed = set(S.WEB_PAYMENT_METHODS)
    inter = [{"id": "card", "name": "Visa / Mastercard"}] if "card" in allowed else []
    if CRYPTO in allowed:
        inter.append({"id": CRYPTO, "name": "Crypto"})
    inter += [{"id": a, "name": a} for a in S.visible_usa_apps() if a in allowed]
    flag = lambda c: S.COUNTRY_FLAGS.get(c, "")
    local = [{"id": c, "name": c, "flag": flag(c), "currency": S.CURRENCY_RATES.get(c, ("USD", 1))[0]}
             for c in S.visible_local_countries() if c in allowed]
    return {"international": inter, "local": local}


def _contact() -> dict:
    return {"telegram": SUPPORT_TELEGRAM, "whatsapp": S._web_whatsapp()}


async def _options(request) -> dict:
    return {"items": _items(), "methods": _methods(), "contact": _contact()}


@_on_site
def _method_of(value) -> str:
    methods = _methods()
    if not isinstance(value, str) or value not in {m["id"] for part in methods.values() for m in part}:
        if isinstance(value, str) and S.payment_hidden(value):
            raise S._WebError(400, S.PAY_HIDDEN_CHOOSE_TEXT)
        raise S._WebError(400, "Choose one of the payment methods shown.")
    return value


@_on_site
def _pay_info(method: str, total: float) -> dict:
    """How to pay `total` with `method`: the shop's own details (the owner's edits included), Telegram Markdown."""
    if S.payment_hidden(method):    # hidden since the order was placed: no details, the receipt can still be sent
        return {"unavailable": True, "text": "", "amount": f"{S.CURRENCY}{total:.2f}"}
    amount, text, extra = f"{S.CURRENCY}{total:.2f}", "", {}
    if method == "card":
        text = S._mini_app_payment_recap("card", total)
        extra["link"] = S.PAYMENT_LINK_BASE_URL
    elif method == CRYPTO:
        text = S.crypto_instructions()
    elif method in S.USA_APP_INSTRUCTIONS:
        text = S.USA_APP_INSTRUCTIONS[method]
    elif method in S.LOCAL_PAYMENT_INSTRUCTIONS:
        amount, text = S.convert_for_country(total, method), S.LOCAL_PAYMENT_INSTRUCTIONS[method]
        if method == "India" and S.india_qr_ok():
            extra["india_qr"] = True      # the Toolkit shows its own copy of the picture
    if not text:
        return {"unavailable": True, "text": "", "amount": amount}
    return {"text": text, "amount": amount, **extra}


# --- the order -------------------------------------------------------------------------------------------------------
def _db():
    conn = sqlite3.connect(S.DB_PATH, timeout=15)
    conn.row_factory = sqlite3.Row
    return conn


def _new_customer(email: str) -> int:
    """A customer for one order: a web_accounts row nobody can log in to (no email, password or provider)."""
    conn = _db()
    try:
        conn.execute("BEGIN IMMEDIATE")
        cur = conn.execute("INSERT INTO web_accounts (user_id, created_at, tk_email) VALUES (?, ?, ?)",
                           (-(secrets.randbelow(1 << 62) + 1), S._web_now(), email))
        user_id = S.WEB_UID_BASE + cur.lastrowid
        conn.execute("UPDATE web_accounts SET user_id = ? WHERE id = ?", (user_id, cur.lastrowid))
        conn.commit()
    finally:
        conn.close()
    return user_id    # no `users` row: announcements and broadcasts go to that table's customers, never to a buyer here


def order_link(user_id: int) -> str:
    """The buyer's own page of their order (the token after #: it is never sent to a server by the browser itself)."""
    conn = _db()
    row = conn.execute("SELECT order_id, token FROM toolkit_site_orders WHERE user_id = ?", (int(user_id),)).fetchone()
    conn.close()
    return f"{SITE}/checkout#order={row['order_id']}.{row['token']}" if row else f"{SITE}/checkout"


def placing(user_id) -> bool:
    """Is this customer's order being placed by _order right now (its method already checked here)?"""
    return user_id in _PLACING


def buyer_telegram_id(order_id: int):
    """The Telegram id of an order placed in @Medicaltoolkit_bot's checkout, else None."""
    conn = _db()
    row = conn.execute("SELECT tg_id FROM toolkit_site_orders WHERE order_id = ?", (order_id,)).fetchone()
    conn.close()
    return row["tg_id"] if row else None


def _mine(data: dict) -> dict:
    """The order row of {order_id, token}; the same answer for a wrong number and a wrong token."""
    order_id, token = data.get("order_id"), data.get("token")
    if isinstance(order_id, int) and not isinstance(order_id, bool) and isinstance(token, str) and \
            _TOKEN_RE.fullmatch(token):
        conn = _db()
        row = conn.execute("SELECT user_id, token FROM toolkit_site_orders WHERE order_id = ?", (order_id,)).fetchone()
        conn.close()
        if row and hmac.compare_digest(row["token"].encode(), token.encode()):
            order = S._web_order_row(order_id, row["user_id"])
            if order:
                return order
    raise S._WebError(404, "Order not found.")


def is_site_order(order_id) -> bool:
    conn = _db()
    row = conn.execute("SELECT 1 FROM toolkit_site_orders WHERE order_id = ?", (order_id,)).fetchone()
    conn.close()
    return bool(row)


def _login_text(order_id: int, user_id: int) -> str:
    """The delivered text when it isn't just the buyer's own username and password: sent by hand (📤 Send Credentials),
    edited or replaced later. These buyers have no login here, so their order's page is the only place to read it."""
    conn = _db()
    unit = conn.execute("SELECT id FROM fulfilment WHERE order_id = ? AND state = 'delivered' ORDER BY id LIMIT 1",
                        (order_id,)).fetchone()
    row = conn.execute("SELECT message FROM deliveries WHERE order_id = ? AND deleted_at IS NULL ORDER BY id DESC LIMIT 1",
                       (order_id,)).fetchone()
    changed = conn.execute("SELECT 1 FROM web_outbox WHERE user_id = ? AND kind IN ('delivery_updated', 'replacement') LIMIT 1",
                           (user_id,)).fetchone()
    conn.close()
    if not unit or not row or (S.db_get_meta(f"toolkit_registered:{unit['id']}") and not changed):
        return ""
    return row["message"] or ""


def _asked_again(unit_id: int, item_id: str, info: dict) -> dict:
    """{new_account, note} of a unit's details. 🔁 Ask for details again empties them: what the buyer chose is then in
    the re-ask record. An order for a new account stays one, so its plan can never land on an existing account."""
    reask = {} if info else S.db_get_reask(unit_id)
    was = info or reask.get("prev") or {}
    kind = reask.get("type") or was.get("account_type") or "new"
    return {"new_account": item_id in S.TOOLKIT_PLANS and kind == "new", "note": str(reask.get("note") or "")[:1000],
            "username": str(was.get("username") or "")}


def _view(row: dict) -> dict:
    order_id, user_id, total = row["id"], row["user_id"], round(float(row["total"] or 0), 2)
    v = S._web_order_view(row)
    can_pay = v["can_pay"]
    conn = _db()
    unit = conn.execute("SELECT id, item_id, state, info_json FROM fulfilment WHERE order_id = ? ORDER BY id LIMIT 1",
                        (order_id,)).fetchone()
    said = [r["body"] for r in conn.execute(
        f"SELECT body FROM web_outbox WHERE user_id = ? AND kind IN ({','.join('?' * len(_SHOWN_KINDS))}) AND "
        "method != 'email' AND deleted_at IS NULL ORDER BY id DESC LIMIT 5", (user_id, *_SHOWN_KINDS))]
    email = conn.execute("SELECT tk_email FROM web_accounts WHERE user_id = ?", (user_id,)).fetchone()
    conn.close()
    info = S._unit_info(unit["info_json"]) if unit else {}
    status = row["status"]
    asked = _asked_again(unit["id"], unit["item_id"], info) if unit else {"new_account": False, "note": "", "username": ""}
    out = {"order_id": order_id, "item": unit["item_id"] if unit else "", "items": v["items"], "total": total,
           "payment_method": row["payment_method"], "status": status, "status_text": _STATUS.get(status, status),
           "again": bool(v.get("again")), "can_pay": can_pay, "can_change": can_pay and not row.get("receipt_again_at"),
           "username": asked["username"], "new_account": asked["new_account"],
           "email": email["tk_email"] if email else "", "messages": [m for m in reversed(said) if m],
           "contact": _contact(), "delivered": bool(unit and unit["state"] == "delivered")}
    if can_pay:
        out["pay"] = _pay_info(row["payment_method"], total)
    elif status in ("awaiting_payment", "awaiting_receipt"):
        out["status_text"] = "This order's price has ended: please start a new one"
    if status not in ("cancelled", "rejected") and unit:
        waits = [u for u in S._units_open_for_details(order_id, user_id) if u[0] == unit["id"]]
        if waits:
            out["need_details"] = {"fulfilment_id": unit["id"], "new_account": out["new_account"],
                                   "note": asked["note"]}
    if out["delivered"]:
        out["login"] = _login_text(order_id, user_id)
    return out


async def _order(request, data: dict) -> dict:
    from telegram.ext import CallbackContext
    item = data.get("item")
    if not isinstance(item, str) or item not in {i["id"] for i in _items()}:
        raise S._WebError(400, "That plan can't be bought right now. Please choose another one.")
    method = _method_of(data.get("payment_method"))
    email = S._web_norm_email(data.get("email"))
    if not email:
        raise S._WebError(400, "Enter a valid email address: we send the news about your order there.")
    account = data.get("account") if isinstance(data.get("account"), dict) else {}
    fields = {k: str(account.get(k) or "")[:200] for k in ("username", "password")}
    info, why = S.toolkit_clean_info(item, {**fields, "email": email, "account_type": (
        "renew" if account.get("account_type") == "renew" else "new")})
    if not info:
        raise S._WebError(400, why[:1].upper() + why[1:] + ".")
    problem = await S.toolkit_username_problem(item, info)
    if problem:
        raise S._WebError(400, problem)
    ip = str(data.get("ip") or "?")[:64]
    caps = ((f"tksite:ip:{ip}", ORDERS_PER_IP_DAY), (f"tksite:mail:{email}", ORDERS_PER_EMAIL_DAY),
            ("tksite:all", ORDERS_PER_DAY))
    if not all(S._web_rate(k, n, 86400, record=False) for k, n in caps):
        if not S._web_rate(*caps[-1], 86400, record=False) and S._web_rate("tksite:all:told", 1, 86400) and S.ADMIN_CHAT_ID:
            try:
                await request.app["application"].bot.send_message(chat_id=S.ADMIN_CHAT_ID, text=(
                    f"⚠️ medicaltoolkit.app: {ORDERS_PER_DAY} orders in a day, the limit. New orders there are refused "
                    "until tomorrow; medicaccounts.app and this bot work as usual."))
            except Exception:
                logger.exception("toolkit site: limit alert not sent")
        raise S._WebError(429, "Too many orders today. Please try again tomorrow or contact us.")
    for k, n in caps:
        S._web_rate(k, n, 86400)
    # opened inside @Medicaltoolkit_bot: the Toolkit checked who it is (Telegram's signature), so that bot can tell them
    tg_id = data.get("telegram_id")
    tg_id = tg_id if isinstance(tg_id, int) and not isinstance(tg_id, bool) and 0 < tg_id < S.WEB_UID_BASE else None
    user_id = _new_customer(email)
    application = request.app["application"]
    context = CallbackContext(application, chat_id=user_id, user_id=user_id)
    _PLACING.add(user_id)
    try:
        with S.web_event("order_placed"):    # its chat texts are kept on record, never emailed
            result = await S.process_full_order(context, user_id, None, {
                "items": [{"id": item, **info}], "payment_method": method, "use_credits": False})
    finally:
        _PLACING.discard(user_id)
    if not result.get("ok"):
        raise S._WebError(400, result.get("error") or "The order couldn't be placed. Please try again.")
    order_id, token = result["order_id"], secrets.token_urlsafe(32)
    conn = _db()
    conn.execute("UPDATE orders SET source = ? WHERE id = ?", (SOURCE, order_id))
    conn.execute("INSERT INTO toolkit_site_orders (order_id, user_id, token, email, created_at, tg_id) "
                 "VALUES (?, ?, ?, ?, ?, ?)", (order_id, user_id, token, email, S._web_now(), tg_id))
    conn.commit()
    conn.close()
    logger.info("toolkit site: order #%s placed (%s, %s)", order_id, item, method)
    return {"token": token, "order": _view(S._web_order_row(order_id, user_id))}


async def _status(request, data: dict) -> dict:
    return {"order": _view(_mine(data))}


async def _method(request, data: dict) -> dict:
    row = _mine(data)
    method = _method_of(data.get("payment_method"))
    if row["id"] in S._WEB_RECEIPT_BUSY:
        raise S._WebError(409, "Your receipt is being uploaded. Please wait a moment.")
    conn = _db()
    moved = conn.execute("UPDATE orders SET payment_method = ? WHERE id = ? AND user_id = ? AND receipt_again_at IS NULL "
                         "AND status IN ('awaiting_payment', 'awaiting_receipt')",
                         (method, row["id"], row["user_id"])).rowcount
    conn.commit()
    conn.close()
    if not moved:
        raise S._WebError(409, "The payment method of this order can't be changed any more.")
    return {"order": _view(_mine(data))}


async def _receipt(request) -> dict:
    # the receipts' larger body is only read for the Toolkit's server, which limits its visitors
    data = await S._web_body(request, limit=S.WEB_RECEIPT_MAX_BODY)
    row = _mine(data)
    if not S._web_rate(f"webreceipt:try:{row['user_id']}", S.WEB_RECEIPT_ATTEMPTS_PER_HOUR, 3600):
        raise S._WebError(429, S._WEB_TOO_MANY)
    account = S.db_web_account(user_id=row["user_id"])
    await S.web_receipt_submit(request, account, {**data, "order_id": row["id"]})
    return {"order": _view(_mine(data))}


async def _details(request, data: dict) -> dict:
    row = _mine(data)
    if not S._web_rate(f"webdetails:{row['user_id']}", 30, 3600):
        raise S._WebError(429, S._WEB_TOO_MANY)
    fid = data.get("fulfilment_id")
    unit = S.db_get_fulfilment(fid) if isinstance(fid, int) and not isinstance(fid, bool) else None
    if not unit or unit[1] != row["id"] or unit[2] != row["user_id"]:
        raise S._WebError(404, "Not found.")
    fields = data.get("fields") if isinstance(data.get("fields"), dict) else {}
    # new or existing is what was ordered (or what the admin asked for), never the page's word
    renew = not _asked_again(fid, unit[3], S._unit_info(unit[6]))["new_account"]
    if not renew:
        account = S.db_web_account(user_id=row["user_id"]) or {}
        fields = {**fields, "email": fields.get("email") or account.get("tk_email")}
    status, payload = await S.submit_unit_details(request.app["application"], unit, {
        "account_type": "renew" if renew else "new", "fields": fields}, "medicaltoolkit.app")
    if status != 200:
        raise S._WebError(status, payload["error"])
    return {"message": payload["message"], "order": _view(_mine(data))}


async def _purchases(request, data: dict) -> dict:
    """What these units were, for the account screen of the Toolkit (owner, 24 Dec 2026), wherever they were bought. The
    Toolkit asks only for units it applied to that account itself. Nothing about who paid. total: only when the order
    was this one unit; with more in it the sum isn't this unit's price."""
    units = data.get("units")
    whole = lambda n: isinstance(n, int) and not isinstance(n, bool) and 0 < n < 1 << 53
    if not isinstance(units, list) or len(units) > 200 or not all(
            isinstance(u, list) and len(u) == 2 and whole(u[0]) and whole(u[1]) for u in units):
        raise S._WebError(400, "Invalid request.")
    out = []
    conn = _db()
    try:
        for order_id, unit in units:
            row = conn.execute(
                "SELECT f.item_id, o.total, o.payment_method, o.created_at, "
                "(SELECT COUNT(*) FROM fulfilment WHERE order_id = o.id) AS units FROM fulfilment f "
                "JOIN orders o ON o.id = f.order_id WHERE f.id = ? AND f.order_id = ?", (unit, order_id)).fetchone()
            if not row or (row["item_id"] not in S.TOOLKIT_PLANS and row["item_id"] not in S.TOOLKIT_CREDITS):
                continue
            out.append({"order_id": order_id, "unit": unit, "title": S.MENU.get(row["item_id"], (row["item_id"],))[0],
                        "total": round(float(row["total"] or 0), 2) if row["units"] == 1 else None,
                        "method": {"card": "Visa / Mastercard"}.get(row["payment_method"], row["payment_method"] or ""),
                        "bought_at": row["created_at"]})
    finally:
        conn.close()
    return {"purchases": out}


async def _cancel(request, data: dict) -> dict:
    row = _mine(data)
    S.web_cancel_order(row["id"], row["user_id"])
    return {"order": _view(_mine(data))}


# --- emails -----------------------------------------------------------------------------------------------------------
def email_for(kind: str, user_id: int) -> tuple:
    """(subject, text, html) of an email to a medicaltoolkit.app buyer."""
    import html as _html
    link = order_link(user_id)
    conn = _db()
    row = conn.execute("SELECT order_id FROM toolkit_site_orders WHERE user_id = ?", (int(user_id),)).fetchone()
    conn.close()
    o = f"#{row['order_id']}" if row else ""
    if kind in ("delivery", "delivery_updated", "replacement") and row and _login_text(row["order_id"], int(user_id)):
        kind = "login_ready"
    subject, body = (t.format(o=o).strip() for t in _EMAILS.get(kind) or _EMAILS["message"])
    wa = S._web_whatsapp()
    help_line = f"Questions? Telegram @{SUPPORT_TELEGRAM}" + (f" or WhatsApp https://wa.me/{wa}" if wa else "")
    footer = "You're receiving this email because this address was given for an order at medicaltoolkit.app."
    text = f"Hello,\n\n{body}\n\nYour order: {link}\n\n{help_line}\n\n— Medical Toolkit, by Medic Accounts\n\n{footer}\n"
    e = lambda s: _html.escape(s, quote=True)
    html = ('<!doctype html><html><head><meta charset="utf-8"><title>' + e(subject) + '</title></head>'
            '<body style="margin:0;padding:24px 12px;background:#f4f6f8;font-family:Arial,Helvetica,sans-serif">'
            '<div style="max-width:560px;margin:0 auto;background:#fff;border:1px solid #e3e8ee;border-radius:8px;'
            'padding:20px 24px;font-size:15px;line-height:1.55;color:#111">'
            '<p style="font-size:18px;font-weight:bold;color:#0f766e;margin:0 0 12px">Medical Toolkit</p>'
            f'<p>Hello,</p><p>{e(body)}</p><p style="margin:20px 0"><a href="{e(link)}" style="background:#0f766e;'
            'color:#fff;text-decoration:none;font-weight:bold;padding:10px 18px;border-radius:6px;display:inline-block">'
            f'Open your order</a></p><p>{e(help_line)}</p>'
            f'<p style="font-size:12px;color:#6b7280;border-top:1px solid #e3e8ee;padding-top:12px">{e(footer)}<br>'
            'Medical Toolkit, by Medic Accounts</p></div></body></html>')
    return subject, text, html
