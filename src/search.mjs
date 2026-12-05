import fs from "node:fs"
import path from "node:path"

export function writeSearch(cfg, pages) {
  const items = pages.map((p) => ({
    title: p.title,
    url: p.outRel,
    permalink: p.permalink,
    description: p.description,
    aliases: p.aliases,
    tags: p.tags,
    headings: p.headings.map((h) => h.text),
    body: p.plainText.slice(0, 6000),
  }))
  const dir = path.join(cfg.outputDir, "data")
  fs.mkdirSync(dir, { recursive: true })
  const json = JSON.stringify(items)
  fs.writeFileSync(path.join(dir, "search.json"), json, "utf8")
  // A JS wrapper keeps the index usable when the site is opened via file://
  // (fetch() of a local JSON file is blocked by the browser there).
  fs.writeFileSync(path.join(dir, "search.js"), `window.__PB_SEARCH__=${json};\n`, "utf8")
  return items.length
}
