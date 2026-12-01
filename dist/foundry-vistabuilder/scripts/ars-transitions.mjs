/**
 * ars-transitions: scene transition wipes. Five in the style of the Star
 * Wars films, plus two ink wipes (bleed and burn) that suit parchment.
 * Our own code, not harvested from Ember.
 *
 * Foundry keeps every scene transition in CONFIG.Canvas.sceneTransitions,
 * keyed by id, each entry naming a filter class and a type. The scene
 * config sheet builds its "Transition Type" dropdown from that table, and
 * canvas.transition drives the chosen filter's `progress` uniform from 0
 * to 1 over the configured duration. Registering here is all that is
 * needed for the wipes to appear in the dropdown and on teleport regions.
 *
 * Each wipe is a hard edge with a band of a few pixels of softening, moving
 * across a frozen frame of the old scene, with the new scene shown where the
 * edge has passed. The duration is linear (no easing); that is what the
 * films do.
 */

const CORE = foundry.canvas.rendering.filters.TextureTransitionFilter;

/** Width of the soft band at the wipe edge, in screen pixels. */
const EDGE_PX = 2.5;

const TYPES = Object.freeze({
  STRAIGHT: "swStraight",
  DIAGONAL: "swDiagonal",
  VERTICAL: "swVertical",
  CLOCK: "swClock",
  IRIS: "swIris",
  IRIS_TOKEN: "swIrisToken",
  IRIS_TOKEN_OPEN: "swIrisTokenOpen",
  INK_BLEED: "inkBleed",
  INK_BURN: "inkBurn",
  NOISE_DISSOLVE: "noiseDissolve",
  DITHER: "ditherMesh",
  LUMA_SWEEP: "lumaSweep",
  MATRIX_REVEAL: "matrixReveal",
  CHROMA_WAVE: "chromaWave",
  LIGHT_BLEED: "lightBleed",
  SMEAR: "smear",
  PIXEL_SORT: "pixelSort",
  CAUSTIC_RIPPLE: "causticRipple",
  C_STRAIGHT: "swcStraight",
  C_DIAGONAL: "swcDiagonal",
  C_VERTICAL: "swcVertical",
  C_CLOCK: "swcClock",
  C_IRIS: "swcIris",
  C_IRIS_TOKEN: "swcIrisToken",
  C_IRIS_TOKEN_OPEN: "swcIrisTokenOpen"
});

const TYPE_LIST = Object.values(TYPES);
const TYPE_INDEX = Object.fromEntries(TYPE_LIST.map((t, i) => [t, i]));

const LABELS = {
  [TYPES.STRAIGHT]: "Star Wars: Straight",
  [TYPES.DIAGONAL]: "Star Wars: Diagonal",
  [TYPES.VERTICAL]: "Star Wars: Vertical",
  [TYPES.CLOCK]: "Star Wars: Clock",
  [TYPES.IRIS]: "Star Wars: Iris",
  [TYPES.IRIS_TOKEN]: "Star Wars: Iris on a Token (scene left)",
  [TYPES.IRIS_TOKEN_OPEN]: "Star Wars: Iris on a Token (scene entered)",
  [TYPES.INK_BLEED]: "Ink Bleed",
  [TYPES.INK_BURN]: "Ink Burn",
  [TYPES.NOISE_DISSOLVE]: "Noise Dissolve",
  [TYPES.DITHER]: "Ordered Dither",
  [TYPES.LUMA_SWEEP]: "Luminance Sweep",
  [TYPES.MATRIX_REVEAL]: "Matrix Reveal",
  [TYPES.CHROMA_WAVE]: "Chromatic Wave",
  [TYPES.LIGHT_BLEED]: "Light Bleed",
  [TYPES.SMEAR]: "Directional Smear",
  [TYPES.PIXEL_SORT]: "Pixel Sort",
  [TYPES.CAUSTIC_RIPPLE]: "Caustic Ripple",
  [TYPES.C_STRAIGHT]: "Star Wars Chromatic: Straight",
  [TYPES.C_DIAGONAL]: "Star Wars Chromatic: Diagonal",
  [TYPES.C_VERTICAL]: "Star Wars Chromatic: Vertical",
  [TYPES.C_CLOCK]: "Star Wars Chromatic: Clock",
  [TYPES.C_IRIS]: "Star Wars Chromatic: Iris",
  [TYPES.C_IRIS_TOKEN]: "Star Wars Chromatic: Iris on a Token (scene left)",
  [TYPES.C_IRIS_TOKEN_OPEN]: "Star Wars Chromatic: Iris on a Token (scene entered)"
};

/**
 * Screen position, in [0,1] of the viewport, of the token the next iris
 * closes on. Chosen when the old scene is torn down (its tokens are still
 * placed then; the snapshot has already been taken). Every client makes
 * the same choice: the candidates are the scene's unhidden tokens in id
 * order, and the pick is seeded from the scene id and the world clock,
 * which are the same on every client.
 */
let tokenAnchor = {x: 0.5, y: 0.5};

function seededIndex(seedText, count) {
  let h = 2166136261;
  for ( const ch of seedText ) {
    h ^= ch.charCodeAt(0);
    h = Math.imul(h, 16777619) >>> 0;
  }
  return h % count;
}

/**
 * Screen anchor of a seeded random unhidden token on the scene the canvas
 * currently holds, or the centre. Does not consult canvas.ready: Foundry
 * clears that flag before tearing down, while the old tokens still stand.
 */
function pickTokenAnchor() {
  const scene = canvas.scene;
  const placeables = canvas.tokens?.placeables ?? [];
  if ( !scene || !placeables.length ) return {x: 0.5, y: 0.5};
  const docs = scene.tokens.filter(t => !t.hidden).sort((a, b) => a.id.localeCompare(b.id));
  if ( !docs.length ) return {x: 0.5, y: 0.5};
  const seed = `${scene.id}:${game.time.worldTime}`;
  const doc = docs[seededIndex(seed, docs.length)];
  const token = doc.object ?? placeables.find(t => t.id === doc.id);
  if ( !token ) return {x: 0.5, y: 0.5};
  const screen = canvas.stage.worldTransform.apply(token.center);
  const {width, height} = canvas.app.renderer.screen;
  return {
    x: Math.clamp(screen.x / width, 0, 1),
    y: Math.clamp(screen.y / height, 0, 1)
  };
}

Hooks.on("canvasTearDown", () => { tokenAnchor = pickTokenAnchor(); });

export class StarWarsWipeFilter extends CORE {

  static get TYPES() {
    return TYPES;
  }

  /** @override */
  get type() {
    return TYPE_LIST[this.uniforms.type];
  }

  /** @override */
  set type(type) {
    if ( !(type in TYPE_INDEX) ) throw new Error(`Invalid Star Wars wipe type "${type}"`);
    this.uniforms.type = TYPE_INDEX[type];
    // The filter is created after the new scene has rendered, so for the
    // "entered" variant the new scene's tokens are the ones on the canvas.
    if ( type === TYPES.IRIS_TOKEN || type === TYPES.C_IRIS_TOKEN ) this.uniforms.anchor = {...tokenAnchor};
    else if ( type === TYPES.IRIS_TOKEN_OPEN || type === TYPES.C_IRIS_TOKEN_OPEN ) this.uniforms.anchor = pickTokenAnchor();
    else this.uniforms.anchor = {x: 0.5, y: 0.5};
  }

  /** @override */
  static get defaultUniforms() {
    return foundry.utils.mergeObject(super.defaultUniforms, {
      type: 0,
      edgePx: EDGE_PX
    }, {inplace: false});
  }

  /** @override */
  static _createFragmentShader() {
    return `
    precision ${PIXI.Program.defaultFragmentPrecision} float;
    ${this.CONSTANTS}
    ${this.PRNG}
    ${this.NOISE}
    ${this.FBM(4)}
    uniform float progress;
    uniform float edgePx;
    uniform vec2 anchor;
    uniform int type;
    uniform sampler2D uSampler;
    uniform sampler2D targetTexture;
    uniform vec4 tintAlpha;
    uniform mat3 targetUVMatrix;
    uniform mat3 filterMatrixInverse;
    uniform float opaque;
    uniform vec4 backgroundColor;
    uniform vec4 outputFrame;

    varying vec2 vTextureCoord;
    varying vec2 vFilterCoord;

    vec2 mapFuv2Tuv(in vec2 uv) {
      return (targetUVMatrix * vec3(uv, 1.0)).xy;
    }

    vec2 mapFuv2Suv(in vec2 uv) {
      return (filterMatrixInverse * vec3(uv, 1.0)).xy;
    }

    /* Old frame sampled by filter coordinate, clamped to the frame so a
       displaced read never pulls in the edge. */
    vec4 oldAt(in vec2 uv) {
      return texture2D(uSampler, mapFuv2Suv(clamp(uv, 0.0, 1.0)));
    }

    vec4 newAt(in vec2 uv) {
      return texture2D(targetTexture, mapFuv2Tuv(clamp(uv, 0.0, 1.0)));
    }

    float luma(in vec3 c) {
      return dot(c, vec3(0.299, 0.587, 0.114));
    }

    float getClip(in vec2 uv) {
      return step(3.5,
         step(0.0, uv.x) +
         step(0.0, uv.y) +
         step(uv.x, 1.0) +
         step(uv.y, 1.0));
    }

    vec4 colorFromSource(in vec2 uv) {
      return texture2D(uSampler, uv);
    }

    vec4 colorFromTarget(in vec2 uv) {
      return texture2D(targetTexture, mapFuv2Tuv(uv)) * getClip(uv);
    }

    /* A wipe along one coordinate c in [0,1]: the target shows where the
       moving edge has passed c. t runs slightly past both ends so the band
       clears the frame completely. e is the half band width in c units. */
    float sweep(in float c, in float e) {
      float t = mix(-e, 1.0 + e, progress);
      return smoothstep(c - e, c + e, t);
    }

    float straight() {
      return sweep(vFilterCoord.x, edgePx / outputFrame.z);
    }

    float vertical() {
      return sweep(vFilterCoord.y, edgePx / outputFrame.w);
    }

    float diagonal() {
      /* Top left to bottom right, measured in screen pixels so the edge is
         a true 45 degree line regardless of aspect. */
      vec2 px = vFilterCoord * outputFrame.zw;
      float c = (px.x + px.y) / (outputFrame.z + outputFrame.w);
      return sweep(c, edgePx / (outputFrame.z + outputFrame.w));
    }

    float clock() {
      float aspect = outputFrame.z / outputFrame.w;
      vec2 v = (vFilterCoord - anchor) * vec2(aspect, 1.0);
      /* Angle from twelve o'clock, clockwise, in turns. y is down. */
      float a = atan(v.x, -v.y);
      float turns = fract(a / (2.0 * PI));
      float r = max(length(v) * outputFrame.w, 1.0);
      float e = edgePx / (2.0 * PI * r);
      return sweep(turns, e);
    }

    float iris() {
      float aspect = outputFrame.z / outputFrame.w;
      vec2 v = (vFilterCoord - anchor) * vec2(aspect, 1.0);
      vec2 far = max(abs(vec2(0.0, 0.0) - anchor), abs(vec2(1.0, 1.0) - anchor)) * vec2(aspect, 1.0);
      float rMax = length(far);
      /* The circle closes on the anchor: the old scene survives inside the
         shrinking circle, the new scene fills in outside it. */
      float c = 1.0 - length(v) / rMax;
      return sweep(c, edgePx / (outputFrame.w * rMax));
    }

    float irisOpen() {
      float aspect = outputFrame.z / outputFrame.w;
      vec2 v = (vFilterCoord - anchor) * vec2(aspect, 1.0);
      vec2 far = max(abs(vec2(0.0, 0.0) - anchor), abs(vec2(1.0, 1.0) - anchor)) * vec2(aspect, 1.0);
      float rMax = length(far);
      /* The circle opens from the anchor: the new scene grows outward from
         the chosen token over the old one. */
      float c = length(v) / rMax;
      return sweep(c, edgePx / (outputFrame.w * rMax));
    }

    /* Shared by the ink wipes: distance from the anchor in [0,1], made
       ragged by two scales of fbm so the front is an organic blot rather
       than a circle. Returns how far the front has passed this pixel;
       negative means not yet reached. */
    float inkFront() {
      float aspect = outputFrame.z / outputFrame.w;
      vec2 v = (vFilterCoord - anchor) * vec2(aspect, 1.0);
      vec2 far = max(abs(vec2(0.0, 0.0) - anchor), abs(vec2(1.0, 1.0) - anchor)) * vec2(aspect, 1.0);
      float d = length(v) / length(far);
      vec2 nuv = vFilterCoord * vec2(aspect, 1.0);
      float coarse = fbm(nuv * 3.0) / 1.875;
      float fine = fbm(nuv * 14.0) / 1.875;
      d += (coarse - 0.5) * 0.45 + (fine - 0.5) * 0.12;
      float t = mix(-0.25, 1.4, progress);
      return t - d;
    }

    /* Ink spreads over the old picture from the anchor; where it has soaked
       in, the new picture is what is there. A dark rim leads the front. */
    vec4 inkBleed() {
      float front = inkFront();
      vec4 old = colorFromSource(vTextureCoord);
      vec4 nw = colorFromTarget(vFilterCoord);
      vec3 ink = vec3(0.05, 0.04, 0.08);
      float inkMask = smoothstep(-0.02, 0.01, front);
      float newMask = smoothstep(0.10, 0.16, front);
      vec4 c = old;
      c.rgb = mix(c.rgb, ink, inkMask);
      c = mix(c, nw, newMask);
      return c;
    }

    /* Parchment burning away from the anchor: the old picture scorches
       brown, then chars black, a glowing ember line eats inward, and the
       new picture shows through the hole. */
    vec4 inkBurn() {
      float front = inkFront();
      vec4 old = colorFromSource(vTextureCoord);
      vec4 nw = colorFromTarget(vFilterCoord);
      float scorch = smoothstep(-0.14, 0.0, front);
      float charMask = smoothstep(-0.006, 0.006, front);
      float glow = smoothstep(0.018, 0.034, front) * (1.0 - smoothstep(0.046, 0.062, front));
      float newMask = smoothstep(0.048, 0.062, front);
      float aspect = outputFrame.z / outputFrame.w;
      float flicker = 0.6 + 0.8 * noise(vFilterCoord * vec2(aspect, 1.0) * 60.0 + progress * 40.0);
      vec4 c = old;
      c.rgb *= mix(vec3(1.0), vec3(0.40, 0.26, 0.16), scorch);
      c.rgb = mix(c.rgb, vec3(0.02, 0.015, 0.01), charMask);
      c.rgb += vec3(1.0, 0.42, 0.06) * glow * 1.6 * flicker;
      c = mix(c, nw, newMask);
      return c;
    }


    /* ------------------------------------------ */
    /*  Batch of nine, 2026-09-07                 */
    /* ------------------------------------------ */

    vec2 aspectUV() {
      return vFilterCoord * vec2(outputFrame.z / outputFrame.w, 1.0);
    }

    /* 1. The old picture evaporates along a cloud-shaped field. */
    float noiseDissolve() {
      float n = fbm(aspectUV() * 4.0) / 1.875;
      return sweep(n, 0.04);
    }

    /* 2. A Bayer 4x4 matrix on 3 px cells; each cell flips when progress
       passes its rank. */
    float bayer2(in vec2 p) {
      return mod(2.0 * p.x + 3.0 * p.y, 4.0);
    }

    float ditherMesh() {
      vec2 px = floor(vFilterCoord * outputFrame.zw / 3.0);
      vec2 p1 = mod(px, 2.0);
      vec2 p2 = mod(floor(px / 2.0), 2.0);
      float rank = (4.0 * bayer2(p1) + bayer2(p2) + 0.5) / 16.0;
      return step(rank, progress);
    }

    /* 3. Shadows go first, then midtones, then highlights, under a
       gradient moving left to right. */
    float lumaSweep() {
      float l = luma(colorFromSource(vTextureCoord).rgb);
      float c = mix(l, vFilterCoord.x, 0.45);
      return sweep(c, 0.03);
    }

    /* 4. Irregular tiles, each flipping in an order that spreads from the
       centre with some scatter. */
    float matrixReveal() {
      vec2 uv = aspectUV() * 7.0;
      vec2 cell = floor(uv);
      vec2 f = fract(uv);
      float best = 9.0;
      vec2 seed = vec2(0.0);
      for ( int j = -1; j <= 1; j++ ) {
        for ( int i = -1; i <= 1; i++ ) {
          vec2 o = vec2(float(i), float(j));
          vec2 c = cell + o;
          vec2 pt = o + vec2(random(c), random(c + 17.3)) - f;
          float d = dot(pt, pt);
          if ( d < best ) { best = d; seed = c + vec2(random(c), random(c + 17.3)); }
        }
      }
      vec2 centre = vec2(0.5 * outputFrame.z / outputFrame.w, 0.5) * 7.0;
      float dist = length(seed - centre) / length(centre);
      float c = mix(dist, random(seed), 0.35);
      return sweep(c, 0.015);
    }

    /* 5. A straight wipe whose edge tears the colour channels apart. */
    vec4 chromaWave() {
      float t = mix(-0.15, 1.15, progress);
      float x = vFilterCoord.x;
      float d = x - t;
      float band = 0.10;
      float k = exp(-(d * d) / (band * band * 0.25));
      vec2 off = vec2(0.035 * k, 0.0);
      vec4 o = vec4(oldAt(vFilterCoord + off).r, oldAt(vFilterCoord).g, oldAt(vFilterCoord - off).b, 1.0);
      vec4 n = vec4(newAt(vFilterCoord + off).r, newAt(vFilterCoord).g, newAt(vFilterCoord - off).b, 1.0);
      float m = 1.0 - smoothstep(-0.004, 0.004, d);
      return mix(o, n, m);
    }

    /* 6. A film light leak with no moving edge. The whole frame flares:
       exposure rises fast, holds white for a beat, then relaxes, and the
       new picture is what settles out of it. Bright parts blow out first
       and return last; the leak is warm and uneven across the frame. */
    vec4 lightBleed() {
      float p = progress;
      float rise = smoothstep(0.0, 0.35, p);
      float fall = 1.0 - smoothstep(0.45, 1.0, p);
      float leak = fbm(vec2(vFilterCoord.x * 2.0, vFilterCoord.y * 3.0) + p * 0.8) / 1.875;
      float level = min(rise, fall) * (0.75 + 0.5 * leak);
      vec4 o = colorFromSource(vTextureCoord);
      vec4 n = colorFromTarget(vFilterCoord);
      vec4 c = mix(o, n, smoothstep(0.3, 0.5, p));
      float gain = level * 8.0;
      vec3 exposed = c.rgb * (1.0 + gain) + vec3(0.10) * gain;
      float sat = clamp(luma(exposed) - 1.0, 0.0, 3.0) / 3.0;
      vec3 warm = mix(vec3(1.0, 0.55, 0.20), vec3(1.0, 0.95, 0.85), sat);
      exposed = mix(exposed, warm * max(luma(exposed), 1.0), sat * 0.8);
      c.rgb = clamp(exposed, 0.0, 1.0);
      return c;
    }

    /* 7. The old picture is dragged off to the right with motion blur and
       the new one is dragged in behind it. */
    vec4 smear() {
      float p = progress;
      float e = smoothstep(0.0, 1.0, p);
      vec2 dir = vec2(1.0, 0.0);
      float len = 0.35 * sin(p * PI);
      vec4 o = vec4(0.0);
      vec4 n = vec4(0.0);
      for ( int i = 0; i < 8; i++ ) {
        float k = float(i) / 7.0;
        o += oldAt(vFilterCoord + dir * (e * 0.6 + len * k));
        n += newAt(vFilterCoord + dir * ((e - 1.0) * 0.6 - len * k));
      }
      o /= 8.0;
      n /= 8.0;
      return mix(o, n, smoothstep(0.35, 0.65, p));
    }

    /* 8. Rows of pixels near the edge slide up or down by a per-row
       amount, then settle into the new picture. */
    vec4 pixelSort() {
      float t = mix(-0.2, 1.2, progress);
      float rowH = 6.0 / outputFrame.w;
      float row = floor(vFilterCoord.y / rowH);
      float r = random(vec2(row, 3.7));
      float x = vFilterCoord.x;
      float d = x - (t + (r - 0.5) * 0.12);
      float band = 0.18;
      float k = exp(-(d * d) / (band * band * 0.5));
      float shift = (random(vec2(row, 9.1)) - 0.5) * 0.25 * k;
      vec2 uv = vec2(x, vFilterCoord.y + shift);
      vec4 o = oldAt(uv);
      vec4 n = newAt(uv);
      float m = step(d, 0.0);
      return mix(o, n, m);
    }

    /* 9. A glass lens slides across the frame, bending both pictures and
       splitting colour at its rim; the new picture is behind it. */
    vec4 causticRipple() {
      float aspect = outputFrame.z / outputFrame.w;
      float t = mix(-0.45, 1.45, progress);
      vec2 uv = aspectUV();
      vec2 centre = vec2(t * aspect, 0.5);
      vec2 v = uv - centre;
      float R = 0.42;
      float r = length(v) / R;
      float inside = 1.0 - smoothstep(0.85, 1.0, r);
      float bend = pow(clamp(1.0 - r, 0.0, 1.0), 1.5) * 0.28;
      vec2 nrm = (r > 0.0) ? v / (r * R) : vec2(0.0);
      vec2 disp = -nrm * bend * inside;
      vec2 dr = disp * 1.06;
      vec2 db = disp * 0.94;
      vec2 base = vFilterCoord;
      vec2 fix = vec2(1.0 / aspect, 1.0);
      vec4 o = vec4(oldAt(base + dr * fix).r, oldAt(base + disp * fix).g, oldAt(base + db * fix).b, 1.0);
      vec4 n = vec4(newAt(base + dr * fix).r, newAt(base + disp * fix).g, newAt(base + db * fix).b, 1.0);
      float m = 1.0 - smoothstep(-0.01, 0.01, uv.x - centre.x);
      vec4 c = mix(o, n, m);
      float rim = smoothstep(0.75, 0.95, r) * (1.0 - smoothstep(0.95, 1.05, r));
      c.rgb += vec3(0.25) * rim;
      return c;
    }

    /* ------------------------------------------ */
    /*  Star Wars wipes with a chromatic edge      */
    /* ------------------------------------------ */

    /* The coordinate each Star Wars shape sweeps over, in [0,1], and the
       screen direction the front moves in (filter uv units). shape:
       0 straight, 1 diagonal, 2 vertical, 3 clock, 4 iris, 5 iris open. */
    float shapeCoord(in int shape, out vec2 dir) {
      float aspect = outputFrame.z / outputFrame.w;
      vec2 fix = vec2(1.0 / aspect, 1.0);
      if ( shape == 0 ) { dir = vec2(1.0, 0.0); return vFilterCoord.x; }
      if ( shape == 2 ) { dir = vec2(0.0, 1.0); return vFilterCoord.y; }
      if ( shape == 1 ) {
        vec2 px = vFilterCoord * outputFrame.zw;
        dir = normalize(vec2(1.0, 1.0)) * fix / length(fix);
        return (px.x + px.y) / (outputFrame.z + outputFrame.w);
      }
      vec2 v = (vFilterCoord - anchor) * vec2(aspect, 1.0);
      vec2 far = max(abs(vec2(0.0, 0.0) - anchor), abs(vec2(1.0, 1.0) - anchor)) * vec2(aspect, 1.0);
      float rMax = length(far);
      vec2 radial = (length(v) > 0.0) ? normalize(v) : vec2(1.0, 0.0);
      if ( shape == 3 ) {
        float a = atan(v.x, -v.y);
        dir = vec2(radial.y, -radial.x) * fix;
        return fract(a / (2.0 * PI));
      }
      if ( shape == 4 ) { dir = -radial * fix; return 1.0 - length(v) / rMax; }
      dir = radial * fix;
      return length(v) / rMax;
    }

    vec4 chromaShape(in int shape) {
      vec2 dir;
      float c = shapeCoord(shape, dir);
      float band = 0.10;
      float t = mix(-band, 1.0 + band, progress);
      float d = c - t;
      float k = exp(-(d * d) / (band * band * 0.25));
      vec2 off = dir * 0.035 * k;
      vec4 o = vec4(oldAt(vFilterCoord + off).r, oldAt(vFilterCoord).g, oldAt(vFilterCoord - off).b, 1.0);
      vec4 n = vec4(newAt(vFilterCoord + off).r, newAt(vFilterCoord).g, newAt(vFilterCoord - off).b, 1.0);
      float m = 1.0 - smoothstep(-0.003, 0.003, d);
      return mix(o, n, m);
    }

    vec4 finish(in vec4 result) {
      result *= tintAlpha;
      if ( opaque > 0.5 ) {
        vec4 bg = backgroundColor;
        result.rgb = result.rgb + (bg.rgb * bg.a) * (1.0 - result.a);
        result.a = 1.0;
      }
      return result;
    }

    void main() {
      if ( type == 7 ) { gl_FragColor = finish(inkBleed()); return; }
      if ( type == 8 ) { gl_FragColor = finish(inkBurn()); return; }
      if ( type == 13 ) { gl_FragColor = finish(chromaWave()); return; }
      if ( type == 14 ) { gl_FragColor = finish(lightBleed()); return; }
      if ( type == 15 ) { gl_FragColor = finish(smear()); return; }
      if ( type == 16 ) { gl_FragColor = finish(pixelSort()); return; }
      if ( type == 17 ) { gl_FragColor = finish(causticRipple()); return; }
      if ( type >= 18 && type <= 24 ) {
        int shape = type - 18;
        if ( shape == 5 ) shape = 4;
        else if ( shape == 6 ) shape = 5;
        gl_FragColor = finish(chromaShape(shape));
        return;
      }
      float m;
      if ( type == 1 ) m = diagonal();
      else if ( type == 2 ) m = vertical();
      else if ( type == 3 ) m = clock();
      else if ( type == 4 || type == 5 ) m = iris();
      else if ( type == 6 ) m = irisOpen();
      else if ( type == 9 ) m = noiseDissolve();
      else if ( type == 10 ) m = ditherMesh();
      else if ( type == 11 ) m = lumaSweep();
      else if ( type == 12 ) m = matrixReveal();
      else m = straight();

      gl_FragColor = finish(mix(colorFromSource(vTextureCoord), colorFromTarget(vFilterCoord), m));
    }
    `;
  }
}

const DURATIONS = {
  inkBleed: 2500, inkBurn: 2500,
  noiseDissolve: 1500, ditherMesh: 1200, lumaSweep: 1500, matrixReveal: 1500,
  chromaWave: 900, lightBleed: 1800, smear: 700, pixelSort: 1200, causticRipple: 1800
};

Hooks.once("init", () => {
  for ( const id of TYPE_LIST ) {
    CONFIG.Canvas.sceneTransitions[id] = {
      id,
      label: LABELS[id],
      filterClass: StarWarsWipeFilter,
      filterType: id,
      defaultDuration: DURATIONS[id] ?? 1000
    };
  }
});
