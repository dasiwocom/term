import { escapeHtml, escapeAttr, UI } from "./util.mjs"
import { GRAPH_HTML } from "./graph-template.mjs"

function navItem(page, current, rootRel) {
  const active = page === current ? " mod-active" : ""
  const href = rootRel + page.url
  return `<div class="tree-item"><div class="tree-item-self is-clickable${active}" data-path="${escapeAttr(page.permalink)}"><div class="tree-item-inner"><a class="internal-link" href="${escapeAttr(href)}">${escapeHtml(page.title)}</a></div></div></div>`
}

// Quartz-style folder node: the arrow toggles children, the name links to
// <folder>/index.md. Without an index page the name stays plain text.
function navFolder(name, indexPage, children, current, rootRel, pathKey) {
  const active = indexPage && indexPage === current ? " mod-active" : ""
  const label = indexPage
    ? `<a class="internal-link" href="${escapeAttr(rootRel + indexPage.url)}">${escapeHtml(name)}</a>`
    : `<span>${escapeHtml(name)}</span>`
  return `<div class="tree-item is-collapsed"><div class="tree-item-self mod-collapsible is-clickable${active}" data-path="${escapeAttr(pathKey || name)}"><div class="tree-item-icon collapse-icon is-collapsed">${UI.triangle || ""}</div><div class="tree-item-inner">${label}</div></div><div class="tree-item-children">${children}</div></div>`
}

// Build the tree from filesystem folders, not from URL segments: index.md is
// folded into its folder node instead of being emitted as a duplicate entry.
function buildNav(pages, current, rootRel) {
  // content/index.md is the root home page, never a navigation entry (Quartz).
  // A folder's index.md only supplies its display name + link target.
  const root = { name: "", folders: new Map(), pages: [], index: null }
  const nodeFor = (dir) => {
    let node = root
    const acc = []
    for (const seg of dir.split("/").filter(Boolean)) {
      acc.push(seg)
      if (!node.folders.has(seg)) {
        node.folders.set(seg, { name: seg, folders: new Map(), pages: [], index: null })
      }
      node = node.folders.get(seg)
    }
    return node
  }
  for (const p of pages) {
    if (p.isHome) continue
    const node = nodeFor(p.dir)
    if (p.isFolderIndex) node.index = p
    else node.pages.push(p)
  }

  const renderNode = (node, parentPrefix) => {
    // The index page's permalink already is the folder's full URL prefix.
    const prefix = node.index
      ? node.index.permalink
      : parentPrefix
        ? `${parentPrefix}/${node.name}`
        : node.name
    const kids = []
    for (const [, child] of node.folders) kids.push(renderNode(child, prefix))
    for (const p of node.pages) kids.push(navItem(p, current, rootRel))
    const label = node.index ? node.index.title : node.name
    return navFolder(label, node.index, kids.join(""), current, rootRel, prefix)
  }

  const parts = []
  for (const [, child] of root.folders) parts.push(renderNode(child, ""))
  for (const p of root.pages) parts.push(navItem(p, current, rootRel))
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
  const root = r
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
