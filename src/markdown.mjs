import { unified } from "unified"
import remarkParse from "remark-parse"
import remarkGfm from "remark-gfm"
import remarkMath from "remark-math"
import remarkRehype from "remark-rehype"
import rehypeKatex from "rehype-katex"
import rehypeHighlight from "rehype-highlight"
import { toHtml } from "hast-util-to-html"
import { toText } from "hast-util-to-text"
import { visit, SKIP } from "unist-util-visit"
import GithubSlugger from "github-slugger"
import {
  UI,
  calloutIcon,
  escapeHtml,
  escapeAttr,
  slugify,
  PLACEHOLDER_IMG,
} from "./util.mjs"

/* ------------------------------------------------------------------ *
 * mdast pass: Obsidian inline syntax -> raw html nodes
 * ------------------------------------------------------------------ */

const SKIP_TYPES = new Set(["code", "inlineCode", "math", "inlineMath", "html"])

function transformText(value, ctx) {
  const cleaned = value.replace(/%%[\s\S]*?%%/g, "")
  const nodes = []
  const re =
    /!\[\[([^\]]+)\]\]|\[\[([^\]]+)\]\]|==([^=\n]+)==|(^|[\s(])(#[\p{L}\p{N}_/-]+)/gu
  let last = 0
  let m
  while ((m = re.exec(cleaned))) {
    if (m.index > last) nodes.push({ type: "text", value: cleaned.slice(last, m.index) })
    if (m[1] !== undefined) nodes.push(...embedNode(m[1], ctx))
    else if (m[2] !== undefined) nodes.push(wikiNode(m[2], ctx))
    else if (m[3] !== undefined)
      nodes.push({
        type: "html",
        value: `<mark data-highlight="">${escapeHtml(m[3])}</mark>`,
      })
    else if (m[5] !== undefined) {
      if (m[4]) nodes.push({ type: "text", value: m[4] })
      nodes.push({
        type: "html",
        value: `<a class="tag" href="#" rel="noopener">${escapeHtml(m[5])}</a>`,
      })
    }
    last = re.lastIndex
  }
  if (last < cleaned.length) nodes.push({ type: "text", value: cleaned.slice(last) })
  return nodes.length ? nodes : [{ type: "text", value: "" }]
}

function wikiNode(inner, ctx) {
  let targetRaw = inner
  let alias = null
  const pipe = inner.indexOf("|")
  if (pipe >= 0) {
    targetRaw = inner.slice(0, pipe)
    alias = inner.slice(pipe + 1)
  }
  let frag = ""
  const hash = targetRaw.indexOf("#")
  if (hash >= 0) {
    frag = targetRaw.slice(hash + 1).trim()
    targetRaw = targetRaw.slice(0, hash)
  }
  targetRaw = targetRaw.trim()
  const to = targetRaw ? ctx.resolve(targetRaw) : ctx.page
  if (to) ctx.outlinks.add(to.rel)
  const plainFrag = frag.replace(/^\^/, "")
  const label =
    alias || (frag ? (targetRaw ? `${targetRaw} > ${plainFrag}` : plainFrag) : targetRaw || ctx.page.title)
  const href = to ? ctx.href(ctx.page, to) : "#"
  const anchor = frag
    ? "#" + (frag.startsWith("^") ? encodeURIComponent(frag) : slugify(frag))
    : ""
  const cls = to ? "internal-link" : "internal-link is-unresolved"
  const attrs = [
    `class="${cls}"`,
    `href="${escapeAttr(href + anchor)}"`,
    `data-href="${escapeAttr(inner)}"`,
    to ? `data-wp-target="${escapeAttr(to.permalink)}"` : "",
    to ? "" : `aria-disabled="true"`,
  ]
    .filter(Boolean)
    .join(" ")
  return { type: "html", value: `<a ${attrs}>${escapeHtml(label)}</a>` }
}

function embedNode(inner, ctx) {
  let target = inner
  let alias = null
  const pipe = inner.indexOf("|")
  if (pipe >= 0) {
    target = inner.slice(0, pipe)
    alias = inner.slice(pipe + 1)
  }
  const hash = target.indexOf("#")
  if (hash >= 0) target = target.slice(0, hash)
  target = target.trim()

  const isImage = /\.(png|jpe?g|gif|svg|webp|bmp|avif)$/i.test(target)
  const widthNum = /^\d+$/.test(String(alias || "").trim()) ? String(alias).trim() : ""
  const alt = alias && !widthNum ? alias : target

  if (isImage) {
    const found = ctx.attachment(ctx.page, target)
    const src = found || PLACEHOLDER_IMG
    const w = widthNum ? ` width="${widthNum}"` : ""
    return [
      {
        type: "html",
        value: `<span class="internal-embed image-embed is-loaded" src="${escapeAttr(target)}" alt="${escapeAttr(alt)}"${w}><img alt="${escapeAttr(alt)}"${w} src="${escapeAttr(src)}"></span>`,
      },
    ]
  }
  const to = ctx.resolve(target)
  if (to) ctx.outlinks.add(to.rel)
  const href = to ? ctx.href(ctx.page, to) : "#"
  return [
    {
      type: "html",
      value: `<span class="internal-embed markdown-embed inline-embed is-loaded" src="${escapeAttr(inner)}" alt="${escapeAttr(alias || target)}"><a class="internal-link${to ? "" : " is-unresolved"}" href="${escapeAttr(href)}">${escapeHtml(alias || target)}</a></span>`,
    },
  ]
}

function walkMdast(node, ctx) {
  if (!Array.isArray(node.children)) return
  const out = []
  for (const child of node.children) {
    if (child.type === "text") out.push(...transformText(child.value, ctx))
    else if (SKIP_TYPES.has(child.type)) out.push(child)
    else {
      walkMdast(child, ctx)
      out.push(child)
    }
  }
  node.children = out
}

function remarkObsidianMath() {
  return (tree, file) => {
    const source = String(file)
    visit(tree, ["math", "inlineMath"], (node) => {
      // Preserve punctuation used as text in Obsidian formulas when KaTeX
      // would otherwise interpret it as an unsupported math symbol.
      node.value = node.value.replace(/[～—]/gu, (char) => "\\text{" + char + "}")
      const rendered = node.type === "math" ? node.data.hChildren[0].children[0] : node.data.hChildren[0]
      rendered.value = node.value
      if (node.type !== "inlineMath") return
      const offset = node.position?.start.offset
      // remark-math accepts double-dollar delimiters inside paragraphs, but
      // assigns them inline mode. Obsidian uses double dollars for display math.
      if (offset == null || !source.startsWith("$$", offset) || source[offset + 2] === "$") return
      node.data.hProperties.className = ["language-math", "math-display"]
    })
  }
}

function remarkObsidian(ctx) {
  // unified calls plugin attachers with no tree; return the actual transformer.
  return () => (tree) => walkMdast(tree, ctx)
}

/* ------------------------------------------------------------------ *
 * hast pass: reproduce Obsidian Publish's DOM
 * ------------------------------------------------------------------ */

const TAG_CLASS = {
  p: "el-p",
  h1: "el-h1",
  h2: "el-h2",
  h3: "el-h3",
  h4: "el-h4",
  h5: "el-h5",
  h6: "el-h6",
  ul: "el-ul",
  ol: "el-ol",
  pre: "el-pre",
  table: "el-table",
  blockquote: "el-blockquote",
  hr: "el-hr",
  div: "el-div",
  section: "el-section",
}

function raw(value) {
  return { type: "raw", value }
}

function el(tag, className, children, properties = {}) {
  return {
    type: "element",
    tagName: tag,
    properties: { ...(className ? { className } : {}), ...properties },
    children,
  }
}

function removeNode(parent, target) {
  if (!Array.isArray(parent.children)) return false
  const i = parent.children.indexOf(target)
  if (i >= 0) {
    parent.children.splice(i, 1)
    return true
  }
  for (const c of parent.children) if (c.children && removeNode(c, target)) return true
  return false
}

function findCheckbox(node) {
  if (node.type === "element" && node.tagName === "input" && node.properties) {
    if (node.properties.type === "checkbox" || "checked" in node.properties) return node
  }
  for (const c of node.children || []) {
    const hit = findCheckbox(c)
    if (hit) return hit
  }
  return null
}

function enhance(node, ctx) {
  const props = node.properties || (node.properties = {})
  const classes = Array.isArray(props.className) ? props.className : []

  // headings: data-heading, id, collapse indicator and copy-link icon
  if (/^h[1-6]$/.test(node.tagName)) {
    const text = toText(node).trim()
    const slug = ctx.slugger.slug(text)
    props.className = ["publish-article-heading"]
    props.dataHeading = text
    props.dir = "auto"
    props.id = slug
    node.children = [
      el(
        "span",
        ["heading-collapse-indicator", "collapse-indicator", "collapse-icon"],
        [raw(UI.triangle || "")],
      ),
      ...node.children,
      el(
        "span",
        ["clickable-icon"],
        [raw(UI.copy || "")],
        { ariaLabel: "Copy link" },
      ),
    ]
    ctx.headings.push({ level: Number(node.tagName[1]), text, slug })
    return
  }

  if (node.tagName === "p") {
    props.dir = "auto"
    // trailing block id ^abc
    const last = node.children[node.children.length - 1]
    if (last && last.type === "text") {
      const m = /\s\^([A-Za-z0-9_-]+)\s*$/.exec(last.value)
      if (m) {
        last.value = last.value.slice(0, m.index)
        props.id = "^" + m[1]
        props.dataBlockId = m[1]
      }
    }
    return
  }

  if (node.tagName === "li") {
    props.dir = "auto"
    const cb = findCheckbox(node)
    if (cb) {
      props.className = [...classes.filter((c) => c !== "task-list-item"), "task-list-item"]
      props.dataTask = cb.properties.checked || cb.properties.checked === "" ? "x" : " "
      cb.properties.className = ["task-list-item-checkbox"]
      cb.properties.disabled = true
      removeNode(node, cb)
      node.children.unshift(cb)
      // drop empty paragraph left behind
      node.children = node.children.filter(
        (c) => !(c.type === "element" && c.tagName === "p" && c.children.length === 0),
      )
    }
    return
  }

  if (node.tagName === "a" && typeof props.href === "string" && /^https?:\/\//.test(props.href)) {
    props.className = ["external-link"]
    props.rel = ["noopener", "nofollow"]
    props.target = "_blank"
    props.ariaLabel = props.href
    return
  }

  // rehype-highlight emits hljs-* classes; Obsidian styles .token.*
  if (node.tagName === "span" && classes.some((c) => typeof c === "string" && c.startsWith("hljs-"))) {
    props.className = classes.flatMap((c) =>
      typeof c === "string" && c.startsWith("hljs-") ? ["token", c.slice(5)] : [c],
    )
  }
  if (node.tagName === "code" && classes.includes("hljs")) {
    props.className = classes.filter((c) => c !== "hljs")
    props.className = [...props.className, "is-loaded"]
    props.dataLine = "0"
  }

  if (node.tagName === "pre") {
    const code = (node.children || []).find(
      (c) => c.type === "element" && c.tagName === "code",
    )
    const lang = code && Array.isArray(code.properties?.className)
      ? code.properties.className.find((c) => typeof c === "string" && c.startsWith("language-"))
      : null
    if (lang) props.className = [lang]
  }
}

function toCallout(blockquote, ctx) {
  const first = blockquote.children.find((c) => c.type === "element" && c.tagName === "p")
  if (!first) return null
  const t0 = first.children[0]
  if (!t0 || t0.type !== "text") return null
  const m = /^\[!([A-Za-z0-9_-]+)\]([+-])?[ \t]*/.exec(t0.value)
  if (!m) return null

  const type = m[1].toLowerCase()
  const fold = m[2] || ""
  t0.value = t0.value.slice(m[0].length)

  // CommonMark joins consecutive `> ` lines into a single paragraph with
  // soft line breaks. Split the inline children at the first soft break:
  // the first line is the callout title, the rest is body content.
  const inline = first.children
  let cut = -1
  for (let i = 0; i < inline.length; i++) {
    if (inline[i].type === "text" && inline[i].value.indexOf("\n") >= 0) {
      cut = i
      break
    }
  }
  const titleKids = []
  const bodyKids = []
  if (cut < 0) {
    titleKids.push(...inline)
  } else {
    for (let i = 0; i < inline.length; i++) {
      const ch = inline[i]
      if (i < cut) titleKids.push(ch)
      else if (i === cut) {
        const parts = ch.value.split("\n")
        if (parts[0]) titleKids.push({ type: "text", value: parts[0] })
        const rest = parts.slice(1).join("\n")
        if (rest) bodyKids.push({ type: "text", value: rest })
      } else bodyKids.push(ch)
    }
  }
  if (!titleKids.some((c) => c.type !== "text" || c.value.trim())) {
    titleKids.push({ type: "text", value: type.charAt(0).toUpperCase() + type.slice(1) })
  }

  const contentKids = []
  if (bodyKids.some((c) => c.type !== "text" || c.value.trim())) {
    contentKids.push(el("p", null, bodyKids, { dir: "auto" }))
  }
  for (const c of blockquote.children) {
    if (c === first) continue
    contentKids.push(c)
  }

  const titleChildren = [
    el("div", ["callout-icon"], [raw(calloutIcon(type))]),
    el("div", ["callout-title-inner"], titleKids),
  ]
  if (fold) {
    titleChildren.push(
      el("div", ["callout-fold", ...(fold === "-" ? ["is-collapsed"] : [])], [
        raw(UI.triangle || ""),
      ]),
    )
  }

  const callout = el(
    "div",
    [
      "callout",
      ...(fold ? ["is-collapsible"] : []),
      ...(fold === "-" ? ["is-collapsed"] : []),
    ],
    [
      el("div", ["callout-title"], titleChildren, { dir: "auto" }),
      el("div", ["callout-content"], contentKids),
    ],
    {
      dataCallout: type,
      dataCalloutFold: fold,
      dataCalloutMetadata: "",
    },
  )
  return callout
}

function rehypeObsidian(ctx) {
  return () => (tree) => {
    // 1) enhance every element (including those inside blockquotes)
    visit(tree, "element", (node) => enhance(node, ctx))

    // 2) blockquote -> callout
    visit(tree, "element", (node, index, parent) => {
      if (node.tagName !== "blockquote" || !parent || index == null) return
      const c = toCallout(node, ctx)
      if (c) {
        parent.children[index] = c
        return [SKIP, index]
      }
    })

    // 3) top-level el-* wrappers
    const wrapped = []
    let skippedLeadingH1 = false
    for (const child of tree.children) {
      if (child.type === "text" && !String(child.value).trim()) continue
      if (
        !skippedLeadingH1 &&
        child.type === "element" &&
        child.tagName === "h1" &&
        toText(child).trim() === ctx.page.title
      ) {
        ctx.pageHeadingSlug = child.properties.id
        skippedLeadingH1 = true
        continue
      }
      skippedLeadingH1 = true
      const cls = child.type === "element" ? TAG_CLASS[child.tagName] : null
      wrapped.push(
        cls ? el("div", [cls], [child]) : child,
      )
    }
    tree.children = wrapped
  }
}

/* ------------------------------------------------------------------ *
 * source pass: match Obsidian's handling of bare number lines
 * ------------------------------------------------------------------ */

// Obsidian treats a bare number line right after a list item as a separate
// paragraph. CommonMark folds it into the list item as a lazy continuation,
// so the published page shows "item 49" instead. Insert blank lines around
// such numbers to keep the site in sync with what Obsidian shows.
function normalizeLazyNumberLines(src) {
  const lines = String(src).split("\n")
  const out = []
  let fence = null
  const isList = (line) => /^\s*(?:[-*+]|\d+[.)])\s+/.test(line)
  const isNumber = (line) => /^\s*\d+\s*$/.test(line)

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i]
    const fenceMatch = /^\s*(`{3,}|~{3,})/.exec(line)
    if (fenceMatch) {
      if (!fence) fence = fenceMatch[1][0]
      else if (fenceMatch[1][0] === fence) fence = null
      out.push(line)
      continue
    }
    if (!fence && isNumber(line)) {
      const prev = out[out.length - 1]
      if (prev !== undefined && isList(prev)) {
        if (prev.trim() !== "") out.push("")
        out.push(line.trim())
        const next = lines[i + 1]
        if (next !== undefined && next.trim() !== "" && isList(next)) out.push("")
        continue
      }
    }
    out.push(line)
  }
  return out.join("\n")
}

/* ------------------------------------------------------------------ */

export function compilePage(page, site) {
  const ctx = {
    ...site,
    page,
    slugger: new GithubSlugger(),
    headings: [],
    outlinks: new Set(),
  }
  const processor = unified()
    .use(remarkParse)
    .use(remarkGfm)
    .use(remarkMath)
    .use(remarkObsidianMath)
    .use(remarkObsidian(ctx))
    .use(remarkRehype, { allowDangerousHtml: true })
    .use(rehypeKatex)
    .use(rehypeHighlight, { detect: false, ignoreMissing: true })
    .use(rehypeObsidian(ctx))

  const source = normalizeLazyNumberLines(page.body)
  const tree = processor.runSync(processor.parse(source), source)
  const html = toHtml(tree, { allowDangerousHtml: true })
  const plainText = toText(tree).replace(/\s+/g, " ").trim()
  // Hover preview shows the complete rendered page body (scrollable), not a
  // truncated excerpt, so every section of the target note is reachable.
  const previewHtml = html
  return { html, headings: ctx.headings, pageHeadingSlug: ctx.pageHeadingSlug, plainText, previewHtml, outlinks: [...ctx.outlinks] }
}
