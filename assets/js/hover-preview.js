/* Obsidian-style link hover preview.
   Data is a build-time static index (data/previews.js); the popover DOM and
   all styling come from the scraped Obsidian Publish stylesheet. */
(function () {
  "use strict"

  var PREVIEWS = window.__PB_PREVIEWS__ || {}
  if (!Object.keys(PREVIEWS).length) return
  if (!window.matchMedia || !window.matchMedia("(hover: hover) and (pointer: fine)").matches) return

  function esc(s) {
    return String(s == null ? "" : s)
      .replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;").replace(/'/g, "&#39;")
  }
  function closestLink(node) {
    return node && node.closest ? node.closest("a.internal-link[data-wp-target]") : null
  }

  var popover = null
  var showTimer = null
  var hideTimer = null
  var active = null

  function hide() {
    clearTimeout(showTimer)
    clearTimeout(hideTimer)
    showTimer = hideTimer = null
    if (popover) { popover.remove(); popover = null }
    active = null
  }

  function show(link) {
    var item = PREVIEWS[link.getAttribute("data-wp-target")]
    if (!item) return
    hide()
    active = link

    var box = document.createElement("div")
    box.className = "popover hover-popover"
    box.innerHTML =
      '<div class="markdown-embed"><div class="markdown-embed-content">' +
      '<div class="markdown-preview-view markdown-rendered node-insert-event">' +
      '<div class="markdown-preview-sizer markdown-preview-section">' +
      '<div class="mod-header mod-ui"><h1 class="page-header">' + esc(item.title) + "</h1></div>" +
      (item.html || '<div class="el-p"><p>（暂无预览内容）</p></div>') +
      "</div></div></div></div>"
    document.body.appendChild(box)
    popover = box

    var r = link.getBoundingClientRect()
    var w = box.offsetWidth || 450
    var h = box.offsetHeight || 300
    var left = Math.max(12, Math.min(r.left, window.innerWidth - w - 12))
    var top = r.bottom + 8
    if (top + h > window.innerHeight - 12) top = Math.max(12, r.top - h - 8)
    box.style.left = Math.round(left) + "px"
    box.style.top = Math.round(top) + "px"

    box.addEventListener("mouseenter", function () { clearTimeout(hideTimer) })
    box.addEventListener("mouseleave", function () { hideTimer = setTimeout(hide, 180) })
    box.addEventListener("click", function (e) {
      var a = e.target.closest && e.target.closest("a[href]")
      if (a) hide()
    })
  }

  document.addEventListener("mouseover", function (e) {
    if (popover && popover.contains(e.target)) return
    var link = closestLink(e.target)
    if (!link || link === active) return
    if (popover && e.relatedTarget && popover.contains(e.relatedTarget)) return
    clearTimeout(hideTimer)
    clearTimeout(showTimer)
    active = link
    showTimer = setTimeout(function () { show(link) }, 320)
  })

  document.addEventListener("mouseout", function (e) {
    var link = closestLink(e.target)
    if (!link) return
    if (popover && e.relatedTarget && popover.contains(e.relatedTarget)) return
    clearTimeout(showTimer)
    hideTimer = setTimeout(hide, 220)
  })

  document.addEventListener("click", function (e) {
    if (e.target.closest && e.target.closest("a.internal-link")) hide()
  })
  /* Only a real page scroll closes the preview. Scrolling inside the popover
     must NOT close it (the previous capture listener killed every wheel). */
  window.addEventListener("scroll", function (e) {
    var t = e.target
    if (popover && t && t.nodeType === 1 && popover.contains(t)) return
    hide()
  }, true)
  window.addEventListener("resize", hide)
  document.addEventListener("keydown", function (e) { if (e.key === "Escape") hide() })
})()
