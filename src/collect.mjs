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

// A permalink is ONE path segment. Folder index.md supplies the prefix for all
// of its children; a regular file's permalink only renames that one file.
// Full paths, leading slashes and .md/.html suffixes are normalized away.
function cleanSegment(p) {
  if (p == null) return null
  let s = String(p).trim().replace(/^\/+|\/+$/g, "").replace(/\.(md|html?)$/i, "")
  if (!s || s === ".") return null
  if (s.includes("/")) s = s.split("/").filter(Boolean).pop() || ""
  return s || null
}

// Resolve a filesystem folder to its URL prefix, applying each level's
// <folder>/index.md permalink in turn (nested folders supported).
function folderPrefix(dir, folders) {
  if (!dir) return ""
  const acc = []
  const out = []
  for (const seg of dir.split("/").filter(Boolean)) {
    acc.push(seg)
    const f = folders.get(acc.join("/"))
    out.push(f && f.permalink ? f.permalink : seg)
  }
  return out.join("/")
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

  // Pass 1: parse every markdown file, keep its filesystem location.
  const parsed = []
  for (const rel of files.sort()) {
    const raw = fs.readFileSync(path.join(cfg.contentDir, rel), "utf8")
    const { data, body, yaml } = splitFrontmatter(raw)
    if (data.draft === true || data.publish === false) continue
    const posix = rel.replace(/\\/g, "/")
    const slugPath = posix.replace(/\.md$/i, "")
    const cut = slugPath.lastIndexOf("/")
    const dir = cut >= 0 ? slugPath.slice(0, cut) : ""
    const basename = cut >= 0 ? slugPath.slice(cut + 1) : slugPath
    parsed.push({ rel, posix, slugPath, dir, basename, data, body, yaml })
  }

  // Pass 2: <folder>/index.md holds folder-level properties (permalink, title).
  const folders = new Map()
  for (const p of parsed) {
    if (p.basename !== "index" || !p.dir) continue
    folders.set(p.dir, {
      permalink: cleanSegment(p.data.permalink),
      title: p.data.title ? String(p.data.title) : null,
    })
  }

  // Pass 3: compute URLs. index.md is never a separate nav entry -- it becomes
  // the folder node itself and its permalink is the folder's URL prefix.
  const pages = []
  for (const p of parsed) {
    const declared = cleanSegment(p.data.permalink)
    const isFolderIndex = p.basename === "index" && !!p.dir
    const prefix = p.dir ? folderPrefix(p.dir, folders) : ""
    let permalink
    if (!p.dir) permalink = p.basename === "index" ? "/" : declared || p.basename
    else permalink = isFolderIndex ? prefix : `${prefix}/${declared || p.basename}`

    const isHome = permalink === "/"
    // outRel is where the file is written; url is the clean link shown in the
    // address bar (never index.html).
    const outRel = isHome ? "index.html" : `${permalink}/index.html`
    const url = isHome ? "" : `${permalink}/`
    const outDir = isHome ? "" : permalink
    const depth = outDir ? outDir.split("/").filter(Boolean).length : 0
    const rootRel = depth ? "../".repeat(depth) : "./"

    const aliases = Array.isArray(p.data.aliases)
      ? p.data.aliases.map(String)
      : p.data.aliases
        ? [String(p.data.aliases)]
        : []
    const tags = Array.isArray(p.data.tags)
      ? p.data.tags.map(String)
      : p.data.tags
        ? [String(p.data.tags)]
        : []
    const folder = p.dir ? folders.get(p.dir) : null
    const title = String(
      p.data.title ||
        (isFolderIndex && folder && folder.title) ||
        (isFolderIndex ? path.basename(p.dir) : p.basename),
    )

    pages.push({
      rel: p.rel,
      slugPath: p.slugPath,
      basename: p.basename,
      dir: p.dir,
      isFolderIndex,
      frontmatter: p.data,
      yaml: p.yaml,
      title,
      description: String(p.data.description || ""),
      aliases,
      tags,
      permalink,
      isHome,
      outRel,
      url,
      outDir,
      rootRel,
      body: p.body,
      headings: [],
      plainText: "",
    })
  }

  // A site always needs a root page: emit a blank home page when content has
  // no root index.md (empty content, or all notes living in subfolders).
  if (!pages.some((p) => p.isHome)) {
    const name = String(cfg.siteName || "Publish")
    pages.push({
      rel: "index.md",
      slugPath: "index",
      basename: "index",
      dir: "",
      isFolderIndex: false,
      frontmatter: { title: name, permalink: "/" },
      yaml: "",
      title: name,
      description: "",
      aliases: [],
      tags: [],
      permalink: "/",
      isHome: true,
      outRel: "index.html",
      url: "",
      outDir: "",
      rootRel: "./",
      body: "",
      headings: [],
      plainText: "",
    })
  }

  const seen = new Map()
  for (const p of pages) {
    if (seen.has(p.permalink)) {
      console.warn(`[publish] duplicate permalink "${p.permalink}": ${seen.get(p.permalink)} vs ${p.rel}`)
    } else seen.set(p.permalink, p.rel)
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
    if (p.dir) put(p.dir + "/" + p.basename, p)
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

  const href = (from, to) => (from ? from.rootRel : "./") + to.url
  const attachment = (from, name) => {
    const rel = attachByName.get(normKey(path.basename(name)))
    return rel ? (from ? from.rootRel : "./") + rel.split(path.sep).join("/") : null
  }

  return { pages, lookup, resolve, href, attachment, attachments }
}
