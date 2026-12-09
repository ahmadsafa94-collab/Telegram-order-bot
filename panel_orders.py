"""🧾 The admin panel's Orders tab (Medic-ChatBot MAP.md G13, owner 9 Dec 2026): Pending (G13) — every unit waiting for
delivery, grouped per order, with the Mini App's Pending Orders buttons: 📤 Deliver (template + Access), 👁 Show, 💬 Open
in chat, 🔁 Retry automatic registration (iMD), 🔁 Ask again / ↩️ Cancel re-ask, ✏️ Edit details / 🔀 Change subscription,
🤖 Send to @Utdreg_bot, 📝 Note and 🗑 Delete order. Delivered (G14) — every delivered subscription with the Mini App's
Delivered buttons: 📋 Copy, ✏️ Edit, 💬 In chat, 🗑 Delete / ♻️ Restore, 🔁 Transfer, 🔁 Register again and the 🔒 iMD
serial (admin_panel's shop/delivery/imd_serial). 📑 Excel (G15) comes later.

Routes are panel routes (admin_panel.route: the admin host, a full sign-in, Origin + CSRF on POSTs). Every write calls the
same bot.py function the Mini App calls ("Orders cores", MAP B7), in-process: it works while 🔒 Telegram admin is locked
(only "Open in chat" is refused then: it continues in Telegram). Switch `orders` (ADMIN_PANEL_ACTIONS); 📤 Deliver and
👁 Show keep `deliver` (admin_panel's shop/unit/deliver, shop/unit/reveal).

Secrecy: the lists mask passwords, serials and codes (ap._mask_fields, ap._masked_info); the full details / delivered
text leave the server only through a logged reveal (shop/unit/reveal, shop/orders/unit/details, shop/delivery/reveal). Audit rows, logs and the idem cache never carry customers'
details, delivery texts, serials, notes or reasons (lengths only): each answer that is cached is built from a whitelist.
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
    """What Orders may do now (ADMIN_PANEL_ACTIONS): orders = Pending's buttons, delivered / sheet = G14 / G15 (later),
    deliver = 📤 Deliver, 👁 Show (as in Work). Not part of ap._can()."""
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
    customer filled in masked, `info` dropped; + books_open, can, locked."""
    items = []
    for it in S().db_admin_pending():
        row = {k: it.get(k) for k in PENDING_KEYS}
        row["fields"] = ap._mask_fields(it.get("fields"))
        row["prev_fields"] = ap._mask_fields(it.get("prev_fields"))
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
    A reveal: a fresh check, 30 per 5 minutes, audited; never through the idem cache."""
    _switch("orders")
    ap._reveal_allowed(request, sess)
    data = await ap._body(request)
    fid = ap._int_id(data.get("fid"))
    status, payload = S().admin_unit_details_core(fid)
    if status != 200:
        raise PanelError(status if status in (400, 404) else 409, payload.get("error") or "Not found.",
                         "missing" if status == 404 else "bad_request")
    ap.audit("shop_reveal", request, sess, {"what": "unit_edit", "id": fid, "order": payload.get("order_id")})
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
    status, payload = await s.admin_delete_order_core(_app(request), oid)   # no await inside: counted and deleted at once
    return _finish(request, sess, data, "orders_delete", detail, status, payload)


# === Delivered (G14) ======================================================================================================
# Every delivered subscription (bot.db_admin_delivered, the Mini App's Delivered tab), text masked; the full text comes
# from admin_panel's logged shop/delivery/reveal when a card is opened. Switch `delivered`.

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
    customer, ID, the text, a coworker, "admin", "deleted" / 🗑). The delivered text is masked (passwords, serials,
    codes) and the search runs on that masked text only (a search can't probe a password); the 🔒 iMD serial is only
    {source, ambiguous, edited, has}: its codes come with the card's logged shop/delivery/reveal. + total,
    deleted_total, can, locked. Switch `delivered`; 60 a minute."""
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
    rows, total = s.db_admin_delivered(q, offset, text_for_search=ap._masked_info)
    items = []
    for it in rows:
        row = {k: it.get(k) for k in DELIVERED_KEYS}
        sr = it.get("serial")
        row["serial"] = {"source": sr.get("source"), "ambiguous": bool(sr.get("ambiguous")), "edited": bool(sr.get("edited")),
                         "has": bool(sr.get("codes"))} if sr else None
        row["text"] = ap._masked_info(it.get("text"))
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
