import sharp from "sharp"
import path from "node:path"

const SRC = "public/images/pks-logo-full.png"
const OUT_DIR = "public/images"

// Threshold: pixels brighter than this on all channels are treated as background.
const WHITE = 238

function makeTransparent(data, info) {
  const { width, height, channels } = info
  const out = Buffer.alloc(width * height * 4)
  for (let i = 0, j = 0; i < data.length; i += channels, j += 4) {
    const r = data[i], g = data[i + 1], b = data[i + 2]
    out[j] = r
    out[j + 1] = g
    out[j + 2] = b
    // If near-white, make fully transparent; else keep opaque.
    out[j + 3] = r >= WHITE && g >= WHITE && b >= WHITE ? 0 : 255
  }
  return out
}

// Find content bounding boxes by scanning rows/cols of non-white pixels.
function analyze(data, info) {
  const { width, height, channels } = info
  const rowHas = new Array(height).fill(false)
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const i = (y * width + x) * channels
      const r = data[i], g = data[i + 1], b = data[i + 2]
      if (!(r >= WHITE && g >= WHITE && b >= WHITE)) { rowHas[y] = true; break }
    }
  }
  // Identify vertical bands of content separated by whitespace gaps.
  const bands = []
  let start = -1
  for (let y = 0; y < height; y++) {
    if (rowHas[y] && start === -1) start = y
    if (!rowHas[y] && start !== -1) { bands.push([start, y - 1]); start = -1 }
  }
  if (start !== -1) bands.push([start, height - 1])
  return bands
}

async function main() {
  const img = sharp(SRC)
  const { data, info } = await img.raw().toBuffer({ resolveWithObject: true })

  const bands = analyze(data, info)
  console.log("[v0] content bands (yStart,yEnd):", JSON.stringify(bands))

  // Full transparent lockup
  const transparent = makeTransparent(data, info)
  await sharp(transparent, { raw: { width: info.width, height: info.height, channels: 4 } })
    .png()
    .toFile(path.join(OUT_DIR, "pks-logo.png"))
  console.log("[v0] wrote pks-logo.png (full transparent lockup)")

  console.log(`[v0] source dims: ${info.width}x${info.height}, channels=${info.channels}`)

  // The first (top) band should be the RK mark. Crop the band, then trim whitespace.
  const mark = bands[0]
  if (mark) {
    const pad = 24
    const top = Math.max(0, mark[0] - pad)
    const bottom = Math.min(info.height - 1, mark[1] + pad)
    const markHeight = bottom - top + 1
    const bandPath = path.join(OUT_DIR, "pks-mark.png")
    // Step 1: crop the horizontal band containing the mark (full width).
    const band = await sharp(transparent, {
      raw: { width: info.width, height: info.height, channels: 4 },
    })
      .extract({ left: 0, top, width: info.width, height: markHeight })
      .png()
      .toBuffer()
    // Step 2: trim transparent edges to a tight square-ish mark.
    await sharp(band).trim({ threshold: 10 }).png().toFile(bandPath)
    console.log(`[v0] wrote pks-mark.png (band top=${top}, h=${markHeight})`)
  }
}

main().catch((e) => { console.error(e); process.exit(1) })
