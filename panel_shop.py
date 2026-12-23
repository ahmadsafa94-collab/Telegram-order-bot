"""🛍 The admin panel's Shop tab (Medic-ChatBot MAP.md G11, owner 8–9 Dec 2026): the Shop editor (prices, titles, costs,
stock, removing and adding subscriptions, with a review sheet, Undo and History), the customer preview (the real website
/ Mini App page, view only) and the bots' views (what /start, the chat menu, the payment instructions and the support
chatbot's catalogue look like).

Routes are panel routes (admin_panel.route: the admin host, a full sign-in, Origin + CSRF on POSTs). The edits call the
same cores as the Mini App's ✏️ and 📦 Manage Stock (bot.py "Shop editor cores"); nothing here validates a price itself.
"""

import asyncio
import base64
import hashlib
import json
import logging
import re
import secrets
import time
from urllib.parse import parse_qs, urlsplit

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
    hid = lambda m: " · 👁 hidden: customers don't see it" if s.payment_hidden(m) else ""   # 👁 (owner, 10 Dec 2026)
    for country in s.LOCAL_PAYMENT_COUNTRIES:
        how = s.LOCAL_PAYMENT_INSTRUCTIONS.get(country)
        if not how:
            continue
        pay.append(_bubble(f"{country} · {s.LOCAL_PAYMENT_METHOD_LABELS.get(country, '')}{hid(country)}",
                           f"Amount to pay: {s.convert_for_country(total, country)}\n\n{how}"))
    for app in s.USA_APP_INSTRUCTIONS:   # the money apps (Revolut = the Europe text)
        pay.append(_bubble(app + hid(app), f"Amount to pay: {s.convert_for_country(total, 'USA')}\n\n{s.USA_APP_INSTRUCTIONS[app]}"))
    pay.append(_bubble("Cryptocurrency" + hid("crypto"), f"Amount to pay: {s.CURRENCY}{total:.2f}\n\n{s.crypto_instructions()}"))
    pay.append(_bubble("International methods", "\n".join("• " + m for m in s.international_payment_methods())))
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
               "shop_edit_add", "shop_edit_cw_price", "shop_edit_cw_default")


def _row(item_id: str):
    for r in S().shop_catalog_rows():
        if r["id"] == item_id:
            return r
    return None


def _name(item_id: str) -> str:
    return S().MENU.get(item_id, (item_id,))[0]


def _m(v) -> str:
    return "none" if v is None else f"${float(v):,.2f}"


def _num_or_none(v, data: dict):
    """A JSON number rounded to cents, or None; anything else is a 400 that frees the idem (review L4)."""
    if v is None:
        return None
    if isinstance(v, bool) or not isinstance(v, (int, float)) or v != v or not -10000 <= v <= 10000:
        _bad(data, "Invalid request.")   # prices and costs are ≤ 10000; a huge JSON integer would overflow float()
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
    expect = _num_or_none(data.get("expect"), data)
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
    expect = _num_or_none(data.get("expect"), data)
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
    new = None
    if request.query.get("price"):   # review L5: the core's rules (no NaN / inf / 0 in the answer)
        try:
            new, error = s.shop_price_clean(item_id, float(request.query["price"]))
        except ValueError:
            error = "Invalid request."
        if error:
            raise PanelError(400, error, "bad_request")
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
        if event in ("shop_edit_cw_price", "shop_edit_cw_default"):
            return _cw_revert_body(event, d)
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
    if event in ("shop_edit_cw_price", "shop_edit_cw_default"):
        return _cw_history_text(event, d)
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


# --- 💳 Payments (owner, 10 Dec 2026: "Let me be able to edit payment methods from here") ------------------------------
# Every payment detail a customer is told to pay to (bot.payment_spec(): each country's text and short name, the money
# apps, the three wallets, the exchange UIDs, Palestine), read and written through bot.payment_value / payment_apply,
# so the bot's checkout, the Mini App, the website, the support chatbot and the receipt check switch together, at once.
# Each write: the switch `payedit` + a fresh check (SHOP_STEPUP_SECONDS) + idem + 30 a minute (_shop_action) + `expect` =
# the value the page showed (else 409 changed with the value now), under the editor's lock; validation only in
# bot.payment_value_clean. Audit shop_edit_payment {method, from_len, to_len, reset}. Unlike the editor's quiet note the
# owner gets a NORMAL Telegram message for every change, with the new text and "↩️ Undo" (owner only, 24 hours, once).
# Works while 🔒 Telegram admin is locked, like the editor (the panel is the trusted place; the Telegram Undo is then
# refused by the lock's gate, the panel's Undo / History still work).

PAY_EVENT = "shop_edit_payment"
_PAY_USED_IN = {
    "local": "The bot's checkout, the Mini App and the website (this method's details), and the support chatbot when it "
             "takes an order in its chat.",
    "label": "The support chatbot's list of methods (which payment options exist) and this panel. No account details.",
    "apps": "The bot's checkout, the Mini App and the website, and the support chatbot when it takes an order.",
    "crypto": "The bot's checkout, the Mini App and the website, the support chatbot, and the automatic receipt check "
              "(a crypto receipt is approved automatically only when it pays one of the three wallets).",
    "chat": "Only the support chatbot, when a customer pays from Palestine (not offered at the shop's checkout).",
}


def _on_tk() -> bool:
    return S()._on_tk()


def _pay_route(name: str) -> str:
    return ("toolkit/pay/" if _on_tk() else "shop/pay/") + name


def _pay_where() -> dict:
    """The audit rows of the Toolkit's own list say so."""
    return {"site": "medicaltoolkit.app"} if _on_tk() else {}


def _pay_specs() -> list:
    """The details shown on this page: the Toolkit's list has no support chat and no short names (the chatbot's)."""
    return [x for x in S().payment_spec() if not _on_tk() or (x["kind"] != "label" and x["group"] != "chat")]


def can_pay() -> bool:
    return "payedit" in ap.shop_actions_on()


def _pay_spec(key):
    return next((x for x in _pay_specs() if x["key"] == key), None)


def _pay_item(x: dict) -> dict:
    s = S()
    key = x["key"]
    item = {"key": key, "kind": x["kind"], "group": x["group"], "title": x["title"], "value": s.payment_value(key),
            "default": x["default"], "edited": s.payment_has_own_text(key),
            "used_in": ("medicaltoolkit.app's checkout, on the website and in @Medicaltoolkit_bot, and the receipt check of "
                        "those orders. The shop is unchanged.") if _on_tk() else _PAY_USED_IN.get(x["group"], ""),
            "mid": x.get("mid"), "custom": bool(x.get("custom")), "hidden": s.payment_hidden(x.get("mid"))}
    country = key.partition(":")[2]
    if key.startswith("local:") and country in s._RECIPIENT_DEFAULTS or x.get("custom") and x["kind"] == "text":
        item["receipt_ids"] = s.recipient_identifiers(country)
    if key == "local:Europe":
        item["also"] = "Also the Revolut money-app option (the same text)."
    return item


@route("shop/pay/list", "GET")
async def api_pay_list(request, sess):
    if not S()._web_rate(f"apanel:paylist:{sess['id']}", 60, 60):
        raise PanelError(429, "Too many requests. Wait a minute.", "rate")
    return _j({"ok": True, "can": {"edit": can_pay()}, "items": [_pay_item(x) for x in _pay_specs()],
               "methods": _pay_methods(),
               "limits": {"text": S().PAYMENT_TEXT_MAX, "label": S().PAYMENT_LABEL_MAX, "name": S().PAY_NAME_MAX}})


@route("shop/pay/check", "POST")
async def api_pay_check(request, sess):
    """Read only: is this value allowed, and what it looks like (the review sheet's after, the receipt names)."""
    s = S()
    if not s._web_rate(f"apanel:paycheck:{sess['id']}", 60, 60):
        raise PanelError(429, "Too many requests. Wait a minute.", "rate")
    data = await ap._body(request)
    key = data.get("key")
    value, error = s.payment_value_clean(key, data.get("value"))
    if not error and _pay_spec(key) is None:
        error = "Unknown payment method."
    if error:
        return _j({"ok": False, "error": error}, 400)
    x = _pay_spec(key)
    after = x["default"] if value is None else value
    out = {"ok": True, "value": after, "reset": value is None or value == x["default"]}
    country = key.partition(":")[2]
    if key.startswith("local:") and country in s._RECIPIENT_DEFAULTS:
        if out["reset"]:
            with s.pay_site(""):   # the shop's own reset goes to the code's list, the Toolkit's to what the shop checks
                shop_ids = s.recipient_identifiers(country)
        out["receipt_ids"] = ((shop_ids if _on_tk() else list(s._RECIPIENT_DEFAULTS[country]())) if out["reset"]
                              else s.recipient_identifiers_for_text(country, after))
    return _j(out)


def _pay_send(request, text: str, markup) -> None:
    """The owner's Telegram message for a payment change: NOT quiet, with "↩️ Undo". Sent by a task marked as his own
    (not an Inbox item)."""
    bot = ap._bot(request)
    admin = ap._admin_id()
    if bot is None or not admin:
        return

    async def run():
        ap.mark_from_owner(True)
        try:
            await bot.send_message(chat_id=admin, text=text, reply_markup=markup)
        except Exception as e:
            logger.warning("panel: payment change message not sent (%s)", type(e).__name__)
    try:
        task = asyncio.get_running_loop().create_task(run())
        _TASKS.add(task)
        task.add_done_callback(_TASKS.discard)
    except RuntimeError:
        pass


def _pay_note(request, key: str, res: dict) -> None:
    _pay_send(request, *S().payment_change_message(key, res["to"], res["new"] is not None, res["history_id"]))


@route("shop/pay/edit", "POST")
async def api_pay_edit(request, sess):
    """{key, value (text | null = back to the default), expect (the value the page showed), idem}."""
    data, replay = await ap._shop_action(request, sess, "payedit", stepup=True)
    if replay is not None:
        return replay
    s = S()
    key = data.get("key")
    value, error = s.payment_value_clean(key, data.get("value"))
    if not error and _pay_spec(key) is None:
        error = "Unknown payment method."
    if error:
        _bad(data, error)
    expect = data.get("expect")
    if not isinstance(expect, str) or len(expect) > 20000:
        _bad(data, "Invalid request.")
    async with _EDIT_LOCK:
        res = s.payment_apply(key, value, expect, "panel")
    if res["status"] == "changed":
        return _changed(data, None, {"key": key, "value": res["now"]})
    if res["status"] == "same":
        _bad(data, "That's what customers are shown already.")
    title = s.payment_title(key)
    audit(PAY_EVENT, request, sess, {"method": key, "from_len": len(res["from"]), "to_len": len(res["to"]),
                                     "reset": res["new"] is None, **_pay_where()})
    _pay_note(request, key, res)
    undo = {"route": _pay_route("edit"), "body": {"key": key, "value": res["old"], "expect": res["to"]}}
    return _ok(data, {"item": _pay_item(_pay_spec(key)), "undo": undo,
                      "note": f"{title}: {('as in the shop again' if _on_tk() else 'back to the default') if res['new'] is None else 'saved'}. Customers are shown "
                              "it from now on."})


def _pay_method_history(r: dict):
    """A hide / show or an added method's change in 💳 History, with its Revert (the same routes as the page's)."""
    s = S()
    key = r["key"]
    if key.startswith("hide:"):
        mid = key[5:]
        if mid not in s.payment_hideable_ids():
            return None
        before, after = s.payment_hide_state(mid, r["old"]), s.payment_hide_state(mid, r["new"])
        now = mid in s._pay_hidden_set()
        revert = None
        if can_pay() and now != before:
            revert = {"route": _pay_route("hide"), "body": {"method": mid, "hidden": before, "expect": now}}
        return {"id": r["id"], "at": r["at"], "key": key, "title": s.payment_method_title(mid), "source": r["source"],
                "before": "Hidden" if before else "Shown", "after": "Hidden" if after else "Shown",
                "label": "hidden" if after else "shown", "undone": bool(r["undone_at"]), "revert": revert}
    mid = key[7:]
    cur = s._payment_customs().get(mid)
    if cur is None:
        return None
    try:
        old = json.loads(r["old"]) if r["old"] else None
        new = json.loads(r["new"]) if r["new"] else None
    except ValueError:
        return None
    desc = lambda d: "(none)" if d is None else ("Deleted" if d.get("deleted") else s.payment_custom_summary(d))
    label = ("added" if old is None or old.get("deleted") and not (new or {}).get("deleted") else
             "deleted" if (new or {}).get("deleted") else "settings changed")
    target = dict(old, deleted=bool(old.get("deleted"))) if old else dict(cur, deleted=True)
    revert = None
    if can_pay() and s.payment_custom_json(target) != s.payment_custom_json(cur):
        revert = {"route": _pay_route("method"), "body": {"id": mid, "def": _pay_custom_view(target),
                                                       "expect": _pay_custom_view(cur)}}
    return {"id": r["id"], "at": r["at"], "key": key, "title": s.payment_method_title(mid), "source": r["source"],
            "before": desc(old), "after": desc(new), "label": label, "undone": bool(r["undone_at"]), "revert": revert}


@route("shop/pay/history", "GET")
async def api_pay_history(request, sess):
    s = S()
    out = []
    for r in s.payment_history(50):
        kind = r["key"].partition(":")[0]
        if kind in ("hide", "custom"):
            row = _pay_method_history(r)
            if row:
                out.append(row)
            continue
        x = _pay_spec(r["key"])
        if x is None:
            continue
        before = x["default"] if r["old"] is None else r["old"]
        after = x["default"] if r["new"] is None else r["new"]
        now = s.payment_value(r["key"])
        revert = None
        if can_pay() and now != before:
            revert = {"route": _pay_route("edit"), "body": {"key": r["key"], "value": r["old"], "expect": now}}
        out.append({"id": r["id"], "at": r["at"], "key": r["key"], "title": x["title"], "source": r["source"],
                    "before": before, "after": after, "to_default": r["new"] is None, "undone": bool(r["undone_at"]),
                    "revert": revert})
    return _j({"ok": True, "items": out})


# --- 👁 Hide / Show and ➕ added methods (owner, 10 Dec 2026: "add a hide button which hides the payment method from the
# salesbot and website and also the chatbot stops giving its details"; "add a + button to add new payment methods") -----
# The same safety as an edit: the switch `payedit` + a fresh check + idem + 30 a minute (_shop_action) + `expect` (409
# changed) under the editor's lock, the cores in bot.py (payment_hide_apply, payment_custom_clean / _add / _apply), a
# NORMAL Telegram message with "↩️ Undo", `undo` in the answer and History → Revert. Audit shop_payment_hidden {method,
# hidden}, shop_payment_added {method[, restored]}, shop_payment_changed {method}, shop_payment_deleted {method}.
_PAY_GROUP = {"country": "local", "app": "apps", "crypto": "crypto", "card": "intl", "stars": "intl", "chat": "chat"}


def _pay_custom_view(d: dict) -> dict:
    return {k: d.get(k) for k in ("kind", "name", "flag", "currency", "rate", "label", "receipt_ids", "deleted")}


def _pay_methods() -> list:
    """Every method the owner can hide (his added ones too), in the panel's order, with its state."""
    s = S()
    out = []
    for mid in s.payment_hideable_ids():
        if _on_tk() and mid in ("stars", "chat:Palestine"):   # not on a website
            continue
        d = s._payment_customs().get(mid)
        item = {"id": mid, "title": s.payment_method_title(mid), "group": _PAY_GROUP[mid.partition(":")[0]],
                "hidden": s.payment_hidden(mid), "custom": d is not None}
        if d is not None:
            item["def"] = _pay_custom_view(d)
            item["open_orders"] = s.payment_open_orders_with(d["name"])
            if _on_tk():
                item["note"] = "⚙️ Settings and 🗑 Delete are shared with the shop; Hide / Show and ✏️ Edit are the Toolkit's own."
        if mid == "app:Revolut":
            item["note"] = "Its details are the 🇪🇺 Europe text (edit them there); hiding Revolut hides only this option."
        elif mid == "country:Europe":
            item["note"] = "The 🔄 Revolut money app shows these same details: hiding Europe hides only this option."
        elif mid == "card":
            item["note"] = "The card payment link (not editable here)."
        elif mid == "stars":
            item["note"] = "Telegram Stars in the bot and the Mini App (the website has no Stars)."
        elif mid == "crypto":
            item["note"] = "The three wallets and the exchange UIDs are one screen everywhere: they hide together."
        out.append(item)
    return out


def _pay_hide_review(mid: str, hidden: bool) -> dict:
    s = S()
    d = s._payment_customs().get(mid)
    name = d["name"] if d else {"crypto": "Cryptocurrency", "card": "card", "stars": "Telegram Stars",
                               "chat:Palestine": "Palestine"}.get(mid, mid.partition(":")[2])
    n = s.payment_open_orders_with(name)
    out = {"title": s.payment_method_title(mid), "open_orders": n}
    # review: Revolut's details ARE the Europe text, so hiding one alone still gives the same account through the other
    twin = {"country:Europe": "app:Revolut", "app:Revolut": "country:Europe"}.get(mid)
    if hidden and twin and not s.payment_hidden(twin):
        out["also"] = (f"⚠️ {s.payment_method_title(twin)} shows the same account details and stays shown: hide it too "
                       "if these details mustn't be given any more.")
    return out


@route("shop/pay/hide_check", "POST")
async def api_pay_hide_check(request, sess):
    """Read only: may this method be hidden / shown now (the last-method rule), and how many open orders use it."""
    s = S()
    if not s._web_rate(f"apanel:paycheck:{sess['id']}", 60, 60):
        raise PanelError(429, "Too many requests. Wait a minute.", "rate")
    data = await ap._body(request)
    mid, hidden = data.get("method"), data.get("hidden")
    if not isinstance(mid, str) or mid not in s.payment_hideable_ids() or not isinstance(hidden, bool):
        return _j({"ok": False, "error": "Unknown payment method."}, 400)
    if hidden and mid != "chat:Palestine":
        err = s.payment_hide_error(mid)
        if err:
            return _j({"ok": False, "error": err}, 400)
    return _j({"ok": True, **_pay_hide_review(mid, hidden)})


@route("shop/pay/hide", "POST")
async def api_pay_hide(request, sess):
    """{method (id), hidden (bool), expect (the state the page showed), idem}."""
    data, replay = await ap._shop_action(request, sess, "payedit", stepup=True)
    if replay is not None:
        return replay
    s = S()
    mid, hidden, expect = data.get("method"), data.get("hidden"), data.get("expect")
    if not isinstance(mid, str) or mid not in s.payment_hideable_ids() or not isinstance(hidden, bool) \
            or not isinstance(expect, bool):
        _bad(data, "Unknown payment method.")
    async with _EDIT_LOCK:
        res = s.payment_hide_apply(mid, hidden, expect, "panel")
    if res["status"] == "changed":
        return _changed(data, None, {"method": mid, "hidden": res["hidden"]})
    if res["status"] == "same":
        _bad(data, "It is already " + ("hidden." if hidden else "shown."))
    if res["status"] != "ok":
        _bad(data, res.get("error") or "That isn't possible.")
    audit("shop_payment_hidden", request, sess, {"method": mid, "hidden": hidden, **_pay_where()})
    _pay_send(request, *s.payment_method_message("hidden" if hidden else "shown", mid, res["history_id"]))
    title = s.payment_method_title(mid)
    undo = {"route": _pay_route("hide"), "body": {"method": mid, "hidden": not hidden, "expect": hidden}}
    return _ok(data, {"methods": _pay_methods(), "undo": undo,
                      "note": f"{title}: " + ("hidden. Customers can't choose it or get its details until you show it again."
                                              if hidden else "shown. Customers can choose it from now on.")})


def _pay_add_preview(d: dict) -> dict:
    """How customers will see an added method: the bot's message (with $30.00 as the amount) and the button."""
    s = S()
    amount = (s.convert_for_country(30.0, "USA") if d["kind"] == "app" else
              (f"{s.CURRENCY}30.00" if d["currency"] == "USD" else
               f"{30.0 * d['rate']:,.2f} {d['currency']} (≈{s.CURRENCY}30.00)"))
    flag = d.get("flag") or ("📲" if d["kind"] == "app" else "")
    title = f"{flag} {d['name']}".strip()
    return {"button": title, "group": "🌍 international methods" if d["kind"] == "app" else "💱 Pay in your own currency",
            "message": f"Payment instructions — {title}\n\nAmount to pay: {amount}\n\n{d['text']}",
            "summary": s.payment_custom_summary(d)}


@route("shop/pay/add_check", "POST")
async def api_pay_add_check(request, sess):
    """Read only: the same rules as ➕ Add, and how customers will see it (the review sheet)."""
    s = S()
    if not s._web_rate(f"apanel:paycheck:{sess['id']}", 60, 60):
        raise PanelError(429, "Too many requests. Wait a minute.", "rate")
    data = await ap._body(request)
    d, error = s.payment_custom_clean(data)
    if error:
        return _j({"ok": False, "error": error}, 400)
    return _j({"ok": True, "def": _pay_custom_view(d), "preview": _pay_add_preview(d)})


@route("shop/pay/add", "POST")
async def api_pay_add(request, sess):
    """{kind local|app, name, flag, currency, rate, label, text, receipt_ids, hidden (default true), idem}."""
    data, replay = await ap._shop_action(request, sess, "payedit", stepup=True)
    if replay is not None:
        return replay
    s = S()
    d, error = s.payment_custom_clean(data)
    if error:
        _bad(data, error)
    hidden = data.get("hidden", True)
    if not isinstance(hidden, bool):
        _bad(data, "Invalid request.")
    async with _EDIT_LOCK:
        if len(s.custom_methods()) >= 40:
            _bad(data, "At most 40 added payment methods: delete one you don't use first.")
        res = s.payment_custom_add(d, hidden, "panel")
    if res["status"] != "ok":
        _bad(data, f"\"{d['name']}\" is already a payment method.")
    mid = res["mid"]
    audit("shop_payment_added", request, sess, {"method": mid, "hidden": hidden, **_pay_where()})
    _pay_send(request, *s.payment_method_message("added", mid, res["history_id"], d))
    cur = s._payment_customs()[mid]
    undo = {"route": _pay_route("method"), "body": {"id": mid, "def": {**_pay_custom_view(cur), "deleted": True},
                                                 "expect": _pay_custom_view(cur)}}
    return _ok(data, {"methods": _pay_methods(), "undo": undo, "id": mid,
                      "note": f"{d['name']} added" + (" (hidden: customers don't see it until you show it)." if hidden
                                                     else ". Customers can choose it from now on.")})


def _pay_def_from(body, cur: dict):
    """A full definition from a {flag, currency, rate, label, receipt_ids, deleted} body for an added method (kind, name
    and the text it was added with stay)."""
    s = S()
    if not isinstance(body, dict):
        return None, "Invalid request."
    d, error = s.payment_custom_clean({k: body[k] for k in ("flag", "currency", "rate", "label", "receipt_ids")
                                       if k in body}, existing=cur)
    if error:
        return None, error
    deleted = body.get("deleted", cur.get("deleted", False))
    if not isinstance(deleted, bool):
        return None, "Invalid request."
    d["deleted"] = deleted
    return d, None


def _pay_expect(s, raw, cur: dict):
    """The definition the page showed, completed with the text it was added with (the page doesn't send it back)."""
    if not isinstance(raw, dict):
        return None
    return {**raw, "text": cur["text"]}


@route("shop/pay/method_check", "POST")
async def api_pay_method_check(request, sess):
    s = S()
    if not s._web_rate(f"apanel:paycheck:{sess['id']}", 60, 60):
        raise PanelError(429, "Too many requests. Wait a minute.", "rate")
    data = await ap._body(request)
    cur = s._payment_customs().get(data.get("id")) if isinstance(data.get("id"), str) else None
    if cur is None:
        return _j({"ok": False, "error": "Only a method you added can be changed or deleted here."}, 400)
    d, error = _pay_def_from(data.get("def"), cur)
    if error:
        return _j({"ok": False, "error": error}, 400)
    out = {"ok": True, "def": _pay_custom_view(d), "preview": _pay_add_preview(d),
           "open_orders": s.payment_open_orders_with(cur["name"])}
    if d["deleted"] and not cur.get("deleted") and out["open_orders"]:
        out = {"ok": False, "error": f"{out['open_orders']} order(s) not paid yet use {cur['name']}: it can't be deleted "
                                     "until they are paid or cancelled. Hide it instead."}
        return _j(out, 400)
    return _j(out)


@route("shop/pay/method", "POST")
async def api_pay_method(request, sess):
    """{id, def: {flag, currency, rate, label, receipt_ids, deleted}, expect (the definition the page showed), idem}: an
    added method's settings, 🗑 delete (deleted: true; refused while orders not paid yet use it) or back (false)."""
    data, replay = await ap._shop_action(request, sess, "payedit", stepup=True)
    if replay is not None:
        return replay
    s = S()
    mid = data.get("id")
    cur = s._payment_customs().get(mid) if isinstance(mid, str) else None
    if cur is None:
        _bad(data, "Only a method you added can be changed or deleted here.")
    d, error = _pay_def_from(data.get("def"), cur)
    if error:
        _bad(data, error)
    async with _EDIT_LOCK:
        cur = s._payment_customs().get(mid)
        res = s.payment_custom_apply(mid, d, _pay_expect(s, data.get("expect"), cur), "panel")
    if res["status"] == "changed":
        return _changed(data, None, {"id": mid, "def": _pay_custom_view(res["now"])})
    if res["status"] == "same":
        _bad(data, "Nothing changed.")
    if res["status"] != "ok":
        _bad(data, res.get("error") or "That isn't possible.")
    was, now = bool(res["from"].get("deleted")), bool(d["deleted"])
    if now and not was:
        ev, event, note = "shop_payment_deleted", "deleted", f"{cur['name']} deleted. Orders placed with it keep it."
        detail = {"method": mid}
    elif was and not now:
        ev, event, note = "shop_payment_added", "restored", f"{cur['name']} is back."
        detail = {"method": mid, "restored": True}
    else:
        ev, event, note = "shop_payment_changed", "changed", f"{cur['name']}: saved."
        detail = {"method": mid}
    audit(ev, request, sess, {**detail, **_pay_where()})
    _pay_send(request, *s.payment_method_message(event, mid, res["history_id"], d))
    undo = {"route": _pay_route("method"), "body": {"id": mid, "def": _pay_custom_view(res["from"]),
                                                 "expect": _pay_custom_view(d)}}
    return _ok(data, {"methods": _pay_methods(), "undo": undo, "note": note})


# --- 👥 Coworker prices (owner, 9 Dec 2026: "Add the option to add coworkers prices as well") ---------------------------
# The Mini App's Coworkers → 💲 Prices in the panel: a coworker's own price per subscription (★, beats their default) and
# their default (the % discount, the "% off after cost" of the All Subscriptions tab). The same cores as the Mini App
# (bot.py "Coworker price cores"); each write: the switch `coworker` + a fresh check + idem + 30 a minute (_shop_action) +
# `expect` (409 changed) under the editor's lock, audited (shop_edit_cw_price / shop_edit_cw_default), `undo` in the
# answer and in History. No Telegram note (the Mini App sends none).

def _cw_id(data: dict):
    """The coworker id of a POST (a whole number, never a bool), else a 400 that frees the idem."""
    v = data.get("coworker")
    if isinstance(v, bool) or not isinstance(v, int) or not 0 < v < 2 ** 62:
        _bad(data, "Invalid request.")
    return v


def _cw_label(cid) -> str:
    cw = S().db_get_coworker(cid) if isinstance(cid, int) else None
    return cw[1] if cw else f"coworker #{cid}"


def _cw_own(cid: int, item_id: str):
    v = S().db_get_coworker_price_overrides(cid).get(item_id)
    return None if v is None else round(float(v), 2)


def _cw_default_now(cid: int) -> dict:
    s = S()
    cw = s.db_get_coworker(cid)
    return {"pct": None if cw is None or cw[3] is None else float(cw[3]), "cost_pct": s.db_get_coworker_cost_pct(cid)}


def _cw_item(cw, item_id: str) -> dict:
    for it in S().coworker_prices_view(cw)["items"]:
        if it["id"] == item_id:
            return it
    return None


def _cw_pct_text(field: str, v) -> str:
    if field == "cost_pct":
        return "plain %" if v is None else f"{float(v):g}% off after cost"
    return "–" if v is None else f"{float(v):g}%"


def can_cw() -> bool:
    return "coworker" in ap.shop_actions_on()


@route("shop/cw/list", "GET")
async def api_cw_list(request, sess):
    """The coworker picker: name, login name, default (% / % off after cost) and how many own prices each has."""
    s = S()
    out = []
    for cw in s.db_list_coworkers()[:200]:
        cid = cw[0]
        out.append({"id": cid, "name": cw[1], "username": cw[2], "pct": cw[3], "cost_pct": s.db_get_coworker_cost_pct(cid),
                    "own": len(s.db_get_coworker_price_overrides(cid))})
    return _j({"ok": True, "coworkers": out, "can": {"cw": can_cw()}})


@route("shop/cw/prices", "GET")
async def api_cw_prices(request, sess):
    """?id=<coworker>: the Mini App's 💲 Prices list (coworker_prices_view): retail, cost, default, what they pay, ★ own."""
    s = S()
    if not s._web_rate(f"apanel:cwprices:{sess['id']}", 60, 60):
        raise PanelError(429, "Too many requests. Wait a minute.", "rate")
    cid = ap._q_id(request)
    cw = s.db_get_coworker(cid)
    if not cw:
        raise PanelError(404, "That coworker no longer exists.", "not_found")
    return _j({"ok": True, "id": cid, "username": cw[2], **s.coworker_prices_view(cw), "can": {"cw": can_cw()}})


@route("shop/cw/price", "POST")
async def api_cw_price(request, sess):
    """{coworker, item_id, price|null, expect: the own price the page showed or null}: set or remove an own price."""
    data, replay = await ap._shop_action(request, sess, "coworker", stepup=True)
    if replay is not None:
        return replay
    s = S()
    cid = _cw_id(data)
    item_id = data.get("item_id")
    price, error = s.coworker_item_price_clean(item_id, data.get("price"))
    if error:
        _bad(data, error)
    expect = _num_or_none(data.get("expect"), data)
    async with _EDIT_LOCK:
        cw = s.db_get_coworker(cid)
        if not cw:
            ap._idem_drop(data)
            raise PanelError(404, "That coworker no longer exists.", "not_found")
        cur = _cw_own(cid, item_id)
        if cur != expect:
            return _changed(data, None, {"item": _cw_item(cw, item_id)})
        res = s.coworker_set_item_price_core(cw, item_id, price)
    audit("shop_edit_cw_price", request, sess, {"coworker": cid, "name": cw[1][:60], "item": item_id, "from": cur,
                                                "to": price})
    undo = {"route": "shop/cw/price", "body": {"coworker": cid, "item_id": item_id, "price": cur, "expect": price}}
    what = f"{cw[1]} · {_name(item_id)}"
    note = (f"{what}: own price {_m(price)}" if price is not None else f"{what}: back to the default {_m(res['default'])}")
    return _ok(data, {"item": _cw_item(cw, item_id), "result": res, "undo": undo,
                      "note": note + ". Their next order uses it."})


@route("shop/cw/default", "POST")
async def api_cw_default(request, sess):
    """{coworker, field: pct|cost_pct, value, expect}: the coworker's % discount (0 < % ≤ 100) or the '% off after cost'
    of the All Subscriptions tab (0–100; null = back to the plain %). Own prices are unaffected."""
    data, replay = await ap._shop_action(request, sess, "coworker", stepup=True)
    if replay is not None:
        return replay
    s = S()
    cid = _cw_id(data)
    field, value = data.get("field"), data.get("value")
    if field == "pct":
        if isinstance(value, str):
            _bad(data, "Invalid request.")
        value = s._clean_pct(value)
        if value is None:
            _bad(data, "The percentage must be a number between 1 and 100.")
    elif field == "cost_pct":
        if isinstance(value, str):
            _bad(data, "Invalid request.")
        value, error = s.coworker_cost_pct_clean(value)
        if error:
            _bad(data, error)
    else:
        _bad(data, "Invalid request.")
    expect = data.get("expect")
    if expect is not None and (isinstance(expect, bool) or not isinstance(expect, (int, float)) or not 0 <= expect <= 100):
        _bad(data, "Invalid request.")   # a percentage (also refuses NaN and a huge integer before float())
    async with _EDIT_LOCK:
        if not s.db_get_coworker(cid):
            ap._idem_drop(data)
            raise PanelError(404, "That coworker no longer exists.", "not_found")
        cur = _cw_default_now(cid)[field]
        if (None if cur is None else round(float(cur), 4)) != (None if expect is None else round(float(expect), 4)):
            return _changed(data, None, {"default": _cw_default_now(cid)})
        if field == "pct":
            s.db_set_coworker_discount_pct(cid, value)
        else:
            s.db_set_coworker_cost_pct(cid, value)
        cw = s.db_get_coworker(cid)
    audit("shop_edit_cw_default", request, sess, {"coworker": cid, "name": cw[1][:60], "field": field, "from": cur,
                                                  "to": value})
    undo = None if field == "pct" and cur is None else \
        {"route": "shop/cw/default", "body": {"coworker": cid, "field": field, "value": cur, "expect": value}}
    label = "Discount" if field == "pct" else "All Subscriptions tab"
    return _ok(data, {"default": _cw_default_now(cid), "undo": undo,
                      "note": f"{cw[1]} · {label}: {_cw_pct_text(field, cur)} → {_cw_pct_text(field, value)}. "
                              "Own prices ★ stay; everything else follows from their next order."})


def _cw_revert_body(event: str, d: dict):
    s = S()
    cid = d["coworker"]
    if not can_cw() or not isinstance(cid, int) or not s.db_get_coworker(cid):   # switched off: no Revert offered
        return None
    if event == "shop_edit_cw_price":
        if d["item"] not in s.MENU:
            return None
        return {"route": "shop/cw/price", "body": {"coworker": cid, "item_id": d["item"], "price": d["from"],
                                                   "expect": _cw_own(cid, d["item"])}}
    if d["field"] not in ("pct", "cost_pct") or (d["field"] == "pct" and d["from"] is None):
        return None
    return {"route": "shop/cw/default", "body": {"coworker": cid, "field": d["field"], "value": d["from"],
                                                 "expect": _cw_default_now(cid)[d["field"]]}}


def _cw_history_text(event: str, d: dict) -> str:
    who = d.get("name") or _cw_label(d.get("coworker"))   # the name at the time: still readable after a delete
    if event == "shop_edit_cw_price":
        f, t = d.get("from"), d.get("to")
        return (f"Coworker {who} · {_name(d.get('item', ''))}: {'default' if f is None else _m(f)} → "
                f"{'default' if t is None else _m(t)}")
    field = d.get("field", "")
    label = "discount" if field == "pct" else "All Subscriptions tab"
    return f"Coworker {who} · {label}: {_cw_pct_text(field, d.get('from'))} → {_cw_pct_text(field, d.get('to'))}"


# --- S3: the preview (the real page, view only) -------------------------------------------------------------------
# The panel never shows the shop's page itself (its own origin is admin.medicaccounts.app): it frames
# <website>/preview-site or /preview-app, served by this bot on the website's host. The frame's address carries a one-use
# ticket in its #fragment (60 s; never sent to a server, never logged); the page swaps it once (POST /api/preview/open,
# same origin) for what to show. A visitor preview needs only the panel sign-in; a customer / coworker preview (S4)
# needs the fresh check and gets a read-only pv_ token (15 minutes, page memory only, dies with the panel sign-in).

PV_TOKEN_RE = re.compile(r"pv_[A-Za-z0-9_-]{43}")   # PV_PREFIX + secrets.token_urlsafe(32)
TICKET_SECONDS = 60
TOKEN_SECONDS = 15 * 60
MAX_LIVE = 5
PV_PREFIX = "pv_"
FLAVOURS = ("site", "app")
MODES = ("visitor", "customer", "coworker", "test")
# 🧪 "test" (owner, 10 Dec 2026: "Show it without choosing a real customer"): a made-up, empty logged-in customer. Its
# pv_ token stands for nobody: preview_middleware answers its whole list itself (empty data + the preview's sample
# orders, _test_answer) and never calls the shop's handlers with any id, so no real order, ticket, inbox, price or
# history can show. TEST_UID is what the page is given as its uid: negative, so never a Telegram user nor a web
# customer (WEB_UID_BASE and above), and never sent to a handler.
TEST_UID = -1
TEST_LABEL = "🧪 test customer"
TEST_NAME, TEST_EMAIL = "Test customer", "test@example.com"


def _h(raw: str) -> str:
    return hashlib.sha256(raw.encode()).hexdigest()


def _session_alive(session_id) -> bool:
    """The panel sign-in a preview belongs to is still live (not ended, expired or idle)."""
    row = ap._q("SELECT tg_id, stage, revoked_at, expires_at, last_seen FROM admin_sessions WHERE id = ?", (session_id,),
                one=True)
    now = time.time()
    return bool(row and row["revoked_at"] is None and row["stage"] == "full" and row["tg_id"] == ap._admin_id()
                and ap._admin_id() and now < row["expires_at"] and now - row["last_seen"] <= ap.IDLE_SECONDS)


def _live_count(session_id) -> int:
    now = time.time()
    return ap._q("SELECT COUNT(*) AS n FROM panel_previews WHERE session_id = ? AND ((opened_at IS NULL AND "
                 "ticket_expires > ?) OR (opened_at IS NOT NULL AND token_hash IS NOT NULL AND expires_at > ?))",
                 (session_id, now, now), one=True)["n"]


def _prune_previews() -> None:
    ap._x("DELETE FROM panel_previews WHERE expires_at < ?", (time.time() - 86400,))


def _url_blob(url: str) -> dict:
    """The subs= blob of a Shop link, decoded (empty when there is none)."""
    try:
        raw = parse_qs(urlsplit(url).query).get("subs", [""])[0]
        if not raw:
            return {}
        return json.loads(base64.urlsafe_b64decode(raw + "=" * (-len(raw) % 4)).decode())
    except (ValueError, TypeError):
        return {}


_NEVER_IN_PREVIEW = ("uid", "tok", "api", "adm", "wl", "ref")


def _visitor_subs(flavour: str) -> dict:
    s = S()
    if flavour == "site":
        return s._web_shop_data(s._web_public_shop_data())
    url = s._shop_url(0)
    data = _url_blob(url) if url else s._web_public_shop_data()
    for k in _NEVER_IN_PREVIEW:
        data.pop(k, None)
    return data


def _preview_label(mode: str, flavour: str, subject) -> str:
    where = "Website" if flavour == "site" else "Telegram Shop"
    if mode == "visitor":
        return f"{where} · a visitor"
    if mode == "test":
        return TEST_LABEL   # the strip: "👁 Preview · 🧪 test customer · view only"
    return f"{where} · {mode} {subject}"


@route("shop/preview/open", "POST")
async def api_preview_open(request, sess):
    """{mode, flavour, subject?} → {url}: a one-use ticket for the frame (customer / coworker: S4)."""
    return await _open_preview(request, sess, await ap._body(request), sample=False)


@route("shop/preview/sample", "POST")
async def api_preview_sample(request, sess):
    """🧪 {mode: customer|coworker|test, flavour, subject, samples: [{item, stage, addon?}] (1–2)} → {url}: a preview like
    shop/preview/open whose ticket carries made-up orders, shown only in that preview (see "Sample orders" below)."""
    return await _open_preview(request, sess, await ap._body(request), sample=True)


async def _open_preview(request, sess, data, sample: bool):
    if "preview" not in ap.shop_actions_on():
        raise PanelError(404, "The preview is switched off.", "off")
    mode, flavour = data.get("mode"), data.get("flavour")
    if mode not in MODES or flavour not in FLAVOURS:
        raise PanelError(400, "Invalid request.", "bad_request")
    if sample and mode == "visitor":
        raise PanelError(400, "A visitor has no orders: preview a customer or a coworker to see a sample order.",
                         "bad_request")
    s = S()
    subject = None
    # 🧪 test (10 Dec 2026): no subject and no fresh check, as a visitor: it shows no customer's data at all (the
    # fresh check guards a real customer's / coworker's page); the rate limit, ≤ 5 live, the audit stay
    if mode not in ("visitor", "test"):
        subject, flavour = _preview_subject(sess, mode, data.get("subject"), flavour)
    samples = _sample_clean(data.get("samples"), flavour) if sample else None
    if flavour == "site" and not s._web_enabled():
        raise PanelError(409, "The website is switched off (WEB_SHOP_ENABLED isn't set), so there is nothing to preview "
                              "there. The Telegram Shop preview works.", "web_off")
    if not s._web_rate(f"apanel:pv:{sess['id']}", 20, 60):
        raise PanelError(429, "Too many previews. Wait a minute.", "rate")
    _prune_previews()
    while _live_count(sess["id"]) >= MAX_LIVE:   # at most MAX_LIVE at a time: the oldest live one ends
        t = time.time()
        ap._x("UPDATE panel_previews SET expires_at = ?, ticket_expires = ? WHERE id = (SELECT id FROM panel_previews "
              "WHERE session_id = ? AND ((opened_at IS NULL AND ticket_expires > ?) OR (opened_at IS NOT NULL AND "
              "token_hash IS NOT NULL AND expires_at > ?)) ORDER BY id LIMIT 1)", (t - 1, t - 1, sess["id"], t, t))
    ticket = secrets.token_urlsafe(32)
    now = time.time()
    ap._x("INSERT INTO panel_previews (ticket_hash, mode, flavour, subject, session_id, ticket_expires, expires_at, "
          "created_at, sample_json) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)",
          (_h(ticket), mode, flavour, subject, sess["id"], now + TICKET_SECONDS, now + TOKEN_SECONDS, now,
           json.dumps({"at": _sample_now(), "orders": samples}) if samples else None))
    if samples:
        detail = {"mode": mode, "flavour": flavour, "subject": subject, "item": samples[0]["item"],
                  "stage": samples[0]["stage"]}
        if samples[0].get("addon"):
            detail["addon"] = samples[0]["addon"]
        if len(samples) > 1:
            detail.update(item2=samples[1]["item"], stage2=samples[1]["stage"])
            if samples[1].get("addon"):
                detail["addon2"] = samples[1]["addon"]
        audit("shop_preview_sample", request, sess, detail)
    else:
        audit("preview_open", request, sess, {"mode": mode, "flavour": flavour, "subject": subject})
    site = s._web_site_url()
    label = _preview_label(mode, flavour, subject) + (" · 🧪 sample order" if samples else "")
    if mode == "test":
        label = ("Website" if flavour == "site" else "Telegram Shop") + " · " + label
    return _j({"ok": True, "url": f"{site}/preview-{flavour}#t={ticket}", "origin": ap._url_origin(site),
               "label": label, "flavour": flavour, "mode": mode, "sample": len(samples or [])})


def _preview_subject(sess, mode, subject, flavour):
    """S4: (subject id, flavour) for a customer / coworker preview, after a fresh check. A customer: one the shop knows,
    never the owner; the website's page for a website customer, else the Telegram Shop. A coworker: the Telegram Shop."""
    ap._need_stepup(sess, ap.SHOP_STEPUP_SECONDS)
    sid = ap._int_id(subject)
    s = S()
    if mode == "customer":
        if sid == ap._admin_id() or sid == getattr(s, "ADMIN_ORDER_USER_ID", None):
            raise PanelError(400, "That's you: preview a customer.", "bad_request")
        web = bool(s.is_web_user(sid))
        if not (s.db_admin_customer(sid) or (web and s.db_web_account(user_id=sid))):
            raise PanelError(404, "No record of that customer.", "not_found")
        return sid, ("site" if web else "app")
    if not s.db_get_coworker(sid):
        raise PanelError(404, "That coworker no longer exists.", "not_found")
    return sid, "app"


@route("shop/preview/coworkers", "GET")
async def api_preview_coworkers(request, sess):
    """The coworker picker of the preview (ids and names only)."""
    return _j({"ok": True, "coworkers": [{"id": c[0], "name": c[1]} for c in S().db_list_coworkers()[:200]]})


@route("shop/preview/state", "GET")
async def api_preview_state(request, sess):
    """What the Preview segment needs: the website on/off, the Toolkit's address, the switches."""
    s = S()
    try:   # 🧪 the Sample order picker; the preview itself works without it
        sample = {"items": sample_items(), "stages": [[k, SAMPLE_STAGE_LABELS[k]] for k in SAMPLE_STAGES],
                  "addons": {a: s.addon_short_name(a) for a in s.UPTODATE_AI_ADDONS if a in s.MENU}}
    except Exception:
        logger.exception("panel: the preview's sample picker failed")
        sample = None
    return _j({"ok": True, "web": bool(s._web_enabled()), "site": s._web_site_url(), "toolkit": ap.toolkit_frame_url(),
               "can": can(), "sample": sample})


def _site_page_headers() -> dict:
    s = S()
    csp = s._WEB_PAGE_HEADERS["Content-Security-Policy"].replace("frame-ancestors 'none'",
                                                                 "frame-ancestors " + ap.origin())
    return {"Content-Security-Policy": csp, "Cache-Control": "no-store", "Pragma": "no-cache",
            "Referrer-Policy": "no-referrer", "X-Content-Type-Options": "nosniff", "X-Robots-Tag": "noindex, nofollow",
            "Cross-Origin-Resource-Policy": "same-origin"}


async def http_preview_page(request):
    """GET /preview-site, /preview-app: only on the website's host, only while the panel is on, only inside a frame."""
    from aiohttp import web
    s = S()
    flavour = "site" if request.path == "/preview-site" else "app"
    if not ap.enabled() or not s._web_on_site_host(request) or (flavour == "site" and not s._web_enabled()):
        raise web.HTTPNotFound()
    if request.method not in ("GET", "HEAD"):
        raise web.HTTPMethodNotAllowed(request.method, ["GET", "HEAD"])
    dest = request.headers.get("Sec-Fetch-Dest")
    if dest is not None and dest != "iframe":
        return web.Response(status=403, text="The preview opens only inside the admin panel.", content_type="text/plain",
                            headers={"Cache-Control": "no-store", "X-Content-Type-Options": "nosniff"})
    return web.Response(text=s._preview_page_html(flavour), content_type="text/html", charset="utf-8",
                        headers=_site_page_headers())


def _pv_json(data: dict, status: int = 200):
    from aiohttp import web
    return web.json_response(data, status=status, headers={"Cache-Control": "no-store", "X-Content-Type-Options": "nosniff",
                                                           "Referrer-Policy": "no-referrer"})


async def http_preview_open(request):
    """POST /api/preview/open {ticket} (the preview page itself, same origin): the one-use ticket → what to show."""
    from aiohttp import web
    s = S()
    if not ap.enabled() or not s._web_on_site_host(request) or "preview" not in ap.shop_actions_on():
        raise web.HTTPNotFound()
    if request.method != "POST":
        raise web.HTTPMethodNotAllowed(request.method, ["POST"])
    origin = (request.headers.get("Origin") or "").rstrip("/")
    if not origin or not (s._web_same_origin(request, origin) or origin.lower() == ap._url_origin(s._web_site_url())):
        return _pv_json({"ok": False, "error": "Refused."}, 403)
    if not s._web_rate(f"pvopen:{s._web_client_ip(request)}", 30, 60):
        return _pv_json({"ok": False, "error": "Too many requests."}, 429)
    try:
        raw = await request.content.read(2048 + 1)
        body = json.loads(raw) if len(raw) <= 2048 else None
        ticket = body.get("ticket") if isinstance(body, dict) else None
    except (ValueError, UnicodeDecodeError):
        ticket = None
    if not isinstance(ticket, str) or not ap._TOKEN_RE.fullmatch(ticket):
        return _pv_json({"ok": False, "error": "This preview has expired."}, 401)
    now = time.time()
    row = ap._q("SELECT * FROM panel_previews WHERE ticket_hash = ?", (_h(ticket),), one=True)
    if row is None or row["opened_at"] is not None or row["ticket_expires"] <= now or not _session_alive(row["session_id"]):
        return _pv_json({"ok": False, "error": "This preview has expired."}, 401)
    token = PV_PREFIX + secrets.token_urlsafe(32) if row["mode"] != "visitor" else ""
    used = ap._x("UPDATE panel_previews SET opened_at = ?, token_hash = ?, expires_at = ? WHERE id = ? AND opened_at IS NULL",
                 (now, _h(token) if token else None, now + TOKEN_SECONDS, row["id"]))
    if used != 1:
        return _pv_json({"ok": False, "error": "This preview has expired."}, 401)
    orders = _sample_orders_safe(row) if row["mode"] != "visitor" else []
    payload = {"ok": True, "mode": row["mode"], "flavour": row["flavour"],
               "label": _preview_label(row["mode"], row["flavour"], row["subject"])
               + (" · 🧪 sample order" if orders and row["mode"] != "test" else ""),
               "uid": "", "tok": "", "web": None}
    if row["mode"] == "visitor":
        payload["subs"] = _visitor_subs(row["flavour"])
    elif row["mode"] == "test":
        payload.update(_test_payload(row["flavour"], token))
        _sample_into_blob(payload["subs"], orders, row["mode"])
    else:
        payload.update(_subject_payload(row, token))
        _sample_into_blob(payload.get("subs"), orders, row["mode"])   # 🧪 only this preview's blob
    return _pv_json(payload)


def _clean_blob(data: dict) -> dict:
    data = dict(data or {})
    for k in _NEVER_IN_PREVIEW:
        data.pop(k, None)
    return data


def _mask_email(email: str) -> str:
    name, at, domain = (email or "").partition("@")
    return (name[:1] + "•••" + at + domain) if at else ""


def _test_payload(flavour: str, token: str) -> dict:
    """🧪 A test customer's page: the public catalogue (as a visitor's) with a customer's empty fields; on the website a
    logged-in, verified made-up account ("Test customer", test@example.com)."""
    s = S()
    blob = _clean_blob(s._web_public_shop_data())
    blob.update({"d": [], "p": [], "cr": 0, "cw": 0, "cwp": {}, "cwid": 0, "an": 0})
    out = {"uid": str(TEST_UID), "tok": token, "subs": blob}
    if flavour == "site":
        out["subs"] = s._web_shop_data(blob)
        out["web"] = {"ok": True, "uid": TEST_UID, "email": TEST_EMAIL, "verified": True, "name": TEST_NAME,
                      "methods": {}, "unread": 0, "preview": True}
    return out


def _subject_payload(row, token) -> dict:
    """What a customer's / coworker's preview shows: their Shop link's data (never its uid/tok/api), the read-only token."""
    s = S()
    subj = row["subject"]
    if row["mode"] == "coworker":
        url = s._shop_url(s.ADMIN_CHAT_ID, preview_coworker_id=subj)
        return {"uid": str(s.ADMIN_CHAT_ID), "tok": token, "subs": _clean_blob(_url_blob(url) if url else {})}
    url = s._shop_url(subj)
    blob = _clean_blob(_url_blob(url) if url else s._web_public_shop_data())
    out = {"uid": str(subj), "tok": token, "subs": blob}
    if row["flavour"] == "site":
        acct = s.db_web_account(user_id=subj) or {}
        out["subs"] = s._web_shop_data(blob)
        out["web"] = {"ok": True, "uid": subj, "email": _mask_email(s._web_account_email(acct) if acct else ""),
                      "verified": True, "name": (acct.get("name") or "")[:60], "methods": {}, "unread": 0,
                      "preview": True}
    return out


# --- 🧪 Sample orders (owner, 9 Dec 2026: "push a fake order to the preview page so that I see how it appears") ------
# Made-up orders carried by ONE preview's ticket row (panel_previews.sample_json in the panel's own file, gone with the
# ticket / token): never written to the shop DB, so never in sales, stats, the Excel, the Google sheet, coworker
# figures, the Inbox, Telegram, @Utdreg_bot or the chatbot. Only preview_middleware (a request with that preview's pv_
# token) and the ticket swap (its subs blob) add them; every other request never sees them. Their ids are negative
# (order / unit / delivery -1, -2), so they can't be a real row's; a request for a negative id in that preview is
# answered from the sample, without the handler. Fake logins only ("sample.user" / "Sample-1234"), shown unmasked.
SAMPLE_STAGES = ("payment", "receipt", "preparing", "delivered")
SAMPLE_STAGE_LABELS = {"payment": "Awaiting payment", "receipt": "Receipt sent (payment being checked)",
                       "preparing": "Being prepared (paid, waiting for delivery)", "delivered": "Delivered"}
SAMPLE_MAX = 2
SAMPLE_USER, SAMPLE_PASS, SAMPLE_CODE = "sample.user", "Sample-1234", "SAMPLE-0000"
_SAMPLE_ORDER_STATUS = {"payment": "awaiting_payment", "receipt": "awaiting_confirmation", "preparing": "paid",
                        "delivered": "delivered"}
_SAMPLE_UNIT_STATE = {"payment": "awaiting_payment", "receipt": "awaiting_confirmation",
                      "preparing": "awaiting_delivery", "delivered": "delivered"}
SAMPLE_NOT_YET = "Not delivered yet — we'll notify you here as soon as it's ready."


def _sample_now() -> str:
    return time.strftime("%Y-%m-%dT%H:%M:%S", time.gmtime())


def sample_items() -> list:
    """What a sample order can be: every subscription on sale (not removed), with the add-ons a plan can carry."""
    s = S()
    out = []
    for r in s.shop_catalog_rows():
        if r["removed"] or r["id"] in s.UPTODATE_AI_ADDONS or r["id"] in s.TOOLKIT_PLANS or r["id"] in s.TOOLKIT_CREDITS:
            continue
        out.append({"id": r["id"], "name": r["name"], "web": not s.web_item_hidden(r["id"]),
                    "addons": sorted(a for a in s.UPTODATE_AI_ADDONS if a in s.MENU)
                    if r["id"] in s.UPTODATE_PLAN_ITEMS else []})
    return out


def _sample_clean(raw, flavour: str) -> list:
    """[{item, stage, addon?}] (1–SAMPLE_MAX), each checked against what is on sale (and on the website for a website
    preview); anything else is a 400."""
    if not isinstance(raw, list) or not 1 <= len(raw) <= SAMPLE_MAX:
        raise PanelError(400, "Choose one or two sample orders.", "bad_request")
    items = {r["id"]: r for r in sample_items()}
    out = []
    for e in raw:
        if not isinstance(e, dict):
            raise PanelError(400, "Invalid request.", "bad_request")
        item, stage, addon = e.get("item"), e.get("stage"), e.get("addon") or None
        if not isinstance(item, str) or item not in items:
            raise PanelError(400, "Choose a subscription that is on sale.", "bad_request")
        if stage not in SAMPLE_STAGES:
            raise PanelError(400, "Choose a stage.", "bad_request")
        if addon is not None and (not isinstance(addon, str) or addon not in items[item]["addons"]):
            raise PanelError(400, "That add-on doesn't go with this subscription.", "bad_request")
        if flavour == "site" and not items[item]["web"]:
            raise PanelError(400, f"{items[item]['name']} isn't sold on the website.", "bad_request")
        out.append({"item": item, "stage": stage, **({"addon": addon} if addon else {})})
    return out


def _sample_text(item: str, addon, mode: str, day: str) -> str:
    """A delivery text built like a real one (the same templates the bot sends), with made-up values."""
    s = S()
    if mode == "coworker":
        text = s.coworker_credentials_text(item, SAMPLE_USER, SAMPLE_PASS)
    else:
        kind = s.delivery_template_kind(item)
        if kind.startswith("uptodate"):
            text = s.uptodate_delivery_form(item, SAMPLE_USER, SAMPLE_PASS)
        elif kind == "imd":
            m = re.search(r"(\d+)([my])$", item)
            text = s.build_imd_delivery_message(SAMPLE_USER, SAMPLE_PASS, day[:10], (m.group(1) + m.group(2)) if m else None)
        else:
            text = (f"Subscription: {s.MENU.get(item, (item,))[0]}\nDate: {day[:10]}\n\nUsername: {SAMPLE_USER}\n"
                    f"Password: {SAMPLE_PASS}")
    if addon:
        lines = []
        label = s.addon_short_name(addon)
        if addon in s.UPTODATE_AI_ON_ACCOUNT:
            expert = "Uptodate Expert AI (Official App) - 1 Year" if addon == "uptodate_ai_both_1y" else label
            lines.append(s.ADDON_EXPERT_NOTE.format(name=expert))
        if s.UPTODATE_AI_CODE_POOL.get(addon):
            lines.append(f"🤖 Uptodate AI (Telegram Bot) - 1 Year:\n1️⃣ Click on @Up2down_bot\n2️⃣ Type /Redeem {SAMPLE_CODE}")
        if lines:
            text += "\n\n" + "\n\n".join(lines)
    return text


def sample_orders(row) -> list:
    """The preview's sample orders, worked out now (names and prices as they are): [] when it has none."""
    try:
        data = json.loads((row or {}).get("sample_json") or "null")
    except (TypeError, ValueError):
        return []
    if not isinstance(data, dict) or not isinstance(data.get("orders"), list):
        return []
    s = S()
    at = str(data.get("at") or _sample_now())[:19]
    cw = row["subject"] if row.get("mode") == "coworker" else None
    out = []
    for n, e in enumerate(data["orders"][:SAMPLE_MAX], 1):
        item, stage, addon = e.get("item"), e.get("stage"), e.get("addon")
        if item not in s.MENU or stage not in SAMPLE_STAGES:
            continue
        # the price the real my_orders / my_order_detail show (regular, or the coworker's), not a promo's
        price = s._coworker_unit_price_by_id(item, cw)
        if addon and addon in s.MENU:
            price += s._coworker_unit_price_by_id(addon, cw)
        else:
            addon = None
        out.append({"n": n, "id": -n, "item": item, "addon": addon, "stage": stage, "at": at,
                    "name": s.unit_title(item, [addon] if addon else None), "price": round(float(price), 2),
                    "text": _sample_text(item, addon, row.get("mode"), at) if stage == "delivered" else ""})
    return out


def _sample_orders_safe(row) -> list:
    """sample_orders, never failing the preview: [] (and a log line, no values) when it can't be worked out."""
    try:
        return sample_orders(row)
    except Exception:
        logger.exception("panel: a preview's sample orders couldn't be worked out")
        return []


def _sample_into_blob(blob: dict, orders: list, mode: str) -> dict:
    """The Shop's subs blob (Mini App: d = delivered rows, p = pending rows) with the sample orders first."""
    if not orders or not isinstance(blob, dict):
        return blob
    own = 1 if mode in ("customer", "test") else 0   # as _shop_url: a coworker preview's rows are view only
    d = [[o["name"], o["at"][:10], 1, o["id"], o["id"], o["id"]] for o in orders if o["stage"] == "delivered"]
    p = [[o["name"], ("awaiting_delivery" if o["stage"] == "preparing" else _SAMPLE_ORDER_STATUS[o["stage"]]), o["id"],
          o["id"], o["stage"] in ("payment", "receipt"), own, 0] for o in orders if o["stage"] != "delivered"]
    blob["d"] = d + list(blob.get("d") or [])
    blob["p"] = p + list(blob.get("p") or [])
    oi = {str(o["id"]): [o["at"][:10], o["price"], 0] for o in orders if o["stage"] != "delivered"}
    if oi:   # Pending Orders' cards: date and total (owner, 10 Dec 2026)
        blob["oi"] = {**oi, **(blob.get("oi") or {})}
    return blob


def _sample_web_view(o: dict) -> dict:
    """An order as /api/web/orders and /api/web/order give it (_web_order_view), for a sample."""
    s = S()
    status = _SAMPLE_ORDER_STATUS[o["stage"]]
    method = next((m for m in s.LOCAL_PAYMENT_COUNTRIES if m in s.WEB_PAYMENT_METHODS), "card")   # e.g. Lebanon
    local, code = s.expected_local_amount(o["price"], method)
    names = [o["item"]] + ([o["addon"]] if o["addon"] else [])
    return {"order_id": o["id"], "status": status, "status_text": s._WEB_STATUS_TEXT.get(status, status),
            "total": o["price"], "payment_method": method, "local_amount": local, "local_currency": code,
            "created_at": o["at"], "items": [f"1× {s.MENU.get(i, (i,))[0]}" for i in names],
            "can_pay": status in s.PAYABLE_ORDER_STATUSES, "can_cancel": status in s.PAYABLE_ORDER_STATUSES,
            "discount_code": "", "missing_details": [],
            "deliveries": [_sample_web_delivery(o)] if o["stage"] == "delivered" else [],
            "units": [{"fulfilment_id": o["id"], "item_id": o["item"], "name": o["name"],
                       "state": _SAMPLE_UNIT_STATE[o["stage"]]}]}


def _sample_web_delivery(o: dict) -> dict:
    return {"delivery_id": o["id"], "name": o["name"], "item_id": o["item"], "text": o["text"], "delivered_at": o["at"]}


def _sample_neg(query, key: str):
    try:
        v = int(query.get(key, "0"))
    except (TypeError, ValueError):
        return None
    return v if v < 0 else None


def _sample_find(orders: list, oid):
    return next((o for o in orders if o["id"] == oid), None) if oid is not None else None


def sample_direct(path: str, query, orders: list, flavour: str = "app"):
    """(status, body) for a request about a sample (a negative id) in its preview; None for anything else. The website's
    own routes only for a website preview (else the handler answers as usual)."""
    if not orders or (path.startswith("/api/web/") and flavour != "site"):
        return None
    s = S()
    if path == "/api/my_order_detail":
        neg = _sample_neg(query, "fulfilment_id")
        if neg is None and str(query.get("fulfilment_id", "0") or "0") == "0":   # as the handler: a unit id first
            neg = _sample_neg(query, "delivery_id")
        if neg is None:
            return None
        o = _sample_find(orders, neg)
        if not o:
            return 404, {"error": "Not found"}
        out = {"fulfilment_id": o["id"], "order_id": o["id"], "name": o["name"], "date": o["at"],
               "price": o["price"], "status": "delivered" if o["stage"] == "delivered" else "pending",
               "credentials": o["text"] if o["stage"] == "delivered" else SAMPLE_NOT_YET}
        if o["stage"] == "delivered":   # the Mini App draws the website's delivered card too (owner, 10 Dec 2026)
            card = s._detail_card((o["id"], o["id"], o["item"], o["text"], o["at"]), None, 0, o["item"])
            if card:
                card["fulfilment_id"] = o["id"]
                if o["addon"]:   # as the website's sample card: a plan + its add-on, named with both
                    card["title"] = f"{card['title']} + {s.addon_short_name(o['addon'])}"
                out["card"] = card
        return 200, out
    if path == "/api/delivery":
        neg = _sample_neg(query, "delivery_id")
        if neg is None:
            return None
        o = _sample_find(orders, neg)
        return (200, {"credentials": o["text"]}) if o and o["stage"] == "delivered" else (404, {"error": "Not found"})
    if path == "/api/unit_details":
        if _sample_neg(query, "fid") is None:
            return None
        return 404, {"error": "Not found"}
    if path == "/api/web/order":
        neg = _sample_neg(query, "order_id")
        if neg is None:
            return None
        o = _sample_find(orders, neg)
        return (200, {"ok": True, "order": _sample_web_view(o)}) if o else (404, {"ok": False, "error": "Order not found."})
    if path == "/api/web/delivery":
        neg = _sample_neg(query, "id")
        if neg is None:
            return None
        o = _sample_find(orders, neg)
        if not o or o["stage"] != "delivered":
            return 404, {"ok": False, "error": "Not found."}
        card = s.web_delivery_card((o["id"], o["id"], o["item"], o["text"], o["at"]), None)
        if o["addon"]:   # a plan + its add-on: one subscription, named with both
            card["title"] = f"{card['title']} + {s.addon_short_name(o['addon'])}"
        return 200, {"ok": True, "card": card}
    return None


def sample_merge(path: str, data, orders: list, flavour: str = "app"):
    """A list answer of that preview with the sample orders added first (my_orders: the paid ones, as the real list;
    /api/web/orders only in a website preview)."""
    if not orders or not isinstance(data, dict) or (path.startswith("/api/web/") and flavour != "site"):
        return data
    if path == "/api/my_orders" and isinstance(data.get("orders"), list):
        data["orders"] = [{"fulfilment_id": o["id"], "order_id": o["id"], "name": o["name"], "date": o["at"],
                           "price": o["price"], "status": "delivered" if o["stage"] == "delivered" else "pending"}
                          for o in orders if o["stage"] in ("preparing", "delivered")] + data["orders"]
    elif path == "/api/web/orders" and isinstance(data.get("orders"), list):
        data["orders"] = [_sample_web_view(o) for o in orders] + data["orders"]
        if isinstance(data.get("delivered"), list):
            data["delivered"] = [{"delivery_id": o["id"], "order_id": o["id"], "item_id": o["item"], "name": o["name"],
                                  "delivered_at": o["at"]} for o in orders if o["stage"] == "delivered"] + data["delivered"]
    return data


# --- S4: what a pv_ token may do: GETs on this list, answered with passwords, serials and codes hidden ------------
PREVIEW_READS = {
    "both": frozenset(("/api/my_orders", "/api/my_order_detail", "/api/my_purchase_history", "/api/my_prices",
                       "/api/promo", "/api/my_tickets", "/api/imd_search", "/api/announcements", "/api/imd_help",
                       "/api/payment_texts")),   # 💳 the edited payment details (public)
    # a coworker's preview runs as the admin id with the coworker set: the routes that would let the admin id read any
    # customer's unit or delivery are not on its list
    "customer": frozenset(("/api/delivery", "/api/unit_details", "/api/utd_problem", "/api/web/orders", "/api/web/order",
                           "/api/web/delivery", "/api/web/inbox", "/api/web/pulse")),
}
_BLANK_KEYS = frozenset(("username", "web_username"))   # review L3: the delivery card's login names
_MASK_KEYS = frozenset(("credentials", "message", "text", "body", "info", "details", "answer", "resolution",
                        "resolution_message", "raw", "note", "access", "last"))


_LOGIN_LABEL_RE = re.compile(r"(?i)user|login|e-?mail|account|\bid\b")   # review L3: usernames hidden too


def _hide_logins(text: str) -> str:
    out = []
    for line in ap._masked_info(text).split("\n"):
        label, sep, _ = line.partition(":")
        out.append(f"{label}: {ap.HIDDEN}" if sep and _LOGIN_LABEL_RE.search(label) else line)
    return "\n".join(out)


def preview_reads(mode: str) -> frozenset:
    return PREVIEW_READS["both"] | (PREVIEW_READS["customer"] if mode in ("customer", "test") else frozenset())


# 🧪 What a test customer's page gets on each route of the list: a new customer's empty answers (the shapes the real
# handlers give), then sample_merge. /api/promo and /api/imd_search name nobody (the running promo, iMD's public
# resource search): those two go to their handler without uid / tok and without bot._PREVIEW.
_TEST_PUBLIC = frozenset(("/api/promo", "/api/imd_search", "/api/imd_help", "/api/payment_texts"))


def _test_empty(path: str, flavour: str):
    s = S()
    if path.startswith("/api/web/") and flavour != "site":
        return 404, {"ok": False, "error": "Not found."}
    chat = {"chat_unread": 0} if s._web_chat_enabled() else {}
    return {
        "/api/my_orders": (200, {"orders": []}),
        "/api/my_order_detail": (404, {"error": "Not found"}),
        "/api/my_purchase_history": (200, {k: {"count": 0, "total": 0.0} for k in ("day", "month", "year", "lifetime")}),
        "/api/my_prices": (200, {"ok": True, "prices": {}}),
        "/api/my_tickets": (200, {"ok": True, "tickets": []}),
        "/api/announcements": (200, {"ok": True, "items": [], "unseen": 0}),
        "/api/delivery": (404, {"error": "Not found"}),
        "/api/unit_details": (404, {"ok": False, "error": "Not found"}),
        "/api/utd_problem": (200, {"ok": True, "subscriptions": [], "telegram": True}),
        "/api/web/orders": (200, {"ok": True, "orders": [], "need_details": [], "delivered": [], "unread": 0}),
        "/api/web/order": (404, {"ok": False, "error": "Order not found."}),
        "/api/web/delivery": (404, {"ok": False, "error": "Not found."}),
        "/api/web/inbox": (200, {"ok": True, "messages": [], "unread": 0, **chat}),
        "/api/web/pulse": (200, {"ok": True, "unread": 0, "ann_unread": 0, **chat}),
    }.get(path, (403, {"ok": False, "error": "Preview: view only. Nothing was changed.", "preview": True}))


async def _test_answer(request, handler, row):
    """🧪 A test customer's GET on the list: answered here (never a handler with an id), the sample orders added."""
    from aiohttp import web
    from multidict import MultiDict
    orders = _sample_orders_safe(row)
    if request.path in _TEST_PUBLIC:
        query = MultiDict(request.rel_url.query)
        for k in ("uid", "tok", "previewcw", "mark"):
            query.popall(k, None)
        resp = await handler(request.clone(rel_url=request.rel_url.with_query(query)))
        try:
            status, data = resp.status, mask(json.loads(resp.body))
        except (ValueError, TypeError, AttributeError):
            return _pv_refuse(500, "Something went wrong.")
    else:
        status, data = sample_direct(request.path, request.query, orders, row["flavour"]) or \
            _test_empty(request.path, row["flavour"])
        if status == 200:
            data = sample_merge(request.path, data, orders, row["flavour"])
    return web.json_response(data, status=status, headers={"Cache-Control": "no-store", "X-Content-Type-Options": "nosniff"})


def mask(obj, key: str = ""):
    """Passwords, serials and codes hidden in a preview's answer (admin_panel._masked_info on texts)."""
    if isinstance(obj, dict):
        out = {}
        for k, v in obj.items():
            if k == "fields" and isinstance(v, dict):
                out[k] = {fk: ap.HIDDEN if ap._SECRET_LABEL_RE.search(str(fk)) or _LOGIN_LABEL_RE.search(str(fk))
                          else mask(fv, "text") for fk, fv in v.items()}
            elif k == "fields" and isinstance(v, list):
                out[k] = ap._mask_fields([f for f in v if isinstance(f, dict)])
            elif isinstance(v, str) and (ap._SECRET_LABEL_RE.search(str(k)) or k in _BLANK_KEYS):
                out[k] = ap.HIDDEN if v else v
            else:
                out[k] = mask(v, k)
        return out
    if isinstance(obj, list):
        return [mask(x, key) for x in obj]
    if isinstance(obj, str) and key in _MASK_KEYS:
        return _hide_logins(obj)
    return obj


def _pv_refuse(status: int, error: str):
    from aiohttp import web
    return web.json_response({"ok": False, "error": error, "preview": True}, status=status,
                             headers={"Cache-Control": "no-store", "X-Content-Type-Options": "nosniff"})


def _pv_row(token: str):
    if not isinstance(token, str) or not PV_TOKEN_RE.fullmatch(token) or "preview" not in ap.shop_actions_on():
        return None
    row = ap._q("SELECT * FROM panel_previews WHERE token_hash = ?", (_h(token),), one=True)
    if row is None or row["opened_at"] is None or row["expires_at"] <= time.time() or row["mode"] == "visitor" \
            or not _session_alive(row["session_id"]):
        return None
    return row


def preview_middleware():
    """Innermost (G11 S4): a request carrying a pv_ token (only ever in the Authorization header) is allowed only as a
    GET on preview_reads(mode), with its uid set to the preview's and ?q= / ?previewcw= dropped; the shop's choke points
    see bot._PREVIEW for exactly that request; the answer is masked, never cached, never CORS. Anything else with a pv_
    token: 401 (dead) or 403 (not allowed). A pv_ token in an address is refused outright."""
    from aiohttp import web
    from multidict import MultiDict

    @web.middleware
    async def preview_mw(request, handler):
        auth = request.headers.get("Authorization", "") or ""
        tok = auth[7:].strip() if auth[:7].lower() == "bearer " else ""
        in_query = any(PV_TOKEN_RE.fullmatch(str(v)) for v in request.query.values())   # a token, not an item id (L1)
        if not tok.startswith(PV_PREFIX) and not in_query:
            return await handler(request)
        if in_query:
            return _pv_refuse(403, "Preview: view only.")
        try:
            row = _pv_row(tok)
        except Exception:
            logger.exception("panel: preview token check failed")
            row = None
        if row is None:
            return _pv_refuse(401, "This preview has expired: press Reload in the panel.")
        if request.method != "GET" or request.path not in preview_reads(row["mode"]):
            return _pv_refuse(403, "Preview: view only. Nothing was changed.")
        if row["mode"] == "test":   # 🧪 a made-up customer: nobody's data, answered here
            return await _test_answer(request, handler, row)
        s = S()
        who = row["subject"] if row["mode"] == "customer" else s.ADMIN_CHAT_ID
        query = MultiDict(request.rel_url.query)
        for k in ("previewcw", "uid", "tok", "mark") + (("q",) if request.path == "/api/my_orders" else ()):
            query.popall(k, None)   # my_orders' ?q= searches delivered passwords server-side: never in a preview
        query["uid"] = str(who)
        request = request.clone(rel_url=request.rel_url.with_query(query))
        orders = _sample_orders_safe(row)   # 🧪 this preview's sample orders ([] for most)
        direct = sample_direct(request.path, request.query, orders, row["flavour"])
        if direct is not None:   # a sample's own id (negative): answered from the sample, the shop's handler not called
            return web.json_response(direct[1], status=direct[0], headers={"Cache-Control": "no-store",
                                                                           "X-Content-Type-Options": "nosniff"})
        ctx = s._PREVIEW.set({"token": tok, "mode": row["mode"], "subject": row["subject"]})
        try:
            resp = await handler(request)
        finally:
            s._PREVIEW.reset(ctx)
        if isinstance(resp, web.Response) and resp.content_type == "application/json" and resp.body is not None:
            try:
                data = mask(json.loads(resp.body))
                if resp.status == 200:
                    data = sample_merge(request.path, data, orders, row["flavour"])   # after the mask: the sample's logins are fake
                resp = web.json_response(data, status=resp.status)
            except (ValueError, TypeError):
                return _pv_refuse(500, "Something went wrong.")
        for k in [k for k in resp.headers.keys() if k.lower().startswith("access-control-")]:
            del resp.headers[k]
        resp.headers["Cache-Control"] = "no-store"
        return resp
    return preview_mw


def can() -> dict:
    """What the Shop tab may do now (the switches in ADMIN_PANEL_ACTIONS)."""
    on = ap.shop_actions_on()
    return {"edit": "shopedit" in on, "preview": "preview" in on}   # 💳 Payments: shop/pay/list's own can


def install(api_app) -> None:
    """Called by bot.build_api_app after admin_panel.install: the panel routes are registered on import (route); the
    preview's pages and its ticket swap live on the website's host."""
    api_app.middlewares.append(preview_middleware())   # innermost: after the panel's, the website's and the API's
    api_app.router.add_route("*", "/preview-site", http_preview_page)
    api_app.router.add_route("*", "/preview-app", http_preview_page)
    api_app.router.add_route("*", "/api/preview/open", http_preview_open)
