import fs from "node:fs"
import path from "node:path"
import { collect } from "./collect.mjs"
import { compilePage } from "./markdown.mjs"
import { renderPage } from "./render.mjs"
import { writeSearch } from "./search.mjs"
import { writeGraph } from "./graph.mjs"
import { copyAssets } from "./assets.mjs"

export async function build(cfg) {
  const started = Date.now()
  fs.rmSync(cfg.outputDir, { recursive: true, force: true })
  fs.mkdirSync(cfg.outputDir, { recursive: true })
  // GitHub Pages: serve the static output verbatim (no Jekyll processing).
  fs.writeFileSync(path.join(cfg.outputDir, ".nojekyll"), "", "utf8")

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

  return {
    pages: site.pages.length,
    index: site.pages.filter((p) => p.isHome).length,
    searchDocs: docs,
    graph,
    attachments: assets,
    warnings,
    ms: Date.now() - started,
    site,
  }
}
