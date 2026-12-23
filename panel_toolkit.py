"""🩺 The admin panel's Toolkit tab (MAP G17; owner, 23 Dec 2026: "a total new button easy to access at the top that says
Toolkit with the logo … take everything from the admin panel to inside that tab … a payment methods tab … statistics … a way
to create accounts from there and see the customers … search, edit their access, see their details and usage").

Two parts:
  * toolkit/pay/…: the 💳 Payments routes of the shop (panel_shop.py), run on medicaltoolkit.app's own list
    (bot.pay_site("toolkit")): the same checks, passkey, Undo, History and Telegram message; the shop's list is never touched.
  * toolkit/accounts, toolkit/account and toolkit/account/<action>: the accounts of medicaltoolkit.app, read and changed on
    the Toolkit's server (/api/panel/accounts…, PANEL_TOOLKIT_KEY). Every change: the switch `toolkit` + a fresh check + idem
    + 30 a minute, and an audit row with the username and what was changed, never a password. A new password is shown once,
    in the answer. Figures (dash/toolkit, stats/toolkit) stay in admin_panel.py; the tab only shows them.
"""
import functools
import logging
import re
from urllib.parse import quote

import admin_panel as ap
import panel_shop
from admin_panel import PanelError, _j, audit, route

logger = logging.getLogger("medic_bot.panel")

PAY_ROUTES = ("list", "check", "edit", "history", "hide_check", "hide", "add_check", "add", "method_check", "method")
_NAME_RE = re.compile(r"[A-Za-z0-9._-]{1,64}")


def _on_toolkit(fn):
    @functools.wraps(fn)
    async def run(request, sess):
        with ap.S.pay_site("toolkit"):
            return await fn(request, sess)
    return run


for _name in PAY_ROUTES:
    _method, _fn, _stages = ap.ROUTES["shop/pay/" + _name]
    ap.ROUTES["toolkit/pay/" + _name] = (_method, _on_toolkit(_fn), _stages)


# --- the accounts ------------------------------------------------------------------------------------------------------
def can_edit() -> bool:
    return "toolkit" in ap.shop_actions_on()


class _Unknown(Exception):
    """No answer to a change: it may have been done all the same."""


async def _call(method: str, path: str, body: dict = None) -> dict:
    url, key = ap._env("MEDICAL_TOOLKIT_API_URL", "https://medicaltoolkit.app"), ap._env("PANEL_TOOLKIT_KEY")
    if not url or len(key) < 16:
        raise PanelError(503, "The Toolkit isn't connected to the panel (address or key not set).", "unavailable")
    import httpx
    try:
        async with httpx.AsyncClient(timeout=20, follow_redirects=False) as http:
            r = await http.request(method, url.rstrip("/") + "/api/panel/accounts" + path, headers={"X-Api-Key": key},
                                   **({} if body is None else {"json": body}))
    except (httpx.ConnectError, httpx.ConnectTimeout):
        raise PanelError(503, "The Toolkit isn't answering. Nothing was changed; try again in a minute.", "unavailable")
    except Exception as e:
        if method == "GET":
            raise PanelError(503, f"The Toolkit isn't answering ({type(e).__name__}).", "unavailable")
        raise _Unknown()
    try:
        data = r.json()
    except ValueError:
        data = None
    if r.status_code == 200 and isinstance(data, dict):
        return data
    detail = data.get("detail") if isinstance(data, dict) else None
    if r.status_code == 404 and detail in (None, "Not Found", "Not found."):
        raise PanelError(503, "The Toolkit doesn't have this yet (its server needs the update) or its panel key isn't set.",
                         "unavailable")
    if r.status_code in (400, 404, 409) and isinstance(detail, str):
        raise PanelError(r.status_code, detail[:300], "refused")
    logger.warning("panel: toolkit accounts %s answered %s", method, r.status_code)
    if method != "GET" and r.status_code >= 500:
        raise _Unknown()
    raise PanelError(502, f"The Toolkit answered {r.status_code}.", "unavailable")


def _username(value) -> str:
    if not isinstance(value, str) or not _NAME_RE.fullmatch(value) or set(value) == {"."}:
        raise PanelError(400, "Unknown account.", "bad_request")
    return value


@route("toolkit/accounts", "GET")
async def api_accounts(request, sess):
    data = await _call("GET", "")
    return _j({**data, "ok": True, "can": {"edit": can_edit()}})


@route("toolkit/account", "GET")
async def api_account(request, sess):
    data = await _call("GET", "/" + quote(_username(request.query.get("u")), safe=""))
    return _j({**data, "ok": True, "can": {"edit": can_edit()}})


def _whole(v, low: int, high: int):
    return v if isinstance(v, int) and not isinstance(v, bool) and low <= v <= high else None


def _text(v, most: int) -> str:
    return v.strip()[:most] if isinstance(v, str) else ""


def _clean(action: str, d: dict) -> tuple:
    """(body for the Toolkit, what the audit row says, the note shown) of a change, or raises PanelError. The Toolkit checks
    everything again; an unknown field never reaches it."""
    bad = PanelError(400, "Invalid request.", "invalid")
    tier = d.get("tier")
    if action == "create":
        days = d.get("days")
        if tier not in ("basic", "pro", "max") or (days is not None and _whole(days, 1, 3650) is None):
            raise bad
        extra = _whole(d.get("extra_credits") or 0, 0, 100000)
        if extra is None:
            raise bad
        password = d.get("password") if isinstance(d.get("password"), str) else ""
        return ({"username": _text(d.get("username"), 64), "password": password[:200] or None, "email": _text(d.get("email"), 200) or None,
                 "note": _text(d.get("note"), 200), "days": days, "tier": tier, "extra_credits": extra},
                {"tier": tier, "days": days, "extra_credits": extra}, "Account created.")
    if action == "access":
        mode, days = d.get("mode"), d.get("days")
        if mode not in ("extend", "set", "unlimited") or (mode != "unlimited" and _whole(days, 1, 3650) is None):
            raise bad
        days = None if mode == "unlimited" else days
        return {"mode": mode, "days": days}, {"mode": mode, "days": days}, "Access changed."
    if action == "tier":
        if tier not in ("basic", "pro", "max"):
            raise bad
        return {"tier": tier}, {"tier": tier}, "Plan changed."
    if action == "credits":
        n = _whole(d.get("credits"), -100000, 100000)
        if not n:
            raise PanelError(400, "Enter a number of credits.", "invalid")
        return {"credits": n}, {"credits": n}, f"{n:+d} extra credits."
    if action == "email":
        return {"email": _text(d.get("email"), 200) or None}, {}, "Email changed."
    if action == "password":
        password = d.get("password") if isinstance(d.get("password"), str) else ""
        return {"password": password[:200] or None}, {}, "New password set. Every device was signed out."
    if action == "disable":
        if not isinstance(d.get("disabled"), bool):
            raise bad
        return {"disabled": d["disabled"]}, {"disabled": d["disabled"]}, "Account disabled." if d["disabled"] else "Account enabled."
    return {}, {}, {"unlink": "Unlinked from Telegram.", "delete": "Account deleted."}[action]


def _account_route(action: str):
    async def run(request, sess):
        data, replay = await ap._shop_action(request, sess, "toolkit", stepup=True)
        if replay is not None:
            return replay
        try:
            body, detail, note = _clean(action, data)
            name = _username(data.get("username") if action != "create" else body["username"])
            if action == "delete" and data.get("confirm") != name:
                raise PanelError(400, "Type the username to delete it.", "invalid")
            out = await _call("POST", "" if action == "create" else f"/{quote(name, safe='')}/{action}", body)
        except PanelError as e:
            ap._idem_drop(data)
            audit("toolkit_account_" + action, request, sess, {"username": str(data.get("username"))[:64], "why": e.message[:120]},
                  "refused")
            raise
        except _Unknown:
            audit("toolkit_account_" + action, request, sess, {"username": name, **detail}, "unknown")
            return ap._done(data, {"ok": False, "code": "unknown", "error": "The Toolkit didn't answer in time: it may have "
                                   "been done. Reload the account and look before you try again."}, 502)
        name = str(out.get("username") or name)
        audit("toolkit_account_" + action, request, sess, {"username": name, **detail})
        answer = {"ok": True, "username": name, "note": f"{name}: {note}"}
        if isinstance(out.get("password"), str):
            answer["password"] = out["password"]     # shown once; never logged or audited
        return ap._done(data, answer)
    return run


ACTIONS = ("create", "access", "tier", "credits", "email", "password", "unlink", "disable", "delete")
for _action in ACTIONS:
    route("toolkit/account/" + _action, "POST")(_account_route(_action))
