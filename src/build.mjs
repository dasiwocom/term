import fs from "node:fs"
import path from "node:path"
import { collect } from "./collect.mjs"
import { compilePage } from "./markdown.mjs"
import { renderPage } from "./render.mjs"
import { writeSearch } from "./search.mjs"
import { writeGraph } from "./graph.mjs"
import { copyAssets } from "./assets.mjs"

// Remove index.html files left over from an earlier build (e.g. after a
// permalink change) without bulk-deleting the whole output tree. Static
// assets/ and data/ are never touched.
function pruneStalePages(dir, keep) {
  if (!fs.existsSync(dir)) return 0
  const skip = new Set(["assets", "data"])
  const stale = []
  const walk = (d, rel) => {
    for (const ent of fs.readdirSync(d, { withFileTypes: true })) {
      const p = path.join(d, ent.name)
      const r = rel ? `${rel}/${ent.name}` : ent.name
      if (ent.isDirectory()) {
        if (skip.has(ent.name)) continue
        walk(p, r)
      } else if (ent.name === "index.html" && !keep.has(r)) {
        stale.push(r)
      }
    }
  }
  walk(dir, "")
  const stop = path.resolve(dir)
  for (const rel of stale) {
    try { fs.unlinkSync(path.join(dir, rel)) } catch {}
    let d = path.dirname(path.join(dir, rel))
    while (path.resolve(d) !== stop) {
      try { fs.rmdirSync(d) } catch { break }
      d = path.dirname(d)
    }
  }
  return stale.length
}

export async function build(cfg) {
  const started = Date.now()
  // One version per build busts browser/CDN caches for CSS, JS and data.
  cfg.assetVersion = Date.now().toString(36)
  // Write in place instead of wiping the output tree: bulk recursive deletes are
  // blocked in some sandboxed environments, and every generated file is overwritten.
  fs.mkdirSync(cfg.outputDir, { recursive: true })
  // GitHub Pages: serve the static output verbatim (no Jekyll processing).
  fs.writeFileSync(path.join(cfg.outputDir, ".nojekyll"), "", "utf8")
  // A workflow-based Pages deploy must ship CNAME in the published artifact,
  // otherwise the custom domain binding can be dropped by a later deploy.
  if (cfg.cname) {
    fs.writeFileSync(path.join(cfg.outputDir, "CNAME"), `${cfg.cname}\n`, "utf8")
  }

  const site = await collect(cfg)
  if (!site.pages.length) throw new Error(`no markdown files found in ${cfg.contentDir}`)

  const warnings = []
  for (const page of site.pages) {
    let result
    try {
      result = compilePage(page, site)
    } catch (e) {
      warnings.push(`${page.rel}: ${e.message}`)
      result = { html: `<div class="el-p"><p>Build error: ${e.message}</p></div>`, headings: [], plainText: "" }
    }
    page.headings = result.headings
    page.pageHeadingSlug = result.pageHeadingSlug
    page.plainText = result.plainText
    page.outlinks = result.outlinks || []
    page.previewHtml = result.previewHtml || ""
    const html = renderPage(page, site, result.html, cfg)
    const out = path.join(cfg.outputDir, page.outRel)
    fs.mkdirSync(path.dirname(out), { recursive: true })
    fs.writeFileSync(out, html, "utf8")
  }

  const docs = writeSearch(cfg, site.pages)
  const graph = writeGraph(cfg, site.pages)
  const assets = copyAssets(cfg, site)
  const pruned = pruneStalePages(
    cfg.outputDir,
    new Set(site.pages.map((p) => p.outRel.split(path.sep).join("/"))),
  )

  return {
    pages: site.pages.length,
    index: site.pages.filter((p) => p.isHome).length,
    searchDocs: docs,
    graph,
    attachments: assets,
    pruned,
    warnings,
    ms: Date.now() - started,
    site,
  }
}
