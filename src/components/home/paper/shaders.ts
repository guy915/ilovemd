/**
 * Bends a flat page the way paper bends. Everything on the far side of the fold line leaves the
 * desk along a tight curve, goes on along a wide one, and ends flat on its other side.
 *
 * uFold: direction of the fold (x, y), its distance from the middle, and the tight radius
 * uBend: how far the tight curve goes (radians), and the radius of the wide one
 */
export const VERTEX = `#version 300 es
precision highp float;
in vec2 aUv;
uniform mat4 uView;
uniform mat4 uShadow;
uniform vec2 uSize;
uniform vec4 uFold;
uniform vec2 uBend;
uniform vec4 uPlace;
uniform float uWave;
out vec2 vUv;
out vec3 vPos;
out vec3 vNormal;
out vec4 vLight;
const float PI = 3.14159265;

void main() {
  vec2 p = (aUv - 0.5) * uSize;
  vec2 n = uFold.xy;
  float r = uFold.w;
  float far = dot(p, n) - uFold.z;
  float along = far, z = 0.0, angle = 0.0;
  if (far > 0.0) {
    float d1 = r * uBend.x;
    float R = uBend.y;
    float d2 = R * (PI - uBend.x);
    if (far < d1) {
      angle = far / r;
      along = r * sin(angle);
      z = r * (1.0 - cos(angle));
    } else if (far < d1 + d2) {
      angle = uBend.x + (far - d1) / R;
      along = r * sin(uBend.x) + R * (sin(angle) - sin(uBend.x));
      z = r * (1.0 - cos(uBend.x)) + R * (cos(uBend.x) - cos(angle));
    } else {
      angle = PI;
      along = r * sin(uBend.x) - R * sin(uBend.x) - (far - d1 - d2);
      z = r * (1.0 - cos(uBend.x)) + R * (cos(uBend.x) + 1.0);
    }
  }
  vec3 pos = vec3(p + n * (along - far), z);
  vec3 normal = vec3(-sin(angle) * n, cos(angle));

  // Paper is never quite flat
  float w = uWave * (sin(p.x * 3.1 + p.y * 1.7) + 1.0 + 0.6 * (sin(p.y * 4.3 - p.x) + 1.0));
  pos.z += w;
  normal = normalize(normal + vec3(-uWave * 3.1 * cos(p.x * 3.1 + p.y * 1.7), -uWave * 2.6 * cos(p.y * 4.3 - p.x), 0.0) * 2.2);

  float c = cos(uPlace.w), s = sin(uPlace.w);
  mat2 turn = mat2(c, s, -s, c);
  pos = vec3(turn * pos.xy + uPlace.xy, pos.z + uPlace.z);
  vNormal = vec3(turn * normal.xy, normal.z);
  vPos = pos;
  vUv = aUv;
  vLight = uShadow * vec4(pos, 1.0);
  gl_Position = uView * vec4(pos, 1.0);
}`

export const DEPTH_FRAGMENT = `#version 300 es
precision mediump float;
void main() {}`

/** Paper and desk. Shadows get softer with the distance to the sheet that casts them. */
export const FRAGMENT = `#version 300 es
precision highp float;
precision highp sampler2D;
in vec2 vUv;
in vec3 vPos;
in vec3 vNormal;
in vec4 vLight;
uniform sampler2D uDepth;
uniform sampler2D uFront;
uniform sampler2D uBack;
uniform vec3 uTint;
uniform vec3 uTintBack;
uniform float uPrinted;
uniform float uIsDesk;
uniform float uNight;
uniform vec3 uLightDir;
uniform vec3 uLamp;
uniform float uSoft;
uniform mat4 uShadow;
out vec4 colour;

float noise(vec2 p) { return fract(52.9829189 * fract(dot(p, vec2(0.06711056, 0.00583715)))); }

// Points of a sunflower: even at any number of samples
vec2 disc(int i, float count, float turn) {
  float angle = float(i) * 2.39996 + turn;
  return sqrt((float(i) + 0.5) / count) * vec2(cos(angle), sin(angle));
}

float lit() {
  vec3 q = vLight.xyz * 0.5 + 0.5;
  if (q.x < 0.02 || q.y < 0.02 || q.x > 0.98 || q.y > 0.98) return 1.0;
  // The surface itself gets nearer to the light and further away around this point
  vec3 n = normalize(mat3(uShadow) * vNormal);
  vec2 slope = abs(n.z) > 0.12 ? clamp(-n.xy / n.z, -4.0, 4.0) : vec2(0.0);
  float bias = 0.0022 + 0.004 * (1.0 - abs(dot(normalize(vNormal), uLightDir)));
  float turn = noise(gl_FragCoord.xy) * 6.2831;
  float blocker = 0.0, found = 0.0;
  for (int i = 0; i < 10; i++) {
    vec2 o = disc(i, 10.0, turn) * 0.05 * uSoft;
    float d = texture(uDepth, q.xy + o).r;
    if (d < q.z + dot(slope, o) - bias) { blocker += d; found += 1.0; }
  }
  if (found < 0.5) return 1.0;
  float gap = max(q.z - blocker / found, 0.0);
  float radius = clamp(gap * 0.36 * uSoft, 0.0024, 0.045);
  float open = 0.0;
  for (int i = 0; i < 26; i++) {
    vec2 o = disc(i, 26.0, turn) * radius;
    open += step(q.z + dot(slope, o) - bias, texture(uDepth, q.xy + o).r);
  }
  return open / 26.0;
}

/** Daylight through a window with six panes, falling across the desk */
float window(vec3 p) {
  vec2 q = p.xy + uLightDir.xy / uLightDir.z * p.z;
  q = mat2(0.94, 0.34, -0.34, 0.94) * (q - vec2(0.12, 0.06));
  vec2 pane = abs(fract(q / vec2(1.02, 1.22) + 0.5) - 0.5) * vec2(1.02, 1.22);
  vec2 edge = smoothstep(vec2(0.0), vec2(0.075), vec2(0.475, 0.575) - pane);
  float inside = smoothstep(1.62, 1.45, abs(q.x)) * smoothstep(1.95, 1.75, abs(q.y));
  return edge.x * edge.y * inside;
}

void main() {
  vec3 n = normalize(vNormal);
  bool front = gl_FrontFacing;
  if (!front) n = -n;
  float open = lit();
  float day = window(vPos);
  vec3 toLamp = uLamp - vPos;
  float away = dot(toLamp.xy, toLamp.xy);
  float glow = 1.0 / (1.0 + 0.55 * away + 0.22 * away * away);

  if (uIsDesk > 0.5) {
    // Laid over the page's own background: dark where there is shadow, bright where there is light
    float r = length(vPos.xy * vec2(0.8, 1.0));
    float fade = smoothstep(4.2, 2.2, r);
    float dayLight = 0.14 * day * open * smoothstep(2.15, 1.05, r);
    float dayShade = (1.0 - open) * 0.42 * fade;
    float nightLight = 0.66 * glow * open * smoothstep(0.0, 0.35, glow);
    float nightShade = (1.0 - open) * 0.62 * fade;
    float light = mix(dayLight, nightLight, uNight);
    float shade = mix(dayShade, nightShade, uNight);
    vec3 lightColour = mix(vec3(0.86, 0.93, 1.0), mix(vec3(0.17, 0.29, 0.72), vec3(0.62, 0.66, 0.86), glow * glow), uNight);
    vec3 shadeColour = mix(vec3(0.03, 0.10, 0.42), vec3(0.01, 0.02, 0.06), uNight);
    float grain = (noise(gl_FragCoord.xy + 7.0) - 0.5) / 160.0;
    light = max(light + grain, 0.0);
    colour = vec4(shadeColour * shade * (1.0 - light) + lightColour * light, shade * (1.0 - light) + light);
    return;
  }

  vec3 paper;
  if (front) paper = mix(uTint, texture(uFront, vec2(vUv.x, 1.0 - vUv.y)).rgb, uPrinted);
  else paper = mix(uTintBack, texture(uBack, vec2(1.0 - vUv.x, 1.0 - vUv.y)).rgb, uPrinted);

  float facing = dot(n, uLightDir);
  // Thin paper lets some light through from behind
  float through = max(-facing, 0.0) * 0.45;
  float direct = max(facing, 0.0) / uLightDir.z;
  float dayLit = min(direct, 1.12) * open * mix(0.86, 1.06, day) + through;
  float nightLit = (min(max(dot(n, normalize(toLamp)), 0.0) * 1.12, 1.1) * open + through * 0.8) * clamp(glow * 1.45 + 0.06, 0.0, 1.0);

  vec3 dayColour = mix(vec3(0.60, 0.69, 0.93), vec3(1.0), clamp(dayLit, 0.0, 1.0)) * (1.0 + max(dayLit - 1.0, 0.0) * 0.3);
  vec3 nightColour = mix(vec3(0.52, 0.55, 0.74), vec3(1.0, 0.985, 0.965), clamp(nightLit, 0.0, 1.0));
  vec3 lightOn = mix(dayColour, nightColour, uNight);

  // A sheet has an edge: a hair of light all around
  vec2 rim = min(vUv, 1.0 - vUv) / max(fwidth(vUv), vec2(1e-5));
  float edge = 1.0 - smoothstep(0.4, 1.6, min(rim.x, rim.y));
  vec3 result = paper * lightOn;
  result = mix(result, result * 0.86 + 0.1 * lightOn, edge);
  result += (noise(gl_FragCoord.xy) - 0.5) / 90.0;
  colour = vec4(clamp(result, 0.0, 1.0), 1.0);
}`
