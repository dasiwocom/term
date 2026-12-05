#!/usr/bin/env node
import fs from "node:fs"
import path from "node:path"
import http from "node:http"
import { fileURLToPath } from "node:url"
import { loadConfig } from "../src/config.mjs"
import { build } from "../src/build.mjs"

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..")
const argv = process.argv.slice(2)
const cmd = argv[0] && !argv[0].startsWith("--") ? argv[0] : "build"

const opts = {}
for (let i = 0; i < argv.length; i++) {
  const a = argv[i]
  if (!a.startsWith("--")) continue
  const eq = a.indexOf("=")
  if (eq > 0) opts[a.slice(2, eq)] = a.slice(eq + 1)
  else {
    const key = a.slice(2)
    const next = argv[i + 1]
    opts[key] = next && !next.startsWith("--") ? (i++, next) : true
  }
}

const overrides = {}
if (opts.content) overrides.contentDir = opts.content
if (opts.output) overrides.outputDir = opts.output
if (opts.config) overrides.configFile = opts.config
if (opts["site-name"]) overrides.siteName = opts["site-name"]
if (opts.theme) overrides.defaultTheme = opts.theme

const cfg = loadConfig(ROOT, overrides)
const port = Number(opts.port || 4173)

const MIME = {
  ".html": "text/html; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".gif": "image/gif",
  ".webp": "image/webp",
  ".ico": "image/x-icon",
  ".woff": "font/woff",
  ".woff2": "font/woff2",
  ".ttf": "font/ttf",
}

function serve() {
  if (!fs.existsSync(cfg.outputDir)) {
    console.error(`[publish] ${cfg.outputDir} does not exist. Run "publish build" first.`)
    process.exit(1)
  }
  http
    .createServer((req, res) => {
      let rel = decodeURIComponent((req.url || "/").split("?")[0])
      if (rel.startsWith("/")) rel = rel.slice(1)
      if (rel === "" || rel.endsWith("/")) rel += "index.html"
      let file = path.resolve(cfg.outputDir, rel)
      if (!file.startsWith(cfg.outputDir)) {
        res.writeHead(403).end("Forbidden")
        return
      }
      // Canonicalize a permalink without a trailing slash (e.g. /reference/latex)
      // to its directory form so relative asset/link paths resolve correctly.
      if (fs.existsSync(file) && fs.statSync(file).isDirectory()) {
        if (fs.existsSync(path.join(file, "index.html"))) {
          res.writeHead(301, { Location: (req.url || "/").split("?")[0] + "/" }).end()
          return
        }
      }
      if (!fs.existsSync(file)) file = path.join(cfg.outputDir, rel, "index.html")
      if (!fs.existsSync(file) || !fs.statSync(file).isFile()) {
        res.writeHead(404, { "Content-Type": "text/plain; charset=utf-8" }).end("404 Not Found")
        return
      }
      res.writeHead(200, { "Content-Type": MIME[path.extname(file).toLowerCase()] || "application/octet-stream" })
      fs.createReadStream(file).pipe(res)
    })
    .listen(port, () => {
      console.log(`[publish] serving ${cfg.outputDir} at http://localhost:${port}`)
    })
}

// Rebuild automatically when markdown in content/ changes, so a live preview
// picks up newly added notes without restarting the server.
function watch() {
  const contentAbs = path.resolve(ROOT, cfg.contentDir)
  let timer = null
  const rebuild = () => {
    clearTimeout(timer)
    timer = setTimeout(async () => {
      try {
        const r = await build(cfg)
        console.log(`[publish] rebuilt ${r.pages} pages (${r.ms}ms)`)
      } catch (e) {
        console.error("[publish] rebuild failed:", e)
      }
    }, 400)
  }
  try {
    fs.watch(contentAbs, { recursive: true }, (_evt, filename) => {
      if (!filename) return
      const segs = String(filename).split(/[\\/]/)
      if (segs.some((s) => s.startsWith("."))) return // .obsidian, .gitkeep, ...
      if (!/\.md$/i.test(filename)) return
      rebuild()
    })
    console.log(`[publish] watching ${contentAbs} for .md changes`)
  } catch (e) {
    console.warn(`[publish] watch unavailable: ${e.message}`)
  }
}

async function main() {
  if (cmd === "serve") {
    serve()
    return
  }
  if (cmd !== "build") {
    console.error(`[publish] unknown command: ${cmd}`)
    process.exit(1)
  }
  const result = await build(cfg)
  console.log(
    `[publish] built ${result.pages} pages (${result.index} index), ` +
      `${result.searchDocs} search docs, ${result.attachments} attachments in ${result.ms}ms`,
  )
  console.log(`[publish] output -> ${cfg.outputDir}`)
  if (result.warnings.length) {
    console.warn("[publish] warnings:")
    result.warnings.forEach((w) => console.warn("  " + w))
  }
  if (opts.serve === true) serve()
  if (opts.watch === true || opts.watch === "true") watch()
}

main().catch((e) => {
  console.error("[publish] build failed:", e)
  process.exit(1)
})
