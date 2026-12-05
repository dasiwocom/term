import fs from "node:fs"
import path from "node:path"
import { globby } from "globby"
import YAML from "yaml"
import { normKey } from "./util.mjs"

export function splitFrontmatter(raw) {
  const m = /^---\r?\n([\s\S]*?)\r?\n---[ \t]*\r?\n?/.exec(raw)
  if (!m) return { data: {}, body: raw, yaml: "" }
  let data = {}
  try {
    data = YAML.parse(m[1]) || {}
  } catch (e) {
    console.warn(`[publish] bad frontmatter: ${e.message}`)
  }
  return { data, body: raw.slice(m[0].length), yaml: m[1] }
}

function normalizePermalink(p) {
  if (p == null) return null
  const s = String(p).trim()
  if (s === "" || s === "/") return "/"
  return s.replace(/^\/+|\/+$/g, "").replace(/\.html?$/i, "")
}

export async function collect(cfg) {
  const files = await globby(["**/*.md"], { cwd: cfg.contentDir, dot: false, gitignore: true })
  const attachments = await globby(["**/*"], {
    cwd: cfg.contentDir,
    onlyFiles: true,
    dot: false,
    ignore: ["**/*.md"],
  })
  const attachByName = new Map()
  for (const a of attachments) {
    const key = normKey(path.basename(a))
    if (!attachByName.has(key)) attachByName.set(key, a)
  }

  const pages = []
  for (const rel of files.sort()) {
    const raw = fs.readFileSync(path.join(cfg.contentDir, rel), "utf8")
    const { data, body, yaml } = splitFrontmatter(raw)
    if (data.draft === true || data.publish === false) continue

    const slugPath = rel.replace(/\.md$/i, "").replace(/\\/g, "/")
    const basename = path.basename(slugPath)
    const declared = normalizePermalink(data.permalink)
    const permalink = declared || slugPath.replace(/\/index$/, "")
    const isHome = permalink === "/"
    const outRel = isHome ? "index.html" : `${permalink}/index.html`
    const outDir = isHome ? "" : permalink
    const depth = outDir ? outDir.split("/").filter(Boolean).length : 0
    const rootRel = depth ? "../".repeat(depth) : "./"

    const aliases = Array.isArray(data.aliases)
      ? data.aliases.map(String)
      : data.aliases
        ? [String(data.aliases)]
        : []
    const tags = Array.isArray(data.tags)
      ? data.tags.map(String)
      : data.tags
        ? [String(data.tags)]
        : []

    pages.push({
      rel,
      slugPath,
      basename,
      frontmatter: data,
      yaml,
      title: String(data.title || basename),
      description: String(data.description || ""),
      aliases,
      tags,
      permalink,
      isHome,
      outRel,
      outDir,
      rootRel,
      body,
      headings: [],
      plainText: "",
    })
  }

  // Empty content is a valid state (fresh deploy): emit one blank home page
  // instead of failing, so GitHub Pages never serves a 404 for "/".
  if (!pages.length) {
    const name = String(cfg.siteName || "Publish")
    pages.push({
      rel: "index.md",
      slugPath: "index",
      basename: "index",
      frontmatter: { title: name, permalink: "/" },
      yaml: "",
      title: name,
      description: "",
      aliases: [],
      tags: [],
      permalink: "/",
      isHome: true,
      outRel: "index.html",
      outDir: "",
      depth: 0,
      rootRel: "./",
      body: "",
      headings: [],
      plainText: "",
    })
  }

  const lookup = new Map()
  const put = (key, page) => {
    const k = normKey(key)
    if (k && !lookup.has(k)) lookup.set(k, page)
  }
  for (const p of pages) {
    put(p.permalink === "/" ? "index" : p.permalink, p)
    put(p.slugPath, p)
    put(p.slugPath + ".md", p)
    put(p.title, p)
    put(p.basename, p)
    for (const a of p.aliases) put(a, p)
  }

  const resolve = (target) => {
    if (!target) return null
    const t = String(target).trim().replace(/\\/g, "/").replace(/^\.\//, "").replace(/\.md$/i, "")
    const direct = lookup.get(normKey(t))
    if (direct) return direct
    const seg = t.split("/").pop()
    return lookup.get(normKey(seg)) || null
  }

  const href = (from, to) => (from ? from.rootRel : "./") + to.outRel
  const attachment = (from, name) => {
    const rel = attachByName.get(normKey(path.basename(name)))
    return rel ? (from ? from.rootRel : "./") + rel.split(path.sep).join("/") : null
  }

  return { pages, lookup, resolve, href, attachment, attachments }
}
