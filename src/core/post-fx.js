/* Everything that happens to the picture after the 3D scene is drawn.
   Every quality tier goes through the same chain, so they share one look:
     scene (HDR) -> occlusion* -> bloom -> sun shafts* -> grade (exposure, film curve, colour, night
     vision, wounds) -> edge smoothing, sharpening and grain -> screen            (* High only)
   When the scene has to be drawn smaller it fills only part of its buffer. Changing that part costs
   nothing, so the resolution can follow the frame rate without a hitch. */
import { THREE } from './three-global.js';
import { FullScreenQuad } from 'three/addons/postprocessing/Pass.js';

const BLOOM_LEVELS = 6;
const BLOOM_SPREAD = 0.8; // How much each wider, softer level adds
const SHAFT_LENGTH = 0.8; // Share of the way to the sun that a shaft covers

const VERTEX = 'varying vec2 vUv;\nvoid main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }';

/* Explicit level 0 everywhere: reads inside loops and branches need no screen derivatives. */
const HEAD = `precision highp sampler2D;
  #define tap(t, p) textureLod(t, p, 0.0)
  varying vec2 vUv;
`;

/* The scene's depth in metres. uScale is the part of the buffer in use and uMax its last texel. */
const DEPTH = `uniform sampler2D tDepth;
  uniform vec2 uScale, uMax, uClip;
  float metres(vec2 uv) {
    float d = tap(tDepth, min(uv * uScale, uMax)).x;
    return uClip.x * uClip.y / (uClip.y - d * (uClip.y - uClip.x));
  }
`;

/* Occlusion is stored with the depth it belongs to, so it never leaks across an outline. */
const PACK = `const float SPAN = 90.0;
  vec4 pack(float ao, float z) {
    float k = clamp(z / SPAN, 0.0, 1.0) * 255.0;
    return vec4(ao, floor(k) / 255.0, fract(k), 1.0);
  }
  float unpack(vec4 t) { return (t.y * 255.0 + t.z) / 255.0; }
`;

/* Scalable ambient obscurance (McGuire et al. 2012) at half resolution, with normals taken from depth. */
const OCCLUSION = `${HEAD}${DEPTH}${PACK}
  uniform vec2 uTan, uPixel;
  uniform float uFocal;
  const int SAMPLES = 10;
  const float TURNS = 3.0, RADIUS = 0.9, FAR = 70.0, STRENGTH = 1.55;
  vec3 at(vec2 uv) {
    float z = metres(uv);
    return vec3((uv * 2.0 - 1.0) * uTan * z, -z);
  }
  void main() {
    vec3 p = at(vUv);
    float z = -p.z;
    float ao = 1.0;
    float reach = uFocal * RADIUS / z;
    if (z < FAR && reach > 1.5) {
      vec3 r = at(vUv + vec2(uPixel.x, 0.0)) - p, l = p - at(vUv - vec2(uPixel.x, 0.0));
      vec3 u = at(vUv + vec2(0.0, uPixel.y)) - p, d = p - at(vUv - vec2(0.0, uPixel.y));
      vec3 n = normalize(cross(abs(r.z) < abs(l.z) ? r : l, abs(u.z) < abs(d.z) ? u : d));
      reach = min(reach, uFocal * 0.22);
      float spin = 6.2831853 * fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715))));
      float sum = 0.0;
      for (int i = 0; i < SAMPLES; i++) {
        float a = (float(i) + 0.5) / float(SAMPLES);
        float turn = a * TURNS * 6.2831853 + spin;
        vec3 v = at(vUv + vec2(cos(turn), sin(turn)) * a * reach * uPixel) - p;
        float vv = dot(v, v);
        float g = max(1.0 - vv / (RADIUS * RADIUS), 0.0);
        sum += g * g * g * max(dot(v, n) - 0.008 - 0.002 * z, 0.0) / (vv + 0.02);
      }
      ao = max(0.0, 1.0 - sum * STRENGTH / float(SAMPLES));
      ao = mix(ao, 1.0, smoothstep(FAR * 0.35, FAR, z));
    }
    gl_FragColor = pack(ao, z);
  }`;

const OCCLUSION_BLUR = `${HEAD}${PACK}
  uniform sampler2D tSrc;
  uniform vec2 uUsed, uLast, uStep;
  void main() {
    vec2 p = vUv * uUsed;
    vec4 mid = tap(tSrc, p);
    float k = unpack(mid);
    float sum = mid.x * 0.24, total = 0.24;
    for (int i = -3; i <= 3; i++) {
      if (i == 0) continue;
      vec4 t = tap(tSrc, clamp(p + uStep * float(i), vec2(0.0), uLast));
      float w = (0.26 - 0.055 * abs(float(i))) * max(0.0, 1.0 - abs(unpack(t) - k) / (0.0004 + k * 0.05));
      sum += t.x * w;
      total += w;
    }
    gl_FragColor = vec4(sum / total, mid.yz, 1.0);
  }`;

/* 13-tap downsample from "Next Generation Post Processing in Call of Duty: Advanced Warfare" (Jimenez 2014).
   The first one also applies exposure, keeps only what is bright, and calms single very bright pixels. */
const BLOOM_DOWN = `${HEAD}
  uniform sampler2D tSrc;
  uniform vec2 uTexel;
  #ifdef FIRST
    uniform vec2 uScale, uMax;
    uniform float uExposure;
    vec3 at(float x, float y) {
      vec3 c = tap(tSrc, clamp(vUv * uScale + vec2(x, y) * uTexel, vec2(0.0), uMax)).rgb * uExposure;
      c = clamp(c, 0.0, 24.0);
      float l = max(c.r, max(c.g, c.b));
      float knee = clamp(l - 0.7, 0.0, 0.9);
      return c * max(knee * knee / 1.8, l - 1.15) / max(l, 0.0001);
    }
    vec3 box(vec3 a, vec3 b, vec3 c, vec3 d) {
      vec4 w = 1.0 / (1.0 + vec4(dot(a, vec3(0.33)), dot(b, vec3(0.33)), dot(c, vec3(0.33)), dot(d, vec3(0.33))));
      return (a * w.x + b * w.y + c * w.z + d * w.w) / dot(w, vec4(1.0));
    }
  #else
    vec3 at(float x, float y) { return tap(tSrc, vUv + vec2(x, y) * uTexel).rgb; }
    vec3 box(vec3 a, vec3 b, vec3 c, vec3 d) { return (a + b + c + d) * 0.25; }
  #endif
  void main() {
    vec3 a = at(-2.0, 2.0), b = at(0.0, 2.0), c = at(2.0, 2.0);
    vec3 d = at(-2.0, 0.0), e = at(0.0, 0.0), f = at(2.0, 0.0);
    vec3 g = at(-2.0, -2.0), h = at(0.0, -2.0), i = at(2.0, -2.0);
    vec3 sum = box(at(-1.0, 1.0), at(1.0, 1.0), at(-1.0, -1.0), at(1.0, -1.0)) * 0.5;
    sum += (box(a, b, d, e) + box(b, c, e, f) + box(d, e, g, h) + box(e, f, h, i)) * 0.125;
    gl_FragColor = vec4(sum, 1.0);
  }`;

const BLOOM_UP = `${HEAD}
  uniform sampler2D tSrc;
  uniform vec2 uTexel;
  uniform float uGain;
  void main() {
    vec2 t = uTexel;
    vec3 c = tap(tSrc, vUv).rgb * 4.0;
    c += (tap(tSrc, vUv + vec2(t.x, 0.0)).rgb + tap(tSrc, vUv - vec2(t.x, 0.0)).rgb + tap(tSrc, vUv + vec2(0.0, t.y)).rgb + tap(tSrc, vUv - vec2(0.0, t.y)).rgb) * 2.0;
    c += tap(tSrc, vUv + t).rgb + tap(tSrc, vUv - t).rgb + tap(tSrc, vUv + vec2(t.x, -t.y)).rgb + tap(tSrc, vUv + vec2(-t.x, t.y)).rgb;
    gl_FragColor = vec4(c * uGain / 16.0, 0.0);
  }`;

/* Bright sky smeared away from the sun. Two passes of eight reads equal one of sixty-four. */
const SHAFTS = `${HEAD}
  uniform sampler2D tSrc;
  uniform vec2 uSun;
  uniform float uSpan;
  #ifdef FIRST
    ${DEPTH}
  #endif
  void main() {
    vec2 d = (uSun - vUv) * uSpan;
    vec3 sum = vec3(0.0);
    for (int i = 0; i < 8; i++) {
      float s = (float(i) + 0.5) / 8.0;
      vec2 p = vUv + d * s;
      vec2 inside = step(vec2(0.0), p) * step(p, vec2(1.0));
      float w = inside.x * inside.y;
      #ifdef FIRST
        w *= step(uClip.y * 0.98, metres(p)); // Sky only, so ridges cut the shafts
      #else
        w *= 1.6 * (1.0 - s);
      #endif
      sum += tap(tSrc, p).rgb * w;
    }
    gl_FragColor = vec4(sum / 8.0, 1.0);
  }`;

/* Soft background for cutscenes. Sharp things are kept from bleeding into the blur. */
const FOCUS = `${HEAD}
  uniform sampler2D tSrc;
  uniform vec2 uStep;
  #ifdef FIRST
    ${DEPTH}
    uniform vec2 uFocus;
    float soft(vec2 uv) { return smoothstep(uFocus.x * 1.7 + 2.0, uFocus.x * 5.0 + 14.0, metres(uv)); }
  #endif
  void main() {
    vec3 sum = vec3(0.0);
    float total = 0.0;
    float mid = 0.0;
    for (int i = -4; i <= 4; i++) {
      vec2 p = vUv + uStep * float(i);
      #ifdef FIRST
        float s = soft(p);
        vec3 c = min(tap(tSrc, min(p * uScale, uMax)).rgb, vec3(40.0));
      #else
        vec4 t = tap(tSrc, p);
        float s = t.a;
        vec3 c = t.rgb;
      #endif
      if (i == 0) mid = s;
      float w = (1.0 - 0.17 * abs(float(i))) * (0.02 + s);
      sum += c * w;
      total += w;
    }
    gl_FragColor = vec4(sum / total, mid);
  }`;

/* AgX film curve (Troy Sobotka; fit by Benjamin Wrensch). It rolls bright colours off towards white, so
   fire and sunsets do not turn neon. The slope/offset/power grade works on its even, film-like values. */
const FILM = `uniform vec3 uSlope, uOffset, uPower;
  uniform float uSaturation;
  vec3 film(vec3 c, float saturation) {
    const mat3 INSET = mat3(0.544812, 0.140419, 0.088817, 0.373797, 0.754108, 0.178860, 0.081381, 0.105397, 0.732315);
    const mat3 OUTSET = mat3(1.127101, -0.141330, -0.141330, -0.110607, 1.157824, -0.110607, -0.016494, -0.016494, 1.251936);
    const mat3 TO_SRGB = mat3(1.6605, -0.1246, -0.0182, -0.5876, 1.1329, -0.1006, -0.0728, -0.0083, 1.1187);
    vec3 v = clamp((log2(max(INSET * c, vec3(1e-10))) + 12.47393) / 16.5, 0.0, 1.0);
    vec3 v2 = v * v, v4 = v2 * v2;
    v = 15.5 * v4 * v2 - 40.14 * v4 * v + 31.96 * v4 - 6.868 * v2 * v + 0.4298 * v2 + 0.1191 * v - 0.00232;
    v = pow(max(v * uSlope + uOffset, vec3(0.0)), uPower);
    v = mix(vec3(dot(v, vec3(0.2126, 0.7152, 0.0722))), v, saturation);
    return clamp(TO_SRGB * pow(max(OUTSET * v, vec3(0.0)), vec3(2.2)), 0.0, 1.0);
  }
  vec3 encode(vec3 c) {
    return mix(1.055 * pow(c, vec3(1.0 / 2.4)) - 0.055, 12.92 * c, vec3(lessThanEqual(c, vec3(0.0031308))));
  }
`;

const HASH = `float hash(vec3 p) {
    p = fract(p * 0.1031);
    p += dot(p, p.zyx + 31.32);
    return fract((p.x + p.y) * p.z);
  }
`;

const GRADE = `${HEAD}${FILM}${HASH}
  uniform sampler2D tScene, tBloom;
  uniform float uExposure, uBloom, uVignette, uNight, uGlare, uSeed, uAspect;
  uniform vec4 uBody; // Low health, fresh hit, suppression, shock wave
  #ifdef FULL
    ${DEPTH}${PACK}
    uniform sampler2D tOcclusion, tShafts, tFocus;
    uniform vec2 uUsed, uAoTexel;
    uniform vec3 uShafts;
    uniform float uAo, uSoft;
    float occlusion(float z) {
      float k = z / SPAN;
      vec2 g = vUv * uUsed - 0.5;
      vec2 f = fract(g), base = floor(g) + 0.5;
      float sum = 0.0, total = 0.0;
      for (int i = 0; i < 4; i++) {
        vec2 o = vec2(float(i & 1), float(i >> 1));
        vec4 t = tap(tOcclusion, clamp(base + o, vec2(0.5), uUsed - 0.5) * uAoTexel);
        vec2 b = mix(1.0 - f, f, o);
        float w = (b.x * b.y + 0.01) / (0.01 + abs(unpack(t) - k) / k);
        sum += t.x * w;
        total += w;
      }
      return sum / total;
    }
  #else
    uniform vec2 uScale, uMax;
  #endif
  vec3 scene(vec2 uv) { return tap(tScene, clamp(uv * uScale, vec2(0.0), uMax)).rgb; }
  void main() {
    vec2 off = vUv - 0.5;
    vec3 c = scene(vUv);
    if (uBody.w > 0.01) { // A blast splits the colours for a moment
      c.r = scene(vUv + off * uBody.w * 0.022).r;
      c.b = scene(vUv - off * uBody.w * 0.022).b;
    }
    c = clamp(c, 0.0, 400.0) * uExposure;
    #ifdef FULL
      if (uAo > 0.0) {
        float z = metres(vUv);
        if (z < SPAN * 0.8) {
          float ao = mix(1.0, occlusion(z), uAo);
          // Direct sun fills creases that skylight does not
          c *= mix(ao, 1.0, 0.55 * smoothstep(0.35, 1.5, dot(c, vec3(0.2126, 0.7152, 0.0722))));
        }
      }
      if (uSoft > 0.0) {
        vec4 blur = tap(tFocus, vUv);
        c = mix(c, blur.rgb * uExposure, blur.a * uSoft);
      }
      c += tap(tShafts, vUv).rgb * uShafts;
    #endif
    c += tap(tBloom, vUv).rgb * uBloom;

    float edge = length(off * vec2(1.0, 0.86)) * 1.52;
    float corner = smoothstep(0.42, 1.08, edge);
    float hurt = uBody.x;
    c *= 1.0 - corner * min(0.95, uVignette + hurt * 0.55 + uBody.z * 0.45);

    vec3 image = film(c, uSaturation * (1.0 - hurt * 0.6 - uBody.z * 0.18));
    image = mix(image, vec3(image.r * 0.8 + 0.16, image.gb * 0.32), uBody.y * smoothstep(0.35, 1.05, edge));
    image = mix(image, vec3(image.r, image.gb * 0.55), hurt * corner);

    if (uNight > 0.004) { // Green intensifier tube: gain, bright halos, sparkle and a soft round edge
      float l = dot(c, vec3(0.32, 0.56, 0.12)) * (11.0 + uGlare * 14.0);
      l = l / (0.55 + l);
      l += (hash(vec3(floor(gl_FragCoord.xy * 0.5), uSeed)) - 0.5) * (0.16 - 0.1 * l);
      vec3 tube = mix(vec3(0.0, 0.015, 0.006), vec3(0.14, 0.72, 0.20), clamp(l, 0.0, 1.0));
      tube += vec3(0.42, 0.26, 0.34) * smoothstep(0.62, 1.0, l);
      tube *= 1.0 - 0.97 * smoothstep(0.80, 1.02, length(off * vec2(min(uAspect, 2.0), 1.72)));
      image = mix(image, tube, uNight);
    }
    image = encode(clamp(image, 0.0, 1.0));
    gl_FragColor = vec4(image, dot(image, vec3(0.299, 0.587, 0.114)));
  }`;

/* FXAA 3.11 (Timothy Lottes) on edges; contrast-adaptive sharpening everywhere else, which brings back the
   detail lost when the scene was drawn smaller. Grain and dither come last, on the final pixels. */
const FINISH = `${HEAD}${HASH}
  uniform sampler2D tImage;
  uniform vec2 uScale, uMax, uTexel;
  uniform float uSharpen, uGrain, uSeed;
  vec4 at(vec2 p) { return tap(tImage, clamp(p, vec2(0.0), uMax)); }
  void main() {
    vec2 p = vUv * uScale;
    vec2 tx = vec2(uTexel.x, 0.0), ty = vec2(0.0, uTexel.y);
    vec4 m = at(p), n = at(p + ty), s = at(p - ty), e = at(p + tx), w = at(p - tx);
    float hi = max(m.a, max(max(n.a, s.a), max(e.a, w.a)));
    float lo = min(m.a, min(min(n.a, s.a), min(e.a, w.a)));
    float range = hi - lo;
    vec3 c;
    if (range < max(0.05, hi * 0.15)) {
      vec3 top = max(m.rgb, max(max(n.rgb, s.rgb), max(e.rgb, w.rgb)));
      vec3 low = min(m.rgb, min(min(n.rgb, s.rgb), min(e.rgb, w.rgb)));
      vec3 k = -uSharpen * sqrt(clamp(min(low, 1.0 - top) / max(top, 0.001), 0.0, 1.0));
      c = (m.rgb + (n.rgb + s.rgb + e.rgb + w.rgb) * k) / (1.0 + 4.0 * k);
    } else {
      float nw = at(p + ty - tx).a, ne = at(p + ty + tx).a, sw = at(p - ty - tx).a, se = at(p - ty + tx).a;
      float ns = n.a + s.a, we = w.a + e.a;
      float across = abs(nw + sw - 2.0 * w.a) + 2.0 * abs(ns - 2.0 * m.a) + abs(ne + se - 2.0 * e.a);
      float down = abs(nw + ne - 2.0 * n.a) + 2.0 * abs(we - 2.0 * m.a) + abs(sw + se - 2.0 * s.a);
      bool level = across >= down; // The edge runs left to right
      float a = level ? s.a : w.a, b = level ? n.a : e.a;
      float ga = abs(a - m.a), gb = abs(b - m.a);
      vec2 normal = level ? ty : tx, along = level ? tx : ty;
      if (ga >= gb) normal = -normal;
      float middle = 0.5 * ((ga >= gb ? a : b) + m.a);
      float limit = 0.25 * max(ga, gb);
      vec2 q = p + normal * 0.5;
      vec2 p1 = q - along, p2 = q + along;
      float d1 = at(p1).a - middle, d2 = at(p2).a - middle;
      bool end1 = abs(d1) >= limit, end2 = abs(d2) >= limit;
      for (int i = 0; i < 7; i++) {
        if (end1 && end2) break;
        float stride = i < 1 ? 1.5 : (i < 5 ? 2.0 : (i < 6 ? 4.0 : 8.0));
        if (!end1) { p1 -= along * stride; d1 = at(p1).a - middle; end1 = abs(d1) >= limit; }
        if (!end2) { p2 += along * stride; d2 = at(p2).a - middle; end2 = abs(d2) >= limit; }
      }
      float l1 = level ? p.x - p1.x : p.y - p1.y;
      float l2 = level ? p2.x - p.x : p2.y - p.y;
      bool agrees = ((l1 < l2 ? d1 : d2) < 0.0) != (m.a < middle);
      float shift = agrees ? 0.5 - min(l1, l2) / (l1 + l2) : 0.0;
      float sub = clamp(abs((2.0 * (ns + we) + nw + ne + sw + se) / 12.0 - m.a) / range, 0.0, 1.0);
      sub = sub * sub * (3.0 - 2.0 * sub);
      c = at(p + normal * max(shift, sub * sub * 0.55)).rgb;
    }
    // Two random values make a triangular spread, which hides 8-bit steps without leaving a pattern
    float grit = hash(vec3(gl_FragCoord.xy, uSeed)) + hash(vec3(gl_FragCoord.yx + 71.0, uSeed + 5.0)) - 1.0;
    float l = dot(c, vec3(0.299, 0.587, 0.114));
    gl_FragColor = vec4(clamp(c, 0.0, 1.0) + grit * (1.0 / 255.0 + uGrain * (1.0 - 0.7 * l)), 1.0);
  }`;

const target = (options) => new THREE.WebGLRenderTarget(1, 1, { depthBuffer: false, ...options });
const hdrTarget = () => target({ type: THREE.HalfFloatType });
const value = (v) => ({ value: v });
const vec2 = (x = 0, y = 0) => value(new THREE.Vector2(x, y));

export class PostFx {
  constructor(renderer) {
    this.renderer = renderer;
    this.quad = new FullScreenQuad(null);
    this.full = false; // Occlusion, shafts and soft focus
    this.scale = 1;
    this.occlusion = true; // The frame governor turns this off when a machine cannot keep up
    this.sharpen = 0.1;
    this.grain = 0.012;
    this.bloom = 0.3;

    this.scene = target({ type: THREE.HalfFloatType, depthBuffer: true, depthTexture: new THREE.DepthTexture(1, 1, THREE.UnsignedIntType) });
    this.scene.scissorTest = true; // Clears only the part in use
    this.image = target();
    this.levels = Array.from({ length: BLOOM_LEVELS }, hdrTarget);
    this.ao = [target(), target()];
    this.shafts = [hdrTarget(), hdrTarget()];
    this.focus = [hdrTarget(), hdrTarget()];

    // Containers shared by several shaders, so each value is set once
    const s = {
      tScene: value(this.scene.texture),
      tDepth: value(this.scene.depthTexture),
      uScale: vec2(1, 1), uMax: vec2(1, 1), uTexel: vec2(), uClip: vec2(0.1, 1000),
      uUsed: vec2(), uAoTexel: vec2(), uExposure: value(1), uSeed: value(0), uFocus: vec2(),
    };
    this.shared = s;
    const depth = { tDepth: s.tDepth, uScale: s.uScale, uMax: s.uMax, uClip: s.uClip };

    const make = (fragmentShader, uniforms, extra = {}) => new THREE.ShaderMaterial({
      vertexShader: VERTEX, fragmentShader, uniforms, depthTest: false, depthWrite: false, ...extra,
    });
    const first = { defines: { FIRST: 1 } };
    this.passes = {
      occlusion: make(OCCLUSION, { ...depth, uTan: vec2(), uPixel: vec2(), uFocal: value(1) }),
      occlusionBlur: make(OCCLUSION_BLUR, { tSrc: value(null), uUsed: vec2(), uLast: vec2(), uStep: vec2() }),
      bright: make(BLOOM_DOWN, { tSrc: s.tScene, uTexel: s.uTexel, uScale: s.uScale, uMax: s.uMax, uExposure: s.uExposure }, first),
      down: make(BLOOM_DOWN, { tSrc: value(null), uTexel: vec2() }),
      up: make(BLOOM_UP, { tSrc: value(null), uTexel: vec2(), uGain: value(BLOOM_SPREAD) }, {
        blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneFactor,
      }),
      shaftsFirst: make(SHAFTS, { ...depth, tSrc: value(this.levels[1].texture), uSun: vec2(), uSpan: value(SHAFT_LENGTH / 8) }, first),
      shafts: make(SHAFTS, { tSrc: value(this.shafts[0].texture), uSun: vec2(), uSpan: value(SHAFT_LENGTH) }),
      focusFirst: make(FOCUS, { ...depth, tSrc: s.tScene, uStep: vec2(), uFocus: s.uFocus }, first),
      focus: make(FOCUS, { tSrc: value(this.focus[0].texture), uStep: vec2() }),
      finish: make(FINISH, {
        tImage: value(this.image.texture), uScale: s.uScale, uMax: s.uMax, uTexel: s.uTexel,
        uSharpen: value(0.1), uGrain: value(0), uSeed: s.uSeed,
      }),
    };
    this.passes.shafts.uniforms.uSun = this.passes.shaftsFirst.uniforms.uSun;

    const look = {
      tScene: s.tScene, tBloom: value(this.levels[0].texture), uScale: s.uScale, uMax: s.uMax,
      uExposure: s.uExposure, uSeed: s.uSeed, uAspect: value(1.6), uBloom: value(0),
      uSlope: value(new THREE.Vector3(1, 1, 1)), uOffset: value(new THREE.Vector3()), uPower: value(new THREE.Vector3(1, 1, 1)),
      uSaturation: value(1), uVignette: value(0.3), uNight: value(0), uGlare: value(0), uBody: value(new THREE.Vector4()),
    };
    this.look = look;
    this.passes.gradeLite = make(GRADE, look);
    this.passes.gradeFull = make(GRADE, {
      ...look, ...depth, uUsed: s.uUsed, uAoTexel: s.uAoTexel, uAo: value(1), uSoft: value(0),
      tOcclusion: value(this.ao[0].texture), tShafts: value(this.shafts[1].texture), tFocus: value(this.focus[1].texture),
      uShafts: value(new THREE.Color(0, 0, 0)),
    }, { defines: { FULL: 1 } });

    this._bloomTotal = 0;
    for (let i = 0; i < BLOOM_LEVELS; i++) this._bloomTotal += BLOOM_SPREAD ** i;
    this._sun = new THREE.Vector3();
    this._forward = new THREE.Vector3();
  }

  /* width and height: the largest size the scene will be drawn at, in pixels. */
  setSize(width, height, full) {
    const w = Math.max(8, Math.round(width)), h = Math.max(8, Math.round(height));
    this.width = w;
    this.height = h;
    this.full = full;
    this.scene.setSize(w, h);
    this.image.setSize(w, h);
    let bw = w, bh = h;
    for (const t of this.levels) {
      bw = Math.max(2, bw >> 1);
      bh = Math.max(2, bh >> 1);
      t.setSize(bw, bh);
    }
    const share = (list, div) => list.forEach((t) => t.setSize(full ? Math.ceil(w / div) : 1, full ? Math.ceil(h / div) : 1));
    share(this.ao, 2);
    share(this.shafts, 4);
    share(this.focus, 2);
    this.setScale(this.scale);
  }

  /* Draws the scene at this share of its full size, from now on. */
  setScale(scale) {
    this.scale = scale;
    const { shared: s, scene, image } = this;
    const w = this.usedWidth = Math.max(8, Math.round((this.width * scale) / 2) * 2);
    const h = this.usedHeight = Math.max(8, Math.round((this.height * scale) / 2) * 2);
    // An odd buffer size can round up past the buffer
    const uw = Math.min(w, this.width), uh = Math.min(h, this.height);
    scene.viewport.set(0, 0, uw, uh);
    scene.scissor.copy(scene.viewport);
    image.viewport.copy(scene.viewport);
    s.uScale.value.set(uw / this.width, uh / this.height);
    s.uTexel.value.set(1 / this.width, 1 / this.height);
    s.uMax.value.set((uw - 0.5) / this.width, (uh - 0.5) / this.height);
    const aw = Math.min(Math.ceil(uw / 2), this.ao[0].width), ah = Math.min(Math.ceil(uh / 2), this.ao[0].height);
    for (const t of this.ao) t.viewport.set(0, 0, aw, ah);
    s.uUsed.value.set(aw, ah);
    s.uAoTexel.value.set(1 / this.ao[0].width, 1 / this.ao[0].height);
  }

  _draw(material, to) {
    this.quad.material = material;
    this.renderer.setRenderTarget(to);
    this.quad.render(this.renderer);
  }

  /* view: { exposure, grade, sunDir, shaftColor, shaftStrength, night, glare, body, focus, soft, warm }
     warm runs every pass, including the ones this view does not need, so their shaders are ready. */
  render(scene, camera, view) {
    const { renderer, passes: p, shared: s } = this;
    renderer.setRenderTarget(this.scene);
    renderer.render(scene, camera);
    this.sceneCalls = renderer.info.render.calls;
    this.sceneTriangles = renderer.info.render.triangles;

    const autoClear = renderer.autoClear;
    renderer.autoClear = false; // Every pass below covers its whole target
    s.uClip.value.set(camera.near, camera.far);
    s.uExposure.value = view.exposure;
    s.uSeed.value = (s.uSeed.value + 1) % 61;

    const ao = this.full && this.occlusion;
    if (ao) this._drawOcclusion(camera);

    this._draw(p.bright, this.levels[0]);
    for (let i = 1; i < BLOOM_LEVELS; i++) {
      const from = this.levels[i - 1];
      p.down.uniforms.tSrc.value = from.texture;
      p.down.uniforms.uTexel.value.set(1 / from.width, 1 / from.height);
      this._draw(p.down, this.levels[i]);
    }
    const shafts = this.full ? this._drawShafts(camera, view) : 0;
    for (let i = BLOOM_LEVELS - 1; i > 0; i--) {
      const from = this.levels[i];
      p.up.uniforms.tSrc.value = from.texture;
      p.up.uniforms.uTexel.value.set(1 / from.width, 1 / from.height);
      this._draw(p.up, this.levels[i - 1]);
    }
    const soft = this.full && (view.soft > 0.01 || view.warm);
    if (soft) this._drawFocus(view.focus || 10);

    const l = this.look, g = view.grade;
    l.uAspect.value = camera.aspect;
    l.uBloom.value = (this.bloom * (g.bloom ?? 1)) / this._bloomTotal;
    l.uSlope.value.fromArray(g.slope);
    l.uOffset.value.fromArray(g.offset);
    l.uPower.value.fromArray(g.power);
    l.uSaturation.value = g.saturation;
    l.uVignette.value = g.vignette;
    l.uNight.value = view.night;
    l.uGlare.value = view.glare;
    l.uBody.value.copy(view.body);
    if (this.full) {
      const u = p.gradeFull.uniforms;
      u.uAo.value = ao ? g.occlusion ?? 1 : 0;
      u.uSoft.value = soft ? view.soft : 0;
      u.uShafts.value.copy(view.shaftColor).multiplyScalar(shafts);
    }
    this._draw(this.full ? p.gradeFull : p.gradeLite, this.image);

    p.finish.uniforms.uSharpen.value = this.sharpen + (1 - this.scale) * 0.12;
    p.finish.uniforms.uGrain.value = this.grain;
    this._draw(p.finish, null);
    renderer.autoClear = autoClear;
  }

  _drawOcclusion(camera) {
    const { passes: p, shared: s } = this;
    const m = camera.projectionMatrix.elements;
    const u = p.occlusion.uniforms;
    u.uTan.value.set(1 / m[0], 1 / m[5]);
    u.uPixel.value.set(1 / this.usedWidth, 1 / this.usedHeight);
    u.uFocal.value = this.usedHeight * 0.5 * m[5];
    this._draw(p.occlusion, this.ao[0]);

    const b = p.occlusionBlur.uniforms;
    const tx = s.uAoTexel.value;
    b.uUsed.value.set(s.uUsed.value.x * tx.x, s.uUsed.value.y * tx.y);
    b.uLast.value.set((s.uUsed.value.x - 0.5) * tx.x, (s.uUsed.value.y - 0.5) * tx.y);
    b.tSrc.value = this.ao[0].texture;
    b.uStep.value.set(tx.x, 0);
    this._draw(p.occlusionBlur, this.ao[1]);
    b.tSrc.value = this.ao[1].texture;
    b.uStep.value.set(0, tx.y);
    this._draw(p.occlusionBlur, this.ao[0]);
  }

  /* Returns how strongly to add them: nothing when looking away from the sun. */
  _drawShafts(camera, view) {
    const facing = camera.getWorldDirection(this._forward).dot(view.sunDir);
    const strength = view.shaftStrength * THREE.MathUtils.smoothstep(facing, 0.1, 0.75);
    if (strength < 0.01 && !view.warm) return 0;
    this._sun.copy(camera.position).addScaledVector(view.sunDir, 500).project(camera);
    this.passes.shaftsFirst.uniforms.uSun.value.set(this._sun.x * 0.5 + 0.5, this._sun.y * 0.5 + 0.5);
    this._draw(this.passes.shaftsFirst, this.shafts[0]);
    this._draw(this.passes.shafts, this.shafts[1]);
    return strength;
  }

  _drawFocus(distance) {
    this.shared.uFocus.value.set(distance, 0);
    const reach = 0.0034; // Of the screen's height, per read
    this.passes.focusFirst.uniforms.uStep.value.set((reach * this.height) / this.width, 0);
    this._draw(this.passes.focusFirst, this.focus[0]);
    this.passes.focus.uniforms.uStep.value.set(0, reach);
    this._draw(this.passes.focus, this.focus[1]);
  }

  dispose() {
    for (const m of Object.values(this.passes)) m.dispose();
    for (const t of [this.scene, this.image, ...this.levels, ...this.ao, ...this.shafts, ...this.focus]) t.dispose();
  }
}
