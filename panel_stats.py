"""📊 Statistics in the owner's admin panel (Medic-ChatBot MAP.md G10, owner 8 Dec 2026): the shop's and the website's
numbers per local day (REPORT_UTC_OFFSET) for any range of days. Pure functions taking the shop module `S`; the routes,
the range parsing, the cache and the other bots' calls are in admin_panel.py.

Sales follow the daily Excel / DAILY_SALES / Google Sheet exactly (db_daily_sales): an order counts on the local day of
COALESCE(settled_at, paid_at, created_at), with the same paid-order filter, its costs frozen in costs_json (else today's
item_costs), profit = received − Σ qty × cost. A paid order later flagged rejected/cancelled drops out of its day (the
current state is shown). Counts and sums only: no customer ids, names or order ids leave this module.
"""

import collections
import json
import sqlite3
from datetime import date, datetime, time as dtime, timedelta

EXCLUDED = "('awaiting_payment', 'awaiting_receipt', 'awaiting_confirmation', 'cancelled', 'rejected')"
SALE_WHEN = "COALESCE(settled_at, paid_at, created_at)"
SALES_SERIES = ("orders", "units", "revenue", "costs", "profit", "new_customers", "returning_customers",
                "toolkit_units", "toolkit_revenue", "new_units", "renew_units", "new_revenue", "renew_revenue")
MONEY = ("revenue", "costs", "profit", "toolkit_revenue", "new_revenue", "renew_revenue")
KIND_LABELS = {"new": "New registrations", "renew": "Renewals", "other": "Not recorded"}
WEB_SERIES = ("visitors", "pageviews", "step_view", "step_cart", "step_checkout", "step_pay", "signups", "logins",
              "orders_placed", "orders_paid", "revenue")
WEEKDAYS = ("Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun")


def sale_filter(S) -> str:
    return f"status NOT IN {EXCLUDED} AND {S.SALE_SQL}"


def day_list(first: date, last: date) -> list:
    return [(first + timedelta(days=i)).isoformat() for i in range((last - first).days + 1)]


def _offset(S) -> timedelta:
    return timedelta(hours=S.REPORT_UTC_OFFSET)


def _local_day(S, when):
    """The sale's local day, exactly as db_daily_sales works it out (None when it can't be read)."""
    try:
        return (datetime.fromisoformat(when) + _offset(S)).date()
    except (TypeError, ValueError):
        return None


def _toolkit_items(S) -> frozenset:
    for name in ("TOOLKIT_ITEMS", "TOOLKIT_DAYS"):
        v = getattr(S, name, None)
        if v:
            return frozenset(v)
    return frozenset()


def sale_rows(S, first: date, last: date) -> list:
    """The paid orders of the local days first..last: dicts with day, items, total, costs snapshot, method, source,
    coworker flag and user id (internal: never sent to the page)."""
    off = _offset(S)
    # a day wider on each side (bounds compared as text), then each row's own day decides, as in db_daily_sales
    lo = (datetime.combine(first, dtime()) - off - timedelta(days=1)).isoformat()
    hi = (datetime.combine(last + timedelta(days=1), dtime()) - off + timedelta(days=1)).isoformat()
    conn = sqlite3.connect(S.DB_PATH, timeout=5)
    try:
        rows = conn.execute(
            f"SELECT items_json, total, {SALE_WHEN} w, costs_json, payment_method, source, coworker_id, admin_coworker, "
            f"user_id, id FROM orders WHERE {sale_filter(S)} AND {SALE_WHEN} >= ? AND {SALE_WHEN} < ?", (lo, hi)).fetchall()
    finally:
        conn.close()
    out = []
    for items_json, total, when, costs_json, method, source, cw_id, admin_cw, user_id, oid in rows:
        try:
            items = json.loads(items_json)
            day = (datetime.fromisoformat(when) + off).date()
        except (TypeError, ValueError):
            continue
        if not isinstance(items, dict) or not first <= day <= last:
            continue
        try:
            snapshot = json.loads(costs_json) if costs_json else {}
        except ValueError:
            snapshot = {}
        out.append({"day": day, "items": items, "total": float(total or 0),
                    "snapshot": snapshot if isinstance(snapshot, dict) else {},
                    "method": method or "Unknown", "source": source or "",
                    "by_coworker": bool(cw_id),   # placed by a coworker from their own Telegram account
                    "coworker": bool(cw_id) or (bool((admin_cw or "").strip()) and (admin_cw or "").strip() != "Me"),
                    "cw_id": cw_id if isinstance(cw_id, int) else None,
                    "cw_name": (admin_cw or "").strip() if (admin_cw or "").strip() not in ("", "Me") else "",
                    "user_id": user_id if isinstance(user_id, int) else 0, "id": oid})
    return out


# Products that are the same subscription under an old id (owner, 13 Dec 2026: "merge the subscriptions that are
# actually the same"): iMD was four products (New/Renewal × 6 months/1 year) before New vs Renewal moved to the
# details page. id -> (today's id, "new"|"renew").
SAME_SUBSCRIPTION = {"imd_new_6m": ("imd_6m", "new"), "imd_renew_6m": ("imd_6m", "renew"),
                     "imd_new_1y": ("imd_1y", "new"), "imd_renew_1y": ("imd_1y", "renew")}


def same_subscription(item_id: str) -> tuple:
    """(the id the subscription is counted under, its new/renewal kind when the old id says it, else None)."""
    return SAME_SUBSCRIPTION.get(item_id, (item_id, None))


def _unit_kinds(S, order_ids) -> dict:
    """{(order id, item): {"new": n, "renew": n}} from each unit's account_type (fulfilment.info_json): what the
    customer chose (a new account or a renewal of theirs). Units without one aren't counted here ("other")."""
    out: dict = {}
    ids = [i for i in order_ids if isinstance(i, int)]
    if not ids:
        return out
    conn = sqlite3.connect(S.DB_PATH, timeout=5)
    try:
        for n in range(0, len(ids), 500):
            chunk = ids[n:n + 500]
            for oid, item, info in conn.execute(
                    f"SELECT order_id, item_id, info_json FROM fulfilment WHERE order_id IN ({','.join('?' * len(chunk))})",
                    chunk):
                try:
                    at = str((json.loads(info) if info else {}).get("account_type") or "").lower()
                except (TypeError, ValueError, AttributeError):
                    at = ""
                kind = "renew" if at in ("renew", "renewal", "existing") else "new" if at == "new" else None
                if kind:
                    d = out.setdefault((oid, item), {})
                    d[kind] = d.get(kind, 0) + 1
    except sqlite3.OperationalError:
        pass
    finally:
        conn.close()
    return out


def first_sale_day(S):
    """The local day of the shop's first paid sale (None: no sale yet)."""
    conn = sqlite3.connect(S.DB_PATH, timeout=5)
    try:
        rows = conn.execute(f"SELECT {SALE_WHEN} FROM orders WHERE {sale_filter(S)} ORDER BY {SALE_WHEN} LIMIT 20"
                            ).fetchall()
    finally:
        conn.close()
    days = [d for d in (_local_day(S, w) for w, in rows) if d]
    return min(days) if days else None


def _first_purchase_days(S) -> dict:
    """{user id: local day of their first-ever paid sale} (customers only: user_id > 0; a coworker's own orders, made
    with their Telegram id, are not a customer's)."""
    conn = sqlite3.connect(S.DB_PATH, timeout=5)
    try:
        rows = conn.execute(f"SELECT user_id, MIN({SALE_WHEN}) FROM orders WHERE {sale_filter(S)} AND user_id > 0 "
                            "AND coworker_id IS NULL "
                            "GROUP BY user_id").fetchall()
    finally:
        conn.close()
    return {u: d for u, d in ((u, _local_day(S, w)) for u, w in rows) if d}


def _cents(x: float) -> int:
    return int(round(x * 100))


def sales_totals_only(S, first: date, last: date, keep=None) -> dict:
    return sales_range(S, first, last, with_prev=False, keep=keep)["totals"]


def sales_range(S, first: date, last: date, with_prev: bool = True, keep=None) -> dict:
    """The shop card of 📊 Statistics for the local days first..last (dates). `keep` (a row -> bool) narrows the sales
    to some of them, e.g. one coworker's for 🤝 Coworkers (panel_coworkers.py); None = every sale."""
    rows = sale_rows(S, first, last)
    if keep is not None:
        rows = [r for r in rows if keep(r)]
    days = day_list(first, last)
    index = {d: i for i, d in enumerate(days)}
    n = len(days)
    series = {k: [0.0 if k in MONEY else 0 for _ in range(n)] for k in SALES_SERIES}
    current_costs = S.db_get_item_costs()
    tk = _toolkit_items(S)
    title = lambda k: S.MENU.get(k, (k,))[0]
    price = lambda k: float(S.MENU[k][1]) if k in S.MENU and len(S.MENU[k]) > 1 and \
        isinstance(S.MENU[k][1], (int, float)) else 0.0
    by_kind = {k: [0, set(), 0, 0.0] for k in KIND_LABELS}   # new/renew/other -> [accounts, orders, rev cents, cost]
    products: dict = {}    # same subscription -> [units, orders, cost, revenue cents, new, renewals, not recorded]
    methods: dict = {}     # method -> [orders, revenue]
    channels = {"Telegram": [0, 0, 0.0], "Website": [0, 0, 0.0], "medicaltoolkit.app": [0, 0, 0.0], "By admin": [0, 0, 0.0]}
    buyers = {"Customers": [0, 0, 0.0, 0.0], "Coworkers": [0, 0, 0.0, 0.0]}
    per_cw: dict = {}      # each coworker (owner, 12 Dec 2026) -> [orders, accounts, revenue, profit]
    try:
        cw_names = {r[0]: (r[1] or (("@" + r[2]) if r[2] else "") or f"Coworker #{r[0]}") for r in S.db_list_coworkers()}
    except Exception:
        cw_names = {}
    firsts = _first_purchase_days(S)
    new_by_day = collections.defaultdict(set)
    ret_by_day = collections.defaultdict(set)
    units_without_cost = 0
    kinds = _unit_kinds(S, [r.get("id") for r in rows])   # (order, item) -> {"new": n, "renew": n}
    for r in rows:
        i = index[r["day"].isoformat()]
        units = cost = 0
        lines = []
        for item, qty in r["items"].items():
            try:
                qty = int(qty)
            except (TypeError, ValueError):
                continue
            if item in r["snapshot"]:
                each = r["snapshot"][item]
            else:
                each = current_costs.get(item, 0.0)
                if item not in current_costs:
                    units_without_cost += qty
            try:
                each = float(each)
            except (TypeError, ValueError):
                each = 0.0
            units += qty
            cost += qty * each
            lines.append((item, qty))
            p = products.setdefault(same_subscription(item)[0], [0, set(), 0.0, 0, 0, 0, 0])
            p[0] += qty
            p[1].add(r.get("id") or id(r))
            p[2] += qty * each
        # ≈ revenue per product: the order's total split by list price × quantity, the remainder on the last item
        if lines:
            weights = [price(k) * q for k, q in lines]
            if sum(weights) <= 0:
                weights = [max(q, 0) for _, q in lines]
            whole = left = _cents(r["total"])
            wsum = sum(weights) or 1
            for j, (k, q) in enumerate(lines):
                share = left if j == len(lines) - 1 else int(round(whole * weights[j] / wsum))
                left -= share
                canon, forced = same_subscription(k)
                pp = products[canon]
                pp[3] += share
                # new / renewal (owner, 13 Dec 2026): each unit's account_type; the old iMD New/Renewal products say it
                if forced:
                    kc = {forced: q}
                else:
                    kc = dict(kinds.get((r.get("id"), k)) or {})
                    if sum(kc.values()) > q:     # more units than ordered (an edit): not recorded
                        kc = {}
                pp[4] += kc.get("new", 0)
                pp[5] += kc.get("renew", 0)
                pp[6] += max(q - kc.get("new", 0) - kc.get("renew", 0), 0)
                # new registrations vs renewals overall (owner, 13 Dec 2026): the line's revenue and cost by its units
                each_cost = r["snapshot"].get(k, current_costs.get(k, 0.0))
                try:
                    each_cost = float(each_cost)
                except (TypeError, ValueError):
                    each_cost = 0.0
                parts = [("new", kc.get("new", 0)), ("renew", kc.get("renew", 0)),
                         ("other", max(q - kc.get("new", 0) - kc.get("renew", 0), 0))]
                parts = [(kk, c) for kk, c in parts if c > 0]
                sleft = share
                for jj, (kk, c) in enumerate(parts):
                    part = sleft if jj == len(parts) - 1 else int(round(share * c / q))
                    sleft -= part
                    b = by_kind[kk]
                    b[0] += c
                    b[1].add(r.get("id") or id(r))
                    b[2] += part
                    b[3] += c * each_cost
                    if kk != "other":
                        series[kk + "_units"][i] += c
                        series[kk + "_revenue"][i] += part / 100
        tku = sum(q for k, q in lines if k in tk)
        series["orders"][i] += 1
        series["units"][i] += units
        series["revenue"][i] += r["total"]
        series["costs"][i] += cost
        series["toolkit_units"][i] += tku
        if tku and all(k in tk for k in r["items"]):
            series["toolkit_revenue"][i] += r["total"]
        m = methods.setdefault(r["method"], [0, 0.0])
        m[0] += 1
        m[1] += r["total"]
        ch = channels["Website" if r["source"] == "web" else "medicaltoolkit.app" if r["source"] == "toolkit" else "By admin" if r["source"] == "admin" else "Telegram"]
        ch[0] += 1
        ch[1] += units
        ch[2] += r["total"]
        b = buyers["Coworkers" if r["coworker"] else "Customers"]
        b[0] += 1
        b[1] += units
        b[2] += r["total"]
        b[3] += r["total"] - cost
        if r["coworker"]:
            key = (cw_names.get(r["cw_id"]) or f"Coworker #{r['cw_id']}") if r["cw_id"] else r["cw_name"]
            c = per_cw.setdefault(key, [0, 0, 0.0, 0.0])
            c[0] += 1
            c[1] += units
            c[2] += r["total"]
            c[3] += r["total"] - cost
        uid = r["user_id"]
        if uid > 0 and not r["by_coworker"]:
            if firsts.get(uid) == r["day"]:
                new_by_day[i].add(uid)
            else:
                ret_by_day[i].add(uid)
    revenue = sum(r["total"] for r in rows)
    cost_raw = sum(series["costs"])
    for i in range(n):   # per day exactly as log_daily_sales: costs rounded, profit = received − rounded costs
        series["costs"][i] = round(series["costs"][i], 2)
        series["profit"][i] = round(series["revenue"][i] - series["costs"][i], 2)
        series["revenue"][i] = round(series["revenue"][i], 2)
        series["toolkit_revenue"][i] = round(series["toolkit_revenue"][i], 2)
        series["new_revenue"][i] = round(series["new_revenue"][i], 2)
        series["renew_revenue"][i] = round(series["renew_revenue"][i], 2)
        series["new_customers"][i] = len(new_by_day[i])
        series["returning_customers"][i] = len(ret_by_day[i] - new_by_day[i])
    new_all = set().union(*new_by_day.values()) if new_by_day else set()
    ret_all = (set().union(*ret_by_day.values()) if ret_by_day else set()) - new_all
    totals = {"orders": len(rows), "units": sum(series["units"]), "revenue": round(revenue, 2),
              "costs": round(cost_raw, 2), "profit": round(revenue - round(cost_raw, 2), 2),
              "new_customers": len(new_all), "returning_customers": len(ret_all),
              "toolkit_units": sum(series["toolkit_units"]), "toolkit_revenue": round(sum(series["toolkit_revenue"]), 2),
              "new_units": by_kind["new"][0], "renew_units": by_kind["renew"][0],
              "new_revenue": round(by_kind["new"][2] / 100, 2), "renew_revenue": round(by_kind["renew"][2] / 100, 2),
              "avg_order": round(revenue / len(rows), 2) if rows else 0.0, "units_without_cost": units_without_cost}
    plist = sorted(products.items(), key=lambda kv: (-kv[1][0], title(kv[0]).lower()))
    rev = revenue or 1.0
    wd = [[0, 0.0, 0] for _ in range(7)]   # orders, revenue, how many such days
    for d in days:
        wd[date.fromisoformat(d).weekday()][2] += 1
    for r in rows:
        w = wd[r["day"].weekday()]
        w[0] += 1
        w[1] += r["total"]
    breakdowns = {
        "kinds": {"cols": ["Type", "Accounts", "Orders", "≈ Revenue", "≈ Profit", "Share of revenue %"],
                  "rows": [[KIND_LABELS[k], v[0], len(v[1]), round(v[2] / 100, 2), round(v[2] / 100 - v[3], 2),
                            round(100 * v[2] / 100 / rev, 1) if revenue else 0]
                           for k, v in by_kind.items() if v[0] or k != "other"]},
        "products": {"cols": ["Subscription", "Accounts", "Orders", "Cost", "≈ Revenue", "New", "Renewals", "Not recorded",
                              "≈ Profit"],
                     "rows": [[title(k), v[0], len(v[1]), round(v[2], 2), round(v[3] / 100, 2), v[4], v[5], v[6],
                               round(v[3] / 100 - v[2], 2)] for k, v in plist]},
        "methods": {"cols": ["Payment method", "Orders", "Revenue", "Share %"],
                    "rows": [[S.payment_method_display(m), v[0], round(v[1], 2), round(100 * v[1] / rev, 1) if revenue else 0]
                             for m, v in sorted(methods.items(), key=lambda kv: (-kv[1][1], kv[0]))]},
        "channels": {"cols": ["Channel", "Orders", "Accounts", "Revenue"],
                     "rows": [[k, v[0], v[1], round(v[2], 2)] for k, v in channels.items()]},
        "buyers": {"cols": ["Buyer", "Orders", "Accounts", "Revenue", "Profit"],
                   "rows": [[k, v[0], v[1], round(v[2], 2), round(v[3], 2)] for k, v in buyers.items()]},
        "coworkers": {"cols": ["Coworker", "Orders", "Accounts", "Revenue", "Profit"],
                      "rows": [[k, v[0], v[1], round(v[2], 2), round(v[3], 2)]
                               for k, v in sorted(per_cw.items(), key=lambda kv: (-kv[1][2], kv[0]))]},
        "weekdays": {"cols": ["Weekday", "Avg orders", "Avg revenue"],
                     "rows": [[WEEKDAYS[j], round(w[0] / w[2], 2) if w[2] else 0, round(w[1] / w[2], 2) if w[2] else 0]
                              for j, w in enumerate(wd)]},
    }
    notes = ["Sales count on the day they were paid, the same as the daily Excel and the Google Sheet.",
             "≈ Revenue per product: each order's total split by the products' list prices."]
    if units_without_cost:
        notes.insert(0, f"{units_without_cost} account{'s' if units_without_cost != 1 else ''} sold "
                        f"{'have' if units_without_cost != 1 else 'has'} no cost set: profit is overstated.")
    out = {"days": days, "series": series, "totals": totals, "unique": ["new_customers", "returning_customers"],
           "breakdowns": breakdowns, "notes": notes}
    if with_prev:
        p_last = first - timedelta(days=1)
        out["prev"] = sales_totals_only(S, p_last - timedelta(days=n - 1), p_last, keep=keep)
    return out


def web_range(S, first: date, last: date, with_prev: bool = True) -> dict:
    """The website card of 📊 Statistics for the local days first..last. Its totals are web_stats_data(first, last)'s."""
    try:
        S.web_stats_flush()
    except Exception:
        pass
    days = day_list(first, last)
    index = {d: i for i, d in enumerate(days)}
    n = len(days)
    series = {k: [0.0 if k == "revenue" else 0 for _ in range(n)] for k in WEB_SERIES}
    m = collections.defaultdict(collections.Counter)
    off = _offset(S)
    start = (datetime.combine(first, dtime()) - off).isoformat()
    end = (datetime.combine(last + timedelta(days=1), dtime()) - off).isoformat()
    conn = sqlite3.connect(S.DB_PATH, timeout=5)
    try:
        rows = conn.execute("SELECT day, metric, key, count FROM web_stats_daily WHERE day BETWEEN ? AND ?",
                            (first.isoformat(), last.isoformat())).fetchall()
        placed = conn.execute("SELECT created_at FROM orders WHERE source = 'web' AND created_at >= ? AND created_at < ? "
                              "AND replaces_id IS NULL", (start, end)).fetchall()
    finally:
        conn.close()
    for day, metric, key, count in rows:
        count = int(count or 0)
        m[metric][key] += count
        i = index.get(day)
        if i is None:
            continue
        if metric in ("visitors", "pageviews") and key == "":
            series[metric][i] += count
        elif metric == "step" and key in ("view", "cart", "checkout", "pay"):
            series["step_" + key][i] += count
        elif metric == "signup":
            series["signups"][i] += count
        elif metric == "login":
            series["logins"][i] += count
    for created, in placed:
        d = _local_day(S, created)
        i = index.get(d.isoformat()) if d else None
        if i is not None:
            series["orders_placed"][i] += 1
    for r in sale_rows(S, first, last):
        if r["source"] == "web":
            i = index[r["day"].isoformat()]
            series["orders_paid"][i] += 1
            series["revenue"][i] += r["total"]
    series["revenue"] = [round(v, 2) for v in series["revenue"]]
    totals = {k: (round(sum(v), 2) if k == "revenue" else sum(v)) for k, v in series.items()}
    totals["orders_placed"] = len(placed)   # the same count as web_stats_data (its own bounds)
    visitors = totals["visitors"] or 0
    pct = lambda x: round(100 * x / visitors, 1) if visitors else 0
    steps = m["step"]
    word = {"email": "Email", "password": "Password", "google": "Google", "telegram": "Telegram",
            "handoff": "From the Mini App"}
    breakdowns = {
        "funnel": {"cols": ["Step", "Visitors", "% of visitors"],
                   "rows": [[t, steps.get(k, 0), pct(steps.get(k, 0))] for k, t in
                            (("view", "Viewed a product"), ("cart", "Added to cart"), ("checkout", "Reached checkout"),
                             ("pay", "Reached payment"))]},
        "sources": {"cols": ["Came from", "Visitors"],
                    "rows": [[name, m["source"].get(key, 0)] for key, name in S.WEB_STATS_SOURCE_NAMES
                             if m["source"].get(key, 0)]},
        "devices": {"cols": ["Device", "Visitors"],
                    "rows": [[k.title(), v] for k, v in m["device"].most_common() if k][:20]},
        "browsers": {"cols": ["Browser", "Visitors"],
                     "rows": [[k, v] for k, v in m["browser"].most_common() if k][:20]},
        "signup_methods": {"cols": ["Sign-up method", "Sign-ups"],
                           "rows": [[word.get(k, k), v] for k, v in m["signup"].most_common()][:20]},
        "login_methods": {"cols": ["Login method", "Logins"],
                          "rows": [[word.get(k, k), v] for k, v in m["login"].most_common()][:20]},
    }
    out = {"days": days, "series": series, "totals": totals, "unique": [], "breakdowns": breakdowns,
           "notes": ["Visitors are counted once per day; a range adds the days."]}
    keep_from = date.fromisoformat(S._web_stats_day()) - timedelta(days=S.WEB_STATS_DAILY_DAYS)
    if first < keep_from:
        out["clamped"] = True
        out["notes"].append(f"Website figures are kept {S.WEB_STATS_DAILY_DAYS} days: earlier days show zeros.")
    if with_prev:
        p_last = first - timedelta(days=1)
        out["prev"] = web_range(S, p_last - timedelta(days=n - 1), p_last, with_prev=False)["totals"]
    return out


def first_web_day(S):
    conn = sqlite3.connect(S.DB_PATH, timeout=5)
    try:
        row = conn.execute("SELECT MIN(day) FROM web_stats_daily").fetchone()
    except sqlite3.OperationalError:
        row = None
    finally:
        conn.close()
    try:
        return date.fromisoformat(row[0]) if row and row[0] else None
    except ValueError:
        return None
