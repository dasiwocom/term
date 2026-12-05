import fs from "node:fs"
import GithubSlugger from "github-slugger"

const readJson = (p) => JSON.parse(fs.readFileSync(new URL(p, import.meta.url), "utf8"))
export const UI = readJson("./ui-icons.json")
export const CALLOUT_ICONS = readJson("./callout-icons.json")

export const CALLOUT_ALIAS = {
  check: "success", done: "success", success: "success",
  help: "question", faq: "question", question: "question",
  caution: "warning", attention: "warning", warning: "warning",
  fail: "failure", missing: "failure", failure: "failure",
  cite: "quote", quote: "quote",
  tldr: "abstract", summary: "abstract", abstract: "abstract",
  hint: "hint", tip: "tip", note: "note", info: "info", todo: "todo",
  important: "important", example: "example", bug: "bug",
  danger: "danger", error: "error", compatibility: "compatibility",
}

export function calloutIcon(type) {
  return CALLOUT_ICONS[type] || CALLOUT_ICONS[CALLOUT_ALIAS[type]] || CALLOUT_ICONS.note || ""
}

export function escapeHtml(s) {
  return String(s == null ? "" : s)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;")
}
export const escapeAttr = escapeHtml

export function normKey(s) {
  return String(s == null ? "" : s).trim().replace(/\\/g, "/").replace(/^\/+|\/+$/g, "").toLowerCase()
}

export function slugify(text) {
  return new GithubSlugger().slug(String(text || "").trim())
}

export const PLACEHOLDER_IMG =
  "data:image/svg+xml;utf8," +
  encodeURIComponent(
    '<svg xmlns="http://www.w3.org/2000/svg" width="320" height="160" viewBox="0 0 320 160">' +
      '<rect width="320" height="160" fill="#f2f2f4"/>' +
      '<rect x="12" y="12" width="296" height="136" rx="8" fill="none" stroke="#d0d0d6" stroke-width="2" stroke-dasharray="6 5"/>' +
      '<circle cx="120" cy="66" r="16" fill="#d8d8de"/>' +
      '<path d="M60 124l58-52 40 36 34-28 68 56z" fill="#d8d8de"/>' +
      "</svg>",
  )

export const COPY_BUTTON_SVG = UI.copy || ""
