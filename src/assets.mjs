import fs from "node:fs"
import path from "node:path"

function copyDir(from, to) {
  if (!fs.existsSync(from)) return
  fs.mkdirSync(to, { recursive: true })
  for (const entry of fs.readdirSync(from, { withFileTypes: true })) {
    const src = path.join(from, entry.name)
    const dst = path.join(to, entry.name)
    if (entry.isDirectory()) copyDir(src, dst)
    else fs.copyFileSync(src, dst)
  }
}

export function copyAssets(cfg, site) {
  // Obsidian Publish theme assets (app.css / publish.css / fonts / imgs)
  // plus publish-site.css and publish.js which live in the same assets tree.
  copyDir(cfg.assetsDir, path.join(cfg.outputDir, "assets"))

  // KaTeX stylesheet + fonts, rendered at build time by rehype-katex
  const katexDir = path.resolve(cfg.root, "node_modules/katex/dist")
  if (fs.existsSync(katexDir)) {
    const out = path.join(cfg.outputDir, "assets/katex")
    fs.mkdirSync(out, { recursive: true })
    const css = path.join(katexDir, "katex.min.css")
    if (fs.existsSync(css)) fs.copyFileSync(css, path.join(out, "katex.min.css"))
    copyDir(path.join(katexDir, "fonts"), path.join(out, "fonts"))
  }

  // user attachments referenced by ![[image.png]]
  let n = 0
  for (const rel of site.attachments) {
    const src = path.join(cfg.contentDir, rel)
    const dst = path.join(cfg.outputDir, rel)
    if (!fs.existsSync(src)) continue
    fs.mkdirSync(path.dirname(dst), { recursive: true })
    fs.copyFileSync(src, dst)
    n++
  }
  return n
}
