/* Publish front-end: theme, navigation, mobile drawer, callouts and search.
   Class names follow the Obsidian Publish reference site so the scraped CSS
   applies without modification. */
(function () {
  "use strict"

  var $ = function (s, r) { return (r || document).querySelector(s) }
  var $$ = function (s, r) { return Array.prototype.slice.call((r || document).querySelectorAll(s)) }
  var ROOT = window.__PB_ROOT__ || "./"
  var DATA = window.__PB_SEARCH__ || []
  var CURRENT = window.__PB_PAGE__ || ""

  function esc(s) {
    return String(s == null ? "" : s)
      .replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;").replace(/'/g, "&#39;")
  }

  /* ---------------- theme ---------------- */
  var body = document.body
  var toggle = $(".site-body-left-column-site-theme-toggle .checkbox-container")
  function applyTheme(theme) {
    body.classList.toggle("theme-dark", theme === "dark")
    body.classList.toggle("theme-light", theme !== "dark")
    if (toggle) toggle.classList.toggle("is-enabled", theme === "dark")
    try { localStorage.setItem("publish-theme", theme) } catch (e) {}
    // Canvas graph colours are sampled from CSS at mount time; resample on toggle.
    ;(window.__GRAPHS__ || []).forEach(function (g) {
      if (g.readColors) g.readColors()
      if (g.wake) g.wake()
    })
  }
  var saved = null
  try { saved = localStorage.getItem("publish-theme") } catch (e) {}
  applyTheme(saved || (body.classList.contains("theme-dark") ? "dark" : "light"))
  if (toggle) {
    toggle.addEventListener("click", function () {
      applyTheme(body.classList.contains("theme-dark") ? "light" : "dark")
    })
  }

  /* ---------------- navigation tree ---------------- */
  $$(".tree-item").forEach(function (item) {
    if (!item.classList.contains("is-collapsed")) return
    var kids = item.querySelector(":scope > .tree-item-children")
    if (kids && $$(".mod-active", kids).length) {
      item.classList.remove("is-collapsed")
      var icon = item.querySelector(":scope > .tree-item-self .collapse-icon")
      if (icon) icon.classList.remove("is-collapsed")
    }
  })
  // also expand by permalink prefix (active marker may live on a child link)
  if (CURRENT && CURRENT !== "/") {
    var group = CURRENT.split("/")[0]
    $$(".tree-item.is-collapsed > .tree-item-self.mod-collapsible").forEach(function (self) {
      if (self.getAttribute("data-path") === group) {
        var item = self.parentElement
        item.classList.remove("is-collapsed")
        var icon = self.querySelector(".collapse-icon")
        if (icon) icon.classList.remove("is-collapsed")
      }
    })
  }
  document.addEventListener("click", function (e) {
    var self = e.target.closest && e.target.closest(".tree-item-self.mod-collapsible")
    if (!self) return
    if (e.target.closest("a")) return
    var item = self.parentElement
    var collapsed = item.classList.toggle("is-collapsed")
    var icon = self.querySelector(".collapse-icon")
    if (icon) icon.classList.toggle("is-collapsed", collapsed)
  })

  /* ---------------- mobile drawer ---------------- */
  var container = $(".published-container")
  var menuBtn = $(".site-header .clickable-icon")
  var backdrop = $(".nav-backdrop")
  function setDrawer(open) {
    if (container) container.classList.toggle("is-left-column-open", !!open)
  }
  if (menuBtn) {
    menuBtn.addEventListener("click", function () {
      setDrawer(!container.classList.contains("is-left-column-open"))
    })
  }
  if (backdrop) backdrop.addEventListener("click", function () { setDrawer(false) })

  /* ---------------- callout folding ---------------- */
  document.addEventListener("click", function (e) {
    var title = e.target.closest && e.target.closest(".callout.is-collapsible > .callout-title")
    if (!title) return
    var box = title.parentElement
    var collapsed = box.classList.toggle("is-collapsed")
    var fold = title.querySelector(".callout-fold")
    if (fold) fold.classList.toggle("is-collapsed", collapsed)
  })

  /* ---------------- search ---------------- */
  var input = $(".search-bar")
  var results = null
  var selected = 0

  function href(item) { return ROOT + item.url }

  function score(item, q) {
    var t = (item.title || "").toLowerCase()
    var d = (item.description || "").toLowerCase()
    var b = (item.body || "").toLowerCase()
    var terms = q.split(/\s+/).filter(Boolean)
    var total = 0
    for (var i = 0; i < terms.length; i++) {
      var w = terms[i]
      var local = 0
      if (t === w) local += 100
      else if (t.indexOf(w) === 0) local += 60
      else if (t.indexOf(w) >= 0) local += 40
      if ((item.aliases || []).some(function (a) { return String(a).toLowerCase().indexOf(w) >= 0 })) local += 25
      if ((item.headings || []).some(function (h) { return String(h).toLowerCase().indexOf(w) >= 0 })) local += 15
      if (d.indexOf(w) >= 0) local += 10
      if (b.indexOf(w) >= 0) local += 5
      if (!local) return 0 // every term must match somewhere
      total += local
    }
    return total
  }

  function highlight(text, q) {
    var out = esc(text)
    q.split(/\s+/).filter(Boolean).forEach(function (w) {
      if (!w) return
      var re = new RegExp("(" + w.replace(/[.*+?^${}()|[\]\\]/g, "\\$&") + ")", "gi")
      out = out.replace(re, "<mark>$1</mark>")
    })
    return out
  }

  function snippet(item, q) {
    var raw = item.body || item.description || ""
    var lower = raw.toLowerCase()
    var first = q.split(/\s+/).filter(Boolean)[0] || ""
    var at = lower.indexOf(first)
    var start = at >= 0 ? Math.max(0, at - 40) : 0
    var text = raw.slice(start, start + 130).trim()
    if (start > 0) text = "…" + text
    if (start + 130 < raw.length) text = text + "…"
    return text
  }

  function close() { if (results) { results.remove(); results = null } }

  function position() {
    if (!results || !input) return
    var r = input.getBoundingClientRect()
    results.style.left = Math.round(r.left + window.scrollX) + "px"
    results.style.top = Math.round(r.bottom + window.scrollY + 5) + "px"
    results.style.width = Math.min(400, window.innerWidth - r.left - 12) + "px"
  }

  function markSelected() {
    if (!results) return
    $$(".suggestion-item", results).forEach(function (n, i) {
      n.classList.toggle("is-selected", i === selected)
    })
  }

  function render() {
    var q = (input.value || "").trim().toLowerCase()
    close()
    if (!q) return
    var matches = DATA.map(function (it) { return { it: it, s: score(it, q) } })
      .filter(function (x) { return x.s > 0 })
      .sort(function (a, b) { return b.s - a.s })
      .slice(0, 9)

    var html = ""
    if (!matches.length) {
      html = '<div class="suggestion-empty">没有找到结果</div>' +
        '<div class="suggestion-local-note">Publish 本地静态索引 · ' + DATA.length + " 篇</div>"
    } else {
      matches.forEach(function (m, i) {
        var it = m.it
        html += '<div class="suggestion-item mod-complex' + (i === selected ? " is-selected" : "") +
          '" data-href="' + esc(href(it)) + '">'
        html += '<div class="suggestion-content"><div class="suggestion-title">' + highlight(it.title, q) + "</div>"
        if (i === 0) html += '<div class="suggestion-detail">' + esc(snippet(it, q)) + "</div>"
        html += '<div class="suggestion-note">' + esc(it.permalink === "/" ? "/" : it.permalink) + "</div></div>"
        html += '<div class="suggestion-aux"></div></div>'
      })
      html += '<div class="suggestion-empty" style="display:none">Searching…</div>' +
        '<div class="suggestion-local-note">Publish 本地静态索引 · ' + DATA.length + " 篇</div>"
    }

    results = document.createElement("div")
    results.className = "search-results"
    results.innerHTML = html
    document.body.appendChild(results)

    $$(".suggestion-item", results).forEach(function (el, i) {
      el.addEventListener("mousedown", function (e) {
        e.preventDefault()
        location.href = el.getAttribute("data-href")
      })
      el.addEventListener("mouseenter", function () {
        selected = i
        markSelected()
      })
    })
    position()
  }

  if (input) {
    input.addEventListener("input", function () { selected = 0; render() })
    input.addEventListener("focus", render)
    input.addEventListener("keydown", function (e) {
      if (!results) return
      var items = $$(".suggestion-item", results)
      if (e.key === "ArrowDown") { e.preventDefault(); selected = Math.min(items.length - 1, selected + 1); markSelected() }
      else if (e.key === "ArrowUp") { e.preventDefault(); selected = Math.max(0, selected - 1); markSelected() }
      else if (e.key === "Escape") { close(); input.blur() }
      else if (e.key === "Enter" && items[selected]) { location.href = items[selected].getAttribute("data-href") }
    })
    document.addEventListener("click", function (e) {
      if (results && e.target && !results.contains(e.target) && e.target !== input) close()
    })
    window.addEventListener("resize", position)
  }
})()
