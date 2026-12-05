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
  var toggles = $$(".publish-theme-toggle")
  function applyTheme(theme) {
    body.classList.toggle("theme-dark", theme === "dark")
    body.classList.toggle("theme-light", theme !== "dark")
    toggles.forEach(function (toggle) {
      toggle.parentElement.classList.toggle("is-dark", theme === "dark")
      toggle.classList.toggle("is-enabled", theme === "dark")
      toggle.setAttribute("aria-checked", String(theme === "dark"))
    })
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
  toggles.forEach(function (toggle) {
    toggle.addEventListener("click", function () {
      applyTheme(body.classList.contains("theme-dark") ? "light" : "dark")
    })
  })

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
  var clearSearch = $(".publish-search-clear")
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
    var terms = q.split(/\s+/).sort(function (a, b) { return b.length - a.length })
    var pattern = terms.map(function (term) { return term.replace(/[.*+?$^{}()|[\]\\]/g, "\\$&") }).join("|")
    var re = new RegExp(pattern, "gi")
    var out = "", start = 0, match
    while ((match = re.exec(text))) {
      out += esc(text.slice(start, match.index)) + "<mark>" + esc(match[0]) + "</mark>"
      start = match.index + match[0].length
    }
    return out + esc(text.slice(start))
  }

  function close() {
    if (!results) return
    results.remove()
    results = null
    input.setAttribute("aria-expanded", "false")
    input.removeAttribute("aria-activedescendant")
  }

  function position() {
    if (!results || !input) return
    var r = input.getBoundingClientRect()
    if (r.right <= 0 || r.left >= window.innerWidth || r.bottom <= 0) { close(); return }
    var width = Math.min(330, window.innerWidth - 24)
    results.style.left = Math.max(12, Math.min(r.left, window.innerWidth - width - 12)) + "px"
    results.style.top = (r.bottom + 4) + "px"
    results.style.width = width + "px"
    results.style.maxHeight = Math.max(0, Math.min(600, window.innerHeight - r.bottom - 16)) + "px"
  }

  function markSelected(scroll) {
    if (!results) return
    var items = results.querySelectorAll(".suggestion-item")
    items.forEach(function (n, i) {
      n.classList.toggle("is-selected", i === selected)
      n.setAttribute("aria-selected", String(i === selected))
    })
    var current = items[selected]
    if (current) {
      input.setAttribute("aria-activedescendant", current.id)
      if (scroll) current.scrollIntoView({ block: "nearest" })
    }
  }

  function render() {
    var q = (input.value || "").trim().toLowerCase()
    clearSearch.hidden = !input.value
    if (!q) { close(); return }
    var matches = DATA.map(function (it) { return { it: it, s: score(it, q) } })
      .filter(function (x) { return x.s > 0 })
      .sort(function (a, b) { return b.s - a.s })
      .slice(0, 9)

    var html = '<div class="suggestion-empty" role="status">没有找到结果</div>'
    if (matches.length) {
      html = matches.map(function (m, i) {
        var it = m.it
        return '<div class="suggestion-item mod-complex" role="option" id="publish-search-option-' + i +
          '" data-href="' + esc(href(it)) + '"><div class="suggestion-content"><div class="suggestion-title">' +
          highlight(it.title || "", q) + '</div><div class="suggestion-note">' +
          esc(it.permalink === "/" ? "/" : it.permalink) + '</div></div></div>'
      }).join("")
    }

    if (!results) {
      results = document.createElement("div")
      results.id = "publish-search-results"
      results.className = "search-results publish-search-results"
      results.setAttribute("role", "listbox")
      results.setAttribute("aria-label", "搜索结果")
      document.body.appendChild(results)
      input.setAttribute("aria-expanded", "true")
    }
    results.innerHTML = html
    results.scrollTop = 0
    input.removeAttribute("aria-activedescendant")

    results.querySelectorAll(".suggestion-item").forEach(function (el, i) {
      el.addEventListener("mousedown", function (e) { e.preventDefault() })
      el.addEventListener("click", function () { go(el.getAttribute("data-href")) })
      el.addEventListener("mouseenter", function () { selected = i; markSelected() })
    })
    markSelected()
    position()
  }

  if (input) {
    input.addEventListener("input", function () { selected = 0; render() })
    input.addEventListener("focus", function () { selected = 0; render() })
    input.addEventListener("focusout", function (e) { if (e.relatedTarget && e.relatedTarget !== clearSearch) close() })
    clearSearch.addEventListener("click", function () {
      input.value = ""
      input.focus()
      render()
    })
    input.addEventListener("keydown", function (e) {
      if (!results || e.isComposing || e.keyCode === 229) return
      var items = $$(".suggestion-item", results)
      if (e.key === "ArrowDown" && items.length) { e.preventDefault(); selected = Math.min(items.length - 1, selected + 1); markSelected(true) }
      else if (e.key === "ArrowUp" && items.length) { e.preventDefault(); selected = Math.max(0, selected - 1); markSelected(true) }
      else if (e.key === "Escape") { close(); input.blur() }
      else if (e.key === "Enter" && items[selected]) { go(items[selected].getAttribute("data-href")) }
    })
    document.addEventListener("click", function (e) {
      if (results && e.target && !results.contains(e.target) && e.target !== input) close()
    })
    window.addEventListener("resize", position)
    window.addEventListener("scroll", position, true)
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

  function fragmentTarget() {
    try { return document.getElementById(decodeURIComponent(location.hash.slice(1))) }
    catch (e) { return null }
  }

  var outlineFrame = null
  function syncOutline() {
    outlineFrame = null
    var rows = $$(".outline-view .tree-item-self[data-path]")
    if (!rows.length) return
    var headings = rows.map(function (row) { return document.getElementById(row.getAttribute("data-path")) })
    var article = $(".site-body-center-column")
    var threshold = Math.max(0, article.getBoundingClientRect().top) + 80
    var active = -1
    headings.forEach(function (heading, i) {
      if (heading && heading.getBoundingClientRect().top <= threshold) active = i
    })
    var target = fragmentTarget()
    var hashIndex = headings.indexOf(target)
    if (target && hashIndex >= 0) {
      var top = target.getBoundingClientRect().top
      if (top >= -1 && top < window.innerHeight) active = hashIndex
    }
    rows.forEach(function (row, i) {
      row.classList.toggle("mod-active", i === active)
      var link = row.querySelector("a")
      if (i === active) link.setAttribute("aria-current", "location")
      else link.removeAttribute("aria-current")
    })
  }

  function queueOutline() {
    if (outlineFrame == null) outlineFrame = requestAnimationFrame(syncOutline)
  }

  window.addEventListener("scroll", function (e) {
    if (e.target === document || e.target.closest?.(".site-body-center-column")) queueOutline()
  }, true)
  document.addEventListener("click", function (e) {
    var link = e.target.closest?.(".outline-view a[href]")
    if (!link || e.defaultPrevented || e.button !== 0 || e.ctrlKey || e.metaKey || e.shiftKey || e.altKey) return
    $$(".outline-view .tree-item-self").forEach(function (row) {
      var rowLink = row.querySelector("a")
      row.classList.toggle("mod-active", rowLink === link)
      if (rowLink === link) rowLink.setAttribute("aria-current", "location")
      else rowLink.removeAttribute("aria-current")
    })
  })
  window.addEventListener("hashchange", syncOutline)
  window.addEventListener("resize", queueOutline)
  syncOutline()

  var pageURL = location.pathname + location.search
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
    pageURL = location.pathname + location.search
    resetScroll()
    var heading = fragmentTarget()
    if (heading) heading.scrollIntoView()
    syncOutline()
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
    window.addEventListener("popstate", function () {
      if (pageURL !== location.pathname + location.search) navigate(location.href, false)
      else queueOutline()
    })
  }
})()
