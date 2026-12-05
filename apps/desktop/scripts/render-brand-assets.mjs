/**
 * Render the committed GigaChat brand imagery from vector and code geometry.
 *
 * One mark вЂ” a ring open at the upper right with the G crossbar вЂ” feeds four
 * products: the application icons, the installer lockups, the Web icons, and the
 * animated home decoration. Rerun `pnpm run render:brand-assets` in `apps/desktop`
 * after changing the geometry; the committed bitmaps are what ships.
 */

import { readFile, writeFile } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'
import { deflateSync } from 'node:zlib'
import sharp from 'sharp'

const resources = fileURLToPath(new URL('../resources/', import.meta.url))
const installer = fileURLToPath(new URL('../installer/assets/', import.meta.url))
const webPublic = fileURLToPath(new URL('../../web/public/', import.meta.url))
const homeAtlas = fileURLToPath(new URL('../../../packages/client/ui-brand-official/src/client/assets/breach-atlas.webp', import.meta.url))
const runningMark = fileURLToPath(new URL('../../../packages/client/ui-chat/src/client/assets/running-whale@2x.png', import.meta.url))

/** The mark path in its native 24-unit box: a ring open at the upper right, plus the G crossbar. */
const MARK = 'M21.6 12A9.6 9.6 0 1 1 16.507 3.524L14.704 6.906A5.76 5.76 0 1 0 17.76 12ZM12 10.08H21.6V13.92H12Z'

/** Brand gradient stops, green through teal to blue. */
const GRADIENT = [
  ['0', '#4ADE80'],
  ['0.55', '#0FC2B0'],
  ['1', '#2F80FF'],
]

/** The gradient stops as SVG `<stop>` elements. */
const STOPS = GRADIENT.map(([offset, color]) => `<stop offset="${offset}" stop-color="${color}"/>`).join('\n')

/** Mark geometry in its native 24-unit box. */
const GEOMETRY = { cx: 12, cy: 12, outer: 9.6, inner: 5.76, gapStart: -62 * Math.PI / 180 }
/** Crossbar of the G, in the same 24-unit box. */
const BAR = { left: 12, right: 21.6, top: 10.08, bottom: 13.92 }

/**
 * Whether a point of the 24-unit box lies inside the mark.
 * @param x - horizontal coordinate in the mark box.
 * @param y - vertical coordinate in the mark box.
 * @returns true inside the ring outside its gap, or inside the crossbar.
 */
function insideMark(x, y) {
  if (y >= BAR.top && y <= BAR.bottom && x >= BAR.left && x <= BAR.right) return true
  const dx = x - GEOMETRY.cx
  const dy = y - GEOMETRY.cy
  const distance = Math.hypot(dx, dy)
  if (distance > GEOMETRY.outer || distance < GEOMETRY.inner) return false
  // Screen angles grow clockwise from +x; the gap runs from the crossbar edge up to the ring's upper right.
  const angle = Math.atan2(dy, dx)
  return !(angle >= GEOMETRY.gapStart && angle <= 0)
}

/**
 * Compose the install-time brand lockup: the circular mark above the wordmark.
 * @param dark - whether the wordmark is drawn for a dark surface.
 * @returns the 1200Г—392 SVG source.
 */
function brandLockupSource(dark) {
  const label = dark ? '#FFFFFF' : '#0F1115'
  const badge = dark ? '#FFFFFF' : '#0F1115'
  const badgeLabel = dark ? '#0F1115' : '#FFFFFF'
  return `<svg xmlns="http://www.w3.org/2000/svg" width="1200" height="392" viewBox="0 0 1200 392" fill="none">
<defs>
<linearGradient id="m" x1="541" y1="89" x2="659" y2="207" gradientUnits="userSpaceOnUse">
${STOPS}
</linearGradient>
<radialGradient id="h" cx="0" cy="0" r="1" gradientTransform="translate(600 148) scale(132)" gradientUnits="userSpaceOnUse">
<stop offset="0.72" stop-color="#FFFFFF" stop-opacity="0"/>
<stop offset="1" stop-color="#0F1115" stop-opacity="0.10"/>
</radialGradient>
</defs>
<circle cx="600" cy="148" r="114" fill="#FFFFFF"/>
<circle cx="600" cy="148" r="114" fill="url(#h)"/>
<path transform="translate(541 89) scale(4.9)" d="${MARK}" fill="url(#m)"/>
<text x="446" y="344" font-family="Montserrat, 'Segoe UI', Arial, sans-serif" font-size="62" font-weight="600" letter-spacing="-1" fill="${label}">GigaChat</text>
<rect x="742" y="298" width="196" height="52" rx="8" fill="${badge}"/>
<text x="758" y="334" font-family="Montserrat, 'Segoe UI', Arial, sans-serif" font-size="30" font-weight="700" letter-spacing="2" fill="${badgeLabel}">HARNESS</text>
</svg>`
}

/** The uninstaller sidebar: a light panel carrying the mark on a white card. */
const UNINSTALLER_SIDEBAR_SOURCE = `<svg xmlns="http://www.w3.org/2000/svg" width="164" height="314" viewBox="0 0 164 314" fill="none">
<defs>
<linearGradient id="m" x1="58" y1="112" x2="126" y2="188" gradientUnits="userSpaceOnUse">
${STOPS}
</linearGradient>
</defs>
<rect width="164" height="314" fill="#F5F7FA"/>
<rect x="26" y="101" width="112" height="112" rx="13" fill="#FFFFFF"/>
<path transform="translate(52 128) scale(2.5)" d="${MARK}" fill="url(#m)"/>
</svg>`

/** The Web maskable icon: a full-bleed square whose mark stays inside the 80 % safe area. */
const MASKABLE_SOURCE = `<svg xmlns="http://www.w3.org/2000/svg" width="512" height="512" viewBox="0 0 512 512" fill="none">
<defs>
<linearGradient id="m" x1="48" y1="32" x2="464" y2="480" gradientUnits="userSpaceOnUse">
${STOPS}
</linearGradient>
</defs>
<rect width="512" height="512" fill="url(#m)"/>
<path transform="translate(146 146) scale(9.16667)" d="${MARK}" fill="#FFFFFF"/>
</svg>`

/** The Web app icon: the rounded square, edge to edge at the requested size. */
const WEB_ICON_SOURCE = `<svg xmlns="http://www.w3.org/2000/svg" width="512" height="512" viewBox="0 0 512 512" fill="none">
<defs>
<linearGradient id="m" x1="48" y1="32" x2="464" y2="480" gradientUnits="userSpaceOnUse">
${STOPS}
</linearGradient>
</defs>
<rect width="512" height="512" rx="114" fill="url(#m)"/>
<path transform="translate(146 146) scale(9.16667)" d="${MARK}" fill="#FFFFFF"/>
</svg>`

/** Cells per frame of the home atlas, matching the frame-layer geometry. */
const ATLAS = { width: 192, height: 108, columns: 12, frames: 137 }

/**
 * Render the home decoration atlas: 137 frames of the dotted mark revealed by an
 * outward ripple while a wave runs around the ring. Each texel carries a dot
 * radius in red and its opacity in green, both on 0вЂ“255.
 * @returns the lossless WebP bytes.
 */
async function renderHomeAtlas() {
  const markEdge = 88
  const dotRadius = Math.round(0.42 * 255)
  const cells = []
  for (let y = 0; y < ATLAS.height; y++) {
    for (let x = 0; x < ATLAS.width; x++) {
      const unitX = (x + 0.5 - ATLAS.width / 2) / (markEdge / 24) + GEOMETRY.cx
      const unitY = (y + 0.5 - ATLAS.height / 2) / (markEdge / 24) + GEOMETRY.cy
      if (!insideMark(unitX, unitY)) continue
      cells.push({
        x,
        y,
        angle: Math.atan2(unitY - GEOMETRY.cy, unitX - GEOMETRY.cx),
        radius: Math.hypot(unitX - GEOMETRY.cx, unitY - GEOMETRY.cy),
      })
    }
  }
  const rows = Math.ceil(ATLAS.frames / ATLAS.columns)
  const atlasWidth = ATLAS.width * ATLAS.columns
  const atlasHeight = ATLAS.height * rows
  const pixels = Buffer.alloc(atlasWidth * atlasHeight * 4)
  for (let frame = 0; frame < ATLAS.frames; frame++) {
    const progress = frame / (ATLAS.frames - 1)
    const reveal = progress * (GEOMETRY.outer + 1.4)
    const originX = (frame % ATLAS.columns) * ATLAS.width
    const originY = Math.floor(frame / ATLAS.columns) * ATLAS.height
    for (const cell of cells) {
      const revealed = Math.min(1, Math.max(0, (reveal - cell.radius) / 1.6))
      if (revealed === 0) continue
      const wave = 0.62 + 0.38 * Math.sin(cell.angle * 2 + progress * Math.PI * 4)
      const offset = ((originY + cell.y) * atlasWidth + originX + cell.x) * 4
      pixels[offset] = dotRadius
      pixels[offset + 1] = Math.round(revealed * wave * 255)
      pixels[offset + 3] = 255
    }
  }
  return await sharp(pixels, { raw: { width: atlasWidth, height: atlasHeight, channels: 4 } })
    .webp({ lossless: true, effort: 6 })
    .toBuffer()
}

/** Edge of the running indicator, and its frame count and delay denominator. */
const RUNNING = { edge: 28, frames: 60, delayDen: 20 }

const CRC_TABLE = Array.from({ length: 256 }, (_, index) => {
  let value = index
  for (let bit = 0; bit < 8; bit++) value = (value & 1) === 1 ? 0xEDB88320 ^ (value >>> 1) : value >>> 1
  return value >>> 0
})

/**
 * Compute the PNG CRC of one chunk.
 * @param type - four-character chunk type.
 * @param data - chunk payload.
 * @returns the CRC32 value.
 */
function crc32(type, data) {
  const bytes = Buffer.concat([Buffer.from(type, 'ascii'), data])
  let crc = 0xFFFFFFFF
  for (const byte of bytes) crc = CRC_TABLE[(crc ^ byte) & 0xFF] ^ (crc >>> 8)
  return (crc ^ 0xFFFFFFFF) >>> 0
}

/**
 * Assemble one PNG chunk.
 * @param type - four-character chunk type.
 * @param data - chunk payload.
 * @returns the encoded chunk.
 */
function chunk(type, data) {
  const length = Buffer.alloc(4)
  length.writeUInt32BE(data.length)
  const body = Buffer.concat([Buffer.from(type, 'ascii'), data])
  const crc = Buffer.alloc(4)
  crc.writeUInt32BE(crc32(type, data))
  return Buffer.concat([length, body, crc])
}

/**
 * Render the animated running indicator as a 28 px grayscale-plus-alpha APNG:
 * sixty frames at 50 ms, each drawing the mark with a wave travelling around the ring.
 * @returns the APNG bytes.
 */
function renderRunningMark() {
  const { edge, frames, delayDen } = RUNNING
  const scale = edge / 24
  const samples = 4
  const frameData = []
  for (let frame = 0; frame < frames; frame++) {
    const phase = (frame / frames) * Math.PI * 2
    const rows = []
    for (let y = 0; y < edge; y++) {
      const row = Buffer.alloc(1 + edge * 2)
      for (let x = 0; x < edge; x++) {
        let coverage = 0
        let brightness = 0
        for (let sy = 0; sy < samples; sy++) {
          for (let sx = 0; sx < samples; sx++) {
            const unitX = (x + (sx + 0.5) / samples) / scale
            const unitY = (y + (sy + 0.5) / samples) / scale
            if (!insideMark(unitX, unitY)) continue
            const angle = Math.atan2(unitY - GEOMETRY.cy, unitX - GEOMETRY.cx)
            const wave = 0.45 + 0.55 * Math.sin(angle - phase)
            coverage += 1
            brightness += wave
          }
        }
        const total = samples * samples
        const alpha = coverage === 0 ? 0 : Math.round(Math.min(1, brightness / coverage) * (coverage / total) * 255)
        row[1 + x * 2] = alpha === 0 ? 0 : 255
        row[2 + x * 2] = alpha
      }
      rows.push(row)
    }
    frameData.push(Buffer.concat(rows))
  }

  const header = Buffer.alloc(13)
  header.writeUInt32BE(edge, 0)
  header.writeUInt32BE(edge, 4)
  header[8] = 8
  header[9] = 4
  const control = (sequence, payload) => {
    const data = Buffer.alloc(4)
    data.writeUInt32BE(sequence)
    return chunk('fcTL', Buffer.concat([data, payload]))
  }
  const frameControl = Buffer.alloc(22)
  frameControl.writeUInt32BE(edge, 0)
  frameControl.writeUInt32BE(edge, 4)
  frameControl.writeUInt16BE(1, 16)
  frameControl.writeUInt16BE(delayDen, 18)
  const animation = Buffer.alloc(8)
  animation.writeUInt32BE(frames, 0)
  animation.writeUInt32BE(0, 4)
  const parts = [
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    chunk('IHDR', header),
    chunk('acTL', animation),
    control(0, frameControl),
    chunk('IDAT', deflateSync(frameData[0])),
  ]
  for (let frame = 1; frame < frames; frame++) {
    const sequence = Buffer.alloc(4)
    sequence.writeUInt32BE(frame * 2 - 1)
    parts.push(control(frame * 2, frameControl))
    parts.push(chunk('fdAT', Buffer.concat([sequence, deflateSync(frameData[frame])])))
  }
  parts.push(chunk('IEND', Buffer.alloc(0)))
  return Buffer.concat(parts)
}

/**
 * Rasterize one SVG source at an exact pixel size.
 * @param source - complete SVG document.
 * @param width - output width in pixels.
 * @param height - output height in pixels.
 * @returns the PNG bytes.
 */
async function rasterize(source, width, height) {
  return await sharp(Buffer.from(source), { density: 384 })
    .resize(width, height, { fit: 'fill' })
    .png({ compressionLevel: 9 })
    .toBuffer()
}

const outputs = []

for (const [source, file, edge] of [
  ['icon.svg', 'icon.png', 1104],
  ['icon-windows.svg', 'icon-windows.png', 1024],
  ['icon-macos.svg', 'icon-macos.png', 1024],
]) {
  const svg = await readFile(`${resources}${source}`, 'utf8')
  outputs.push({ path: `${resources}${file}`, bytes: await rasterize(svg, edge, edge) })
}

outputs.push(
  { path: `${webPublic}icon-192.png`, bytes: await rasterize(WEB_ICON_SOURCE, 192, 192) },
  { path: `${webPublic}icon-512.png`, bytes: await rasterize(WEB_ICON_SOURCE, 512, 512) },
  { path: `${webPublic}icon-maskable-512.png`, bytes: await rasterize(MASKABLE_SOURCE, 512, 512) },
  { path: `${webPublic}apple-touch-icon.png`, bytes: await rasterize(MASKABLE_SOURCE, 180, 180) },
  { path: `${installer}brand.png`, bytes: await rasterize(brandLockupSource(false), 600, 196) },
  { path: `${installer}brand-2x.png`, bytes: await rasterize(brandLockupSource(false), 1200, 392) },
  { path: `${installer}brand-dark.png`, bytes: await rasterize(brandLockupSource(true), 600, 196) },
  { path: `${installer}brand-dark-2x.png`, bytes: await rasterize(brandLockupSource(true), 1200, 392) },
  { path: `${installer}uninstaller-sidebar.png`, bytes: await rasterize(UNINSTALLER_SIDEBAR_SOURCE, 164, 314) },
  { path: homeAtlas, bytes: await renderHomeAtlas() },
  { path: runningMark, bytes: renderRunningMark() },
)

for (const output of outputs) {
  await writeFile(output.path, output.bytes)
  console.log(`wrote ${output.path} (${String(output.bytes.length)} bytes)`)
}
