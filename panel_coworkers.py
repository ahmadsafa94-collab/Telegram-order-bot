"""🤝 The admin panel's Coworkers tab (Medic-ChatBot MAP.md G16, owner 12 Dec 2026: "For coworker statistics i want to be
able to see for each coworker separately and based on date … Collect all coworkers data, statistics and anything related
to coworkers and put them under the main tab coworkers").

Read only. Two panel routes (admin_panel.route: the admin host, a full sign-in, no-store like every panel answer):
  GET cw/list?<range>        every coworker with their figures in the range (the range forms of 📊 Statistics)
  GET cw/one?id=&<range>     one coworker: Statistics' shop card narrowed to their orders, their orders in the range,
                             and for a postpaid coworker the unpaid / settled orders
Nothing here decides what money counts: the sales are panel_stats.sales_range (the daily Excel's rules, the same rows as
Statistics' "Each coworker"), and what a postpaid coworker owes is the bot's own `_ledger_orders` rule (as the Mini App's
Coworkers → Unpaid and "mark all as paid": an on-credit order not settled and fully delivered is owed; one still being
delivered waits). No customer names, ids, usernames or passwords leave this module: order numbers, dates, products, sums.
"""

import asyncio
import json
import sqlite3
from datetime import timedelta

import admin_panel as ap
from admin_panel import PanelError, _j, route

LIST_MAX = 200          # coworkers in the list
ORDERS_MAX = 300        # orders of one coworker in a range
STATUS_NAMES = {"awaiting_payment": "unpaid", "awaiting_receipt": "unpaid", "awaiting_confirmation": "checking payment",
                "cancelled": "cancelled", "rejected": "rejected", "paid": "paid"}


def S():
    return ap.S


def _gate(request, sess) -> tuple:
    if not S()._web_rate(f"apanel:cwtab:{sess['id']}", 60, 60):
        raise PanelError(429, "Too many requests. Wait a minute.", "rate")
    return ap._stats_range(request)


def _first_day(first, last):
    import panel_stats as PS
    if first is None:   # Overall: from the shop's first sale (as Statistics' shop card)
        first = min(PS.first_sale_day(S()) or last, last)
    return first


def _names(items: dict) -> str:
    menu = S().MENU
    return ", ".join(f"{q} × {menu.get(i, (i,))[0]}" for i, q in items.items())[:160]


def _profile(cw) -> dict:
    s = S()
    cid = cw[0]
    return {"id": cid, "name": cw[1] or f"Coworker #{cid}", "username": cw[2] or "", "pct": cw[3],
            "cost_pct": s.db_get_coworker_cost_pct(cid), "mode": s.db_get_coworker_mode(cid),
            "since": (cw[4] or "")[:10], "own": len(s.db_get_coworker_price_overrides(cid))}


def _credit(cid: int, first, last) -> dict:
    """A postpaid coworker's on-credit orders by the bot's own rule (`_ledger_orders`, as the Mini App's Unpaid tab and
    "mark all as paid"): owed = not settled and fully delivered; waiting = not settled, still being delivered; settled
    ones whose settled day (local) is in the range."""
    import panel_stats as PS
    s = S()
    orders = s._ledger_orders(cid)
    today = ap._utc_today()
    unpaid = [o for o in orders if not o["settled"]]
    billable = [o for o in unpaid if o["delivered"]]
    waiting = [o for o in unpaid if not o["delivered"]]

    def age(o):
        try:
            from datetime import date
            return max(0, (today - date.fromisoformat(o["date"])).days)
        except ValueError:
            return None
    settled = []
    for o in orders:
        if not o["settled"]:
            continue
        d = PS._local_day(s, o["settled"])
        if d and first <= d <= last:
            settled.append({"id": o["id"], "date": o["date"], "settled_date": d.isoformat(), "items": _names(o["items"]),
                            "total": o["total"]})
    settled.sort(key=lambda r: (r["settled_date"], r["id"]), reverse=True)
    name = (s.db_get_coworker(cid) or (cid, f"Coworker #{cid}"))[1]
    return {"owed_total": round(sum(o["total"] for o in billable), 2), "owed_orders": len(billable),
            "waiting_total": round(sum(o["total"] for o in waiting), 2), "waiting_orders": len(waiting),
            "unpaid": [{"id": o["id"], "date": o["date"], "items": _names(o["items"]), "total": o["total"],
                        "delivered": o["delivered"], "age_days": age(o)} for o in billable + waiting],
            "settled": settled[:ORDERS_MAX], "settled_total": round(sum(r["total"] for r in settled), 2),
            "settled_orders": len(settled), "paid_total_all": round(sum(o["total"] for o in orders if o["settled"]), 2),
            "report": s._unpaid_report(name, billable)}


def _sheet_key(r, name: str) -> bool:
    """An order by the admin registered for this coworker on the delivered sheet (column I), never in coworker_id."""
    return not r["cw_id"] and bool(name) and r["cw_name"] == name


def list_view(first, last) -> dict:
    import panel_stats as PS
    s = S()
    first = _first_day(first, last)
    rows = PS.sale_rows(s, first, last)
    costs_now = s.db_get_item_costs()
    per = {}
    for r in rows:
        if not r["coworker"]:
            continue
        cost = 0.0
        units = 0
        for item, qty in r["items"].items():
            try:
                qty = int(qty)
                each = float(r["snapshot"].get(item, costs_now.get(item, 0.0)))
            except (TypeError, ValueError):
                continue
            units += qty
            cost += qty * each
        key = ("id", r["cw_id"]) if r["cw_id"] else ("name", r["cw_name"])
        c = per.setdefault(key, [0, 0, 0.0, 0.0])
        c[0] += 1
        c[1] += units
        c[2] += r["total"]
        c[3] += r["total"] - cost
    out = []
    for cw in s.db_list_coworkers()[:LIST_MAX]:
        p = _profile(cw)
        own = per.get(("id", cw[0]), [0, 0, 0.0, 0.0])
        sheet = per.pop(("name", cw[1]), [0, 0, 0.0, 0.0]) if cw[1] else [0, 0, 0.0, 0.0]
        ledger = s._ledger_orders(cw[0])
        unpaid = [o for o in ledger if not o["settled"]]
        _, _, pending = s.db_coworker_stats(cw[0])
        p.update(orders=own[0], accounts=own[1], revenue=round(own[2], 2), profit=round(own[3], 2),
                 sheet_orders=sheet[0], sheet_revenue=round(sheet[2], 2), to_deliver=pending,
                 owed_total=round(sum(o["total"] for o in unpaid if o["delivered"]), 2),
                 owed_orders=sum(1 for o in unpaid if o["delivered"]),
                 waiting_orders=sum(1 for o in unpaid if not o["delivered"]))
        out.append(p)
    others = [{"name": k[1], "orders": v[0], "accounts": v[1], "revenue": round(v[2], 2)}
              for k, v in sorted(per.items(), key=lambda kv: -kv[1][2]) if k[0] == "name" and k[1]]
    return {"first": first, "coworkers": out, "others": others[:20]}


def _orders_in_range(cid: int, first, last) -> tuple:
    """This coworker's orders (every status) whose day (paid / settled / placed, local) is in the range, newest first."""
    import panel_stats as PS
    s = S()
    off = timedelta(hours=s.REPORT_UTC_OFFSET)
    from datetime import datetime, time as dtime
    lo = (datetime.combine(first, dtime()) - off - timedelta(days=1)).isoformat()
    hi = (datetime.combine(last + timedelta(days=1), dtime()) - off + timedelta(days=1)).isoformat()
    conn = sqlite3.connect(s.DB_PATH, timeout=5)
    try:
        rows = conn.execute(
            f"SELECT id, items_json, total, status, payment_method, COALESCE(on_credit, 0), settled_at, "
            f"{PS.SALE_WHEN}, replaces_id FROM orders WHERE coworker_id = ? AND {PS.SALE_WHEN} >= ? AND {PS.SALE_WHEN} < ? "
            "ORDER BY id DESC", (cid, lo, hi)).fetchall()
        units = {}
        for oid, state in conn.execute(
                "SELECT f.order_id, f.state FROM fulfilment f JOIN orders o ON o.id = f.order_id WHERE o.coworker_id = ?",
                (cid,)).fetchall():
            u = units.setdefault(oid, [0, 0])
            u[0 if state == "delivered" else 1] += 1
    finally:
        conn.close()
    out = []
    for oid, items_json, total, status, method, on_credit, settled, when, replaces in rows:
        day = PS._local_day(s, when)
        if not day or not first <= day <= last:
            continue
        try:
            items = json.loads(items_json) or {}
        except (TypeError, ValueError):
            items = {}
        if not isinstance(items, dict):
            items = {}
        label = STATUS_NAMES.get(status, status or "")
        if on_credit and not settled and status not in ("cancelled", "rejected"):
            label = "on credit · unpaid"
        elif on_credit and settled:
            label = "on credit · settled"
        if replaces:
            label += " · 🔁 registration again"
        u = units.get(oid, [0, 0])
        out.append({"id": oid, "day": day.isoformat(), "items": _names(items), "total": round(float(total or 0), 2),
                    "status": label, "method": s.payment_method_display(method) if method else "",
                    "delivered_units": u[0], "units_left": u[1]})
    return out[:ORDERS_MAX], len(out) > ORDERS_MAX


def one_view(cid: int, first, last, preset) -> dict:
    import panel_stats as PS
    s = S()
    cw = s.db_get_coworker(cid)
    if not cw:
        raise PanelError(404, "That coworker no longer exists.", "not_found")
    first = _first_day(first, last)
    body = PS.sales_range(s, first, last, with_prev=preset != "all", keep=lambda r: r["cw_id"] == cid)
    for k in ("buyers", "coworkers", "channels"):   # one coworker: these say nothing
        body["breakdowns"].pop(k, None)
    for k in ("new_customers", "returning_customers", "toolkit_units", "toolkit_revenue"):
        body["series"].pop(k, None)
    body["unique"] = []
    name = cw[1] or ""
    sheet = [r for r in PS.sale_rows(s, first, last) if _sheet_key(r, name)]
    lifetime_orders, lifetime_revenue, pending = s.db_coworker_stats(cid)
    orders, more = _orders_in_range(cid, first, last)
    profile = _profile(cw)
    body.update(profile=profile, orders=orders, orders_more=more,
                sheet={"orders": len(sheet), "revenue": round(sum(r["total"] for r in sheet), 2)},
                now={"pending_units": pending, "lifetime_orders": lifetime_orders,
                     "lifetime_revenue": round(lifetime_revenue, 2)})
    body["notes"] = list(body.get("notes", [])) + [
        "Their own orders (placed logged in as this coworker), counted on the day they were paid, as in 📊 Statistics. "
        "An order on credit counts once it is settled; until then it is under Unpaid orders."]
    if profile["mode"] == "postpaid" or s._ledger_orders(cid):
        body["credit"] = _credit(cid, first, last)
    return body


@route("cw/list", "GET")
async def api_cw_tab_list(request, sess):
    first, last, preset, clamped = _gate(request, sess)
    d = await asyncio.get_running_loop().run_in_executor(None, list_view, first, last)
    f = d.pop("first")
    out = {"ok": True, "from": f.isoformat(), "to": last.isoformat(), "preset": preset, "clamped": clamped,
           "basis": f"local days ({ap._offset_label()})", "partial_last": last == ap._local_today(),
           "can": {"cw": "coworker" in ap.shop_actions_on()}, **d}
    return _j(out)


@route("cw/one", "GET")
async def api_cw_tab_one(request, sess):
    cid = ap._q_id(request)
    first, last, preset, clamped = _gate(request, sess)
    body = await asyncio.get_running_loop().run_in_executor(None, one_view, cid, first, last, preset)
    out = ap._stats_envelope("cw", first or date_of(body), last, preset, clamped, body)
    out["can"] = {"cw": "coworker" in ap.shop_actions_on()}
    return _j(out)


def date_of(body):
    from datetime import date
    days = body.get("days") or []
    return date.fromisoformat(days[0]) if days else ap._local_today()


@route("cw/settle", "POST")
async def api_cw_tab_settle(request, sess):
    """{coworker, expect: [order ids the page showed as owed], idem}: 💰 Mark all as paid — the Mini App's
    "mark all as paid" (bot.coworker_mark_all_paid_core) from the panel (owner, 12 Dec 2026). Only when what is owed
    now is exactly what the page showed, else 409 "changed"."""
    import panel_shop as PSH
    data, replay = await ap._shop_action(request, sess, "coworker", stepup=True)
    if replay is not None:
        return replay
    s = S()
    cid = PSH._cw_id(data)
    exp = data.get("expect")
    if not isinstance(exp, list) or not exp or len(exp) > 1000 or \
            any(isinstance(i, bool) or not isinstance(i, int) for i in exp):
        PSH._bad(data, "Invalid request.")
    async with PSH._EDIT_LOCK:
        cw = s.db_get_coworker(cid)
        if not cw:
            ap._idem_drop(data)
            raise PanelError(404, "That coworker no longer exists.", "not_found")
        owed = sorted(o["id"] for o in s._ledger_orders(cid) if not o["settled"] and o["delivered"])
        if owed != sorted(set(exp)):
            return PSH._changed(data, None, {"owed": owed})
        done = s.coworker_mark_all_paid_core(cid, set(owed))
    amount = round(sum(o["total"] for o in done), 2)
    ap.audit("cw_mark_all_paid", request, sess, {"coworker": cid, "name": cw[1][:60], "orders": [o["id"] for o in done],
                                                 "amount": amount})
    return ap._done(data, {"ok": True, "count": len(done), "amount": amount,
                           "note": f"Marked {len(done)} order{'s' if len(done) != 1 else ''} of {cw[1]} as paid — "
                                   f"{s.CURRENCY}{amount:.2f}."})
