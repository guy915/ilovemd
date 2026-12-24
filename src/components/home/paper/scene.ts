import { DEPTH_FRAGMENT, FRAGMENT, VERTEX } from './shaders'

/** One sheet of paper on the desk. Lengths are in page widths. */
export interface Sheet {
  x: number
  y: number
  z: number
  /** Turn on the desk, in radians */
  angle: number
  /** 0 is flat on its front, 1 is turned over onto its back */
  turn: number
  /** How far the loose part swings behind the hand that turns it */
  lag: number
  wave: number
  printed: boolean
  tint: readonly [number, number, number]
  back: readonly [number, number, number]
}

export interface Camera {
  /** Where the middle of the desk is, and how large one page width is, in canvas pixels */
  x: number
  y: number
  unit: number
  yaw: number
  pitch: number
}

const PAGE = { width: 1, height: 1.36 }
const COLUMNS = 56
const ROWS = 40
const SHADOW_SIZE = 1024
const REACH = 2.3
const CAMERA_DISTANCE = 4.6

type Vec3 = [number, number, number]
const normalize = ([x, y, z]: Vec3): Vec3 => {
  const length = Math.hypot(x, y, z)
  return [x / length, y / length, z / length]
}
const mix = (a: number, b: number, t: number) => a + (b - a) * t
const smooth = (from: number, to: number, x: number) => {
  const t = Math.min(1, Math.max(0, (x - from) / (to - from)))
  return t * t * (3 - 2 * t)
}

const DAY_LIGHT = normalize([-0.62, 0.5, 0.82])
const LAMP: Vec3 = [-0.2, 0.35, 1.7]
const LAMP_LIGHT = normalize([-0.3, 0.42, 1.2])

/** The fold of a page that is turned over from its lower right corner */
function foldOf({ turn, lag }: Sheet) {
  const direction = mix(-0.8, 0, smooth(0, 0.92, turn) ** 0.6)
  const n = [Math.cos(direction), Math.sin(direction)]
  // How far the page reaches along that direction
  const reach = (PAGE.width * Math.abs(n[0]) + PAGE.height * Math.abs(n[1])) / 2
  const radius = mix(0.1, 0.035, smooth(0.55, 1, turn))
  const line = mix(reach + 0.02, -PAGE.width / 2 - 0.12, turn)
  const first = Math.min(Math.PI - 0.02, Math.max(0.2, mix(0.9, 2.5, smooth(0, 0.6, turn)) + smooth(0.75, 1, turn) * 0.62 - lag))
  const wide = mix(mix(0.5, 0.62, smooth(0, 0.5, turn)), 0.06, smooth(0.7, 1, turn))
  return { n, line, radius, first, wide }
}

/** Draws sheets of paper with WebGL 2. Throws when the browser has none. */
export function createScene(canvas: HTMLCanvasElement) {
  const context = canvas.getContext('webgl2', { alpha: true, antialias: true, premultipliedAlpha: true, powerPreference: 'low-power' })
  if (!context) throw new Error('No WebGL 2')
  const gl = context

  const program = (fragment: string) => {
    const result = gl.createProgram()!
    for (const [type, source] of [[gl.VERTEX_SHADER, VERTEX], [gl.FRAGMENT_SHADER, fragment]] as const) {
      const shader = gl.createShader(type)!
      gl.shaderSource(shader, source)
      gl.compileShader(shader)
      gl.attachShader(result, shader)
    }
    gl.bindAttribLocation(result, 0, 'aUv')
    gl.linkProgram(result)
    if (!gl.getProgramParameter(result, gl.LINK_STATUS)) throw new Error('Shader: ' + gl.getProgramInfoLog(result))
    const cache = new Map<string, WebGLUniformLocation | null>()
    const at = (name: string) => {
      if (!cache.has(name)) cache.set(name, gl.getUniformLocation(result, name))
      return cache.get(name)!
    }
    return { program: result, at }
  }
  const paper = program(FRAGMENT)
  const depth = program(DEPTH_FRAGMENT)

  // One grid, bent into every sheet
  const vertices = new Float32Array((COLUMNS + 1) * (ROWS + 1) * 2)
  const indices = new Uint16Array(COLUMNS * ROWS * 6)
  for (let row = 0, v = 0, i = 0; row <= ROWS; row++) {
    for (let column = 0; column <= COLUMNS; column++) {
      vertices[v++] = column / COLUMNS
      vertices[v++] = row / ROWS
      if (row === ROWS || column === COLUMNS) continue
      const at = row * (COLUMNS + 1) + column
      indices.set([at, at + 1, at + COLUMNS + 1, at + 1, at + COLUMNS + 2, at + COLUMNS + 1], i)
      i += 6
    }
  }
  gl.bindVertexArray(gl.createVertexArray())
  gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer())
  gl.bufferData(gl.ARRAY_BUFFER, vertices, gl.STATIC_DRAW)
  gl.enableVertexAttribArray(0)
  gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0)
  gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, gl.createBuffer())
  gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, indices, gl.STATIC_DRAW)

  const sharp = gl.getExtension('EXT_texture_filter_anisotropic')
  for (const unit of [1, 2]) {
    gl.activeTexture(gl.TEXTURE0 + unit)
    gl.bindTexture(gl.TEXTURE_2D, gl.createTexture())
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE)
    if (sharp) gl.texParameteri(gl.TEXTURE_2D, sharp.TEXTURE_MAX_ANISOTROPY_EXT, 8)
  }
  /** Puts these pictures on both sides of the printed sheet */
  function print(...sides: [front: HTMLCanvasElement, back: HTMLCanvasElement]) {
    sides.forEach((side, i) => {
      gl.activeTexture(gl.TEXTURE1 + i)
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, side)
      gl.generateMipmap(gl.TEXTURE_2D)
    })
  }

  // The desk as the light sees it
  gl.activeTexture(gl.TEXTURE0)
  const shadowMap = gl.createTexture()
  gl.bindTexture(gl.TEXTURE_2D, shadowMap)
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.DEPTH_COMPONENT24, SHADOW_SIZE, SHADOW_SIZE, 0, gl.DEPTH_COMPONENT, gl.UNSIGNED_INT, null)
  for (const [name, value] of [
    [gl.TEXTURE_MIN_FILTER, gl.NEAREST], [gl.TEXTURE_MAG_FILTER, gl.NEAREST],
    [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE],
  ]) gl.texParameteri(gl.TEXTURE_2D, name, value)
  const shadowBuffer = gl.createFramebuffer()
  gl.bindFramebuffer(gl.FRAMEBUFFER, shadowBuffer)
  gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.TEXTURE_2D, shadowMap, 0)
  gl.drawBuffers([gl.NONE])

  gl.enable(gl.DEPTH_TEST)
  gl.depthFunc(gl.LEQUAL)
  gl.enable(gl.BLEND)
  gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA)

  /** Looks along the light, without perspective */
  const lightMatrix = (light: Vec3) => {
    const side = normalize([light[1], -light[0], 0])
    const up: Vec3 = [
      light[1] * side[2] - light[2] * side[1],
      light[2] * side[0] - light[0] * side[2],
      light[0] * side[1] - light[1] * side[0],
    ]
    const s = 1 / REACH
    return new Float32Array([
      side[0] * s, up[0] * s, -light[0] * s, 0,
      side[1] * s, up[1] * s, -light[1] * s, 0,
      side[2] * s, up[2] * s, -light[2] * s, 0,
      0, 0, 0, 1,
    ])
  }

  const viewMatrix = ({ x, y, unit, yaw, pitch }: Camera) => {
    const [cy, sy, cp, sp] = [Math.cos(yaw), Math.sin(yaw), Math.cos(pitch), Math.sin(pitch)]
    const D = CAMERA_DISTANCE
    const [w, h] = [canvas.width, canvas.height]
    const [fx, fy] = [(2 * unit * D) / w, (2 * unit * D) / h]
    const [ox, oy] = [(2 * x) / w - 1, 1 - (2 * y) / h]
    // Rows of the turned desk: right, up on the screen, and towards the eye
    const right = [cy, -sy, 0]
    const up = [sy * cp, cy * cp, sp]
    const near = [-sy * sp, -cy * sp, cp]
    const [n, f] = [1, 14]
    const [a, b] = [(f + n) / (f - n), (-2 * f * n) / (f - n)]
    const matrix = new Float32Array(16)
    for (let i = 0; i < 3; i++) {
      matrix[i * 4] = right[i] * fx - near[i] * ox
      matrix[i * 4 + 1] = up[i] * fy - near[i] * oy
      matrix[i * 4 + 2] = -near[i] * a
      matrix[i * 4 + 3] = -near[i]
    }
    matrix[12] = D * ox
    matrix[13] = D * oy
    matrix[14] = D * a + b
    matrix[15] = D
    return matrix
  }

  const place = (at: (name: string) => WebGLUniformLocation, sheet: Sheet) => {
    const { n, line, radius, first, wide } = foldOf(sheet)
    // A page that is turned over lands beside its place. Slide it back, so that it stays in the middle.
    const slide = smooth(0.35, 1, sheet.turn) * (PAGE.width + 0.2)
    const [c, s] = [Math.cos(sheet.angle), Math.sin(sheet.angle)]
    gl.uniform2f(at('uSize'), PAGE.width, PAGE.height)
    gl.uniform4f(at('uFold'), n[0], n[1], line, radius)
    gl.uniform2f(at('uBend'), first, wide)
    gl.uniform4f(at('uPlace'), sheet.x + slide * c, sheet.y + slide * s, sheet.z, sheet.angle)
    gl.uniform1f(at('uWave'), sheet.wave)
    gl.drawElements(gl.TRIANGLES, indices.length, gl.UNSIGNED_SHORT, 0)
  }

  function draw(sheets: Sheet[], camera: Camera, night: number) {
    const light = night > 0.5 ? LAMP_LIGHT : DAY_LIGHT
    const shadow = lightMatrix(light)

    gl.bindFramebuffer(gl.FRAMEBUFFER, shadowBuffer)
    gl.viewport(0, 0, SHADOW_SIZE, SHADOW_SIZE)
    gl.clear(gl.DEPTH_BUFFER_BIT)
    gl.useProgram(depth.program)
    gl.uniformMatrix4fv(depth.at('uView'), false, shadow)
    gl.uniformMatrix4fv(depth.at('uShadow'), false, shadow)
    for (const sheet of sheets) place(depth.at, sheet)

    gl.bindFramebuffer(gl.FRAMEBUFFER, null)
    gl.viewport(0, 0, canvas.width, canvas.height)
    gl.clearColor(0, 0, 0, 0)
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT)
    const { program, at } = paper
    gl.useProgram(program)
    gl.uniformMatrix4fv(at('uView'), false, viewMatrix(camera))
    gl.uniformMatrix4fv(at('uShadow'), false, shadow)
    gl.uniform1i(at('uDepth'), 0)
    gl.uniform1i(at('uFront'), 1)
    gl.uniform1i(at('uBack'), 2)
    gl.uniform1f(at('uNight'), night)
    gl.uniform1f(at('uSoft'), night > 0.5 ? 0.8 : 1)
    gl.uniform3fv(at('uLightDir'), light)
    gl.uniform3fv(at('uLamp'), LAMP)

    // The desk first: it does not hide anything
    gl.uniform1f(at('uIsDesk'), 1)
    gl.uniform2f(at('uSize'), 12, 9)
    gl.uniform4f(at('uFold'), 1, 0, 99, 1)
    gl.uniform2f(at('uBend'), 1, 1)
    gl.uniform4f(at('uPlace'), 0, 0, 0, 0)
    gl.uniform1f(at('uWave'), 0)
    gl.depthMask(false)
    gl.drawElements(gl.TRIANGLES, indices.length, gl.UNSIGNED_SHORT, 0)
    gl.depthMask(true)

    gl.uniform1f(at('uIsDesk'), 0)
    for (const sheet of sheets) {
      gl.uniform1f(at('uPrinted'), sheet.printed ? 1 : 0)
      gl.uniform3fv(at('uTint'), sheet.tint)
      gl.uniform3fv(at('uTintBack'), sheet.back)
      place(at, sheet)
    }
  }

  return { print, draw, dispose: () => gl.getExtension('WEBGL_lose_context')?.loseContext() }
}
