/** The two sides of the page on the desk, printed on canvases: a PDF, and the Markdown it becomes */

/** The PDF side */
const PRINT = { page: '#ffffff', ink: '#141a2c', chart: '#edf2ff', grid: '#c4d2f6', blue: '#2354e6', pink: '#ef6ba6' }
/** The Markdown side by day and at night. Under the lamp of the 3D page, paper looks darker than its colour. */
const MARKDOWN_COLOURS = {
  day: { md: '#ffbcd8', mdInk: '#2a1230', mark: '#1b3fc4' },
  night: { md: '#c8b7f0', mdInk: '#1f1638', mark: '#1736a8' },
}
export type Light = keyof typeof MARKDOWN_COLOURS

const WIDTH = 1024
const HEIGHT = Math.round(WIDTH * 1.36)
const SERIF = "'Times New Roman', Times, 'Liberation Serif', serif"
const MARGIN = 96

function page(paper: string) {
  const canvas = document.createElement('canvas')
  canvas.width = WIDTH
  canvas.height = HEIGHT
  const c = canvas.getContext('2d')!
  c.fillStyle = paper
  c.fillRect(0, 0, WIDTH, HEIGHT)
  c.textBaseline = 'alphabetic'
  return { canvas, c }
}

/** Text in several fonts on one line. Returns where it ends. */
function write(c: CanvasRenderingContext2D, x: number, y: number, parts: [font: string, text: string, drop?: number][]) {
  for (const [font, text, drop = 0] of parts) {
    c.font = font
    c.fillText(text, x, y + drop)
    x += c.measureText(text).width
  }
  return x
}

export function pdfPage() {
  const { page: paper, ink, chart, grid, blue, pink } = PRINT
  const { canvas, c } = page(paper)
  const [text, italic, small] = [`34px ${SERIF}`, `italic 34px ${SERIF}`, `italic 23px ${SERIF}`]
  c.fillStyle = ink

  c.font = `bold 62px ${SERIF}`
  c.fillText('2.1 Enzyme kinetics', MARGIN, 164)
  write(c, MARGIN, 236, [[text, 'The rate of the reaction depends on the substrate']])
  write(c, MARGIN, 282, [[text, 'concentration ['], [italic, 'S'], [text, ']. It rises fast at first, then levels off']])
  write(c, MARGIN, 328, [[text, 'as the enzyme becomes saturated:']])

  // v = Vmax [S] / (Km + [S])
  const y = 432
  const big = `italic 46px ${SERIF}`
  const roman = `46px ${SERIF}`
  const sub = `30px ${SERIF}`
  write(c, 350, y + 12, [[big, 'v'], [roman, '  =']])
  write(c, 478, y - 14, [[big, 'V'], [sub, 'max', 10], [roman, ' ['], [big, 'S'], [roman, ']']])
  c.fillRect(464, y, 230, 3)
  write(c, 474, y + 48, [[big, 'K'], [sub, 'm', 10], [roman, ' + ['], [big, 'S'], [roman, ']']])

  // Figure
  const [left, top, w, h] = [MARGIN, 540, WIDTH - MARGIN * 2, 330]
  c.fillStyle = chart
  c.fillRect(left, top, w, h)
  c.strokeStyle = grid
  c.lineWidth = 2
  for (let i = 1; i < 4; i++) c.strokeRect(left, top + (h / 4) * i, w, 0)
  c.lineWidth = 8
  c.lineCap = 'round'
  for (const [colour, k] of [[blue, 0.09], [pink, 0.32]] as const) {
    c.strokeStyle = colour
    c.beginPath()
    for (let t = 0; t <= 1.001; t += 0.02) c.lineTo(left + 14 + t * (w - 28), top + h - 14 - (h - 60) * (t / (k + t)) * (1 + k * 0.6))
    c.stroke()
  }
  c.fillStyle = ink
  write(c, MARGIN, 916, [[small, 'Figure 1. Rate against substrate, for two enzymes']])

  // Table
  const rows = [['Enzyme', 'Km (mM)', 'Substrate'], ['Catalase', '25', 'Hydrogen peroxide'], ['Urease', '1.3', 'Urea'], ['Hexokinase', '0.15', 'Glucose']]
  rows.forEach((row, i) => {
    const line = 1000 + i * 58
    c.font = `${i === 0 ? 'bold ' : ''}34px ${SERIF}`
    row.forEach((cell, column) => c.fillText(cell, MARGIN + 14 + [0, 290, 500][column], line))
    if (i === 0) {
      c.fillRect(MARGIN, line - 44, w, 4)
      c.fillRect(MARGIN, line + 16, w, 2)
    }
  })
  c.fillRect(MARGIN, 1194, w, 4)
  write(c, MARGIN, 1262, [[text, 'A low '], [italic, 'K'], [`24px ${SERIF}`, 'm', 6], [text, ' means that the enzyme binds its substrate']])
  write(c, MARGIN, 1308, [[text, 'tightly, even when there is little of it.']])
  return canvas
}

const MARKDOWN = `## 2.1 Enzyme kinetics

The rate of the reaction depends on
the substrate concentration $[S]$.
It rises fast at first, then levels
off as the enzyme becomes saturated:

$$v = \\frac{V_{max}[S]}{K_m + [S]}$$

![Rate against substrate](fig-1.png)

| Enzyme     | $K_m$ | Substrate |
|------------|-------|-----------|
| Catalase   | 25    | Peroxide  |
| Urease     | 1.3   | Urea      |
| Hexokinase | 0.15  | Glucose   |

A low $K_m$ means that the enzyme
binds its substrate tightly, even
when there is little of it.`

/** The marks of Markdown and math are blue, the words are ink */
const MARKS = /(^#+|\$\$?|^\||\||-{3,}|!\[|\]\(|\)$|\\frac|[{}_])/g

export function markdownPage(monoFont: string, light: Light) {
  const { md, mdInk, mark } = MARKDOWN_COLOURS[light]
  const { canvas, c } = page(md)
  c.font = `37px ${monoFont}`
  MARKDOWN.split('\n').forEach((line, i) => {
    let x = MARGIN - 14
    for (const part of line.split(MARKS)) {
      if (!part) continue
      c.fillStyle = part.match(MARKS) ? mark : mdInk
      c.fillText(part, x, 160 + i * 57)
      if (i === 0) c.fillText(part, x + 0.8, 160)
      x += c.measureText(part).width
    }
  })
  return canvas
}
