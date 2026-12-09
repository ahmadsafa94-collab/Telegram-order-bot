"""🛍 The admin panel's Shop tab (Medic-ChatBot MAP.md G11, owner 8–9 Dec 2026): the Shop editor (prices, titles, costs,
stock, removing and adding subscriptions, with a review sheet, Undo and History), the customer preview (the real website
/ Mini App page, view only) and the bots' views (what /start, the chat menu, the payment instructions and the support
chatbot's catalogue look like).

Routes are panel routes (admin_panel.route: the admin host, a full sign-in, Origin + CSRF on POSTs). The edits call the
same cores as the Mini App's ✏️ and 📦 Manage Stock (bot.py "Shop editor cores"); nothing here validates a price itself.
"""

import asyncio
import json
import logging
import time

import admin_panel as ap
from admin_panel import PanelError, _j, audit, route

logger = logging.getLogger(__name__)


def S():
    return ap.S


# --- bubbles (the bots' views) ---------------------------------------------------------------------------------------

def _labels(markup) -> list:
    """Button labels, row by row, of any Telegram keyboard (inline or reply); [] for none / a keyboard removal."""
    rows = getattr(markup, "inline_keyboard", None)
    if rows is None:
        rows = getattr(markup, "keyboard", None)
    out = []
    for row in rows or ():
        labels = [str(getattr(b, "text", b))[:80] for b in row]
        if labels:
            out.append(labels)
    return out[:60]


def _bubble(title: str, text: str, markup=None, buttons=None) -> dict:
    return {"title": title, "text": str(text or "")[:6000], "buttons": buttons if buttons is not None else _labels(markup)}


def _bots_view(total: float) -> dict:
    s = S()
    start = [_bubble("/start (a customer)", text, markup) for text, markup in s.welcome_messages(0)]
    menu = _bubble("Order in the chat (the Buy menu without the Mini App)", "Tap an item below to add it to your order.",
                   s.menu_keyboard())
    pay = []
    for country in s.LOCAL_PAYMENT_COUNTRIES:
        how = s.LOCAL_PAYMENT_INSTRUCTIONS.get(country)
        if not how:
            continue
        pay.append(_bubble(f"{country} · {s.LOCAL_PAYMENT_METHOD_LABELS.get(country, '')}",
                           f"Amount to pay: {s.convert_for_country(total, country)}\n\n{how}"))
    pay.append(_bubble("Cryptocurrency", f"Amount to pay: {s.CURRENCY}{total:.2f}\n\n{s.CRYPTO_INSTRUCTIONS}"))
    pay.append(_bubble("International methods", "\n".join("• " + m for m in s.INTERNATIONAL_PAYMENT_METHODS)))
    cat = s.public_catalog_data()
    chatbot = {
        "guide": str(cat.get("guide", ""))[:20000],
        "products": [{"name": p.get("name", ""), "price": p.get("price"), "in_stock": bool(p.get("in_stock")),
                      "section": p.get("section", ""), "promo": bool(p.get("promo"))} for p in cat.get("products", [])],
        "international": list(cat.get("payment_methods", {}).get("international", [])),
        "local": [{"country": x.get("country"), "method": x.get("method"), "currency": x.get("currency"),
                   "rate": x.get("rate_per_usd")} for x in cat.get("payment_methods", {}).get("local", [])],
        "toolkit": s.TOOLKIT_ABOUT if s.toolkit_sales_on() else "",
    }
    return {"start": start, "menu": menu, "payments": pay, "chatbot": chatbot}


def _bot_links(request) -> list:
    s = S()
    shop_name = ""
    try:
        shop_name = request.app["application"].bot.username or ""
    except Exception:
        pass
    shop_name = shop_name or ap._env("SHOP_BOT_USERNAME", "MedicAccounts_bot").lstrip("@")
    links = [("🛒 The shop bot", shop_name), ("💬 The support chatbot", s.SUPPORT_CHATBOT_USERNAME),
             ("🤖 @Utdreg_bot", ap._env("UTDREG_BOT_USERNAME", "Utdreg_bot").lstrip("@")),
             ("🧰 Medical Toolkit", s.TOOLKIT_BOT.lstrip("@"))]
    return [{"label": label, "url": f"https://t.me/{name}"} for label, name in links if name]


# --- S1: read-only catalogue and bot views ---------------------------------------------------------------------------

def _catalog_payload() -> dict:
    s = S()
    rows = s.shop_catalog_rows()
    groups = {}
    for r in rows:
        if r["group"] and r["group"] not in groups:
            groups[r["group"]] = {"name": r["group_name"], "title": r["group_title"]}
    return {"rows": rows, "groups": groups}


@route("shop/catalog", "GET")
async def api_shop_catalog(request, sess):
    if not S()._web_rate(f"apanel:shopcat:{sess['id']}", 30, 60):
        raise PanelError(429, "Too many requests. Wait a minute.", "rate")
    out = {"ok": True, **_catalog_payload(), "can": can()}
    return _j(out)


@route("shop/bots", "GET")
async def api_shop_bots(request, sess):
    try:
        total = float(request.query.get("total", "30"))
    except ValueError:
        total = 30.0
    if not (total == total) or not 1 <= total <= 10000:
        total = 30.0
    total = round(total, 2)
    return _j({"ok": True, "total": total, "links": _bot_links(request), **_bots_view(total)})


# --- S2: the editor's writes ------------------------------------------------------------------------------------------
# Instant, like ✏️ in Telegram: every POST is the switch `shopedit` + a fresh check (SHOP_STEPUP_SECONDS) + an idem
# (ap._shop_action) + `expect` (the value the page showed; anything else → 409 changed with the fresh row). Compare and
# apply run with no await between them, under one lock. Each answer carries `undo` (the inverse edit). Audited
# (shop_edit_*); the owner gets one quiet Telegram note ("🖥 From the panel: …"), never an Inbox item.

UNDO_SECONDS = 10 * 60
_EDIT_LOCK = asyncio.Lock()
_TASKS: set = set()
EDIT_EVENTS = ("shop_edit_price", "shop_edit_title", "shop_edit_cost", "shop_edit_removed", "shop_edit_stock",
               "shop_edit_add")


def _row(item_id: str):
    for r in S().shop_catalog_rows():
        if r["id"] == item_id:
            return r
    return None


def _name(item_id: str) -> str:
    return S().MENU.get(item_id, (item_id,))[0]


def _m(v) -> str:
    return "none" if v is None else f"${float(v):,.2f}"


def _num_or_none(v, field: str):
    if v is None:
        return None
    if isinstance(v, bool) or not isinstance(v, (int, float)):
        raise PanelError(400, "Invalid request.", "bad_request")
    return round(float(v), 2)


def _note(request, text: str) -> None:
    """One quiet message to the owner in Telegram; sent by a task marked as the owner's own (not an Inbox item)."""
    bot = ap._bot(request)
    if bot is None or not ap._admin_id():
        return

    async def run():
        ap.mark_from_owner(True)
        try:
            await bot.send_message(chat_id=ap._admin_id(), text=text[:4000], disable_notification=True)
        except Exception as e:
            logger.warning("panel: shop edit note not sent (%s)", type(e).__name__)
    try:
        task = asyncio.get_running_loop().create_task(run())
        _TASKS.add(task)
        task.add_done_callback(_TASKS.discard)
    except RuntimeError:
        pass


def _changed(data: dict, item_id: str = None, extra: dict = None):
    payload = {"ok": False, "code": "changed", "error": "This was changed meanwhile (in Telegram or another page). "
               "Here is how it is now: check it and try again.", **(extra or {})}
    if item_id:
        payload["row"] = _row(item_id)
    return ap._done(data, payload, 409)


def _bad(data: dict, error: str):
    ap._idem_drop(data)
    raise PanelError(400, error, "invalid")


def _ok(data: dict, payload: dict):
    payload = {"ok": True, "undo_until": time.time() + UNDO_SECONDS, **payload}
    return ap._done(data, payload)


async def _begin(request, sess):
    data, replay = await ap._shop_action(request, sess, "shopedit", stepup=True)
    return data, replay


@route("shop/edit/price", "POST")
async def api_edit_price(request, sess):
    data, replay = await _begin(request, sess)
    if replay is not None:
        return replay
    s = S()
    item_id = data.get("item_id")
    price, error = s.shop_price_clean(item_id, data.get("price"))
    if error:
        _bad(data, error)
    if price is not None and price <= 0:   # 0.004 passes the core's "above 0" and rounds to $0.00: never from the panel
        _bad(data, "Enter a price above 0.")
    expect = _num_or_none(data.get("expect"), "expect")
    async with _EDIT_LOCK:
        name, cur = s.MENU[item_id]
        was_edited = s.ITEM_OVERRIDES.get(item_id, (None, None, None, False))[1] is not None
        if expect is None or round(float(cur), 2) != expect:
            return _changed(data, item_id)
        s.apply_item_price(item_id, price)
        new = s.MENU[item_id][1]
    detail = {"item": item_id, "from": round(float(cur), 2), "to": round(float(new), 2), "was_edited": was_edited,
              "reset": price is None}
    audit("shop_edit_price", request, sess, detail)
    _note(request, f"🖥 From the panel: {name} {_m(cur)} → {_m(new)}" + (" (original price)" if price is None else ""))
    undo = {"route": "shop/edit/price", "body": {"item_id": item_id, "price": round(float(cur), 2) if was_edited else None,
                                                 "expect": round(float(new), 2)}}
    return _ok(data, {"row": _row(item_id), "undo": undo, "note": f"{name}: {_m(cur)} → {_m(new)}. Live now."})


@route("shop/edit/title", "POST")
async def api_edit_title(request, sess):
    data, replay = await _begin(request, sess)
    if replay is not None:
        return replay
    s = S()
    key = data.get("key")
    title, error = s.shop_title_clean(key, data.get("title"))
    if error:
        _bad(data, error)
    expect = data.get("expect")
    if expect is not None and not isinstance(expect, str):
        _bad(data, "Invalid request.")
    async with _EDIT_LOCK:
        cur = s.SHOP_TITLES.get(key)
        if (cur or None) != (expect or None):
            return _changed(data, key if key in s.MENU else None, {"title": cur})
        s.apply_shop_title(key, title)
    audit("shop_edit_title", request, sess, {"key": key, "from": cur, "to": title})
    label = key if key.startswith("grp:") else _name(key)
    _note(request, f"🖥 From the panel: Shop title of {label}: “{cur or 'original'}” → “{title or 'original'}”")
    undo = {"route": "shop/edit/title", "body": {"key": key, "title": cur, "expect": title}}
    return _ok(data, {"key": key, "title": title, "undo": undo,
                      "note": f"Shop title: “{title or 'original'}”. Live in Shop links from now on."})


@route("shop/edit/cost", "POST")
async def api_edit_cost(request, sess):
    data, replay = await _begin(request, sess)
    if replay is not None:
        return replay
    s = S()
    item_id = data.get("item_id")
    clear = data.get("cost") is None
    if clear:
        if not isinstance(item_id, str) or item_id not in s.MENU:
            _bad(data, "Unknown subscription.")
        cost = None
    else:
        cost, error = s.shop_cost_clean(item_id, data.get("cost"))
        if error:
            _bad(data, error)
    expect = _num_or_none(data.get("expect"), "expect")
    async with _EDIT_LOCK:
        cur = s.db_get_item_costs().get(item_id)
        if (None if cur is None else round(cur, 2)) != expect:
            return _changed(data, item_id)
        if clear:
            s.db_clear_item_cost(item_id)
        else:
            s.db_set_item_cost(item_id, cost)
    audit("shop_edit_cost", request, sess, {"item": item_id, "from": cur, "to": cost})
    _note(request, f"🖥 From the panel: cost of {_name(item_id)} {_m(cur)} → {_m(cost)}")
    undo = {"route": "shop/edit/cost", "body": {"item_id": item_id, "cost": cur, "expect": cost}}
    return _ok(data, {"row": _row(item_id), "undo": undo, "note": f"Cost of {_name(item_id)}: {_m(cost)} (sales from now on)."})


@route("shop/edit/removed", "POST")
async def api_edit_removed(request, sess):
    data, replay = await _begin(request, sess)
    if replay is not None:
        return replay
    s = S()
    ids, error = s.shop_removed_clean(data.get("item_ids"), data.get("removed"))
    if error:
        _bad(data, error)
    removed = data["removed"]
    expect = data.get("expect")
    if not isinstance(expect, dict) or set(expect) != set(ids) or any(not isinstance(v, bool) for v in expect.values()):
        _bad(data, "Invalid request.")
    async with _EDIT_LOCK:
        now = {i: bool(s.ITEM_OVERRIDES.get(i, (None, None, None, False))[3]) for i in ids}
        if now != expect:
            return _changed(data, ids[0] if len(ids) == 1 else None, {"now": now})
        ids = s.shop_items_set_removed(ids, removed)
    detail = {"items": ids, "removed": removed}
    if len(json.dumps(detail)) > 480:
        detail = {"items": ids[:8], "n": len(ids), "removed": removed}
    audit("shop_edit_removed", request, sess, detail)
    what = _name(ids[0]) + (f" and {len(ids) - 1} more" if len(ids) > 1 else "")
    _note(request, f"🖥 From the panel: {what} {'removed from' if removed else 'back in'} the Shop")
    undo = {"route": "shop/edit/removed", "body": {"item_ids": ids, "removed": not removed,
                                                   "expect": {i: removed for i in ids}}}
    return _ok(data, {"rows": [_row(i) for i in ids[:60]], "undo": undo,
                      "note": f"{what}: {'removed from the Shop' if removed else 'back in the Shop'}."})


@route("shop/edit/stock", "POST")
async def api_edit_stock(request, sess):
    data, replay = await _begin(request, sess)
    if replay is not None:
        return replay
    s = S()
    item_id, out, expect = data.get("item_id"), data.get("out"), data.get("expect")
    if not isinstance(item_id, str) or item_id not in s.MENU:
        _bad(data, "Unknown subscription.")
    if not isinstance(out, bool) or not isinstance(expect, bool):
        _bad(data, "Invalid request.")
    async with _EDIT_LOCK:
        cur = s.db_is_out_of_stock(item_id)
        if cur != expect:
            return _changed(data, item_id)
        s.shop_set_stock(item_id, out)
    audit("shop_edit_stock", request, sess, {"item": item_id, "out": out})
    _note(request, f"🖥 From the panel: {_name(item_id)} marked {'out of stock' if out else 'available'}")
    undo = {"route": "shop/edit/stock", "body": {"item_id": item_id, "out": not out, "expect": out}}
    return _ok(data, {"row": _row(item_id), "undo": undo,
                      "note": f"{_name(item_id)}: {'out of stock' if out else 'available'}."})


@route("shop/edit/add", "POST")
async def api_edit_add(request, sess):
    data, replay = await _begin(request, sess)
    if replay is not None:
        return replay
    s = S()
    async with _EDIT_LOCK:
        item, cost, error = s.shop_add_item_core(data.get("name"), data.get("duration"), data.get("price"), data.get("cost"))
    if error:
        _bad(data, error)
    audit("shop_edit_add", request, sess, {"item": item[0], "price": item[2], "cost": cost})
    _note(request, f"🖥 From the panel: new subscription {item[1]} {_m(item[2])}")
    undo = {"route": "shop/edit/removed", "body": {"item_ids": [item[0]], "removed": True, "expect": {item[0]: False}}}
    return _ok(data, {"item": item, "cost": cost, "row": _row(item[0]), "undo": undo,
                      "note": f"{item[1]} added at {_m(item[2])}: offered as soon as a Shop link is refreshed."})


@route("shop/edit/impact", "GET")
async def api_edit_impact(request, sess):
    """Read-only counts for the review sheet of a price change: unpaid orders with this item, coworkers' prices now and
    after, the running promo, notes."""
    s = S()
    item_id = request.query.get("item_id", "")
    if item_id not in s.MENU:
        raise PanelError(404, "Unknown subscription.", "not_found")
    try:
        new = float(request.query["price"]) if request.query.get("price") else None
    except ValueError:
        raise PanelError(400, "Invalid request.", "bad_request")
    retail_now = s.MENU[item_id][1]
    retail_new = s.BASE_PRICES.get(item_id, retail_now) if new is None else new
    unpaid = 0
    conn = ap._shop_db()
    try:
        marks = ",".join("?" * len(s.UNPAID_ORDER_STATUSES))
        for (items_json,) in conn.execute(f"SELECT items_json FROM orders WHERE status IN ({marks})",
                                          tuple(s.UNPAID_ORDER_STATUSES)):
            try:
                if item_id in (json.loads(items_json or "{}") or {}):
                    unpaid += 1
            except (TypeError, ValueError):
                pass
    finally:
        conn.close()
    costs = s.db_get_item_costs()
    coworkers = []
    for cw in s.db_list_coworkers()[:30]:
        cid, cname, pct = cw[0], cw[1], cw[3] or 0
        fixed = s.db_get_coworker_price_overrides(cid).get(item_id)
        cost_pct = s.db_get_coworker_cost_pct(cid)
        if fixed is not None:
            coworkers.append({"name": cname, "now": fixed, "after": fixed, "fixed": True})
        else:
            coworkers.append({"name": cname, "fixed": False,
                              "now": s.coworker_default_price(item_id, retail_now, pct, cost_pct, costs),
                              "after": s.coworker_default_price(item_id, retail_new, pct, cost_pct, costs)})
    promo = s.active_promo()
    return _j({"ok": True, "item_id": item_id, "unpaid_orders": unpaid, "coworkers": coworkers,
               "promo_price": s.customer_price(item_id) if promo and item_id in promo.get("prices", {}) else None,
               "toolkit": item_id in s.TOOLKIT_PLANS or item_id in s.TOOLKIT_CREDITS,
               "after_cost": item_id in s.PANEL_TAB_ITEM_IDS})


def _revert_body(event: str, d: dict):
    """The edit that puts an audited one back (with `expect` = how it is now), or None."""
    s = S()
    try:
        if event == "shop_edit_price" and d["item"] in s.MENU:
            return {"route": "shop/edit/price", "body": {"item_id": d["item"], "price": d["from"] if d.get("was_edited") else None,
                                                         "expect": round(float(s.MENU[d["item"]][1]), 2)}}
        if event == "shop_edit_title" and (d["key"] in s.MENU or d["key"] in s.PANEL_GROUP_KEYS):
            return {"route": "shop/edit/title", "body": {"key": d["key"], "title": d["from"],
                                                         "expect": s.SHOP_TITLES.get(d["key"])}}
        if event == "shop_edit_cost" and d["item"] in s.MENU:
            cur = s.db_get_item_costs().get(d["item"])
            return {"route": "shop/edit/cost", "body": {"item_id": d["item"], "cost": d["from"],
                                                        "expect": None if cur is None else round(cur, 2)}}
        if event == "shop_edit_removed" and "n" not in d and all(i in s.MENU for i in d["items"]):
            return {"route": "shop/edit/removed", "body": {"item_ids": d["items"], "removed": not d["removed"], "expect": {
                i: bool(s.ITEM_OVERRIDES.get(i, (None, None, None, False))[3]) for i in d["items"]}}}
        if event == "shop_edit_stock" and d["item"] in s.MENU:
            return {"route": "shop/edit/stock", "body": {"item_id": d["item"], "out": not d["out"],
                                                         "expect": s.db_is_out_of_stock(d["item"])}}
        if event == "shop_edit_add" and d["item"] in s.MENU:
            return {"route": "shop/edit/removed", "body": {"item_ids": [d["item"]], "removed": True, "expect": {
                d["item"]: bool(s.ITEM_OVERRIDES.get(d["item"], (None, None, None, False))[3])}}}
    except (KeyError, TypeError, ValueError):
        return None
    return None


def _history_text(event: str, d: dict) -> str:
    if event == "shop_edit_price":
        return f"Price of {_name(d.get('item', ''))}: {_m(d.get('from'))} → {_m(d.get('to'))}" + (" (original)" if d.get("reset") else "")
    if event == "shop_edit_title":
        key = d.get("key", "")
        return f"Shop title of {key if key.startswith('grp:') else _name(key)}: “{d.get('from') or 'original'}” → “{d.get('to') or 'original'}”"
    if event == "shop_edit_cost":
        return f"Cost of {_name(d.get('item', ''))}: {_m(d.get('from'))} → {_m(d.get('to'))}"
    if event == "shop_edit_removed":
        items = d.get("items") or []
        n = d.get("n", len(items))
        what = (_name(items[0]) if items else "?") + (f" and {n - 1} more" if n > 1 else "")
        return f"{what}: {'removed' if d.get('removed') else 'put back'}"
    if event == "shop_edit_stock":
        return f"{_name(d.get('item', ''))}: {'out of stock' if d.get('out') else 'available'}"
    if event == "shop_edit_add":
        return f"Added {_name(d.get('item', ''))} at {_m(d.get('price'))}"
    return event


@route("shop/edit/history", "GET")
async def api_edit_history(request, sess):
    marks = ",".join("?" * len(EDIT_EVENTS))
    rows = ap._q(f"SELECT id, at, event, detail, result FROM admin_audit WHERE event IN ({marks}) ORDER BY id DESC LIMIT 50",
                 EDIT_EVENTS)
    out = []
    for r in rows:
        try:
            d = json.loads(r["detail"] or "{}")
        except ValueError:
            d = {}
        out.append({"id": r["id"], "at": r["at"], "event": r["event"], "text": _history_text(r["event"], d),
                    "revert": _revert_body(r["event"], d)})
    return _j({"ok": True, "items": out})


def can() -> dict:
    """What the Shop tab may do now (the switches in ADMIN_PANEL_ACTIONS)."""
    on = ap.shop_actions_on()
    return {"edit": "shopedit" in on, "preview": "preview" in on}


def install(api_app) -> None:
    """Called by bot.build_api_app after admin_panel.install: the panel routes are registered on import (route)."""
    return None
