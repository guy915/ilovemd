import { markdownPage, pdfPage, type Light } from './pages'
import { createScene, type Camera, type Sheet } from './scene'

/** How far the page is turned at the top of the site: a corner is up, and shows the other side */
const START = 0.34
/** Past this, the Markdown side counts as the front */
const HALF = 0.65

const hex = (value: string): [number, number, number] =>
  [1, 3, 5].map((at) => parseInt(value.slice(at, at + 2), 16) / 255) as [number, number, number]

const WHITE = hex('#ffffff')
/** The sheets under the page */
const SHEETS = {
  day: { pink: hex('#ffbcd8'), sky: hex('#b9ceff'), navy: hex('#1b3fae') },
  night: { pink: hex('#c8b7f0'), sky: hex('#b9ceff'), navy: hex('#1b3fae') },
}

/** A value that follows its target like a spring, and can be stopped or turned around at any time */
function spring(value: number, stiffness: number, damping: number) {
  return {
    value,
    target: value,
    speed: 0,
    step(dt: number) {
      this.speed += ((this.target - this.value) * stiffness - this.speed * damping) * dt
      this.value += this.speed * dt
      return Math.abs(this.target - this.value) > 0.0004 || Math.abs(this.speed) > 0.002
    },
  }
}

interface Elements {
  /** The whole panel. The canvas fills it. */
  hero: HTMLElement
  /** Marks where the page lies */
  stage: HTMLElement
  canvas: HTMLCanvasElement
  monoFont: string
  /** No movement: draw the resting page, and turn it at once when asked */
  still: boolean
  onTurned: (turned: boolean) => void
}

/** Runs the page on the desk: draws only while something moves, and only while it is on screen */
export function direct({ hero, stage, canvas, monoFont, still, onTurned }: Elements) {
  const lightNow = (): Light => (document.documentElement.dataset.theme === 'dark' ? 'night' : 'day')
  let light = lightNow()
  const scene = createScene(canvas)
  const print = () => scene.print(pdfPage(), markdownPage(monoFont, light))
  print()

  const turn = spring(START, 42, 11)
  const yaw = spring(0, 40, 12)
  const pitch = spring(0, 40, 12)
  const night = spring(0, 60, 16)
  /** Files are over the page: the pile makes room for them */
  const open = spring(0, 90, 13)
  const springs = [turn, yaw, pitch, night, open]

  const camera: Camera = { x: 0, y: 0, unit: 1, yaw: 0, pitch: 0 }
  let frame = 0
  let last = 0
  let visible = true
  /** Where a click left the page */
  let pinned: number | null = null
  /** Where a finger holds it */
  let dragged: number | null = null

  function sheets(): Sheet[] {
    const o = open.value
    const { pink, sky, navy } = SHEETS[light]
    const base = { turn: 0, lag: 0, printed: false, wave: 0.004 }
    return [
      { ...base, x: 0.1 - 0.34 * o, y: -0.03 + 0.1 * o, z: 0.004, angle: 0.13 + 0.2 * o, tint: navy, back: navy },
      { ...base, x: -0.05 + 0.42 * o, y: 0.02 - 0.1 * o, z: 0.018 + 0.05 * o, angle: -0.075 - 0.2 * o, tint: pink, back: pink },
      { ...base, x: 0.02, y: -0.02 - 0.2 * o, z: 0.032 + 0.02 * o, angle: 0.035, tint: sky, back: sky },
      {
        x: -0.08 * o, y: 0.03 * o, z: 0.048 + 0.34 * o, angle: -0.03 - 0.05 * o,
        turn: turn.value * (1 - 0.85 * o), lag: Math.max(-0.5, Math.min(0.5, turn.speed * 0.32)),
        wave: 0.006 + 0.012 * o, printed: true, tint: WHITE, back: pink,
      },
    ]
  }

  function draw() {
    camera.yaw = 0.2 + yaw.value
    camera.pitch = 0.6 + pitch.value
    scene.draw(sheets(), camera, Math.min(1, Math.max(0, night.value)))
  }

  function tick(now: number) {
    frame = 0
    // A frame's time can lie before the event that asked for it
    let dt = Math.min(0.05, Math.max(0.004, (now - last) / 1000))
    last = now
    let moving = false
    // Small steps keep the springs steady when a frame is late
    for (; dt > 0; dt -= 0.012) for (const s of springs) moving = s.step(Math.min(dt, 0.012)) || moving
    draw()
    if (moving) wake()
  }

  function wake() {
    if (frame || !visible) return
    if (still) {
      for (const s of springs) Object.assign(s, { value: s.target, speed: 0 })
      draw()
      return
    }
    if (performance.now() - last > 100) last = performance.now()
    frame = requestAnimationFrame(tick)
  }

  function measure() {
    const outer = hero.getBoundingClientRect()
    const inner = stage.getBoundingClientRect()
    // Paper is soft: above 1.75 pixels per point nobody sees a difference, but the phone gets warm
    const scale = Math.min(window.devicePixelRatio || 1, 1.75)
    const [width, height] = [Math.round(outer.width * scale), Math.round(outer.height * scale)]
    if (canvas.width !== width || canvas.height !== height) Object.assign(canvas, { width, height })
    camera.x = (inner.left - outer.left + inner.width / 2) * scale
    camera.y = (inner.top - outer.top + inner.height / 2) * scale
    camera.unit = inner.width * scale * 0.66
    draw()
  }

  night.value = night.target = light === 'night' ? 1 : 0
  measure()

  const controller = new AbortController()
  const { signal } = controller

  const sizes = new ResizeObserver(measure)
  sizes.observe(hero)
  sizes.observe(stage)
  const theme = new MutationObserver(() => {
    if (light === lightNow()) return
    light = lightNow()
    print()
    night.target = light === 'night' ? 1 : 0
    wake()
  })
  theme.observe(document.documentElement, { attributeFilter: ['data-theme'] })
  const onScreen = new IntersectionObserver(([entry]) => {
    visible = entry.isIntersecting
    if (visible) wake()
  }, { threshold: 0.4 })
  onScreen.observe(canvas)

  /** From 0 at the top of the site to 1 when the desk leaves the screen */
  function scrolled() {
    if (still) return 0
    if (window.matchMedia('(max-width: 767px)').matches) {
      // The page lies under the buttons. It begins to turn when it is in the middle of the screen.
      return (window.innerHeight * 0.5 - stage.getBoundingClientRect().top) / (stage.offsetHeight * 0.8)
    }
    // The desk stands still for a part of the way (.desk-track), and the turn ends while it leaves
    const held = hero.parentElement!.offsetHeight - hero.offsetHeight
    return window.scrollY / (held ? held + hero.offsetHeight * 0.15 : hero.offsetHeight * 0.6)
  }

  let turned = false
  /** The page goes to where the scroll wants it. After a click it stays, until the scroll gets to the same side. */
  function settle() {
    const wanted = START + (1 - START) * Math.min(1, Math.max(0, scrolled()))
    if (pinned !== null && Math.abs(wanted - pinned) < 0.03) pinned = null
    turn.target = dragged ?? pinned ?? wanted
    if (turned !== turn.target > HALF) onTurned((turned = !turned))
    wake()
  }
  window.addEventListener('scroll', settle, { passive: true, signal })
  settle()
  turn.value = turn.target

  if (!still) {
    // The desk tilts a little with the mouse
    hero.addEventListener('pointermove', (event) => {
      if (event.pointerType !== 'mouse' || open.target) return
      const box = stage.getBoundingClientRect()
      const [x, y] = [(event.clientX - box.left) / box.width, (event.clientY - box.top) / box.height]
      yaw.target = (Math.min(1.2, Math.max(-1, x)) - 0.5) * 0.07
      pitch.target = (Math.min(1.2, Math.max(-0.2, y)) - 0.5) * -0.06
      wake()
    }, { signal })
    hero.addEventListener('pointerleave', () => {
      yaw.target = pitch.target = 0
      wake()
    }, { signal })

    // A finger pulls the page over sideways. Up and down still scrolls.
    let from: { x: number; turn: number } | null = null
    stage.addEventListener('pointerdown', (event) => {
      if (event.pointerType !== 'mouse') from = { x: event.clientX, turn: turn.value }
    }, { signal })
    stage.addEventListener('pointermove', (event) => {
      if (!from || Math.abs(event.clientX - from.x) < 6) return
      dragged = Math.min(1, Math.max(0.04, from.turn + (from.x - event.clientX) / (stage.offsetWidth * 0.8)))
      settle()
    }, { signal })
    const release = () => {
      from = null
      if (dragged === null) return
      pinned = dragged > HALF ? 1 : START
      dragged = null
      settle()
    }
    stage.addEventListener('pointerup', release, { signal })
    stage.addEventListener('pointercancel', release, { signal })
  }

  return {
    /** Turns the page over, or back */
    toggle() {
      pinned = turned ? START : 1
      settle()
    },
    setOpen(over: boolean) {
      open.target = over ? 1 : 0
      wake()
    },
    dispose() {
      controller.abort()
      cancelAnimationFrame(frame)
      sizes.disconnect()
      theme.disconnect()
      onScreen.disconnect()
      scene.dispose()
    },
  }
}
