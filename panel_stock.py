"""📦 The admin panel's Shop → Stock (Medic-ChatBot MAP.md G12, owner 9 Dec 2026): the serial pools (iMD 6 Months / 1 Year,
Uptodate AI), how many are left, adding serials with a dry-run check, viewing them masked (••••1234), deleting, putting
back, the low-stock alert threshold and the iMD reseller sync.

Routes are panel routes (admin_panel.route: the admin host, a full sign-in, Origin + CSRF on POSTs). The writes go
through the same cores as 🔑 Serials in Telegram and the Mini App (bot.py "Serial stock cores"). Serials are customers'
credentials: a full code leaves the server only through shop/stock/reveal (a fresh check, audited); never in an audit
row, a log line, an idem cache, a note or an Inbox item, never a tail in those either. The reseller password is never
stored or logged.
"""

import logging

import admin_panel as ap
from admin_panel import PanelError, _j, route

logger = logging.getLogger(__name__)

STATUSES = ("available", "not_working", "held", "used")
PAGE = 50


def S():
    return ap.S


def tail(code) -> str:
    """••••1234: the last 4 characters of a code of 8 or more; a shorter code is hidden completely."""
    code = str(code or "")
    return "••••" + code[-4:] if len(code) >= 8 else "••••"


def can() -> dict:
    """What Stock may do now (ADMIN_PANEL_ACTIONS): stock = add / delete / put back / threshold / show, sync = the
    reseller sync, edit = the Editor's out-of-stock toggle (shopedit). Not part of panel_shop.can()."""
    on = ap.shop_actions_on()
    return {"stock": "stock" in on, "sync": "stocksync" in on, "edit": "shopedit" in on}


def _pool(pool) -> str:
    if not isinstance(pool, str) or pool not in S().SERIAL_POOL_LABELS:
        raise PanelError(400, "Unknown pool.", "bad_request")
    return pool


def pools_payload(counts: dict = None) -> list:
    """Every pool: label, counts by status, alert threshold, level (ok / low / empty) and the subscriptions that draw
    from it with their out-of-stock state. Never a code."""
    s = S()
    counts = counts or s.serial_pool_counts()
    items = s.serial_pool_items()
    oos = s.db_out_of_stock_items()
    out = []
    for pool, label in s.SERIAL_POOL_LABELS.items():
        c = counts.get(pool) or {st: 0 for st in s.SERIAL_STATUSES}
        t = s.serial_low_threshold(pool)
        out.append({"pool": pool, "label": label, "counts": c, "threshold": t, "level": s.serial_level(c["available"], t),
                    "items": [{"id": i, "name": s.MENU[i][0], "out": i in oos} for i in items.get(pool, []) if i in s.MENU]})
    return out


@route("shop/stock/state", "GET")
async def api_stock_state(request, sess):
    return _j({"ok": True, "pools": pools_payload(), "can": can(), "sync": sync_state()})


def _held_notes(pool: str, rows: list) -> dict:
    """{serial id: "register · email …"} for set-aside rows: what the unclear iMD try was sent with (never the code)."""
    s = S()
    out = {}
    for order in {r["used_for_order"] for r in rows if r["used_for_order"]}:
        for n in s.db_held_notes(order, pool):
            bits = [str(n.get(k))[:80] for k in ("kind", "email", "username") if n.get(k)]
            if bits:
                out[n["serial_id"]] = " · ".join(bits)
    return out


@route("shop/stock/list", "GET")
async def api_stock_list(request, sess):
    """?pool=&status=&before=: one pool's serials with one status, newest first, 50 a page; codes as ••••1234."""
    if "stock" not in ap.shop_actions_on():
        raise PanelError(404, "This action is switched off.", "off")
    s = S()
    if not s._web_rate(f"apanel:stocklist:{sess['id']}", 60, 60):
        raise PanelError(429, "Too many requests. Wait a minute.", "rate")
    pool = _pool(request.query.get("pool"))
    status = request.query.get("status", "available")
    if status not in STATUSES:
        raise PanelError(400, "Invalid request.", "bad_request")
    before = None
    if request.query.get("before"):
        before = ap._q_id(request, "before")
    rows = s.serial_rows(pool, status, PAGE + 1, before)
    more = len(rows) > PAGE
    rows = rows[:PAGE]
    notes = _held_notes(pool, rows) if status == "held" else {}
    return _j({"ok": True, "pool": pool, "status": status, "more": more, "next": rows[-1]["id"] if more else None,
               "counts": s.serial_pool_counts()[pool],
               "rows": [{"id": r["id"], "tail": tail(r["code"]), "status": r["status"],
                         "order": r["used_for_order"], "used_at": r["used_at"], "note": notes.get(r["id"], "")}
                        for r in rows]})


def sync_state() -> dict:
    return {"state": "idle"}
