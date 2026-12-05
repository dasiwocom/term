import fs from "node:fs"
import path from "node:path"
import YAML from "yaml"

export const DEFAULTS = {
  siteName: "Publish",
  contentDir: "content",
  outputDir: "public",
  assetsDir: "assets",
  baseUrl: "",
  defaultTheme: "light",
  showOutline: true,
  showGraph: true,
  hoverPreview: true,
  languageSwitcher: false, // removed on purpose, kept for config compatibility
  cname: "", // optional custom domain; written to public/CNAME on every build
}

export function loadConfig(root, overrides = {}) {
  let raw = {}
  const file = overrides.configFile
    ? path.resolve(root, overrides.configFile)
    : path.join(root, "publish.config.yaml")
  if (fs.existsSync(file)) {
    try {
      raw = YAML.parse(fs.readFileSync(file, "utf8")) || {}
    } catch (e) {
      console.warn(`[publish] cannot parse config: ${e.message}`)
    }
  }
  const cfg = { ...DEFAULTS, ...raw, ...overrides, root }
  delete cfg.configFile
  cfg.contentDir = path.resolve(root, cfg.contentDir)
  cfg.outputDir = path.resolve(root, cfg.outputDir)
  cfg.assetsDir = path.resolve(root, cfg.assetsDir)
  return cfg
}
