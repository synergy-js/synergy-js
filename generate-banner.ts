import {readFileSync, mkdirSync, writeFileSync} from "node:fs"
import {resolve, dirname} from "node:path"
import { Resvg } from '@resvg/resvg-js'

interface PackageItem {
	name: string
	subtitle: string
	svgPath: string
}

// 1. Add or remove packages here—the script handles layout, bus lines, and ID namespacing automatically
const SYNERGY_LOGO_PATH = "assets/synergy.svg"
const OUTPUT_PATH = "assets/banner.svg"

const packages: PackageItem[] = [
	{name: "nexus", subtitle: "HTTP Core", svgPath: "packages/nexus/logo.svg"},
	{name: "fusion", subtitle: "Server RPC", svgPath: "packages/fusion/logo.svg"},
	{name: "infusion", subtitle: "DI Container", svgPath: "packages/infusion/logo.svg"},
	{name: "verdict", subtitle: "Error Handling", svgPath: "packages/verdict/logo.svg"},
	{name: "codec", subtitle: "Serde Engine", svgPath: "packages/codec/logo.svg"},
	{name: "httpx", subtitle: "HTTP Client", svgPath: "packages/httpx/logo.svg"},
	{name: "env-guard", subtitle: "Env Schema", svgPath: "packages/env-guard/logo.svg"},
	{name: "prism", subtitle: "CSS-in-JS", svgPath: "packages/prism/logo.svg"},
	{name: "relay", subtitle: "Kafka × RxJS", svgPath: "packages/relay/logo.svg"},
]

/**
 * Strips outer <svg> tags and prefixes all id="..." / url(#...) references
 * so multiple SVGs can safely coexist in a single document without gradient collisions.
 */
function inlineSvg(filePath: string, prefix: string): string {
	const raw = readFileSync(resolve(filePath), "utf8")
	const inner = raw.replace(/<\?xml[^>]*\?>/g, "").replace(/<svg[^>]*>|<\/svg>/g, "")

	return inner
		.replace(/\bid="([^"]+)"/g, (_, id) => `id="${prefix}-${id}"`)
		.replace(/url\(#([^)]+)\)/g, (_, id) => `url(#${prefix}-${id})`)
		.replace(/\bhref="#([^"]+)"/g, (_, id) => `href="#${prefix}-${id}"`)
}

// Layout constants
const WIDTH = 1280

const ICON_SIZE = 96 // 256 * 0.375
const SCALE = ICON_SIZE / 256
const MAX_PER_ROW = 9
const TILE_STEP_X = 131 // 96px icon + 35px gap
const ROW_HEIGHT = 175
const START_Y = 266

// Split packages into balanced rows
const rows: PackageItem[][] = []
for (let i = 0; i < packages.length; i += MAX_PER_ROW) {
	rows.push(packages.slice(i, i + MAX_PER_ROW))
}

const HEIGHT = 640
const synergyInner = inlineSvg(SYNERGY_LOGO_PATH, "synergy-hero")

let busLinesSvg = `  <line x1="640" y1="184" x2="640" y2="232" stroke="#1E293B" stroke-width="2" />\n`
let tilesSvg = ""

rows.forEach((row, rowIndex) => {
	const rowY = START_Y + rowIndex * ROW_HEIGHT
	const busY = rowY - 34
	const totalRowWidth = (row.length - 1) * TILE_STEP_X + ICON_SIZE
	const startX = Math.round((WIDTH - totalRowWidth) / 2)

	const firstCenter = startX + ICON_SIZE / 2
	const lastCenter = startX + (row.length - 1) * TILE_STEP_X + ICON_SIZE / 2

	// Connect multi-row trunk down the center
	if (rowIndex > 0) {
		busLinesSvg += `  <line x1="640" y1="${busY - ROW_HEIGHT}" x2="640" y2="${busY}" stroke="#1E293B" stroke-width="2" />\n`
	}

	// Horizontal bus bar for this row
	if (row.length > 1) {
		busLinesSvg += `  <line x1="${firstCenter}" y1="${busY}" x2="${lastCenter}" y2="${busY}" stroke="#1E293B" stroke-width="2" />\n`
	}

	row.forEach((pkg, colIndex) => {
		const x = startX + colIndex * TILE_STEP_X
		const centerX = x + ICON_SIZE / 2
		const pkgInner = inlineSvg(pkg.svgPath, `pkg-${pkg.name}`)

		busLinesSvg += `  <line x1="${centerX}" y1="${busY}" x2="${centerX}" y2="${rowY}" stroke="#1E293B" stroke-width="2" />\n`

		tilesSvg += `
  <!-- ${pkg.name.toUpperCase()} -->
  <g transform="translate(${x}, ${rowY})">
    <g transform="scale(${SCALE})">${pkgInner}</g>
    <text x="${ICON_SIZE / 2}" y="122" text-anchor="middle" fill="#E2E8F0" font-family="ui-monospace, SFMono-Regular, Menlo, monospace" font-size="14" font-weight="600">${pkg.name}</text>
    <text x="${ICON_SIZE / 2}" y="140" text-anchor="middle" fill="#64748B" font-family="system-ui, sans-serif" font-size="11">${pkg.subtitle}</text>
  </g>\n`
	})
})

const bannerSvg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${WIDTH} ${HEIGHT}" width="${WIDTH}" height="${HEIGHT}">
  <defs>
    <linearGradient id="bannerBg" x1="0%" y1="0%" x2="100%" y2="100%">
      <stop offset="0%" stop-color="#0D121D" />
      <stop offset="50%" stop-color="#090D16" />
      <stop offset="100%" stop-color="#0F1624" />
    </linearGradient>

    <linearGradient id="bannerBorder" x1="0%" y1="0%" x2="100%" y2="100%">
      <stop offset="0%" stop-color="#38BDF8" stop-opacity="0.45" />
      <stop offset="50%" stop-color="#1E293B" />
      <stop offset="100%" stop-color="#818CF8" stop-opacity="0.45" />
    </linearGradient>

    <radialGradient id="topGlow" cx="50%" cy="22%" r="48%">
      <stop offset="0%" stop-color="#38BDF8" stop-opacity="0.22" />
      <stop offset="55%" stop-color="#6366F1" stop-opacity="0.07" />
      <stop offset="100%" stop-color="#090D16" stop-opacity="0" />
    </radialGradient>

    <pattern id="dotGrid" width="32" height="32" patternUnits="userSpaceOnUse">
      <circle cx="16" cy="16" r="1.2" fill="#1E293B" />
    </pattern>
  </defs>

  <!-- Canvas -->
  <rect x="2" y="2" width="${WIDTH - 4}" height="${HEIGHT - 4}" rx="28" fill="url(#bannerBg)" stroke="url(#bannerBorder)" stroke-width="3" />
  <rect x="2" y="2" width="${WIDTH - 4}" height="${HEIGHT - 4}" rx="28" fill="url(#dotGrid)" opacity="0.65" />
  <rect x="2" y="2" width="${WIDTH - 4}" height="${HEIGHT - 4}" rx="28" fill="url(#topGlow)" />

  <!-- Circuit Bus Lines -->
${busLinesSvg}

  <!-- Synergy Hero Header -->
  <g transform="translate(454, 48)">
    <g transform="scale(0.4375)">${synergyInner}</g>
    <text x="134" y="56" fill="#F8FAFC" font-family="system-ui, -apple-system, 'Segoe UI', Roboto, sans-serif" font-size="48" font-weight="800" letter-spacing="-1.5">SynergyJS</text>
    <text x="136" y="86" fill="#94A3B8" font-family="system-ui, -apple-system, 'Segoe UI', Roboto, sans-serif" font-size="17" font-weight="500" letter-spacing="0.3">The Next Generation TypeScript Ecosystem</text>
  </g>

  <!-- Ecosystem Package Tiles -->
${tilesSvg}
</svg>
`

mkdirSync(dirname(OUTPUT_PATH), {recursive: true})
writeFileSync(OUTPUT_PATH, bannerSvg)
console.log(`Generated ${OUTPUT_PATH} (${WIDTH}x${HEIGHT}) with ${packages.length} packages.`)

const resvg = new Resvg(bannerSvg, {
	fitTo: { mode: 'width', value: 1280 },
	background: '#090D16',
})
const pngData = resvg.render()
writeFileSync('assets/social-preview.png', pngData.asPng());
console.log('Generated assets/social-preview.png')