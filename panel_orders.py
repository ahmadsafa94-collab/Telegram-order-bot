"""🧾 The admin panel's Orders tab (Medic-ChatBot MAP.md G13, owner 9 Dec 2026): Pending (G13) — every unit waiting for
delivery, grouped per order, with the Mini App's Pending Orders buttons: 📤 Deliver (template + Access), 📋 Copy, 💬 Open
in chat, 🔁 Retry automatic registration (iMD), 🔁 Ask again / ↩️ Cancel re-ask, ✏️ Edit details / 🔀 Change subscription,
🤖 Send to @Utdreg_bot, 📝 Note and 🗑 Delete order. Delivered (G14) — every delivered subscription with the Mini App's
Delivered buttons: 📋 Copy, ✏️ Edit, 💬 In chat, 🗑 Delete / ♻️ Restore, 🔁 Transfer, 🔁 Register again and the 🔒 iMD
serial (admin_panel's shop/delivery/imd_serial), 📑 Fill missing sheet rows (12 Dec 2026). 📑 Excel (G15) — the delivered-subscriptions Google Sheet: rows (search,
deleted rows red), ✏️ edit / ➕ add a row, ➕ add to delivered subscriptions + ↩️ undo, 🔁 register again from a row, 📌 write
🔁 order #X here, 📥 the .xlsx to the Telegram chat (the only thing that asks for the sheet password: the panel's fresh
check stands in for it everywhere else).

Routes are panel routes (admin_panel.route: the admin host, a full sign-in, Origin + CSRF on POSTs). Every write calls the
same bot.py function the Mini App calls ("Orders cores", MAP B7), in-process: it works while 🔒 Telegram admin is locked
(only "Open in chat" is refused then: it continues in Telegram). Switch `orders` (ADMIN_PANEL_ACTIONS); 📤 Deliver keeps
`deliver` (admin_panel's shop/unit/deliver).

Secrecy (owner, 9 Dec 2026: "Dont hide passwords in the admin panel"): the lists show what the customer filled in and
the delivered texts in full, passwords, serials and codes included (GET answers, never cached, no-store). Audit rows,
logs and the idem cache never carry customers' details, delivery texts, serials, notes or reasons (lengths only): each
answer that is cached is built from a whitelist. The sheet's cells still come only through its logged reveals
(shop/sheet/rows, shop/sheet/import/preview, shop/sheet/rereg/form; the fresh check stands in for the sheet password).
"""

import json
import logging
import re
import sqlite3

import admin_panel as ap
from admin_panel import PanelError, _j, route

logger = logging.getLogger(__name__)

# what the Mini App's Pending list uses (index.html drawAdminPending / openDeliver / deliveryTemplate); `info` is dropped
PENDING_KEYS = ("fid", "order_id", "item_id", "name", "unit", "addons", "user_id", "customer", "state", "date", "admin",
                "imd", "template", "via", "order_done", "title", "duration", "can_reask", "can_switch", "account_type",
                "asked_again", "can_edit", "can_change", "admin_note", "can_utd_push", "replaces")
KINDS = ("generic", "imd", "toolkit")   # bot._register_kind values with a detail form (✏️ Edit details / 🔀 Change)
_BUNDLE_CODE_RE = re.compile(r"was already sent \([^)]*\);")   # bot._change_item_needs_force quotes the bundle's code


def S():
    return ap.S


def can() -> dict:
    """What Orders may do now (ADMIN_PANEL_ACTIONS): orders = Pending's buttons, delivered / sheet = G14 / G15,
    deliver = 📤 Deliver and ✏️ the iMD serial (as in Work). Not part of ap._can()."""
    on = ap.shop_actions_on()
    return {"orders": "orders" in on, "delivered": "delivered" in on, "sheet": "sheet" in on, "deliver": "deliver" in on}


def _switch(action: str) -> None:
    if action not in ap.shop_actions_on():
        raise PanelError(404, "This action is switched off.", "off")


def _app(request):
    return request.app["application"]


def _row(fid):
    if isinstance(fid, bool) or not isinstance(fid, int) or not 0 < fid < 2 ** 62:
        return None
    return S().db_get_fulfilment(fid)


def _fid(data: dict) -> int:
    fid = data.get("fid")
    if isinstance(fid, bool) or not isinstance(fid, int) or not 0 < fid < 2 ** 62:
        ap._idem_drop(data)
        raise PanelError(400, "Invalid request.", "bad_request")
    return fid


def _bad(data: dict, text: str = "Invalid request."):
    ap._idem_drop(data)
    raise PanelError(400, text, "bad_request")


def _sent_line(line: str) -> str:
    """An add-on the customer already got, without its code: "🤖 Uptodate AI: already sent to the customer"."""
    head = str(line).split(":", 1)[0]
    return f"{head}: already sent to the customer (the code is in their chat)"


def _books_open() -> int:
    try:
        return len(S().db_admin_book_requests())
    except Exception:
        logger.exception("panel: book requests not counted")
        return 0


@route("shop/orders/pending", "GET")
async def api_orders_pending(request, sess):
    """Every unit waiting for delivery (bot.db_admin_pending, the Mini App's list): the keys the Mini App uses, what the
    customer filled in, in full (owner, 9 Dec 2026), `info` dropped; + books_open, can, locked."""
    items = []
    for it in S().db_admin_pending():
        row = {k: it.get(k) for k in PENDING_KEYS}
        row["fields"] = ap._plain_fields(it.get("fields"))
        row["prev_fields"] = ap._plain_fields(it.get("prev_fields"))
        row["addons_sent"] = [_sent_line(x) for x in it.get("addons_sent") or []]
        items.append(row)
    return _j({"ok": True, "items": items, "books_open": _books_open(), "can": can(), "locked": ap.tg_admin_locked()})


def _forms() -> dict:
    """{kind: {new: [[key, label]], renew: [...]}}: the account-detail fields the cores take, labelled as the lists are."""
    s = S()
    out = {}
    for kind in KINDS:
        out[kind] = {}
        for atype in ("new", "renew"):
            keys = s.REGISTER_FIELDS.get((kind, atype)) or []
            out[kind][atype] = [[k, (s.fulfilment_info_fields(json.dumps({k: "x"})) or [(k, "")])[0][0]] for k in keys]
    return out


def _kind(item_id: str) -> str:
    s = S()
    combo = s.parse_combo(item_id) if isinstance(item_id, str) else None
    k = s._register_kind(combo[0] if combo else item_id)
    return k if k in KINDS else ""


@route("shop/orders/unit/details", "POST")
async def api_orders_unit_details(request, sess):
    """{fid}: ✏️ Edit details' data (bot.admin_unit_details_core: the details in full + 🔀 Change subscription's part).
    A fresh check (the save needs one anyway), 60 a minute; never through the idem cache. Not audited: the list shows
    the same details (owner, 9 Dec 2026)."""
    _fresh_post(request, sess, "orders", "unit_details")
    data = await ap._body(request)
    fid = ap._int_id(data.get("fid"))
    status, payload = S().admin_unit_details_core(fid)
    if status != 200:
        raise PanelError(status if status in (400, 404) else 409, payload.get("error") or "Not found.",
                         "missing" if status == 404 else "bad_request")
    for p in payload.get("products") or []:
        p["kind"] = _kind(p.get("id"))
    payload["kind"] = _kind(payload.get("item_id") or "")
    payload["forms"] = _forms()
    return _j(payload)


def _finish(request, sess, data: dict, event: str, detail: dict, status: int, payload: dict, keep=("note",)):
    """The answer of a write: 200 → audited and cached; 404 / 409 → refused, `code` missing / changed (busy and
    needs_force kept), cached; 400 and 5xx → nothing was done: the idem is freed. Only the keys in `keep` (+ ok / error /
    code / field / busy / needs_force) leave; never details."""
    if status == 200:
        ap.audit(event, request, sess, detail)
        out = {"ok": True}
        for k in keep:
            if k in payload:
                out[k] = payload[k]
        return ap._done(data, out)
    out = {"ok": False, "error": str(payload.get("error") or "That didn't work.")[:500]}
    for k in ("field", "busy", "needs_force"):
        if payload.get(k):
            out[k] = payload[k]
    ap.audit(event, request, sess, {**detail, "result": status}, "refused")
    if status in (404, 409):
        out["code"] = "missing" if status == 404 else "changed"
        return ap._done(data, out, status)
    ap._idem_drop(data)
    out["code"] = "bad_request" if status == 400 else "failed"
    return _j(out, status if status in (400, 500, 502, 503) else 502)


def _scrub(text) -> str:
    """A core's text without the bundle's Telegram code ("… was already sent (CODE); the customer keeps it.")."""
    return _BUNDLE_CODE_RE.sub("was already sent;", str(text or ""))


def _safe_note(note: str, drop=("🎟",)) -> str:
    """A core's note for the page and the idem cache: lines that could quote a value (details, a held serial, the
    bundle's code) go."""
    lines = []
    for line in _scrub(note).split("\n"):
        if line.startswith(drop):
            lines.append("🎟 iMD serial(s) held for this order (still held).")
            continue
        lines.append(line)
    return "\n".join(lines)[:1500]


# --- ✏️ Edit details / 🔀 Change subscription ---------------------------------------------------------------------------

@route("shop/orders/unit/edit", "POST")
async def api_orders_unit_edit(request, sess):
    """{fid, account_type, fields, force, idem}: ✏️ Edit details as the admin (bot.edit_unit_details, actor "admin")."""
    data, replay = await ap._shop_action(request, sess, "orders", stepup=True)
    if replay is not None:
        return replay
    s = S()
    fid = _fid(data)
    fields, atype = data.get("fields"), data.get("account_type")
    if not isinstance(fields, dict) or not isinstance(atype, str) or len(json.dumps(fields)) > 4000:
        _bad(data)
    row = s.db_get_fulfilment(fid)
    old = s._unit_info(row[6]) if row else {}
    real = s.REGISTER_FIELDS.get(("generic", atype.lower())) or []   # the keys edit_unit_details takes for this type
    changed = sorted(k for k in real if k in fields and str(old.get(k) or "") != str(fields[k] or "").strip())
    if str(old.get("account_type") or "") != atype.lower():
        changed = ["account_type"] + changed
    forced = data.get("force") is True
    result = await s.edit_unit_details(_app(request), fid, "admin", atype, fields, force=forced)
    detail = {"fid": fid, "order": row[1] if row else None, "type": atype.lower()[:10], "changed": changed[:12] if result.get("ok") and result.get("changed") else [], "forced": forced}
    if not result.get("ok"):
        return _finish(request, sess, data, "orders_edit", detail, result.get("status") or 409, result)
    first = str(result.get("note") or "").split("\n")
    note = first[0] + "".join("\n" + x for x in first[1:] if x.startswith("🤖"))
    if result.get("changed"):
        note += "\nChanged: " + ", ".join(ln.split(":", 1)[0] for ln in result["changed"])
    return _finish(request, sess, data, "orders_edit", detail, 200,
                   {"note": note, "changed": len(result.get("changed") or [])}, keep=("note", "changed"))


@route("shop/orders/unit/change", "POST")
async def api_orders_unit_change(request, sess):
    """{fid, item_id, mode, details, ask_type, note, total, notify, force, idem}: 🔀 Change subscription
    (bot.change_unit_item, as the Mini App's /api/admin_change_unit_item)."""
    data, replay = await ap._shop_action(request, sess, "orders", stepup=True)
    if replay is not None:
        return replay
    s = S()
    fid = _fid(data)
    item = data.get("item_id")
    mode = data.get("mode") or "details"
    note = data.get("note")
    if not isinstance(item, str) or len(item) > 120 or mode not in ("details", "ask") \
            or not (note is None or isinstance(note, str)) or len(json.dumps(data.get("details"))) > 4000:
        _bad(data)
    total = data.get("total")
    if total == "":
        total = None
    row = s.db_get_fulfilment(fid)
    forced, notify = data.get("force") is True, data.get("notify", True) is not False
    result = await s.change_unit_item(_app(request), fid, item, mode, data.get("details"), data.get("ask_type") or "any",
                                      note, total, notify=notify, force=forced)
    detail = {"fid": fid, "order": row[1] if row else None, "from": row[3] if row else None, "to": item, "mode": mode,
              "total_set": total is not None, "notify": notify, "forced": forced}
    if not result.get("ok"):
        return _finish(request, sess, data, "orders_change", detail, result.get("status") or 409,
                       {**result, "error": _scrub(result.get("error"))})
    out = {"note": _safe_note(result.get("note")), "name": result.get("name"), "total": result.get("total"),
           "reached": result.get("reached")}
    return _finish(request, sess, data, "orders_change", detail, 200, out, keep=("note", "name", "total", "reached"))


# --- 🔁 Ask again / ↩️ Cancel re-ask ------------------------------------------------------------------------------------

@route("shop/orders/unit/reask", "POST")
async def api_orders_unit_reask(request, sess):
    """{fid, type: new|renew|any, note, force, idem}: 🔁 Ask again (bot.admin_reask_core)."""
    data, replay = await ap._shop_action(request, sess, "orders", stepup=True)
    if replay is not None:
        return replay
    fid = _fid(data)
    note, atype = data.get("note") or "", data.get("type") or "any"
    if not isinstance(note, str) or atype not in ("new", "renew", "any"):
        _bad(data)
    row = S().db_get_fulfilment(fid)
    forced = data.get("force") is True
    status, payload = await S().admin_reask_core(_app(request), {"fulfilment_id": fid, "type": atype, "note": note,
                                                                 "force": forced})
    detail = {"fid": fid, "order": row[1] if row else None, "type": atype, "note_len": len(note.strip()), "forced": forced,
              "reached": payload.get("reached") if status == 200 else None}
    return _finish(request, sess, data, "orders_reask", detail, status, payload, keep=("note", "reached"))


@route("shop/orders/unit/reask/cancel", "POST")
async def api_orders_unit_reask_cancel(request, sess):
    """{fid, idem}: ↩️ Cancel re-ask: the previous details come back (bot.admin_reask_core, action cancel)."""
    data, replay = await ap._shop_action(request, sess, "orders", stepup=True)
    if replay is not None:
        return replay
    fid = _fid(data)
    row = S().db_get_fulfilment(fid)
    status, payload = await S().admin_reask_core(_app(request), {"fulfilment_id": fid, "action": "cancel"})
    return _finish(request, sess, data, "orders_reask_cancel", {"fid": fid, "order": row[1] if row else None},
                   status, payload)


# --- 🤖 Send to @Utdreg_bot · 🔁 Retry automatic registration (iMD) --------------------------------------------------

@route("shop/orders/unit/utd", "POST")
async def api_orders_unit_utd(request, sess):
    """{fid, force, idem}: 🤖 Send to @Utdreg_bot by hand (bot.utd_push_unit)."""
    data, replay = await ap._shop_action(request, sess, "orders", stepup=True)
    if replay is not None:
        return replay
    fid = _fid(data)
    row = S().db_get_fulfilment(fid)
    forced = data.get("force") is True
    result = await S().utd_push_unit(fid, force=forced)
    detail = {"fid": fid, "order": row[1] if row else None, "how": result.get("how"), "forced": forced}
    return _finish(request, sess, data, "orders_utd_push", detail, 200 if result.get("ok") else (result.get("status") or 409),
                   result, keep=("note", "how"))


@route("shop/orders/unit/imd_retry", "POST")
async def api_orders_unit_imd_retry(request, sess):
    """{fid, idem}: 🔁 Retry automatic registration of an iMD unit (bot.admin_chat_action_core "imdretry")."""
    data, replay = await ap._shop_action(request, sess, "orders", stepup=True)
    if replay is not None:
        return replay
    fid = _fid(data)
    row = S().db_get_fulfilment(fid)
    status, payload = await S().admin_chat_action_core(_app(request), "imdretry", fid)
    if status == 200:
        payload = {**payload, "note": payload.get("message") or "Started."}
    return _finish(request, sess, data, "orders_imd_retry", {"fid": fid, "order": row[1] if row else None}, status, payload)


# --- 💬 Open in chat (continues in Telegram) -----------------------------------------------------------------------------

@route("shop/orders/chat", "POST")
async def api_orders_chat(request, sess):
    """{action: deliver|editdeliv, id, idem}: the chat button's prompt goes to the owner's Telegram chat
    (bot.admin_chat_action_core). No fresh check (nothing is changed); refused while 🔒 Telegram admin is locked."""
    data = await ap._body(request)
    action = data.get("action")
    if action not in ("deliver", "editdeliv"):
        raise PanelError(400, "Invalid request.", "bad_request")
    data, replay = await ap._shop_action(request, sess, "orders" if action == "deliver" else "delivered", data=data)
    if replay is not None:
        return replay
    ident = data.get("id")
    if isinstance(ident, bool) or not isinstance(ident, int) or not 0 < ident < 2 ** 62:
        _bad(data)
    if ap.tg_admin_locked():
        ap._idem_drop(data)
        raise PanelError(409, "Telegram admin is locked: unlock it in Security to continue there.", "locked")
    status, payload = await S().admin_chat_action_core(_app(request), action, ident)
    if status == 200:
        payload = {"note": "Sent to your Telegram chat: continue there."}
    return _finish(request, sess, data, "orders_open_chat", {"action": action, "id": ident}, status, payload)


# --- 📝 Note · 🗑 Delete order -----------------------------------------------------------------------------------------

@route("shop/orders/note", "POST")
async def api_orders_note(request, sess):
    """{order_id, note, idem}: 📝 the admin's note on an order (empty clears it), like /api/admin_order_note. No fresh
    check (like ticket answers). The note's text is never audited or cached (its length only)."""
    data, replay = await ap._shop_action(request, sess, "orders")
    if replay is not None:
        return replay
    s = S()
    oid, note = data.get("order_id"), data.get("note")
    if isinstance(oid, bool) or not isinstance(oid, int) or not 0 < oid < 2 ** 62 or not (note is None or isinstance(note, str)):
        _bad(data)
    note = (note or "").strip()
    if len(note) > s.ADMIN_NOTE_MAX:
        _bad(data, f"The note is {len(note)} characters; it can be at most {s.ADMIN_NOTE_MAX}.")
    if not s.db_set_admin_note(oid, note):
        return _finish(request, sess, data, "orders_note", {"order": oid, "note_len": len(note)}, 404,
                       {"error": f"Order #{oid} no longer exists."})
    return _finish(request, sess, data, "orders_note", {"order": oid, "note_len": len(note)}, 200,
                   {"note": f"📝 Note saved on order #{oid}." if note else f"Note cleared on order #{oid}.",
                    "saved": bool(note)}, keep=("note", "saved"))


def _pending_units(order_id: int) -> int:
    return sum(1 for r in S().db_all_pending_items() if r[1] == order_id)


@route("shop/orders/delete", "POST")
async def api_orders_delete(request, sess):
    """{order_id, expect_units, idem}: 🗑 Delete order completely (the customer isn't told; bot.admin_delete_order_core).
    409 changed when the order no longer has the expect_units pending units the page showed."""
    data, replay = await ap._shop_action(request, sess, "orders", stepup=True)
    if replay is not None:
        return replay
    oid, expect = data.get("order_id"), data.get("expect_units")
    if isinstance(oid, bool) or not isinstance(oid, int) or not 0 < oid < 2 ** 62 \
            or isinstance(expect, bool) or not isinstance(expect, int) or expect < 1:
        _bad(data)
    s = S()
    conn = sqlite3.connect(s.DB_PATH)
    try:
        delivered = conn.execute("SELECT COUNT(*) FROM fulfilment WHERE order_id = ? AND state = 'delivered'", (oid,)).fetchone()[0]
    finally:
        conn.close()
    units = _pending_units(oid)
    detail = {"order": oid, "units": units, "delivered": delivered}
    if not s.db_get_order(oid):
        return _finish(request, sess, data, "orders_delete", detail, 404, {"error": "That order no longer exists."})
    if units != expect:
        return _finish(request, sess, data, "orders_delete", detail, 409, {"error": (
            f"Order #{oid} changed meanwhile (it now has {units} item(s) waiting). Check it again before deleting.")})
    status, payload = await s.admin_delete_order_core(_app(request), oid, by="admin · admin panel")   # no await inside
    return _finish(request, sess, data, "orders_delete", detail, status, payload)


# --- 🗑 Deleted orders · ♻️ Restore (owner, 20 Dec 2026: "Show deleted orders as well", kept forever) -------------------

@route("shop/orders/deleted", "GET")
async def api_orders_deleted(request, sess):
    """?q= (an order number, or text): every deleted order whose copy was kept (bot.db_deleted_orders), newest first.
    Order, customer, coworker, items, total, status, when and by whom; no account details."""
    q = request.query.get("q", "")
    if len(q) > 64:
        raise PanelError(400, "Search is too long.", "bad_request")
    items, total = S().db_deleted_orders(q)
    return _j({"ok": True, "items": items, "total": total, "can": can()})


@route("shop/orders/restore", "POST")
async def api_orders_restore(request, sess):
    """{order_id, idem}: ♻️ Restore a deleted order from its saved copy (bot.admin_restore_order_core, as /restoreorder).
    Refused (409) when the number is in use again or the order was a 🔁 registration again."""
    data, replay = await ap._shop_action(request, sess, "orders", stepup=True)
    if replay is not None:
        return replay
    oid = data.get("order_id")
    if isinstance(oid, bool) or not isinstance(oid, int) or not 0 < oid < 2 ** 62:
        _bad(data)
    status, payload = S().admin_restore_order_core(oid)
    return _finish(request, sess, data, "orders_restore", {"order": oid}, status, payload)


# === Delivered (G14) ======================================================================================================
# Every delivered subscription (bot.db_admin_delivered, the Mini App's Delivered tab), the text and the 🔒 iMD serial in
# full (owner, 9 Dec 2026). Switch `delivered`.

DELIVERED_KEYS = ("fid", "order_id", "item_id", "name", "user_id", "customer", "date", "delivery_id", "admin", "deleted",
                  "serial", "admin_note", "via", "transfer", "can_transfer", "rereg_open", "rereg", "can_reregister",
                  "can_delete")


def _did(data: dict) -> int:
    did = data.get("delivery_id")
    if isinstance(did, bool) or not isinstance(did, int) or not 0 < did < 2 ** 62:
        ap._idem_drop(data)
        raise PanelError(400, "Invalid request.", "bad_request")
    return did


def _delivery(did: int):
    """(order_id, user_id, item_id) of a delivery, or None."""
    conn = sqlite3.connect(S().DB_PATH)
    try:
        return conn.execute("SELECT order_id, user_id, item_id FROM deliveries WHERE id = ?", (did,)).fetchone()
    finally:
        conn.close()


def _fresh_post(request, sess, switch: str, bucket: str) -> None:
    """A read-only POST (a preview, a form): the switch, a fresh check, 60 a minute; never cached."""
    _switch(switch)
    ap._need_stepup(sess, ap.SHOP_STEPUP_SECONDS)
    if not S()._web_rate(f"apanel:{bucket}:{sess['id']}", 60, 60):
        raise PanelError(429, "Too many requests. Wait a minute.", "rate")


def _refused(status: int, payload: dict):
    """A read-only route's refusal (never cached): the core's words, code missing / changed / bad_request."""
    code = "missing" if status == 404 else "changed" if status == 409 else "bad_request" if status in (400, 403) else "failed"
    return _j({"ok": False, "error": str(payload.get("error") or "That didn't work.")[:500], "code": code},
              status if status in (400, 403, 404, 409, 502, 503) else 502)


@route("shop/delivered", "GET")
async def api_delivered(request, sess):
    """?q=&offset=: every delivered subscription, newest first (bot.db_admin_delivered: search by "#12", name,
    customer, ID, the text, a coworker, "admin", "deleted" / 🗑). The delivered text and the 🔒 iMD serial are in full
    (owner, 9 Dec 2026: "Dont hide passwords in the admin panel"), so the search runs on the full text like the Mini
    App's. + total, deleted_total, can, locked. Switch `delivered`; 60 a minute; never cached."""
    _switch("delivered")
    if not S()._web_rate(f"apanel:delivered:{sess['id']}", 60, 60):
        raise PanelError(429, "Too many requests. Wait a minute.", "rate")
    q = request.query.get("q", "")
    if len(q) > 100:
        raise PanelError(400, "Search is too long.", "bad_request")
    try:
        offset = max(0, min(int(request.query.get("offset", "0")), 10 ** 6))
    except ValueError:
        offset = 0
    s = S()
    rows, total = s.db_admin_delivered(q, offset)
    items = []
    for it in rows:
        row = {k: it.get(k) for k in DELIVERED_KEYS}
        row["text"] = it.get("text") or ""
        row["has_text"] = bool(it.get("text"))
        items.append(row)
    return _j({"ok": True, "items": items, "total": total, "offset": offset,
               "deleted_total": len(s.db_deleted_delivery_ids()), "can": can(), "locked": ap.tg_admin_locked()})


def _pop_edit_wait(request, did: int) -> None:
    """The owner had tapped ✏️ Edit / 💬 In chat for this delivery in Telegram: that wait (and a typed text waiting for
    "notify?") ends, so a later Telegram reply can't overwrite what the panel saved."""
    ap._pop_waiting(request, "awaiting_edit_delivery", did)
    try:
        ud = request.app["application"].user_data[ap._admin_id()]
        if ud.get("awaiting_edit_delivery_notify") == did:
            ud.pop("awaiting_edit_delivery_notify", None)
            ud.pop("edit_delivery_new_text", None)
    except Exception:
        logger.exception("panel: the Telegram edit prompt couldn't be cleared")


@route("shop/delivered/edit", "POST")
async def api_delivered_edit(request, sess):
    """{delivery_id, text, notify, idem}: ✏️ Edit what was delivered (bot.admin_edit_delivery_core); notify tells the
    customer. Never cached or audited: the text (its length only)."""
    data, replay = await ap._shop_action(request, sess, "delivered", stepup=True)
    if replay is not None:
        return replay
    did = _did(data)
    text, notify = data.get("text"), data.get("notify")
    if not isinstance(text, str) or not isinstance(notify, bool):
        _bad(data)
    d = _delivery(did)
    status, payload = await S().admin_edit_delivery_core(_app(request), did, text, notify)
    detail = {"delivery": did, "order": d[0] if d else None, "text_len": len(text.strip()), "notify": notify}
    if status == 200:
        _pop_edit_wait(request, did)
    return _finish(request, sess, data, "delivered_edit", detail, status, payload)   # `text` never leaves


@route("shop/delivered/delete", "POST")
async def api_delivered_delete(request, sess):
    """{delivery_id, reason, notify, restore, idem}: 🗑 Delete (a reason of 3–500 characters, notify off by default) /
    ♻️ Restore (bot.admin_delete_delivery_core). The reason is never audited, cached or logged (its length only)."""
    data, replay = await ap._shop_action(request, sess, "delivered", stepup=True)
    if replay is not None:
        return replay
    did = _did(data)
    restore, notify, reason = data.get("restore", False), data.get("notify"), data.get("reason", "")
    if not isinstance(restore, bool) or not isinstance(notify, bool) or not isinstance(reason or "", str):
        _bad(data)
    reason = " ".join((reason or "").split())
    d = _delivery(did)
    status, payload = await S().admin_delete_delivery_core(
        _app(request), ap._admin_id(), {"delivery_id": did, "reason": reason, "restore": restore, "notify": notify})
    detail = {"delivery": did, "order": d[0] if d else None, "reason_len": 0 if restore else len(reason),
              "notify": False if restore else notify}
    out = {**payload}
    if status == 200:   # the date, never the reason
        out["deleted"] = {"at": payload["deleted"]["at"]} if payload.get("deleted") else None
    return _finish(request, sess, data, "delivered_restore" if restore else "delivered_delete", detail, status, out,
                   keep=("note", "deleted"))


@route("shop/delivered/transfer/preview", "POST")
async def api_delivered_transfer_preview(request, sess):
    """{delivery_id, customer}: 🔁 Transfer's preview: who the typed ID / @username / t.me link is and what would move
    (bot.admin_transfer_delivery_core, preview). Nothing changes; never cached."""
    _fresh_post(request, sess, "delivered", "trprev")
    data = await ap._body(request)
    did, who = ap._int_id(data.get("delivery_id")), data.get("customer")
    if not isinstance(who, str) or not who.strip() or len(who) > 100:
        raise PanelError(400, "Type the customer's Telegram ID or @username.", "bad_request")
    status, payload = await S().admin_transfer_delivery_core(_app(request), {"delivery_id": did, "customer": who,
                                                                            "preview": True})
    if status != 200:
        return _refused(status, payload)
    return _j({"ok": True, **{k: payload.get(k) for k in ("to", "from", "kind", "moves_order", "order_id", "name")}})


@route("shop/delivered/transfer", "POST")
async def api_delivered_transfer(request, sess):
    """{delivery_id, customer (the previewed Telegram ID), from (the customer the page showed), notify_new, notify_old,
    idem}: 🔁 Transfer a delivered subscription to another customer (bot.admin_transfer_delivery_core; 409 changed when
    it belongs to someone other than `from` by now, checked under the unit's lock)."""
    data, replay = await ap._shop_action(request, sess, "delivered", stepup=True)
    if replay is not None:
        return replay
    did, who = _did(data), data.get("customer")
    nnew, nold, frm = data.get("notify_new"), data.get("notify_old"), data.get("from")
    if not isinstance(who, str) or not re.fullmatch(r"\d{1,15}", who) or not isinstance(nnew, bool) \
            or not isinstance(nold, bool) or isinstance(frm, bool) or not isinstance(frm, int) or not 0 <= frm < 2 ** 62:
        _bad(data)
    d = _delivery(did)
    status, payload = await S().admin_transfer_delivery_core(_app(request), {
        "delivery_id": did, "customer": who, "notify_new": nnew, "notify_old": nold}, expect_from=frm)
    detail = {"delivery": did, "order": d[0] if d else None, "from": d[1] if d else None, "to": int(who),
              "moves_order": payload.get("moves_order") if status == 200 else None, "notify_new": nnew,
              "notify_old": nold}
    return _finish(request, sess, data, "delivered_transfer", detail, status, payload, keep=("note", "moves_order"))


# --- 📑 Fill missing sheet rows (owner, 12 Dec 2026) ---------------------------------------------------------------------
# bot.sheet_backfill_preview / sheet_backfill_apply: the delivered units whose row isn't in the delivered sheet get the row
# a new delivery gets, through the same outbox. The page sees order #, product, login, delivered day and tab: never the
# row's password, serial or access (column G / H stay in the server).

SHEETFILL_KEYS = ("id", "order_id", "product", "login", "delivered", "tab")
SHEETFILL_MAX = 5000


def _sheetfill_out(prev: dict) -> dict:
    return {"missing": [{k: m.get(k) for k in SHEETFILL_KEYS} for m in prev["missing"]],
            "skipped": [{k: m.get(k) for k in ("id", "order_id", "product", "login", "reason")} for m in prev["skipped"]]}


@route("shop/delivered/sheetfill/preview", "POST")
async def api_delivered_sheetfill_preview(request, sess):
    """📑 Fill missing sheet rows' list (bot.sheet_backfill_preview): what would be added and what is left out, with the
    reason. Reads the sheet, writes nothing; the switch `delivered`, a fresh check; never cached. 503 when the sheet isn't
    connected or can't be read."""
    _fresh_post(request, sess, "delivered", "sheetfill")
    prev = await S().sheet_backfill_preview()
    if not prev["ok"]:
        return _j({"ok": False, "error": prev["error"], "code": "failed"}, 503)
    return _j({"ok": True, **_sheetfill_out(prev)})


@route("shop/delivered/sheetfill", "POST")
async def api_delivered_sheetfill(request, sess):
    """{expect: [the delivery ids the page listed], idem}: ➕ queue their rows (bot.sheet_backfill_apply: a fresh look at
    the sheet, 409 changed when the list isn't `expect` any more, each unit at most once ever). Audit `sheet_backfill
    {count, orders}`."""
    data, replay = await ap._shop_action(request, sess, "delivered", stepup=True)
    if replay is not None:
        return replay
    expect = data.get("expect")
    if not isinstance(expect, list) or not expect or len(expect) > SHEETFILL_MAX \
            or not all(not isinstance(x, bool) and isinstance(x, int) and 0 < x < 2 ** 62 for x in expect) \
            or len(set(expect)) != len(expect):
        _bad(data)
    status, payload = await S().sheet_backfill_apply(expect)
    if status == 503:
        ap._idem_drop(data)
        ap.audit("sheet_backfill", request, sess, {"count": 0, "orders": [], "result": 503}, "refused")
        return _j({"ok": False, "error": payload.get("error"), "code": "failed"}, 503)
    detail = {"count": payload.get("added", 0), "orders": payload.get("orders", [])} if status == 200 else \
        {"count": 0, "orders": [], "expected": len(expect)}
    n = payload.get("added", 0)
    payload = {**payload, "note": (f"📑 {n} row{'s' if n != 1 else ''} queued for the sheet (pink, at the bottom); they "
                                   "appear within a minute." if n else "Nothing to add: they're all in the sheet already.")}
    return _finish(request, sess, data, "sheet_backfill", detail, status, payload, keep=("note", "added", "orders"))


def _rereg_data(data: dict) -> dict:
    """The core's `replaces` for the panel's routes: a delivery here; a sheet row in 📑 Excel (G15)."""
    return {"delivery_id": data.get("delivery_id")}


@route("shop/delivered/rereg/form", "POST")
async def api_delivered_rereg_form(request, sess):
    """{delivery_id}: 🔁 Register again's form (bot.admin_replacement_core, action form): what it replaces (the old login,
    never its password), the products it can become, the account-detail fields per kind. A reveal (the old details
    prefill the form): fresh check, 30 per 5 minutes, audited; never cached."""
    _switch("delivered")
    ap._reveal_allowed(request, sess)
    data = await ap._body(request)
    did = ap._int_id(data.get("delivery_id"))
    status, payload = await S().admin_replacement_core(_app(request), {"action": "form", "replaces": _rereg_data(data)})
    if status != 200:
        return _refused(status, payload)
    ap.audit("shop_reveal", request, sess, {"what": "rereg_form", "delivery": did})
    products = [{**{k: p.get(k) for k in ("id", "name", "details", "addon")}, "kind": _kind(p.get("id"))}
                for p in payload.get("products") or []]
    return _j({"ok": True, "replace": payload.get("replace"), "products": products, "forms": _forms()})


@route("shop/delivered/rereg", "POST")
async def api_delivered_rereg(request, sess):
    """{delivery_id, item_id, details, dates: keep|fresh, notify, idem}: 🔁 Register again — the carrier order (a 🧾
    admin order, total 0, "🔁 replaces #N") that overwrites the old login once delivered (bot.admin_replacement_core).
    The details are never cached or audited."""
    data, replay = await ap._shop_action(request, sess, "delivered", stepup=True)
    if replay is not None:
        return replay
    did = _did(data)
    item, dates, notify, details = data.get("item_id"), data.get("dates", "keep"), data.get("notify"), data.get("details")
    if not isinstance(item, str) or len(item) > 120 or dates not in ("keep", "fresh") or not isinstance(notify, bool) \
            or not (details is None or isinstance(details, dict)) or len(json.dumps(details)) > 4000:
        _bad(data)
    d = _delivery(did)
    status, payload = await S().admin_replacement_core(_app(request), {
        "replaces": _rereg_data(data), "item_id": item, "details": details, "dates": dates, "notify": notify})
    detail = {"delivery": did, "order": d[0] if d else None, "carrier": payload.get("order_id") if status == 200 else None,
              "item": item, "dates": dates, "notify": notify}
    if status >= 500:
        # the carrier (or its replacements row) may already be saved: never "try again" on this idem, never str(exc)
        ap.audit("rereg_create", request, sess, {**detail, "result": status}, "refused")
        return ap._done(data, {"ok": False, "error": "Something went wrong — check Pending before trying again.",
                               "code": "failed"}, 502)
    if status == 200:
        payload = {**payload, "note": f"🔁 Registering again · {payload.get('name')} · Order #{payload.get('order_id')}"
                                      + (" · delivered" if payload.get("state") == "delivered" else " · in Pending")}
    return _finish(request, sess, data, "rereg_create", detail, status, payload, keep=("note", "order_id", "state"))


# === 📑 Excel (G15) =======================================================================================================
# The delivered-subscriptions Google Sheet (delivered_sheet.py) as the Mini App's 📑 Excel shows it, through the same core
# (bot.admin_sheet_core, admin_replacement_core / admin_replacement_retarget_core with sheet_authed=True). Switch `sheet`.
# The panel's fresh check (≤ 15 min) replaces the sheet password for reading and editing; the rows come in full (the
# forms send the row "as shown" back for the cores' compare), so every answer carrying cells is a logged reveal and none
# is cached. Only 📥 .xlsx asks the sheet password (the file is locked with it); it is never logged, audited, cached or
# echoed. Audit details: tab, row number, counts, column letters, ids — never a cell, a username, a password, an email.

TAB_KEYS = ("main", "imd")
SHEET_FAILED = ("Something went wrong with the sheet — check it (and the customer's subscriptions), then close and "
                "reopen this form before trying again.")


def _item_label(item: str) -> str:
    """A product for the audit: a MENU id, else "(sheet name)" (an import can keep the sheet's own A · B as its name)."""
    return item if item in S().MENU else "(sheet name)"


def _tab(data: dict) -> str:
    t = data.get("tab")
    if t not in TAB_KEYS:
        _bad(data)
    return t


def _cells(data: dict, v, exact: bool = False) -> list:
    """A row's cells from the page: a list of at most 13 strings (13 exactly for an edit / `expect`)."""
    s = S()
    if not isinstance(v, list) or len(v) > len(s.dsheet.HEADER) or (exact and len(v) != len(s.dsheet.HEADER)) \
            or not all(isinstance(c, str) and len(c) <= 2000 for c in v):
        _bad(data)
    return v


def _row_n(data: dict) -> int:
    n = data.get("n")
    if isinstance(n, bool) or not isinstance(n, int) or not 2 <= n < 10 ** 6:
        _bad(data)
    return n


def _sheet_on() -> None:
    _switch("sheet")


def _scrub_names(text) -> str:
    """A core's refusal for the idem cache / audit: no @username, no customer label in brackets."""
    t = str(text or "")
    if t.startswith("Already added for this customer"):
        return "Already added for this customer."
    return re.sub(r"@[A-Za-z0-9_]{2,40}", "@…", t)[:500]


def _sheet_finish(request, sess, data: dict, event: str, detail: dict, status: int, payload: dict, ok_out: dict):
    """The answer of a 📑 write. 200 → audited, `ok_out` (whitelisted) cached; 404 / 409 → refused and cached (names
    scrubbed); 400 / 503 (nothing done) → the idem is freed; another 5xx may come after something was written → cached
    with a fixed text, never the exception."""
    if status == 200:
        ap.audit(event, request, sess, detail)
        return ap._done(data, {"ok": True, **ok_out})
    if status >= 500 and status != 503:
        ap.audit(event, request, sess, {**detail, "result": status}, "refused")
        return ap._done(data, {"ok": False, "error": SHEET_FAILED, "code": "failed"}, 502)
    err = _scrub_names(payload.get("error")) if status in (404, 409) else payload.get("error")   # only what is cached
    return _finish(request, sess, data, event, detail, status, {"error": err})


async def _deleted_now(data: dict, key: str, n: int):
    """Column N of row n as the sheet has it now ('' = not deleted; None = no such row). A Google failure here means
    nothing was written yet: 502, the idem freed."""
    s = S()
    if not s.dsheet.configured():
        ap._idem_drop(data)
        raise PanelError(503, s.dsheet.not_configured_reason(), "failed")
    try:
        rows = await s.dsheet.read_tab(s.dsheet.IMD_TAB if key == "imd" else s.dsheet.MAIN_TAB, wide=True)
    except Exception:
        logger.exception("panel: the sheet couldn't be read")
        ap._idem_drop(data)
        raise PanelError(502, "Couldn't reach the Google Sheet. Try again in a minute.", "failed")
    if n > len(rows):
        return None
    return s.dsheet.deleted_text(rows[n - 1])


def _frozen(request, sess, data, event, detail, n):
    """🗑 A row marked DELETED in column N is frozen: not added to anyone's subscriptions, not registered again, not
    written over by 📌 (restore the subscription first). Refused 409 changed, cached."""
    return _finish(request, sess, data, event, detail, 409, {"error": (
        f"Row {n} is marked 🗑 DELETED in the sheet (column N): restore that subscription first. Search again.")})


@route("shop/sheet/state", "GET")
async def api_sheet_state(request, sess):
    """📑 Whether the sheet is connected (why not), rows waiting in the outbox, whether a sheet password is set (only the
    .xlsx needs it), can, locked. No rows."""
    s = S()
    on = s.dsheet.configured()
    try:
        waiting = s.dsheet.pending_count(s.DB_PATH)
    except Exception:
        waiting = 0
    return _j({"ok": True, "connected": on, "why": "" if on else s.dsheet.not_configured_reason(), "waiting": waiting,
               "password_set": bool(s.db_get_meta("delivered_sheet_password")), "can": can(), "locked": ap.tg_admin_locked()})


def _sheet_read(request, sess, bucket: str) -> None:
    """A read that returns cells: switch `sheet`, a fresh check, 60 a minute (searches are typed); audited by the caller
    as a reveal; never cached."""
    _sheet_on()
    ap._need_stepup(sess, ap.SHOP_STEPUP_SECONDS)
    if not S()._web_rate(f"apanel:{bucket}:{sess['id']}", 60, 60):
        raise PanelError(429, "Too many requests. Wait a minute.", "rate")


@route("shop/sheet/rows", "POST")
async def api_sheet_rows(request, sess):
    """{tab: main|imd, q}: the tab's rows, newest 300 first, in full (bot.admin_sheet_core "rows": cells A–M, `deleted`
    = column N, what was added to customers' subscriptions from each row, the orphaned imports, the 🔁 registrations
    waiting for their row). A logged reveal (`shop_reveal {what: sheet_rows, tab, rows, q_len}`: never the search text):
    every search is audited, so no unaudited call can probe what the cells hold. POST so the search is never in a URL."""
    _sheet_read(request, sess, "sheetrows")
    data = await ap._body(request)
    tab, q = data.get("tab"), data.get("q", "")
    if tab not in TAB_KEYS or not isinstance(q, str) or len(q) > 100:
        raise PanelError(400, "Invalid request.", "bad_request")
    status, payload = await S().admin_sheet_core(_app(request), "rows", {"tab": tab, "q": q})
    if status != 200:
        if status == 503:
            return _refused(503, payload)
        return _j({"ok": False, "error": "Couldn't reach the Google Sheet. Try again in a minute.", "code": "failed"}, 502)
    users = {x["delivery_id"]: x["user_id"] for lst in S().db_sheet_imports().values() for x in lst}
    for r in payload["rows"]:
        for x in r["imported"]:
            x["user_id"] = users.get(x["delivery_id"])
    for x in payload["orphans"]:
        x["user_id"] = users.get(x["delivery_id"])
    ap.audit("shop_reveal", request, sess, {"what": "sheet_rows", "tab": tab, "rows": len(payload["rows"]),
                                            "q_len": len(q.strip())})
    return _j({**payload, "tab_key": tab, "can": can()})


@route("shop/sheet/add", "POST")
async def api_sheet_add(request, sess):
    """{tab, cells: [A…M], idem}: ➕ a row at the bottom of the tab (bot.admin_sheet_core "add"; E worked out from B + D
    when empty). Audit `sheet_add {tab, n}`; the cells are never cached or audited."""
    data, replay = await ap._shop_action(request, sess, "sheet", stepup=True)
    if replay is not None:
        return replay
    tab = _tab(data)
    cells = _cells(data, data.get("cells"))
    status, payload = await S().admin_sheet_core(_app(request), "add", {"tab": tab, "cells": cells})
    n = payload.get("n") if status == 200 else None
    return _sheet_finish(request, sess, data, "sheet_add", {"tab": tab, "n": n}, status, payload,
                         {"n": n, "note": f"✅ Added as row {n}." if n else "✅ Added to the sheet."})


@route("shop/sheet/edit", "POST")
async def api_sheet_edit(request, sess):
    """{tab, n, cells: [A…M], expect: the row as shown, deleted: whether it was shown 🗑 DELETED, idem}: ✏️ only the
    changed cells are written (bot.admin_sheet_core "edit": 409 when the row in the sheet isn't `expect` any more;
    the imports' sheet_ref follow). Also 409 when column N changed since (deleted ↔ not). Audit `sheet_edit {tab, n,
    cols: [letters]}`."""
    data, replay = await ap._shop_action(request, sess, "sheet", stepup=True)
    if replay is not None:
        return replay
    tab, n = _tab(data), _row_n(data)
    cells, expect = _cells(data, data.get("cells"), exact=True), _cells(data, data.get("expect"))
    shown = data.get("deleted")
    if not isinstance(shown, bool):
        _bad(data)
    detail = {"tab": tab, "n": n, "cols": []}
    now = await _deleted_now(data, tab, n)
    if now is not None and bool(now) != shown:
        return _finish(request, sess, data, "sheet_edit", detail, 409, {"error": (
            f"Not saved: row {n} was {'marked 🗑 DELETED' if now else 'restored'} in the sheet since you opened it. Search again.")})
    status, payload = await S().admin_sheet_core(_app(request), "edit", {"tab": tab, "n": n, "cells": cells, "expect": expect})
    changed = [c for c in payload.get("changed") or [] if isinstance(c, str) and len(c) == 1] if status == 200 else []
    detail["cols"] = changed
    return _sheet_finish(request, sess, data, "sheet_edit", detail, status, payload, {
        "n": n, "changed": changed, "note": (f"✅ Row {n} saved (column{'s' if len(changed) > 1 else ''} {', '.join(changed)})."
                                             if changed else "Nothing changed.")})


@route("shop/sheet/import/preview", "POST")
async def api_sheet_import_preview(request, sess):
    """{tab, n, expect, customer?, item_id?}: ➕ Add to delivered subscriptions' form (bot.admin_sheet_core
    "import_preview": the customer resolved, the product, the message prefilled from the row). A logged reveal
    (`shop_reveal {what: sheet_import, tab, n}`); never cached."""
    _sheet_read(request, sess, "sheetprev")
    data = await ap._body(request)
    tab, n = data.get("tab"), data.get("n")
    if tab not in TAB_KEYS or isinstance(n, bool) or not isinstance(n, int) or not 2 <= n < 10 ** 6 \
            or not isinstance(data.get("expect"), list) or len(data["expect"]) > 13 \
            or not all(isinstance(c, str) and len(c) <= 2000 for c in data["expect"]) \
            or not (data.get("customer") is None or (isinstance(data["customer"], str) and len(data["customer"]) <= 100)) \
            or not (data.get("item_id") is None or (isinstance(data["item_id"], str) and len(data["item_id"]) <= 300)):
        raise PanelError(400, "Invalid request.", "bad_request")
    body = {"tab": tab, "n": n, "expect": data["expect"]}
    for k in ("customer", "item_id"):
        if data.get(k) is not None:
            body[k] = data[k]
    try:
        status, payload = await S().admin_sheet_core(_app(request), "import_preview", body)
    except Exception:
        logger.exception("panel: sheet import preview failed")
        status, payload = 502, {}
    if status != 200:
        if status >= 500 and status != 503:
            return _j({"ok": False, "error": "Couldn't reach the Google Sheet. Try again in a minute.", "code": "failed"}, 502)
        return _refused(status, payload)
    ap.audit("shop_reveal", request, sess, {"what": "sheet_import", "tab": tab, "n": n})
    return _j(payload)


@route("shop/sheet/import", "POST")
async def api_sheet_import(request, sess):
    """{tab, n, expect, customer, item_id, text, notify, idem}: ➕ the row as a delivered subscription of that customer
    (bot.admin_sheet_core "import": only a deliveries row; 409 when the row changed or was already added for them;
    notify must be true / false). Refused (409) on a 🗑 DELETED row. Audit `sheet_import {tab, n, delivery, user, item,
    notify, text_len}`; the answer names no one (cached)."""
    data, replay = await ap._shop_action(request, sess, "sheet", stepup=True)
    if replay is not None:
        return replay
    tab, n = _tab(data), _row_n(data)
    expect = _cells(data, data.get("expect"))
    who, item, text, notify = data.get("customer"), data.get("item_id"), data.get("text"), data.get("notify")
    if not isinstance(who, str) or len(who) > 100 or not isinstance(item, str) or len(item) > 300 \
            or not isinstance(text, str) or len(text) > 3500 or not isinstance(notify, bool):
        _bad(data)
    detail = {"tab": tab, "n": n, "delivery": None, "user": None, "item": _item_label(item), "notify": notify,
              "text_len": len(text.strip())}
    if await _deleted_now(data, tab, n):
        return _frozen(request, sess, data, "sheet_import", detail, n)
    status, payload = await S().admin_sheet_core(_app(request), "import", {
        "tab": tab, "n": n, "expect": expect, "customer": who, "item_id": item, "text": text, "notify": notify})
    note = ""
    if status == 200:
        did = payload.get("delivery_id")
        d = _delivery(did) if isinstance(did, int) else None
        detail.update(delivery=did, user=d[1] if d else None)
        label = str(payload.get("customer") or "")
        note = str(payload.get("note") or "")
        note = note.replace(f"{label}'s", "the customer's") if label else note
        note = _scrub_names(note)
    return _sheet_finish(request, sess, data, "sheet_import", detail, status, payload,
                         {"delivery_id": payload.get("delivery_id"), "note": "✅ " + note})


@route("shop/sheet/unimport", "POST")
async def api_sheet_unimport(request, sess):
    """{delivery_id, idem}: ↩️ Undo an add (bot.admin_sheet_core "unimport": only a subscription added from the sheet;
    404 when it isn't one or is gone already). The sheet row stays. Audit `sheet_unimport {delivery}`."""
    data, replay = await ap._shop_action(request, sess, "sheet", stepup=True)
    if replay is not None:
        return replay
    did = _did(data)
    status, payload = await S().admin_sheet_core(_app(request), "unimport", {"delivery_id": did})
    return _sheet_finish(request, sess, data, "sheet_unimport", {"delivery": did}, status, payload,
                         {"note": "↩️ Removed from their subscriptions. The sheet row stays as it is."})


def _sheet_target(data: dict) -> dict:
    return {"sheet": {"tab": data["tab"], "n": data["n"], "expect": data["expect"]}}


@route("shop/sheet/rereg/form", "POST")
async def api_sheet_rereg_form(request, sess):
    """{tab, n, expect}: 🔁 Register again's form for a row (bot.admin_replacement_core, action form, sheet_authed: the
    fresh check stands in for the sheet password). A reveal (`shop_reveal {what: rereg_form, tab, n}`; fresh check,
    30 per 5 minutes); never cached."""
    _sheet_on()
    ap._reveal_allowed(request, sess)
    data = await ap._body(request)
    tab, n = data.get("tab"), data.get("n")
    if tab not in TAB_KEYS or isinstance(n, bool) or not isinstance(n, int) or not 2 <= n < 10 ** 6 \
            or not isinstance(data.get("expect"), list) or len(data["expect"]) > 13 \
            or not all(isinstance(c, str) and len(c) <= 2000 for c in data["expect"]):
        raise PanelError(400, "Invalid request.", "bad_request")
    status, payload = await S().admin_replacement_core(_app(request), {"action": "form", "replaces": _sheet_target(data)},
                                                       sheet_authed=True)
    if status != 200:
        if status >= 500 and status != 503:
            return _j({"ok": False, "error": "Couldn't reach the Google Sheet. Try again in a minute.", "code": "failed"}, 502)
        return _refused(status, payload)
    ap.audit("shop_reveal", request, sess, {"what": "rereg_form", "tab": tab, "n": n})
    products = [{**{k: p.get(k) for k in ("id", "name", "details", "addon")}, "kind": _kind(p.get("id"))}
                for p in payload.get("products") or []]
    return _j({"ok": True, "replace": payload.get("replace"), "products": products, "forms": _forms()})


@route("shop/sheet/rereg", "POST")
async def api_sheet_rereg(request, sess):
    """{tab, n, expect, item_id, details, dates: keep|fresh, notify, idem}: 🔁 Register again from a row — the carrier
    order that overwrites the row once delivered (bot.admin_replacement_core, sheet_authed). Refused (409) on a 🗑
    DELETED row. Audit `rereg_create {tab, n, carrier, item, dates, notify}`; the details never cached or audited."""
    data, replay = await ap._shop_action(request, sess, "sheet", stepup=True)
    if replay is not None:
        return replay
    tab, n = _tab(data), _row_n(data)
    _cells(data, data.get("expect"))
    item, dates, notify, details = data.get("item_id"), data.get("dates", "keep"), data.get("notify"), data.get("details")
    if not isinstance(item, str) or len(item) > 120 or dates not in ("keep", "fresh") or not isinstance(notify, bool) \
            or not (details is None or isinstance(details, dict)) or len(json.dumps(details)) > 4000:
        _bad(data)
    detail = {"tab": tab, "n": n, "carrier": None, "item": _item_label(item), "dates": dates, "notify": notify}
    if await _deleted_now(data, tab, n):
        return _frozen(request, sess, data, "rereg_create", detail, n)
    status, payload = await S().admin_replacement_core(_app(request), {
        "replaces": _sheet_target(data), "item_id": item, "details": details, "dates": dates, "notify": notify},
        sheet_authed=True)
    if status == 200:
        detail["carrier"] = payload.get("order_id")
    note = (f"🔁 Registering again · {payload.get('name')} · Order #{payload.get('order_id')}"
            + (" · delivered" if payload.get("state") == "delivered" else " · in Pending")) if status == 200 else ""
    return _sheet_finish(request, sess, data, "rereg_create", detail, status, payload,
                         {"note": note, "order_id": payload.get("order_id"), "state": payload.get("state")})


@route("shop/sheet/retarget", "POST")
async def api_sheet_retarget(request, sess):
    """{rep, tab, n, expect, idem}: 📌 Write 🔁 order #X here — a registration again whose row changed is written into the
    row picked now (bot.admin_replacement_retarget_core, sheet_authed; taken once: a second ⇒ 404). Refused (409) on a
    🗑 DELETED row. Audit `rereg_retarget {rep, tab, n}`."""
    data, replay = await ap._shop_action(request, sess, "sheet", stepup=True)
    if replay is not None:
        return replay
    rep = data.get("rep")
    if isinstance(rep, bool) or not isinstance(rep, int) or not 0 < rep < 2 ** 62:
        _bad(data)
    tab, n = _tab(data), _row_n(data)
    _cells(data, data.get("expect"))
    detail = {"rep": rep, "tab": tab, "n": n}
    if await _deleted_now(data, tab, n):
        return _frozen(request, sess, data, "rereg_retarget", detail, n)
    try:
        status, payload = await S().admin_replacement_retarget_core({"rep": rep, **_sheet_target(data)}, sheet_authed=True)
    except Exception:
        logger.exception("panel: 📌 retarget failed")
        status, payload = 502, {}
    return _sheet_finish(request, sess, data, "rereg_retarget", detail, status, payload,
                         {"note": f"📌 Queued for row {n}: the new account is written there."})


@route("shop/sheet/file", "POST")
async def api_sheet_file(request, sess):
    """{password, idem}: 📥 the sheet as an .xlsx locked with the sheet password, sent to the owner's Telegram chat
    (bot.admin_sheet_core "file"; never downloaded here). The one 📑 action that asks the sheet password: checked with
    bot._sheet_password_ok first (the Mini App's 5 wrong per 10 minutes, shared), then 3 files per 10 minutes (only
    right passwords count). A wrong password ⇒
    403 and the idem freed. The password is never logged, audited, cached or echoed. Audit `sheet_file {result}`."""
    data, replay = await ap._shop_action(request, sess, "sheet", stepup=True)
    if replay is not None:
        data.pop("password", None)
        return replay
    s = S()
    password = data.pop("password", None)
    if not isinstance(password, str) or not password or len(password) > 200:
        _bad(data, "Type the sheet password.")
    if not s.db_get_meta("delivered_sheet_password"):
        ap._idem_drop(data)
        raise PanelError(409, "Set the sheet password in the Mini App first (📑 Excel sheet).", "nopassword")
    ok, why = s._sheet_password_ok(password)   # first: a typo counts in the password's own lockout, not the file quota
    if not ok:
        ap.audit("sheet_file", request, sess, {"result": "locked" if why.startswith("Too many") else "wrong_password"}, "refused")
        ap._idem_drop(data)
        raise PanelError(403, why if why.startswith("Too many") else "Wrong sheet password.", "password")
    if not s._web_rate(f"apanel:sheetfile:{sess['id']}", 3, 600):
        ap._idem_drop(data)
        raise PanelError(429, "At most 3 files in 10 minutes. Wait a few minutes.", "rate")
    status, payload = await s.admin_sheet_core(_app(request), "file", {}, password=password)
    password = None
    result = "sent" if status == 200 else "failed"
    if status == 200:
        ap.audit("sheet_file", request, sess, {"result": result})
        return ap._done(data, {"ok": True, "note": "📥 Sent to your Telegram chat. It opens with the sheet password."})
    ap.audit("sheet_file", request, sess, {"result": result, "status": status}, "refused")
    if status == 503:
        ap._idem_drop(data)
        return _j({"ok": False, "error": str(payload.get("error") or "The sheet isn't connected."), "code": "failed"}, 503)
    return ap._done(data, {"ok": False, "error": "Couldn't send the file — check your Telegram chat before trying again.",
                           "code": "failed"}, 502)
