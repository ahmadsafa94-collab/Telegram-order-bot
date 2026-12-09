"""🛍 The admin panel's Shop tab (Medic-ChatBot MAP.md G11, owner 8–9 Dec 2026): the Shop editor (prices, titles, costs,
stock, removing and adding subscriptions, with a review sheet, Undo and History), the customer preview (the real website
/ Mini App page, view only) and the bots' views (what /start, the chat menu, the payment instructions and the support
chatbot's catalogue look like).

Routes are panel routes (admin_panel.route: the admin host, a full sign-in, Origin + CSRF on POSTs). The edits call the
same cores as the Mini App's ✏️ and 📦 Manage Stock (bot.py "Shop editor cores"); nothing here validates a price itself.
"""

import logging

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


def can() -> dict:
    """What the Shop tab may do now (the switches in ADMIN_PANEL_ACTIONS)."""
    on = ap.shop_actions_on()
    return {"edit": "shopedit" in on, "preview": "preview" in on}


def install(api_app) -> None:
    """Called by bot.build_api_app after admin_panel.install: the panel routes are registered on import (route)."""
    return None
