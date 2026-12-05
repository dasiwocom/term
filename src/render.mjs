import { escapeHtml, escapeAttr, UI } from "./util.mjs"
import { GRAPH_HTML } from "./graph-template.mjs"

const GROUP_NAMES = {
  guide: "指南",
  reference: "参考",
  features: "功能",
  docs: "文档",
}
const GROUP_ORDER = ["guide", "reference", "features"]

function navItem(page, current, rootRel) {
  const active = page === current ? " mod-active" : ""
  const href = rootRel + page.outRel
  return `<div class="tree-item"><div class="tree-item-self is-clickable${active}" data-path="${escapeAttr(page.permalink)}"><div class="tree-item-inner"><a class="internal-link" href="${escapeAttr(href)}">${escapeHtml(page.title)}</a></div></div></div>`
}

function navGroup(name, items, current, rootRel) {
  const inner = items.map((p) => navItem(p, current, rootRel)).join("")
  return `<div class="tree-item is-collapsed"><div class="tree-item-self mod-collapsible is-clickable" data-path="${escapeAttr(name)}"><div class="tree-item-icon collapse-icon is-collapsed">${UI.triangle || ""}</div><div class="tree-item-inner">${escapeHtml(GROUP_NAMES[name] || name)}</div></div><div class="tree-item-children">${inner}</div></div>`
}

function buildNav(pages, current, rootRel) {
  const home = pages.find((p) => p.isHome)
  const groups = new Map()
  const loose = []
  for (const p of pages) {
    if (p.isHome) continue
    const segs = p.permalink.split("/")
    if (segs.length < 2) {
      loose.push(p)
      continue
    }
    const g = segs[0]
    if (!groups.has(g)) groups.set(g, [])
    groups.get(g).push(p)
  }
  const parts = []
  if (home) parts.push(navItem(home, current, rootRel))
  for (const g of GROUP_ORDER) {
    if (groups.has(g)) {
      parts.push(navGroup(g, groups.get(g), current, rootRel))
      groups.delete(g)
    }
  }
  for (const [g, items] of groups) parts.push(navGroup(g, items, current, rootRel))
  for (const p of loose) parts.push(navItem(p, current, rootRel))
  return `<div class="tree-item"><div class="tree-item-self mod-root is-clickable" data-path=""><div class="tree-item-inner"></div></div><div class="tree-item-children">${parts.join("")}</div></div>`
}

function buildOutline(headings) {
  if (!headings.length) return ""
  const items = headings
    .map(
      (h) =>
        `<div class="tree-item"><div class="tree-item-self is-clickable" data-path="${escapeAttr(h.slug)}"><div class="tree-item-inner" style="padding-left:${(h.level - 1) * 12}px"><a class="internal-link" href="#${escapeAttr(h.slug)}">${escapeHtml(h.text)}</a></div></div></div>`,
    )
    .join("")
  return `<div class="outline-view-outer node-insert-event"><div class="outline-view"><div class="tree-item"><div class="tree-item-self mod-root is-clickable" data-path=""><div class="tree-item-inner"></div></div><div class="tree-item-children">${items}</div></div></div></div>`
}

export function renderPage(page, site, bodyHtml, cfg) {
  const r = page.rootRel
  const theme = cfg.defaultTheme === "dark" ? "theme-dark" : "theme-light"
  const cssclasses = Array.isArray(page.frontmatter.cssclasses)
    ? page.frontmatter.cssclasses.join(" ")
    : String(page.frontmatter.cssclasses || "")
  const root = r + "index.html"
  const nav = buildNav(site.pages, page, r)
  const outline = cfg.showOutline ? buildOutline(page.headings) : ""
  const graphHtml = cfg.showGraph ? GRAPH_HTML : ""
  const scripts = [
    `<script src="${r}data/search.js"></script>`,
    cfg.hoverPreview ? `<script src="${r}data/previews.js"></script>` : "",
    cfg.showGraph ? `<script src="${r}data/graph.js"></script>` : "",
    `<script src="${r}assets/js/publish.js"></script>`,
    cfg.hoverPreview ? `<script src="${r}assets/js/hover-preview.js"></script>` : "",
    cfg.showGraph ? `<script src="${r}assets/js/graph.js"></script>` : "",
  ].filter(Boolean).join("\n")

  const fm = page.yaml
    ? `<div class="el-pre mod-frontmatter mod-ui"><pre class="frontmatter language-yaml" style="display: none;"><code class="language-yaml is-loaded">${escapeHtml(page.yaml)}</code></pre></div>`
    : ""

  return `<!DOCTYPE html>
<html lang="zh-CN">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${escapeHtml(page.title === cfg.siteName ? cfg.siteName : `${page.title} - ${cfg.siteName}`)}</title>
<link rel="icon" type="image/x-icon" href="${r}assets/img/favicon.ico">
<link rel="icon" type="image/x-icon" sizes="96x96" href="${r}assets/img/favicon-96x96.png">
<link rel="stylesheet" href="${r}assets/css/app.css">
<link rel="stylesheet" href="${r}assets/css/publish.css">
<link rel="stylesheet" href="${r}assets/katex/katex.min.css">
<link rel="stylesheet" href="${r}assets/css/publish-site.css">
</head>
<body class="styled-scrollbars ${theme}">
<script>try{var t=localStorage.getItem("publish-theme");if(t==="dark"||t==="light"){document.body.className=document.body.className.replace(/theme-(dark|light)/,"theme-"+t)}}catch(e){}</script>
<div class="published-container print is-readable-line-width has-navigation has-outline${cfg.showGraph ? " has-graph" : ""}" style=""><div class="site-body"><div class="site-body-left-column"><div class="site-body-left-column-inner"><a class="site-body-left-column-site-name" href="${escapeAttr(root)}">${escapeHtml(cfg.siteName)}</a><div class="site-body-left-column-site-theme-toggle"><div class="checkbox-container"></div></div><div class="search-view-outer"><div class="search-view-container"><span class="published-search-icon">${UI.search || ""}</span><input class="search-bar" tabindex="0" type="text" placeholder="搜索页面或标题..." autocomplete="off"></div></div><div class="nav-view-outer"><div class="nav-view">${nav}</div></div></div></div><div class="site-body-center-column"><div class="site-header">${UI.menu || ""}<a class="site-header-text" href="${escapeAttr(root)}">${escapeHtml(cfg.siteName)}</a></div><div class="render-container"><div class="render-container-inner"><div class="publish-renderer"><div class="markdown-preview-view markdown-rendered node-insert-event ${escapeAttr(cssclasses)}" tabindex="-1"><div class="markdown-preview-sizer markdown-preview-section"><div class="markdown-preview-pusher"></div><div class="mod-header mod-ui"><h1 class="page-header">${escapeHtml(page.title)}</h1></div>${fm}${bodyHtml}<div class="mod-footer mod-ui"></div></div></div></div><div class="not-found-container" style="display: none;"><div class="not-found-image"></div><div class="not-found-title">Not found</div><div class="not-found-description"></div></div></div><div class="site-body-right-column"><div class="site-body-right-column-inner">${graphHtml}${outline}</div></div><div class="site-footer"></div></div><div class="nav-backdrop"></div></div>
<script>window.__PB_ROOT__=${JSON.stringify(r)};window.__PB_PAGE__=${JSON.stringify(page.permalink)};</script>
${scripts}
</body>
</html>
`
}
