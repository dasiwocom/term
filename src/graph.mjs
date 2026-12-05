import fs from "node:fs"
import path from "node:path"

/* Build-time graph + hover-preview data.

   Data is emitted as JS wrappers (not JSON) so the site also works from
   file:// without fetch/CORS restrictions. */
export function writeGraph(cfg, pages) {
  const dir = path.join(cfg.outputDir, "data")
  fs.mkdirSync(dir, { recursive: true })

  const nodes = {}, slugs = {}, titles = {}, previews = {}
  const byRel = new Map()
  for (const p of pages) {
    const id = p.rel
    byRel.set(id, p)
    nodes[id] = false
    slugs[id] = p.permalink === "/" ? "/" : String(p.permalink).replace(/^\/+|\/+$/g, "")
    titles[id] = p.title
    previews[p.permalink] = {
      title: p.title,
      url: p.outRel,
      html: p.previewHtml || "",
    }
  }

  const degree = {}
  const seen = new Set()
  const links = []
  for (const p of pages) {
    for (const target of p.outlinks || []) {
      if (!byRel.has(target) || target === p.rel) continue
      const a = p.rel, b = target
      const key = a < b ? a + "\u0000" + b : b + "\u0000" + a
      if (seen.has(key)) continue
      seen.add(key)
      links.push([a, b])
      degree[a] = (degree[a] || 0) + 1
      degree[b] = (degree[b] || 0) + 1
    }
  }

  // Deterministic global layout: well-linked notes sit near the centre.
  const ids = Object.keys(nodes)
  const order = ids.slice().sort((x, y) => (degree[y] || 0) - (degree[x] || 0) || x.localeCompare(y))
  const globalPositions = {}
  order.forEach((id, i) => {
    const ang = i * 2.399963
    const rad = 36 + Math.sqrt(i) * 44
    globalPositions[id] = [Math.cos(ang) * rad, Math.sin(ang) * rad]
  })

  // Per-page local layouts: current note at the centre, its neighbours evenly
  // spread over two rings. The renderer uses these as settled coordinates,
  // which keeps labels from piling up in the small 262x250 panel.
  const adj = {}
  for (const [a, b] of links) {
    ;(adj[a] || (adj[a] = [])).push(b)
    ;(adj[b] || (adj[b] = [])).push(a)
  }
  const pagePositions = {}
  for (const p of pages) {
    const center = p.rel
    const others = (adj[center] || []).filter((x) => x !== center).sort()
    const map = { [center]: [0, 0] }
    const firstRing = Math.min(8, others.length)
    others.forEach((id, i) => {
      const ring = i < 8 ? 0 : 1
      const idx = ring === 0 ? i : i - 8
      const count = ring === 0 ? firstRing : others.length - 8
      const ang = -Math.PI / 2 + (idx * 2 * Math.PI) / Math.max(1, count) + ring * 0.35
      const rad = ring === 0 ? 112 : 205
      map[id] = [Math.cos(ang) * rad, Math.sin(ang) * rad]
    })
    pagePositions[center] = map
  }

  const graph = { nodes, links, slugs, titles, globalPositions, pagePositions }
  fs.writeFileSync(path.join(dir, "graph.js"), "window.__GRAPH__ = " + JSON.stringify(graph) + ";\n", "utf8")
  fs.writeFileSync(path.join(dir, "previews.js"), "window.__PB_PREVIEWS__ = " + JSON.stringify(previews) + ";\n", "utf8")
  return { nodes: ids.length, links: links.length, previews: Object.keys(previews).length }
}
