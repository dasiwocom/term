/* Publish front-end: theme, navigation, mobile drawer, callouts, search and
   SPA-style page switching (no full reload -> no white/theme flash).
   Class names follow the Obsidian Publish reference site so the scraped CSS
   applies without modification. */
(function () {
  "use strict"

  var $ = function (s, r) { return (r || document).querySelector(s) }
  var $$ = function (s, r) { return Array.prototype.slice.call((r || document).querySelectorAll(s)) }
  var ROOT = window.__PB_ROOT__ || "./"
  var DATA = window.__PB_SEARCH__ || []
  var CURRENT = window.__PB_PAGE__ || ""

  // A relative favicon href gets re-resolved against the new document URL after
  // pushState, producing 404s (and a visible icon flash) on deeper pages.
  $$('link[rel="icon"]').forEach(function (l) {
    var h = l.getAttribute("href")
    if (h && !/^(?:[a-z][a-z0-9+.-]*:|\/)/i.test(h)) {
      try { l.setAttribute("href", new URL(h, location.href).href) } catch (e) {}
    }
  })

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
  // expand every folder on the current page's URL path (any depth)
  if (CURRENT && CURRENT !== "/") {
    var segs = CURRENT.split("/").filter(Boolean)
    var prefixes = []
    for (var i = 1; i <= segs.length; i++) prefixes.push(segs.slice(0, i).join("/"))
    $$(".tree-item.is-collapsed > .tree-item-self.mod-collapsible").forEach(function (self) {
      if (prefixes.indexOf(self.getAttribute("data-path") || "") >= 0) {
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
    var icon = e.target.closest(".collapse-icon")
    var link = self.querySelector(".tree-item-inner a")
    // Quartz-style folders: only the arrow toggles; the name opens index.md.
    if (link && !icon) return
    if (e.target.closest("a")) return
    var item = self.parentElement
    var collapsed = item.classList.toggle("is-collapsed")
    var fold = self.querySelector(".collapse-icon")
    if (fold) fold.classList.toggle("is-collapsed", collapsed)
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

  function href(item) { return pbRoot() + item.url }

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
        go(el.getAttribute("data-href"))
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
      else if (e.key === "Enter" && items[selected]) { go(items[selected].getAttribute("data-href")) }
    })
    document.addEventListener("click", function (e) {
      if (results && e.target && !results.contains(e.target) && e.target !== input) close()
    })
    window.addEventListener("resize", position)
  }

  /* ---------------- SPA navigation ----------------
     Obsidian Publish / Quartz switch pages without a document reload. A full
     reload is what caused the white flash, the theme toggle re-animating and
     the folder tree collapsing then re-expanding on every click. */
  function pbRoot() { return window.__PB_ROOT__ || ROOT || "./" }

  function isLocalLink(a) {
    if (!a || a.target === "_blank" || a.hasAttribute("download")) return false
    var h = a.getAttribute("href")
    if (!h || h.charAt(0) === "#") return false
    if (/^(?:[a-z][a-z0-9+.-]*:|\/\/)/i.test(h)) return false
    var u
    try { u = new URL(a.href, location.href) } catch (e) { return false }
    return u.origin === location.origin
  }

  function readBoot(doc) {
    var scripts = doc.querySelectorAll("script")
    for (var i = 0; i < scripts.length; i++) {
      var t = scripts[i].textContent || ""
      if (t.indexOf("__PB_ROOT__") < 0) continue
      var r = /__PB_ROOT__\s*=\s*("(?:[^"\\]|\\.)*")/.exec(t)
      var p = /__PB_PAGE__\s*=\s*("(?:[^"\\]|\\.)*")/.exec(t)
      if (r) { try { window.__PB_ROOT__ = JSON.parse(r[1]) } catch (e) {} }
      if (p) { try { window.__PB_PAGE__ = JSON.parse(p[1]) } catch (e) {} }
      return
    }
  }

  function setNavActive(permalink) {
    $$(".nav-view .tree-item-self").forEach(function (self) {
      self.classList.toggle("mod-active", self.getAttribute("data-path") === permalink)
    })
  }

  function expandFor(permalink) {
    if (!permalink || permalink === "/") return
    var segs = String(permalink).split("/").filter(Boolean)
    var prefixes = []
    for (var i = 1; i <= segs.length; i++) prefixes.push(segs.slice(0, i).join("/"))
    $$(".tree-item.is-collapsed > .tree-item-self.mod-collapsible").forEach(function (self) {
      if (prefixes.indexOf(self.getAttribute("data-path") || "") < 0) return
      self.parentElement.classList.remove("is-collapsed")
      var icon = self.querySelector(".collapse-icon")
      if (icon) icon.classList.remove("is-collapsed")
    })
  }

  function resetScroll() {
    var c = $(".site-body-center-column")
    if (c && c.scrollTop) c.scrollTop = 0
    var v = $(".markdown-preview-view")
    if (v && v.scrollTop) v.scrollTop = 0
    try { window.scrollTo(0, 0) } catch (e) {}
  }

  var navigating = false
  async function navigate(url, push) {
    if (navigating) return
    navigating = true
    var html
    try {
      var res = await fetch(url, { credentials: "same-origin" })
      if (!res.ok) throw new Error(String(res.status))
      html = await res.text()
    } catch (e) {
      navigating = false
      location.href = url
      return
    }
    var doc = new DOMParser().parseFromString(html, "text/html")
    var nextMain = doc.querySelector(".render-container-inner")
    var curMain = $(".render-container-inner")
    if (!nextMain || !curMain) { navigating = false; location.href = url; return }

    readBoot(doc)
    document.title = doc.title
    curMain.innerHTML = nextMain.innerHTML

    // Rebuild only the outline. The graph canvas DOM stays alive, so the graph
    // never re-mounts and never flashes on navigation.
    var nextOutline = doc.querySelector(".outline-view-outer")
    var curOutline = $(".outline-view-outer")
    if (nextOutline) {
      if (curOutline) curOutline.outerHTML = nextOutline.outerHTML
      else {
        var right = $(".site-body-right-column-inner")
        if (right) right.appendChild(nextOutline)
      }
    } else if (curOutline) curOutline.remove()

    // Fixed chrome carries relative hrefs built for the first loaded page.
    // Rebuild the nav for the new depth and restore open folders so nothing
    // collapses/expands visually during the switch.
    var openPaths = []
    $$(".nav-view .tree-item:not(.is-collapsed) > .tree-item-self.mod-collapsible").forEach(function (self) {
      var dp = self.getAttribute("data-path")
      if (dp) openPaths.push(dp)
    })
    var nextNav = doc.querySelector(".nav-view")
    var curNav = $(".nav-view")
    if (nextNav && curNav) curNav.innerHTML = nextNav.innerHTML
    $$(".site-body-left-column-site-name, .site-header-text").forEach(function (a) {
      a.setAttribute("href", pbRoot())
    })
    openPaths.forEach(function (dp) {
      $$(".nav-view .tree-item.is-collapsed > .tree-item-self.mod-collapsible").forEach(function (self) {
        if (self.getAttribute("data-path") !== dp) return
        self.parentElement.classList.remove("is-collapsed")
        var ic = self.querySelector(".collapse-icon")
        if (ic) ic.classList.remove("is-collapsed")
      })
    })

    var permalink = window.__PB_PAGE__ || ""
    setNavActive(permalink)
    expandFor(permalink)
    if (window.__PB_GRAPH_SETPAGE__) window.__PB_GRAPH_SETPAGE__(permalink)
    $$(".popover.hover-popover").forEach(function (p) { p.remove() })
    close()
    if (push) { try { history.pushState({ pb: true }, "", url) } catch (e) {} }
    resetScroll()
    document.dispatchEvent(new CustomEvent("pb:navigate"))
    navigating = false
  }

  function go(url) {
    if (location.protocol === "file:") { location.href = url; return }
    try { url = new URL(url, location.href).href } catch (e) {}
    // Mobile: tapping any nav entry closes the drawer so the page is visible.
    if (container) container.classList.remove("is-left-column-open")
    navigate(url, true)
  }
  window.__PB_NAVIGATE__ = go

  if (location.protocol !== "file:") {
    document.addEventListener("click", function (e) {
      if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return
      var a = e.target.closest && e.target.closest("a[href]")
      if (!a || !isLocalLink(a)) return
      e.preventDefault()
      go(a.href)
    })
    window.addEventListener("popstate", function () { navigate(location.href, false) })
  }
})()
