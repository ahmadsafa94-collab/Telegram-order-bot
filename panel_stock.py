"""📦 The admin panel's Shop → Stock (Medic-ChatBot MAP.md G12, owner 9 Dec 2026): the serial pools (iMD 6 Months / 1 Year,
Uptodate AI), how many are left, adding serials with a dry-run check, viewing them in full with a 📋 Copy button (owner, 9 Dec 2026), deleting, putting
back, the low-stock alert threshold and the iMD reseller sync.

Routes are panel routes (admin_panel.route: the admin host, a full sign-in, Origin + CSRF on POSTs). The writes go
through the same cores as 🔑 Serials in Telegram and the Mini App (bot.py "Serial stock cores"). Serials are customers'
credentials: full codes leave the server in the signed-in list (shop/stock/list) and shop/stock/reveal; never in an audit
row, a log line, an idem cache, a note or an Inbox item, never a tail in those either. The reseller password is never
stored or logged.
"""

import asyncio
import logging
import time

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
        out.append({"pool": pool, "label": label, "counts": c, "threshold": t,
                    "level": s.serial_level(c["available"] + c["pending"], t),
                    "items": [{"id": i, "name": s.MENU[i][0], "out": i in oos} for i in items.get(pool, []) if i in s.MENU]})
    return out


@route("shop/stock/state", "GET")
async def api_stock_state(request, sess):
    return _j({"ok": True, "pools": pools_payload(), "can": can(), "sync": sync_state(),
               "low": len(S().serial_low_summary())})   # the Shop tab's badge (as shop/work counts.stock)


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
    """?pool=&status=&before=: one pool's serials with one status, newest first, 50 a page; full codes (owner, 9 Dec 2026)."""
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
               "rows": [{"id": r["id"], "code": r["code"], "tail": tail(r["code"]), "status": r["status"],
                         "order": r["used_for_order"], "used_at": r["used_at"], "note": notes.get(r["id"], "")}
                        for r in rows]})


_SYNC = {"state": "idle", "step": "", "result": None, "at": 0.0}   # the panel's reseller sync (S6); never credentials
_SYNC_TASKS: set = set()


def sync_state() -> dict:
    return {"state": _SYNC["state"], "step": _SYNC["step"], "result": _SYNC["result"], "at": _SYNC["at"],
            "running": _SYNC["state"] == "running" or S().sync_serials_running()}


# --- S2: the writes ------------------------------------------------------------------------------------------------
# Each POST: the switch `stock` + a fresh check (SHOP_STEPUP_SECONDS) + an idem (ap._shop_action); compare and apply under
# panel_shop._EDIT_LOCK with no await between. Audit rows carry ids, counts and the pool only; the idem cache keeps the
# answer, which never holds a code or a tail. No Undo for an add or a delete (a wrong-pool add: delete them from View).

def _ps():
    import panel_shop
    return panel_shop


def _label(pool: str) -> str:
    return S().SERIAL_POOL_LABELS.get(pool, pool)


def _left(pool: str) -> int:
    return S().db_count_serials(pool)


def _changed(data: dict, error: str = None):
    return ap._done(data, {"ok": False, "code": "changed", "error": error or "This was changed meanwhile (an order, "
                           "Telegram or another page). Here is how it is now: check it and try again.",
                           "pools": pools_payload()}, 409)


def _breakdown(plan: dict, repeated: int) -> dict:
    """Counts only (never a code): how a paste divides up."""
    other = {}
    for o in plan["other_pool"]:
        other[o["label"]] = other.get(o["label"], 0) + 1
    orders = sorted({u["order"] for u in plan["used"] if u["order"]})[:5]
    return {"new": len(plan["new"]), "same_pool": len(plan["same_pool"]),
            "other_pool": [{"label": k, "n": v} for k, v in other.items()], "used": len(plan["used"]),
            "used_orders": orders, "repeated": repeated, "odd_length": len(plan["odd_length"]),
            "usual_length": plan["usual_length"]}


def _skipped_tails(plan: dict) -> list:
    """The dry run only (never cached): which pasted codes wouldn't be added, as ••••1234."""
    out = [{"tail": tail(c), "why": "already in this pool"} for c in plan["same_pool"]]
    out += [{"tail": tail(o["code"]), "why": "already in " + o["label"]} for o in plan["other_pool"]]
    out += [{"tail": tail(u["code"]), "why": "already used" + (f" (order #{u['order']})" if u["order"] else "")}
            for u in plan["used"]]
    return out[:50]


def _serial_id(data: dict) -> int:
    sid = data.get("id")
    if isinstance(sid, bool) or not isinstance(sid, int) or not 0 < sid < 2 ** 62:
        _ps()._bad(data, "Invalid request.")
    return sid


@route("shop/stock/add", "POST")
async def api_stock_add(request, sess):
    """{pool, codes, dry, idem}: dry → how the paste divides up (counts, skipped ones as ••••1234), nothing written, the
    idem freed; else the codes are added (serial_add_core) → {added, skipped, breakdown, pools, note}."""
    data, replay = await ap._shop_action(request, sess, "stock", stepup=True)
    if replay is not None:
        return replay
    s, ps = S(), _ps()
    pool = data.get("pool")
    if not isinstance(pool, str) or pool not in s.SERIAL_POOL_LABELS:
        ps._bad(data, "Unknown pool.")
    codes, repeated, error = s.serial_codes_clean(data.get("codes"))
    if error:
        ps._bad(data, error)
    dry = data.get("dry") is True
    async with ps._EDIT_LOCK:
        plan = s.serial_add_plan(pool, codes)
        if dry:
            ap._idem_drop(data)
            return _j({"ok": True, "dry": True, "pool": pool, "label": _label(pool),
                       "breakdown": _breakdown(plan, repeated), "skipped": _skipped_tails(plan)})
        result, error = s.serial_add_core(pool, data["codes"])
    if error:
        ps._bad(data, error)
    now = _left(pool)
    ap.audit("stock_add", request, sess, {"pool": pool, "added": result["added"], "skipped": result["skipped"], "now": now})
    ps._note(request, f"🖥 From the panel: {result['added']} serial(s) added to {_label(pool)} (now {now} left)")
    return ap._done(data, {"ok": True, "pool": pool, "added": result["added"], "skipped": result["skipped"],
                           "breakdown": _breakdown(plan, repeated), "pools": pools_payload(),
                           "note": f"{result['added']} added to {_label(pool)}: now {now} left."})


@route("shop/stock/delete", "POST")
async def api_stock_delete(request, sess):
    """{id, expect, idem}: deletes an available or not-working serial (a used, pending or set-aside one → 409)."""
    data, replay = await ap._shop_action(request, sess, "stock", stepup=True)
    if replay is not None:
        return replay
    s = S()
    sid = _serial_id(data)
    if data.get("expect") not in ("available", "not_working"):
        _ps()._bad(data, "Invalid request.")
    async with _ps()._EDIT_LOCK:
        info = s.serial_info(sid)
        if info is None or info["status"] != data["expect"] or not s.serial_delete_core(serial_id=sid):
            return _changed(data, None if info else "That serial no longer exists.")
    now = _left(info["pool"])
    ap.audit("stock_delete", request, sess, {"id": sid, "pool": info["pool"], "status": info["status"]})
    _ps()._note(request, f"🖥 From the panel: a serial deleted from {_label(info['pool'])} (now {now} left)")
    return ap._done(data, {"ok": True, "id": sid, "pools": pools_payload(),
                           "note": f"Deleted from {_label(info['pool'])}: {now} left."})


@route("shop/stock/clear", "POST")
async def api_stock_clear(request, sess):
    """{pool, expect_n, idem}: deletes every not-working serial of the pool, when there are still expect_n of them."""
    data, replay = await ap._shop_action(request, sess, "stock", stepup=True)
    if replay is not None:
        return replay
    s = S()
    pool, n = data.get("pool"), data.get("expect_n")
    if not isinstance(pool, str) or pool not in s.SERIAL_POOL_LABELS or isinstance(n, bool) or not isinstance(n, int) \
            or n < 1:
        _ps()._bad(data, "Invalid request.")
    async with _ps()._EDIT_LOCK:
        if s.serial_pool_counts()[pool]["not_working"] != n:
            return _changed(data)
        removed = s.serial_clear_not_working_core(pool)
    ap.audit("stock_clear", request, sess, {"pool": pool, "removed": removed})
    _ps()._note(request, f"🖥 From the panel: {removed} not-working serial(s) deleted from {_label(pool)}")
    return ap._done(data, {"ok": True, "removed": removed, "pools": pools_payload(),
                           "note": f"{removed} not-working serial(s) deleted from {_label(pool)}."})


@route("shop/stock/restore", "POST")
async def api_stock_restore(request, sess):
    """{id, expect, idem}: ♻️ back to available. expect "not_working" (the owner found it works) or "held" (he checked on
    iMD that the unclear try didn't use it: db_release_held_serial, which also ends that order's email lock)."""
    data, replay = await ap._shop_action(request, sess, "stock", stepup=True)
    if replay is not None:
        return replay
    s = S()
    sid = _serial_id(data)
    expect = data.get("expect")
    if expect not in ("not_working", "held"):
        _ps()._bad(data, "Invalid request.")
    expect_order = data.get("expect_order")
    if expect == "held" and expect_order is not None and (isinstance(expect_order, bool) or not isinstance(expect_order, int)):
        _ps()._bad(data, "Invalid request.")
    async with _ps()._EDIT_LOCK:
        info = s.serial_info(sid)
        if info is None or info["status"] != expect or (expect == "held" and info["order"] != expect_order):
            return _changed(data, None if info else "That serial no longer exists.")
        done = s.serial_restore_core(sid) if expect == "not_working" else s.db_release_held_serial(sid)
        if not done:
            return _changed(data)
    now = _left(info["pool"])
    ap.audit("stock_restore", request, sess, {"id": sid, "pool": info["pool"], "from": expect, "order": info["order"]})
    _ps()._note(request, f"🖥 From the panel: a {'set-aside' if expect == 'held' else 'not-working'} serial put back in "
                         f"{_label(info['pool'])} (now {now} left)")
    return ap._done(data, {"ok": True, "id": sid, "pools": pools_payload(),
                           "note": f"Put back in {_label(info['pool'])}: {now} left."})


# --- S3: 👁 Show one code (a fresh check, 30 per 5 minutes, audited; never through the idem cache) -------------------

@route("shop/stock/reveal", "POST")
async def api_stock_reveal(request, sess):
    """{id}: the full code of one serial; the page drops it after 60 seconds."""
    if "stock" not in ap.shop_actions_on():
        raise PanelError(404, "This action is switched off.", "off")
    ap._reveal_allowed(request, sess)
    data = await ap._body(request)
    sid = ap._int_id(data.get("id"))
    s = S()
    info, code = s.serial_info(sid), s._serial_code(sid)
    if info is None or code is None:
        raise PanelError(404, "That serial no longer exists.", "missing")
    ap.audit("stock_reveal", request, sess, {"id": sid, "pool": info["pool"], "status": info["status"],
                                             "order": info["order"]})
    return _j({"ok": True, "code": code})


# --- S4: the low-stock alert threshold --------------------------------------------------------------------------------

@route("shop/stock/threshold", "POST")
async def api_stock_threshold(request, sess):
    """{pool, n, expect, idem}: alert when n or fewer are left (0 = no low alert); expect = the threshold the page showed.
    The answer's undo is the inverse change."""
    data, replay = await ap._shop_action(request, sess, "stock", stepup=True)
    if replay is not None:
        return replay
    s = S()
    pool, n, expect = data.get("pool"), data.get("n"), data.get("expect")
    if not isinstance(pool, str) or pool not in s.SERIAL_POOL_LABELS:
        _ps()._bad(data, "Unknown pool.")
    if isinstance(n, bool) or not isinstance(n, int) or not 0 <= n <= 500:
        _ps()._bad(data, "Enter a whole number from 0 to 500 (0 = no alert).")
    if isinstance(expect, bool) or not isinstance(expect, int):
        _ps()._bad(data, "Invalid request.")
    async with _ps()._EDIT_LOCK:
        cur = s.serial_low_threshold(pool)
        if cur != expect:
            return _changed(data)
        s.serial_low_set_threshold(pool, n)
        s._serial_low_kick(pool)
    ap.audit("stock_threshold", request, sess, {"pool": pool, "from": cur, "to": n})
    _ps()._note(request, f"🖥 From the panel: low-stock alert of {_label(pool)}: {cur or 'off'} → {n or 'off'}")
    undo = {"route": "shop/stock/threshold", "body": {"pool": pool, "n": cur, "expect": n}}
    return ap._done(data, {"ok": True, "pools": pools_payload(), "undo": undo,
                           "note": f"{_label(pool)}: " + (f"alert at {n} or fewer left." if n else "no low-stock alert.")})


# --- S6: 🔄 the iMD reseller sync, from the panel ----------------------------------------------------------------------
# The username and password are typed each time and live only in the running task's closure: never stored, logged,
# audited or cached (the idem keeps {started: true}). The sync itself is bot.sync_serials_core (one at a time, 3 minutes
# at most). The result goes to the owner in Telegram from the task (not his own update's task, so an Inbox item too).

@route("shop/stock/sync", "POST")
async def api_stock_sync(request, sess):
    """{username, password, idem} → {started: true}; then GET shop/stock/sync/state for the progress."""
    data, replay = await ap._shop_action(request, sess, "stocksync", stepup=True)
    if replay is not None:
        return replay
    s = S()
    username, password = data.pop("username", None), data.pop("password", None)
    if not isinstance(username, str) or not isinstance(password, str) or not username.strip() or not password \
            or len(username) > 200 or len(password) > 200:
        _ps()._bad(data, "Type the reseller portal's username and password.")
    if _SYNC["state"] == "running" or s.sync_serials_running():
        return ap._done(data, {"ok": False, "code": "running", "error": "A reseller sync is already running.",
                               "sync": sync_state()}, 409)
    if not s._web_rate(f"apanel:stocksync:{sess['id']}", 3, 600):
        ap._idem_drop(data)
        raise PanelError(429, "At most 3 syncs in 10 minutes. Wait a little.", "rate")
    bot, admin = ap._bot(request), ap._admin_id()
    _SYNC.update(state="running", step="Starting…", result=None, at=time.time())

    async def step(text):
        _SYNC["step"] = str(text)[:200]

    async def run(user=username.strip(), pw=password):
        # The fetch's own messages to the owner (failure screenshots of "My Serials", the CSV notes) can show serials:
        # this task counts as the owner's own, so they never become Inbox items; only the result below does (review M1).
        ap.mark_from_owner(True)
        try:
            r = await s.sync_serials_core(user, pw, step, bot=bot, admin_id=admin)
            _SYNC.update(state="done", step="", result=r, at=time.time())
            ap.audit("stock_sync", None, None, {"found": r["found"], "added": r["added"], "now": r["now"]})
            text = (f"🖥 Reseller sync from the panel: 6 Months {r['found']['6m']} found, {r['added']['6m']} new · "
                    f"1 Year {r['found']['1y']} found, {r['added']['1y']} new. Now {r['now']['6m']} and {r['now']['1y']} left.")
        except s.SyncError as e:
            _SYNC.update(state="failed", step="", result={"error": str(e)[:300]}, at=time.time())
            ap.audit("stock_sync", None, None, {"error": "refused"}, "failed")
            text = f"❌ Reseller sync from the panel: {str(e)[:300]}"
        except Exception as e:   # never its text (review L6): a Playwright error can quote the typed password
            logger.warning("panel: reseller sync failed (%s)", type(e).__name__)
            _SYNC.update(state="failed", step="", result={"error": s.SYNC_GENERIC_ERROR}, at=time.time())
            ap.audit("stock_sync", None, None, {"error": type(e).__name__}, "failed")
            text = f"❌ Reseller sync from the panel: {s.SYNC_GENERIC_ERROR}"
        ap.mark_from_owner(False)   # the result is an Inbox item
        if bot is not None and admin:
            try:
                await bot.send_message(chat_id=admin, text=text)
            except Exception as e:
                logger.warning("panel: sync result not sent (%s)", type(e).__name__)
    task = asyncio.get_running_loop().create_task(run())
    _SYNC_TASKS.add(task)
    task.add_done_callback(_SYNC_TASKS.discard)
    ap.audit("stock_sync_start", request, sess, {"started": True})
    return ap._done(data, {"ok": True, "started": True, "sync": sync_state()})


@route("shop/stock/sync/state", "GET")   # admin_panel.ROUTES is keyed by name only: not the POST's name
async def api_stock_sync_state(request, sess):
    return _j({"ok": True, "sync": sync_state(), "pools": pools_payload()})
