/**
 * fx-motes: ten kinds of motes for any vista, on one shared core.
 * Our own code. His order 2026-11-29, of Ember's motes_glitter on the Gigantic Waterfall's clearing: "the motes
 * here are just not doing it for me. I can see the columns that the shaders lie in. Lets make a new motes glitter
 * geometry shader. In fact, lets make 10 of them, all that allow us to change their size, sparsity, how much they
 * read from the source image etc. ... think at the level of across all vistas that might use mote shaders in the
 * future."
 *
 * Each is a geometry shader, put on a scene as a flags["vistabuilder-fx"].meshes entry over a polygon in scene px.
 *
 *   motes_dust       sunlit dust: tiny soft points that drift and breathe. The plain one.
 *   motes_bokeh      big soft discs with a brighter rim, out of focus, few and slow.
 *   motes_pollen     fluffy seeds that sway as they sink or rise on the wind.
 *   motes_fireflies  a few lights that wander in loops and pulse on and off, each with a halo.
 *   motes_embers     sparks that rise, flicker, cool from hot to dull and die.
 *   motes_spray      droplets streaked along the wind: spray off a waterfall, rain, a sandstorm.
 *   motes_snow       flakes, ash or petals that fall, sway and tumble.
 *   motes_glints     four-pointed sparkles that flash and go: sun on water, wet rock, treasure.
 *   motes_flow       short streaks carried along a slow field of currents, like weed in a tide.
 *   motes_shimmer    pearly specks whose colour turns through the rainbow: magic, a faerie regio.
 *
 * Why the old ones showed columns: every mote sat in a square of a fixed lattice laid along the mesh, and a
 * patchy mask hid whole squares. Here each layer of motes is turned by its own angle, every mote is thrown
 * anywhere in its square and roams, the share drawn is picked mote by mote, and the mesh's own edges fade out.
 *
 * What every kind takes (uniforms), with sizes in scene pixels so a setting means the same on every vista:
 *   size         radius of a mote in px (each mote varies round it)
 *   spacing      px between neighbours of one layer; smaller is more motes
 *   density      0..1, the share of the motes that are drawn; thins them without changing size
 *   strength     0..1 and over, how bright or solid
 *   layers       1..3 sheets of motes; each further sheet is turned, and with depth is smaller, dimmer, slower
 *   depth        0..1, how much further sheets fall off (0: all sheets alike)
 *   wind         [x, y] px a second the whole field drifts (y down)
 *   wander       px each mote roams from its own place (at most 0.3 of spacing)
 *   twinkle      0..1, how much each mote's light comes and goes (each kind reads it its own way)
 *   twinkleRate  how fast that is
 *   stretch      how long a streak, an arm or a fluff is against its width (the kinds that have one)
 *   iridescence  0..1, how much of the rainbow replaces the colours below
 *   colorA, colorB, colorHot   [r, g, b]: a mote's colour runs A to B, and Hot is its brightest core
 *   edgeFade     px over which the motes fade out at the mesh's edges, so its outline never shows
 *   seed         any number: another throw of the same motes
 * In a vista's band (the mesh entry's "band", read by arsApplyMeshes in ars-shaders.mjs; his words 2026-11-29: "I
 * WANT THE SHADERS TO CONSIDER THE BAND", "make a family that use the band and understand occlusion in our
 * vistas"). The entry becomes "sheets" sheets of motes (default 3), each standing at its own depth in the band:
 *   - its motes, their spacing, roaming and wind are scaled as a token is at that depth (bandScale);
 *   - it is drawn at that depth, so a token or an occluder nearer than the sheet covers it and one further in is
 *     behind it: a walker passes through the motes, and a trunk hides the ones behind it;
 *   - it stops at the row where the ground is at its depth (floorY, floorSoft px of fade), so nothing floats
 *     under the floor;
 *   - "depth" dims the further sheets.
 *   "band": true is the scene's band; "band": "<level id>" a level's. "bandDepths": [near, far] in feet narrows
 *   the depths the sheets are spread over (default the whole band).
 *
 * How much they read from the painting under them (needs "source" on the mesh entry: a small picture of the
 * scene, and optionally "sourceRect": [x, y, width, height] in scene px that picture covers, default the scene):
 *   sourceLight  0..1, how much a mote's brightness follows the painting's: lit in the sun, dim in the shade
 *   sourceTint   0..1, how much a mote takes the painting's colour
 *   sourceGate   0..1, motes show only where the painting is brighter than this (0: everywhere)
 *   sourceSoft   how wide the edge of that gate is, in brightness
 *   sourceDark   1 turns light and gate over: motes where the painting is dark (fireflies in shadow)
 * The class property speed (the mesh entry's "speed") scales all time.
 *
 * Blend: the output is premultiplied, so ADD, SCREEN and NORMAL all work; ADD for light, NORMAL for snow or ash.
 * Cost: each layer looks at 9 squares, each a hash and one exponent; 3 layers is 27. One texture read a pixel
 * when a source is given. "layers": 1 is the cheap setting.
 */

import { ARS_SHADERS, BaseGeometryShader, VistaGLSL } from "./ars-shaders.mjs";

/** The angle between one layer and the next, in radians (the golden angle: no two layers line up). */
const LAYER_TURN = 2.399963;

/** How much wider each further layer's spacing is. */
const LAYER_SPREAD = 0.31;

/** Mote ids wrap at this many squares, so a field that has drifted for hours still counts exactly. */
const ID_WRAP = 4096;

/**
 * The fragment shader of one kind of motes: the shared core round its two functions,
 *   vec2 moteMove(vec4 rnd, float t)                  where a mote is, in px from its own place
 *   vec4 moteDraw(vec2 d, float r, vec4 rnd, float t) what it looks like d px from its centre:
 *                                                     x how bright, y where on the colour run, z its hue
 * rnd is four numbers 0..1 that are the mote's own for good.
 */
function motesFragment(character) {
  return `
    ${VistaGLSL.HASH}

    uniform highp vec4 meshDimensions;
    uniform float time;
    uniform float size;
    uniform float spacing;
    uniform float density;
    uniform float strength;
    uniform float layers;
    uniform float depth;
    uniform vec2 wind;
    uniform float wander;
    uniform float twinkle;
    uniform float twinkleRate;
    uniform float stretch;
    uniform float iridescence;
    uniform vec3 colorA;
    uniform vec3 colorB;
    uniform vec3 colorHot;
    uniform float edgeFade;
    uniform float seed;
    uniform float bandScale;
    uniform float floorY;
    uniform float floorSoft;
    uniform sampler2D sourceMap;
    uniform vec4 sourceRect;
    uniform float hasSource;
    uniform float sourceLight;
    uniform float sourceTint;
    uniform float sourceGate;
    uniform float sourceSoft;
    uniform float sourceDark;
    // each layer's drift, counted on the CPU in squares: xy the part of a square, zw the whole squares
    uniform vec4 drift0;
    uniform vec4 drift1;
    uniform vec4 drift2;

    const float TAU = 6.28318530718;

    // the pixel being drawn, in scene px (for a kind whose motes follow a field over the scene)
    vec2 motePx;

    // a mote's own slow coming and going, 0..1
    float moteTwinkle(in vec4 rnd, in float t) {
      float wave = 0.5 + 0.5 * sin(t * twinkleRate * (0.6 + rnd.z) + rnd.x * TAU);
      return mix(1.0, wave, clamp(twinkle, 0.0, 1.0));
    }

    vec2 turn(in vec2 v, in float a) {
      float c = cos(a);
      float s = sin(a);
      return vec2(c * v.x - s * v.y, s * v.x + c * v.y);
    }

    ${character}

    vec3 moteColour(in float heat, in float hue) {
      float h = clamp(heat, 0.0, 1.0);
      vec3 base = (h < 0.5) ? mix(colorA, colorB, h * 2.0) : mix(colorB, colorHot, (h - 0.5) * 2.0);
      vec3 rainbow = 0.5 + 0.5 * cos(TAU * (hue + vec3(0.0, 0.33, 0.67)));
      return mix(base, rainbow, clamp(iridescence, 0.0, 1.0));
    }

    vec4 motesField(in vec2 px) {
      vec4 acc = vec4(0.0);
      for ( int L = 0; L < 3; L++ ) {
        float fl = float(L);
        if ( fl >= layers ) {
          break;
        }
        float far = clamp(depth, 0.0, 1.0) * fl * 0.5;
        // bandScale is the band's scale at this sheet's depth: 1 at the front, smaller further in
        float cell = max(spacing, 1.0) * bandScale * (1.0 + ${LAYER_SPREAD} * fl);
        float r = min(size * bandScale * mix(1.0, 0.45, far), 0.6 * cell);
        float reach = min(wander * bandScale, 0.3 * cell);
        float a = seed * TAU + fl * ${LAYER_TURN};
        vec4 dr = (L == 0) ? drift0 : ((L == 1) ? drift1 : drift2);
        vec2 q = turn(px, a) / cell - dr.xy;
        vec2 ip = floor(q);
        vec2 fp = q - ip;
        for ( int y = -1; y <= 1; y++ ) {
          for ( int x = -1; x <= 1; x++ ) {
            vec2 o = vec2(float(x), float(y));
            vec2 id = mod(ip + o - dr.zw, ${ID_WRAP}.0) + vec2(fl * 131.0 + floor(seed * 977.0), fl * 71.0);
            vec4 rnd = vec4(hashVec2To2D(id), hashVec2To2D(id + vec2(19.0, 47.0)));
            if ( rnd.w > density ) {
              continue;
            }
            vec2 move = moteMove(rnd, time) * bandScale;
            float len = length(move);
            if ( len > reach ) {
              move *= reach / max(len, 1e-4);
            }
            // the mote's place in the layer's turned squares; d is brought back upright, in px
            vec2 centre = o + rnd.xy + turn(move, a) / cell;
            vec2 d = turn((fp - centre) * cell, -a);
            vec4 m = moteDraw(d, r, rnd, time);
            float i = clamp(m.x, 0.0, 1.0) * mix(1.0, 0.55, far);
            acc.rgb += moteColour(m.y, m.z) * i;
            acc.a = 1.0 - (1.0 - acc.a) * (1.0 - i);
          }
        }
      }
      return acc;
    }

    vec4 _main() {
      vec2 px = meshDimensions.xy + vMeshCoord * meshDimensions.zw;
      motePx = px;
      vec4 f = motesField(px);

      // the mesh's own edges fade out, so its outline never shows
      vec2 inset = min(vMeshCoord, 1.0 - vMeshCoord) * meshDimensions.zw;
      float edge = (edgeFade > 0.0) ? smoothstep(0.0, edgeFade, min(inset.x, inset.y)) : 1.0;

      // what the motes take from the painting under them
      if ( hasSource > 0.5 ) {
        vec3 src = texture(sourceMap, (px - sourceRect.xy) / sourceRect.zw).rgb;
        float lum = dot(src, vec3(0.299, 0.587, 0.114));
        vec3 hue = src / max(lum, 0.05);
        float seen = mix(lum, 1.0 - lum, clamp(sourceDark, 0.0, 1.0));
        float gate = (sourceGate > 0.0) ? smoothstep(sourceGate, sourceGate + max(sourceSoft, 0.001), seen) : 1.0;
        float light = mix(1.0, clamp(seen * 1.8, 0.0, 1.5), clamp(sourceLight, 0.0, 1.0));
        f.rgb *= mix(vec3(1.0), clamp(hue, 0.0, 1.6), clamp(sourceTint, 0.0, 1.0));
        f *= light * gate;
      }

      // a sheet at a depth in the band stops at the row where the ground is at that depth
      float air = 1.0 - smoothstep(floorY - max(floorSoft, 0.001), floorY, px.y);

      f *= strength * edge * air;
      return clamp(f, 0.0, 1.0) * tintAlpha * vDepth;
    }
  `;
}

/* -------------------------------------------- */

/**
 * The base of every kind: the uniforms they share, and the drift of each layer counted here in whole numbers
 * of squares so that a wind blowing for hours neither jitters nor pops.
 */
class MotesGeometryShader extends BaseGeometryShader {

  /** @inheritdoc */
  static defaultUniforms = {
    ...super.defaultUniforms,
    time: 0,
    size: 5,
    spacing: 150,
    density: 0.6,
    strength: 0.8,
    layers: 3,
    depth: 0.6,
    wind: [0, 0],
    wander: 30,
    twinkle: 0.5,
    twinkleRate: 1,
    stretch: 1,
    iridescence: 0,
    colorA: [1.0, 0.95, 0.8],
    colorB: [0.85, 0.9, 0.7],
    colorHot: [1.0, 1.0, 1.0],
    edgeFade: 160,
    seed: 0.37,
    bandScale: 1,
    floorY: 1e9,
    floorSoft: 60,
    sourceMap: PIXI.Texture.WHITE,
    sourceRect: [0, 0, 1, 1],
    hasSource: 0,
    sourceLight: 0,
    sourceTint: 0,
    sourceGate: 0,
    sourceSoft: 0.15,
    sourceDark: 0,
    drift0: [0, 0, 0, 0],
    drift1: [0, 0, 0, 0],
    drift2: [0, 0, 0, 0]
  };

  /**
   * Speed of the animation.
   * @type {number}
   */
  speed = 1;

  /** How far each layer has drifted, in its own squares (doubles; the shader gets the split parts). */
  _drift = [[0, 0], [0, 0], [0, 0]];

  /** @inheritDoc */
  _preRender(geoMesh, renderer) {
    const u = this.uniforms;
    const dt = (canvas.app.ticker.elapsedMS / 1000) * this.speed;
    u.time += dt;
    for ( let layer = 0; layer < 3; layer++ ) {
      const far = Math.clamp(u.depth, 0, 1) * layer * 0.5;
      const cell = Math.max(u.spacing, 1) * (1 + (LAYER_SPREAD * layer));
      const angle = (u.seed * Math.PI * 2) + (layer * LAYER_TURN);
      const cos = Math.cos(angle);
      const sin = Math.sin(angle);
      // a further layer drifts slower; the wind is turned into the layer's own squares (a sheet's bandScale
      // shrinks the wind and the squares alike, so it does not enter here)
      const pace = (1 - (0.5 * far)) * dt / cell;
      const d = this._drift[layer];
      d[0] += ((cos * u.wind[0]) - (sin * u.wind[1])) * pace;
      d[1] += ((sin * u.wind[0]) + (cos * u.wind[1])) * pace;
      const out = u[`drift${layer}`];
      for ( const axis of [0, 1] ) {
        const whole = Math.floor(d[axis]);
        out[axis] = d[axis] - whole;
        out[axis + 2] = ((whole % ID_WRAP) + ID_WRAP) % ID_WRAP;
      }
    }
    super._preRender(geoMesh, renderer);
  }
}

/* -------------------------------------------- */

/** Sunlit dust: tiny soft points that drift and breathe. */
class MotesDustShader extends MotesGeometryShader {
  static defaultUniforms = {...super.defaultUniforms, size: 4, spacing: 150, density: 0.55, wander: 34,
    wind: [5, -2], twinkle: 0.6, twinkleRate: 0.7};

  static _fragmentShader = motesFragment(`
    vec2 moteMove(in vec4 rnd, in float t) {
      return wander * vec2(sin(t * (0.21 + 0.3 * rnd.z) + rnd.x * TAU), cos(t * (0.17 + 0.25 * rnd.y) + rnd.z * TAU));
    }
    vec4 moteDraw(in vec2 d, in float r, in vec4 rnd, in float t) {
      float rr = r * (0.5 + rnd.z);
      float glow = exp(-2.0 * dot(d, d) / (rr * rr));
      return vec4(glow * moteTwinkle(rnd, t), rnd.y, 0.0, 0.0);
    }
  `);
}

/** Big soft discs with a brighter rim, out of focus. */
class MotesBokehShader extends MotesGeometryShader {
  static defaultUniforms = {...super.defaultUniforms, size: 26, spacing: 420, density: 0.4, strength: 0.35,
    wander: 60, wind: [3, -1], twinkle: 0.4, twinkleRate: 0.35, depth: 0.8};

  static _fragmentShader = motesFragment(`
    vec2 moteMove(in vec4 rnd, in float t) {
      return wander * vec2(sin(t * (0.09 + 0.12 * rnd.z) + rnd.x * TAU), cos(t * (0.07 + 0.1 * rnd.y) + rnd.z * TAU));
    }
    vec4 moteDraw(in vec2 d, in float r, in vec4 rnd, in float t) {
      float rr = r * (0.55 + 0.9 * rnd.z);
      float len = length(d);
      float disc = 1.0 - smoothstep(rr * 0.86, rr, len);
      float rim = smoothstep(rr * 0.5, rr * 0.93, len);
      float light = disc * (0.3 + 0.7 * rim) * (0.45 + 0.55 * rnd.y);
      return vec4(light * moteTwinkle(rnd, t), rim * rnd.y, 0.0, 0.0);
    }
  `);
}

/** Fluffy seeds that sway as they sink or rise on the wind. */
class MotesPollenShader extends MotesGeometryShader {
  static defaultUniforms = {...super.defaultUniforms, size: 5, spacing: 210, density: 0.5, wander: 46,
    wind: [9, 12], twinkle: 0.25, twinkleRate: 0.5, stretch: 1.9};

  static _fragmentShader = motesFragment(`
    float pollenSway(in vec4 rnd, in float t) {
      return sin(t * (0.5 + rnd.z) + rnd.x * TAU);
    }
    vec2 moteMove(in vec4 rnd, in float t) {
      return wander * vec2(pollenSway(rnd, t), 0.35 * cos(t * 0.31 + rnd.y * TAU));
    }
    vec4 moteDraw(in vec2 d, in float r, in vec4 rnd, in float t) {
      float rr = r * (0.6 + 0.8 * rnd.z);
      float span = rr * max(stretch, 1.0);
      // the seed leans the way it is swaying
      vec2 e = turn(d, 0.6 * pollenSway(rnd, t));
      float core = exp(-2.0 * ((e.x * e.x) / (rr * rr) + (e.y * e.y) / (span * span)));
      float fluff = 0.3 * exp(-dot(d, d) / (2.5 * span * span));
      return vec4((core + fluff) * moteTwinkle(rnd, t), core * 0.8 + 0.2 * rnd.y, 0.0, 0.0);
    }
  `);
}

/** A few lights that wander in loops and pulse on and off, each with a halo. */
class MotesFirefliesShader extends MotesGeometryShader {
  static defaultUniforms = {...super.defaultUniforms, size: 6, spacing: 380, density: 0.3, wander: 110, layers: 2,
    twinkle: 1, twinkleRate: 0.9, depth: 0.4, colorA: [0.55, 0.85, 0.2], colorB: [0.8, 1.0, 0.35],
    colorHot: [1.0, 1.0, 0.75]};

  static _fragmentShader = motesFragment(`
    vec2 moteMove(in vec4 rnd, in float t) {
      float w = t * (0.25 + 0.3 * rnd.z) + rnd.x * TAU;
      return wander * vec2(sin(w), 0.5 * sin(2.0 * w + rnd.y * TAU));
    }
    vec4 moteDraw(in vec2 d, in float r, in vec4 rnd, in float t) {
      float beat = max(0.0, sin(t * twinkleRate * (0.5 + rnd.y) + rnd.z * TAU));
      float pulse = mix(1.0, beat * beat * beat, clamp(twinkle, 0.0, 1.0));
      float d2 = dot(d, d) / (r * r);
      float core = exp(-3.0 * d2);
      float halo = 0.35 * exp(-d2 / 9.0);
      return vec4((core + halo) * pulse, core, 0.0, 0.0);
    }
  `);
}

/** Sparks that rise, flicker, cool from hot to dull and die. */
class MotesEmbersShader extends MotesGeometryShader {
  static defaultUniforms = {...super.defaultUniforms, size: 5, spacing: 190, density: 0.45, wander: 26,
    wind: [8, -46], twinkle: 0.7, twinkleRate: 1, depth: 0.5, colorA: [0.55, 0.12, 0.03],
    colorB: [1.0, 0.45, 0.08], colorHot: [1.0, 0.92, 0.6]};

  static _fragmentShader = motesFragment(`
    // 0 when a spark is born, 1 when it dies; each spark has its own length of life
    float emberLife(in vec4 rnd, in float t) {
      return fract(t * twinkleRate * 0.1 * (0.5 + rnd.y) + rnd.x);
    }
    vec2 moteMove(in vec4 rnd, in float t) {
      return vec2(wander * sin(t * (1.3 + 2.0 * rnd.z) + rnd.x * TAU), 0.0);
    }
    vec4 moteDraw(in vec2 d, in float r, in vec4 rnd, in float t) {
      float life = emberLife(rnd, t);
      float fade = pow(1.0 - life, 1.5) * smoothstep(0.0, 0.08, life);
      float flicker = 0.75 + 0.25 * sin(t * 17.0 * (0.5 + rnd.z) + rnd.y * 40.0);
      float rr = r * (0.5 + rnd.z) * (1.0 - 0.5 * life);
      float glow = exp(-2.5 * dot(d, d) / (rr * rr));
      return vec4(glow * fade * mix(1.0, flicker, clamp(twinkle, 0.0, 1.0)), 1.0 - life, 0.0, 0.0);
    }
  `);
}

/** Droplets streaked along the wind: spray off a waterfall, rain, a sandstorm. */
class MotesSprayShader extends MotesGeometryShader {
  static defaultUniforms = {...super.defaultUniforms, size: 2.2, spacing: 170, density: 0.5, strength: 0.6,
    wander: 8, wind: [30, 420], twinkle: 0.3, twinkleRate: 2, stretch: 7, colorA: [0.75, 0.9, 0.96],
    colorB: [0.55, 0.78, 0.88], colorHot: [0.95, 1.0, 1.0]};

  static _fragmentShader = motesFragment(`
    vec2 moteMove(in vec4 rnd, in float t) {
      return wander * vec2(sin(t * (1.1 + rnd.z) + rnd.x * TAU), cos(t * (0.9 + rnd.y) + rnd.z * TAU));
    }
    vec4 moteDraw(in vec2 d, in float r, in vec4 rnd, in float t) {
      vec2 dir = normalize(wind + vec2(1e-4, 0.0));
      float along = dot(d, dir);
      float across = dot(d, vec2(-dir.y, dir.x));
      float rr = r * (0.5 + rnd.z);
      float span = rr * max(stretch, 1.0);
      float streak = exp(-2.0 * ((across * across) / (rr * rr) + (along * along) / (span * span)));
      // the head of a drop is brighter than its tail
      float head = 0.55 + 0.45 * smoothstep(-span, span, along);
      return vec4(streak * head * moteTwinkle(rnd, t), rnd.y, 0.0, 0.0);
    }
  `);
}

/** Flakes, ash or petals that fall, sway and tumble. */
class MotesSnowShader extends MotesGeometryShader {
  static defaultUniforms = {...super.defaultUniforms, size: 5, spacing: 160, density: 0.6, strength: 0.75,
    wander: 40, wind: [10, 44], twinkle: 0.7, twinkleRate: 1, depth: 0.7, colorA: [0.92, 0.95, 1.0],
    colorB: [0.8, 0.86, 0.95], colorHot: [1.0, 1.0, 1.0]};

  static _fragmentShader = motesFragment(`
    vec2 moteMove(in vec4 rnd, in float t) {
      return vec2(wander * sin(t * (0.6 + 0.8 * rnd.z) + rnd.x * TAU), 0.0);
    }
    vec4 moteDraw(in vec2 d, in float r, in vec4 rnd, in float t) {
      float rr = r * (0.55 + 0.9 * rnd.z);
      // a flake turns edge-on and face-on as it tumbles; twinkle is how much it does
      float phase = t * twinkleRate * (0.5 + rnd.y) + rnd.z * TAU;
      float face = mix(1.0, max(abs(cos(phase)), 0.25), clamp(twinkle, 0.0, 1.0));
      vec2 e = turn(d, rnd.x * 3.14159 + 0.3 * sin(phase * 0.7));
      e.y /= face;
      float flake = 1.0 - smoothstep(rr * 0.45, rr, length(e));
      return vec4(flake * (0.55 + 0.45 * face), rnd.y, 0.0, 0.0);
    }
  `);
}

/** Four-pointed sparkles that flash and go: sun on water, wet rock, treasure. */
class MotesGlintsShader extends MotesGeometryShader {
  static defaultUniforms = {...super.defaultUniforms, size: 7, spacing: 200, density: 0.45, wander: 0, layers: 2,
    depth: 0.3, twinkle: 0.9, twinkleRate: 1.6, stretch: 3, colorA: [0.8, 0.92, 1.0], colorB: [1.0, 0.97, 0.85],
    colorHot: [1.0, 1.0, 1.0]};

  static _fragmentShader = motesFragment(`
    vec2 moteMove(in vec4 rnd, in float t) {
      return wander * vec2(sin(t * 0.2 + rnd.x * TAU), cos(t * 0.17 + rnd.z * TAU));
    }
    vec4 moteDraw(in vec2 d, in float r, in vec4 rnd, in float t) {
      // twinkle sharpens the flash: at 1 a glint is dark most of the time and flares for a moment
      float wave = 0.5 + 0.5 * sin(t * twinkleRate * (0.4 + rnd.y) + rnd.x * TAU);
      float flash = pow(wave, mix(1.0, 24.0, clamp(twinkle, 0.0, 1.0)));
      float rr = r * (0.5 + rnd.z);
      vec2 e = turn(d, (rnd.z - 0.5) * 0.5);
      float core = exp(-4.0 * dot(e, e) / (rr * rr));
      float arm = rr * max(stretch, 1.0);
      float thin = rr * 0.18;
      float rays = exp(-abs(e.y) / thin - abs(e.x) / arm) + exp(-abs(e.x) / thin - abs(e.y) / arm);
      return vec4((core + 0.7 * rays) * flash, core + 0.3 * rnd.y, 0.0, 0.0);
    }
  `);
}

/** Short streaks carried along a slow field of currents, like weed in a tide. */
class MotesFlowShader extends MotesGeometryShader {
  static defaultUniforms = {...super.defaultUniforms, size: 2.4, spacing: 150, density: 0.6, strength: 0.7,
    wander: 44, twinkle: 1, twinkleRate: 1, stretch: 6, depth: 0.5, colorA: [0.6, 0.85, 1.0],
    colorB: [0.75, 0.7, 1.0], colorHot: [1.0, 1.0, 1.0]};

  static _fragmentShader = motesFragment(`
    // which way the current runs at the pixel being drawn: smooth over the scene, turning slowly
    float flowAngle(in float t) {
      float k = 1.0 / (max(spacing, 1.0) * bandScale * 6.0);
      return 1.2 * sin(motePx.x * k + t * 0.03) + 1.2 * cos(motePx.y * k * 1.3 - t * 0.02)
        + 0.5 * sin((motePx.x + motePx.y) * k * 0.6 + t * 0.011);
    }
    // 0 where a streak sets off, 1 where it ends
    float flowRun(in vec4 rnd, in float t) {
      return fract(t * twinkleRate * 0.15 * (0.5 + rnd.y) + rnd.x);
    }
    vec2 moteMove(in vec4 rnd, in float t) {
      float a = flowAngle(t);
      return vec2(cos(a), sin(a)) * (flowRun(rnd, t) - 0.5) * 2.0 * wander;
    }
    vec4 moteDraw(in vec2 d, in float r, in vec4 rnd, in float t) {
      float a = flowAngle(t);
      vec2 dir = vec2(cos(a), sin(a));
      float along = dot(d, dir);
      float across = dot(d, vec2(-dir.y, dir.x));
      float rr = r * (0.5 + rnd.z);
      float span = rr * max(stretch, 1.0);
      float streak = exp(-2.0 * ((across * across) / (rr * rr) + (along * along) / (span * span)));
      // it fades in as it sets off and out as it ends, so no streak pops; twinkle is how much
      float breath = mix(1.0, sin(3.14159 * flowRun(rnd, t)), clamp(twinkle, 0.0, 1.0));
      return vec4(streak * breath, rnd.y, 0.0, 0.0);
    }
  `);
}

/** Pearly specks whose colour turns through the rainbow: magic, a faerie regio. */
class MotesShimmerShader extends MotesGeometryShader {
  static defaultUniforms = {...super.defaultUniforms, size: 7, spacing: 220, density: 0.5, strength: 0.7,
    wander: 40, wind: [2, -6], twinkle: 0.6, twinkleRate: 1, iridescence: 0.85, colorA: [0.9, 0.85, 1.0],
    colorB: [0.8, 1.0, 0.95], colorHot: [1.0, 1.0, 1.0]};

  static _fragmentShader = motesFragment(`
    vec2 moteMove(in vec4 rnd, in float t) {
      return wander * vec2(sin(t * (0.19 + 0.2 * rnd.z) + rnd.x * TAU), cos(t * (0.23 + 0.2 * rnd.y) + rnd.z * TAU));
    }
    vec4 moteDraw(in vec2 d, in float r, in vec4 rnd, in float t) {
      float rr = r * (0.5 + rnd.z);
      float len = length(d);
      float core = exp(-3.0 * len * len / (rr * rr));
      // a thin ring round the core, as light breaks on a speck
      float off = (len - rr * 0.7) / (rr * 0.12);
      float ring = 0.45 * exp(-off * off);
      float hue = rnd.x + t * 0.05 * twinkleRate + 0.25 * len / rr;
      return vec4((core + ring) * moteTwinkle(rnd, t), core, hue, 0.0);
    }
  `);
}

/* -------------------------------------------- */

Object.assign(ARS_SHADERS, {
  motes_dust: MotesDustShader,
  motes_bokeh: MotesBokehShader,
  motes_pollen: MotesPollenShader,
  motes_fireflies: MotesFirefliesShader,
  motes_embers: MotesEmbersShader,
  motes_spray: MotesSprayShader,
  motes_snow: MotesSnowShader,
  motes_glints: MotesGlintsShader,
  motes_flow: MotesFlowShader,
  motes_shimmer: MotesShimmerShader
});

export { MotesGeometryShader };
