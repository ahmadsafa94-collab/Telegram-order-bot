/* Reorder the panel's top tabs (owner, 9 Dec 2026; MAP G1): press and hold a tab for a moment, slide it left or right,
   let go. A quick swipe still scrolls the bar and a tap still opens the tab. The order is kept in this browser
   (localStorage; nothing is sent to the server). Tabs added later that aren't in a saved order stay where the page put
   them. */
(function () {
  "use strict";
  var KEY = "ma_tab_order", HOLD_MS = 350, SLOP = 8;
  var nav = document.querySelector("#tabs .in");
  if (!nav) return;
  function tabs() { return Array.prototype.slice.call(nav.querySelectorAll("button[data-tab]")); }
  function save() {
    try { localStorage.setItem(KEY, JSON.stringify(tabs().map(function (b) { return b.getAttribute("data-tab"); }))); } catch (e) {}
  }
  function load() {
    var order = null;
    try { order = JSON.parse(localStorage.getItem(KEY) || "null"); } catch (e) { order = null; }
    if (!Array.isArray(order)) return;
    var known = tabs(), saved = [];
    order.forEach(function (t) {
      known.forEach(function (b) { if (b.getAttribute("data-tab") === t && saved.indexOf(b) < 0) saved.push(b); });
    });
    if (!saved.length) return;
    var result = saved.slice();   // tabs the saved order doesn't know (added later) keep their page position
    known.forEach(function (b, i) { if (saved.indexOf(b) < 0) result.splice(Math.min(i, result.length), 0, b); });
    result.forEach(function (b) { nav.appendChild(b); });
  }
  load();

  var drag = null, timer = null, start = null, swallowClick = false;
  function cancel() { if (timer) { clearTimeout(timer); timer = null; } start = null; }
  function finish() {
    cancel();
    if (!drag) return;
    drag.btn.classList.remove("dragging"); nav.classList.remove("reordering");
    drag = null; swallowClick = true; save();
    setTimeout(function () { swallowClick = false; }, 400);
  }
  nav.addEventListener("pointerdown", function (e) {
    var b = e.target.closest ? e.target.closest("button[data-tab]") : null;
    if (!b || !nav.contains(b) || (e.pointerType === "mouse" && e.button !== 0)) return;
    start = { x: e.clientX, y: e.clientY, id: e.pointerId, btn: b };
    timer = setTimeout(function () {
      timer = null;
      if (!start) return;
      drag = { btn: start.btn, id: start.id };
      try { nav.setPointerCapture(start.id); } catch (err) {}
      drag.btn.classList.add("dragging"); nav.classList.add("reordering");
      if (navigator.vibrate) { try { navigator.vibrate(15); } catch (err) {} }
    }, HOLD_MS);
  });
  nav.addEventListener("pointermove", function (e) {
    if (!drag) {
      if (start && (Math.abs(e.clientX - start.x) > SLOP || Math.abs(e.clientY - start.y) > SLOP)) cancel();   // a swipe: let it scroll
      return;
    }
    if (e.pointerId !== drag.id) return;
    var x = e.clientX, r = nav.getBoundingClientRect();
    if (x < r.left + 28) nav.scrollLeft -= 12; else if (x > r.right - 28) nav.scrollLeft += 12;
    var others = tabs().filter(function (b) { return b !== drag.btn; }), before = null;
    for (var i = 0; i < others.length; i++) {
      var br = others[i].getBoundingClientRect();
      if (x < br.left + br.width / 2) { before = others[i]; break; }
    }
    if (before) { if (drag.btn.nextSibling !== before) nav.insertBefore(drag.btn, before); }
    else if (nav.lastElementChild !== drag.btn) nav.appendChild(drag.btn);
  });
  nav.addEventListener("pointerup", finish);
  nav.addEventListener("pointercancel", function () { if (drag) finish(); else cancel(); });
  // while a tab is held the page must not scroll or open the long-press menu
  nav.addEventListener("touchmove", function (e) { if (drag) e.preventDefault(); }, { passive: false });
  nav.addEventListener("contextmenu", function (e) { if (drag || start) e.preventDefault(); });
  // the tap that ends a drag must not open the tab
  nav.addEventListener("click", function (e) { if (swallowClick) { e.stopPropagation(); e.preventDefault(); swallowClick = false; } }, true);
})();
