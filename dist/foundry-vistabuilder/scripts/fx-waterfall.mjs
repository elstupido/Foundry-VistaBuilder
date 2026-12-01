/**
 * fx-waterfall: the shaders of the Gigantic Waterfall cutout.
 * Written by Gemini 4 Neon as the scene's digital artist, on his order 2026-11-29: "we need shaders and finishing
 * touches here", "ask neon. have it deliver usable shader code we can implement." Neon's plan (what each effect
 * is for, where it sits, how strong, what would make it wrong) and the scene's flags are in the chat's job folder,
 * gigantic-waterfall/neon-shaders/plan.txt and flags.json. Each class is Neon's text as delivered, but for the
 * last, painted_roil, which is ours (it says so); this file imports the bases and adds the names to ARS_SHADERS.
 *
 * Geometry shaders go on a scene through flags["vistabuilder-fx"].meshes, sampler shaders on a vista layer through
 * flags["vistabuilder-fx"].sprites (ars-vistas.mjs #mountSpriteShader).
 */

import { ARS_SHADERS, BaseGeometryShader } from "./ars-shaders.mjs";

/* -------------------------------------------- */

/**
 * WaterfallFlowGeometryShader — registered in ARS_SHADERS as "waterfall_flow".
 *
 * Gravity-accelerating, painterly falling-water streaks for a cutaway waterfall.
 * Sits over the painted water column (behind tokens, blendMode "SCREEN" or "NORMAL")
 * and moves light and aerated foam downward along the painted brushwork without
 * repainting it.
 *
 * Acceleration uses a time-independent inverse-velocity warp u(y) = log(1 + a*y) / a
 * so streaks physically speed up and elongate from top to bottom with zero
 * time-shearing artifacts even after hours of continuous playback.
 *
 * GPU cost:
 *   Default (quality = 1.0): 4 evaluations of 2D value noise (2 octaves x 2 flow
 *   layers) + 1 edge noise lookup = 5 lightweight value-noise calls, 0 loops.
 *   Cheaper laptop setting: set quality: 0.0 (drops to 2 value-noise calls total,
 *   ~55% faster).
 *
 * Uniforms (defaults):
 *   time              (0)                 Seconds, advanced in _preRender via this.speed.
 *   speed             (instance prop 1.0) Overall flow rate multiplier.
 *   gravityAccel      (1.1)               Downward velocity growth from top (1x) to bottom (1 + gravityAccel).
 *   streakFreq        (18.0)              Horizontal density of falling water ribbons across mesh width.
 *   lengthFreq        (2.4)               Vertical repetition scale of water surges (lower = longer ribbons).
 *   wobbleAmp         (0.025)             Gentle sideways weave of ribbons in mesh UV units.
 *   lipZone           (0.0)               Fraction of mesh height at top acting as a curved stream-to-lip roll-over
 *                                         (0.0 for the lower shaft plunge; ~0.22 for the upper pit-mouth fall).
 *   streamTilt        (0.18)              Sideways sweep across the lipZone before pitching vertically down.
 *   lipGlint          (0.28)              Soft horizontal sheen right where water pitches over the lip crest.
 *   aerationBottom    (0.35)              Extra foam breakup strength added toward the bottom of the fall.
 *   strength          (0.38)              Overall brightness / opacity of the animated water streaks.
 *   highlightColor    ([0.92, 0.98, 1.0]) Bright aerated foam filament colour (RGB 0..1).
 *   shadowColor       ([0.52, 0.80, 0.88]) Deeper cool-cyan surge colour (RGB 0..1).
 *   edgeFeatherX      (0.14)              Soft left/right fade width in mesh UV fraction.
 *   edgeFeatherTop    (0.06)              Soft top fade height in mesh UV fraction.
 *   edgeFeatherBottom (0.08)              Soft bottom fade height in mesh UV fraction.
 *   quality           (1.0)               1.0 = 2-octave detail per layer; 0.0 = 1-octave laptop mode.
 *
 * Paste into ars-shaders.mjs and register in ARS_SHADERS:
 *   waterfall_flow: WaterfallFlowGeometryShader,
 */
class WaterfallFlowGeometryShader extends BaseGeometryShader {

  /** @inheritdoc */
  static defaultUniforms = {
    ...super.defaultUniforms,
    time: 0,
    gravityAccel: 1.1,
    streakFreq: 18.0,
    lengthFreq: 2.4,
    wobbleAmp: 0.025,
    lipZone: 0.0,
    streamTilt: 0.18,
    lipGlint: 0.28,
    aerationBottom: 0.35,
    strength: 0.38,
    highlightColor: [0.92, 0.98, 1.0],
    shadowColor: [0.52, 0.80, 0.88],
    edgeFeatherX: 0.14,
    edgeFeatherTop: 0.06,
    edgeFeatherBottom: 0.08,
    quality: 1.0
  };

  /**
   * Speed of the animation.
   * @type {number}
   */
  speed = 1.0;

  /** @override */
  static _fragmentShader = `
    uniform highp vec4 meshDimensions;
    uniform highp float time;
    uniform float gravityAccel;
    uniform float streakFreq;
    uniform float lengthFreq;
    uniform float wobbleAmp;
    uniform float lipZone;
    uniform float streamTilt;
    uniform float lipGlint;
    uniform float aerationBottom;
    uniform float strength;
    uniform vec3 highlightColor;
    uniform vec3 shadowColor;
    uniform float edgeFeatherX;
    uniform float edgeFeatherTop;
    uniform float edgeFeatherBottom;
    uniform float quality;

    float wfHash(in vec2 p) {
      vec3 p3 = fract(vec3(p.xyx) * 0.1031);
      p3 += dot(p3, p3.yzx + 33.33);
      return fract((p3.x + p3.y) * p3.z);
    }

    float wfNoise(in vec2 p) {
      vec2 i = floor(p);
      vec2 f = fract(p);
      vec2 u = f * f * (3.0 - 2.0 * f);
      float a = wfHash(i);
      float b = wfHash(i + vec2(1.0, 0.0));
      float c = wfHash(i + vec2(0.0, 1.0));
      float d = wfHash(i + vec2(1.0, 1.0));
      return mix(mix(a, b, u.x), mix(c, d, u.x), u.y);
    }

    vec4 _main() {
      vec2 uv = vMeshCoord;
      float t = mod(time, 3600.0);

      // Optional stream-to-lip curve at top of the upper waterfall
      float uvy = clamp(uv.y, 0.0, 1.0);
      float lipT = (lipZone > 0.001) ? clamp(uvy / lipZone, 0.0, 1.0) : 1.0;
      float xFlow = uv.x + (1.0 - lipT) * (1.0 - lipT) * streamTilt;

      // Time-independent gravity warp: velocity grows linearly as (1 + gravityAccel * y)
      float a = max(gravityAccel, 0.001);
      float yGrav = log(1.0 + a * uvy) / a;
      // Gently slow flow above the lip before pitching into free fall
      float yMap = mix(uvy * 0.55, yGrav, smoothstep(0.0, 1.0, lipT));

      // Gentle organic weave so streaks echo hand-painted vertical strokes
      float weave = (wfNoise(vec2(xFlow * 4.5, yMap * 2.2 - t * 0.35)) - 0.5) * 2.0 * wobbleAmp;
      float x = xFlow + weave;

      // Layer 1: broader, heavier water swells
      vec2 p1 = vec2(x * streakFreq * 0.55, yMap * lengthFreq * 0.65 - t * 0.85);
      float n1 = wfNoise(p1);
      if ( quality > 0.5 ) {
        n1 = 0.66 * n1 + 0.34 * wfNoise(vec2(p1.x * 2.07 + 3.1, p1.y * 1.93 - t * 0.18));
      }
      float swells = smoothstep(0.32, 0.82, n1);

      // Layer 2: faster, crisper aerated white filaments at incommensurate scale/speed
      vec2 p2 = vec2(x * streakFreq * 1.18 + 7.4, yMap * lengthFreq * 1.12 - t * 1.37);
      float n2 = wfNoise(p2);
      if ( quality > 0.5 ) {
        n2 = 0.62 * n2 + 0.38 * wfNoise(vec2(p2.x * 2.13 - 5.2, p2.y * 2.41 - t * 0.31));
      }
      // Filaments break into brighter aerated foam further down the plunge
      float bottomFactor = smoothstep(0.10, 0.95, uv.y);
      float filaments = smoothstep(0.46 - 0.10 * bottomFactor, 0.86, n2);
      filaments *= mix(0.65, 1.0 + aerationBottom, bottomFactor);

      // Optional bright curved sheen right on the lip crest
      float crest = 0.0;
      if ( lipZone > 0.001 ) {
        float distLip = (uv.y - lipZone) / max(lipZone * 0.38, 0.02);
        crest = exp(-distLip * distLip) * lipGlint * (0.72 + 0.28 * swells);
      }

      // Organic feathered borders so the polygon never reads as a cut rectangle
      float edgeJitter = (n1 - 0.5) * 0.05;
      float fx = smoothstep(0.0, max(edgeFeatherX, 0.001), uv.x + edgeJitter)
               * smoothstep(0.0, max(edgeFeatherX, 0.001), (1.0 - uv.x) - edgeJitter);
      float fy = smoothstep(0.0, max(edgeFeatherTop, 0.001), uv.y)
               * smoothstep(0.0, max(edgeFeatherBottom, 0.001), 1.0 - uv.y);
      float mask = fx * fy;

      float body = clamp(swells * 0.52 + filaments * 0.68 + crest, 0.0, 1.0);
      vec3 rgb = mix(shadowColor, highlightColor, clamp(filaments * 0.85 + crest, 0.0, 1.0));
      float alpha = body * strength * mask;
      return vec4(rgb * alpha, alpha) * tintAlpha * vDepth;
    }
  `;

  /** @inheritDoc */
  _preRender(geoMesh, renderer) {
    this.uniforms.time += (canvas.app.ticker.elapsedMS / 1000) * this.speed;
    super._preRender(geoMesh, renderer);
  }
}

/* -------------------------------------------- */

/**
 * WaterfallImpactGeometryShader — registered in ARS_SHADERS as "waterfall_impact".
 *
 * Kinetic contact zone where the falling column strikes the cenote pool:
 *   1) Billowing feathery spray skirt expanding radially outward and slightly up
 *      from the impact point (sprayStrength).
 *   2) Churning white aerated boil crown erupting upward and tumbling outward
 *      at the base of the fall (boilStrength).
 *   3) Foreshortened horizontal surface ripples radiating left and right across
 *      the dark cenote waterline (rippleStrength).
 *
 * Can run as a combined splash+boil mesh behind tokens (elevation -190, SCREEN)
 * and/or as a thin surface-ripple strip right at the waterline (elevation 3.15,
 * SCREEN) by zeroing the unused channel strengths.
 *
 * GPU cost:
 *   Default (quality = 1.0): 2 to 4 lightweight 2D value-noise evaluations
 *   depending on active channels, 0 loops.
 *   Cheaper laptop setting: set quality: 0.0 (drops second noise octave on spray
 *   and boil, ~40% faster).
 *
 * Uniforms (defaults):
 *   time            (0)                 Seconds, advanced in _preRender via this.speed.
 *   speed           (instance prop 1.0) Overall kinetic rate multiplier.
 *   center          ([0.5, 0.94])       Impact focus in mesh UV coordinates (0..1).
 *   boilRadius      ([0.24, 0.18])      Half-width and half-height of the foam boil mound in mesh UV.
 *   sprayRadius     ([0.48, 0.82])      Half-width and upward reach of the spray fan in mesh UV.
 *   sprayStrength   (0.36)              Opacity/intensity of the outward-billowing spray wings (0 disables).
 *   boilStrength    (0.50)              Opacity/intensity of the churning white boil crown (0 disables).
 *   rippleStrength  (0.0)               Opacity/intensity of horizontal outward surface ripples (0 disables).
 *   rippleFreq      (48.0)              Spatial frequency of outward horizontal wavelets across mesh width.
 *   rippleReach     (0.46)              Horizontal distance (mesh UV from center.x) over which ripples fade out.
 *   sprayColor      ([0.78, 0.90, 0.94]) Cool glacier-mist colour for spray wings (RGB 0..1).
 *   foamColor       ([0.94, 0.99, 1.0]) Bright aerated froth colour for the boil mound (RGB 0..1).
 *   rippleColor     ([0.66, 0.89, 0.93]) Pale turquoise highlight for water surface ripples (RGB 0..1).
 *   quality         (1.0)               1.0 = 2-octave billows; 0.0 = 1-octave laptop mode.
 *
 * Paste into ars-shaders.mjs and register in ARS_SHADERS:
 *   waterfall_impact: WaterfallImpactGeometryShader,
 */
class WaterfallImpactGeometryShader extends BaseGeometryShader {

  /** @inheritdoc */
  static defaultUniforms = {
    ...super.defaultUniforms,
    time: 0,
    center: [0.5, 0.94],
    boilRadius: [0.24, 0.18],
    sprayRadius: [0.48, 0.82],
    sprayStrength: 0.36,
    boilStrength: 0.50,
    rippleStrength: 0.0,
    rippleFreq: 48.0,
    rippleReach: 0.46,
    sprayColor: [0.78, 0.90, 0.94],
    foamColor: [0.94, 0.99, 1.0],
    rippleColor: [0.66, 0.89, 0.93],
    quality: 1.0
  };

  /**
   * Speed of the animation.
   * @type {number}
   */
  speed = 1.0;

  /** @override */
  static _fragmentShader = `
    uniform highp vec4 meshDimensions;
    uniform highp float time;
    uniform vec2 center;
    uniform vec2 boilRadius;
    uniform vec2 sprayRadius;
    uniform float sprayStrength;
    uniform float boilStrength;
    uniform float rippleStrength;
    uniform float rippleFreq;
    uniform float rippleReach;
    uniform vec3 sprayColor;
    uniform vec3 foamColor;
    uniform vec3 rippleColor;
    uniform float quality;

    float wiHash(in vec2 p) {
      vec3 p3 = fract(vec3(p.xyx) * 0.1031);
      p3 += dot(p3, p3.yzx + 33.33);
      return fract((p3.x + p3.y) * p3.z);
    }

    float wiNoise(in vec2 p) {
      vec2 i = floor(p);
      vec2 f = fract(p);
      vec2 u = f * f * (3.0 - 2.0 * f);
      float a = wiHash(i);
      float b = wiHash(i + vec2(1.0, 0.0));
      float c = wiHash(i + vec2(0.0, 1.0));
      float d = wiHash(i + vec2(1.0, 1.0));
      return mix(mix(a, b, u.x), mix(c, d, u.x), u.y);
    }

    vec4 _main() {
      vec2 uv = vMeshCoord;
      float t = mod(time, 3600.0);
      vec2 rel = uv - center;

      // Soft outer mesh border fade so no polygon edge ever shows
      float border = smoothstep(0.0, 0.06, uv.x) * smoothstep(0.0, 0.06, 1.0 - uv.x)
                   * smoothstep(0.0, 0.08, uv.y) * smoothstep(0.0, 0.06, 1.0 - uv.y);

      vec3 rgbAcc = vec3(0.0);
      float aAcc = 0.0;

      // Irregular multi-frequency surge so impact feels heavy and organic, never periodic
      float surge = 0.86 + 0.14 * sin(t * 1.13 + 0.4) * cos(t * 0.67 - 0.9);

      // 1) Billowing outward spray skirt
      if ( sprayStrength > 0.001 ) {
        vec2 sr = vec2(rel.x / max(sprayRadius.x, 0.01), rel.y / max(sprayRadius.y, 0.01));
        float dist = length(sr);
        // Spray fans outward and upward (rel.y <= 0), fading cleanly below waterline
        float above = smoothstep(0.14, -0.05, sr.y);
        float dome = (1.0 - smoothstep(0.22, 1.0, dist)) * above;
        // Safe angle in (0..PI) above waterline: never hits atan(0,0) or branch cut
        float ang = atan(max(-sr.y, 0.0) + 1e-4, sr.x);
        float s1 = wiNoise(vec2(ang * 3.6 + sin(t * 0.22) * 0.3, dist * 4.4 - t * 0.72));
        float s2 = (quality > 0.5)
          ? wiNoise(vec2(ang * 7.1 + 2.3, dist * 8.0 - t * 1.15))
          : s1;
        float puffs = smoothstep(0.28, 0.84, 0.58 * s1 + 0.42 * s2);
        // Stronger in the mid-wings flanking the column
        float wingBoost = smoothstep(0.08, 0.42, abs(sr.x)) * 0.35 + 0.65;
        float sa = dome * puffs * wingBoost * sprayStrength * surge * border;
        rgbAcc += sprayColor * sa;
        aAcc += sa;
      }

      // 2) Churning white boil crown at base of impact
      if ( boilStrength > 0.001 ) {
        vec2 br = vec2(rel.x / max(boilRadius.x, 0.01), rel.y / max(boilRadius.y, 0.01));
        float bDist = length(br);
        float mound = (1.0 - smoothstep(0.15, 1.0, bDist)) * smoothstep(0.45, -0.10, br.y);
        float bAng = atan(max(-br.y, 0.0) + 1e-4, br.x);
        // Upward-erupting lobes + radial outward tumble (continuous across center x = 0)
        float b1 = wiNoise(vec2(br.x * 4.6, br.y * 3.8 + t * 1.50));
        float b2 = (quality > 0.5)
          ? wiNoise(vec2(bAng * 4.8 + 1.7, bDist * 5.6 - t * 1.85))
          : b1;
        float lobes = smoothstep(0.30, 0.78, 0.55 * b1 + 0.45 * b2);
        float ba = mound * lobes * boilStrength * surge * border;
        rgbAcc += foamColor * ba;
        aAcc += ba;
      }

      // 3) Foreshortened horizontal surface ripples radiating left/right from impact
      if ( rippleStrength > 0.001 ) {
        float dx = abs(rel.x);
        float dy = abs(rel.y);
        float horizFade = (1.0 - smoothstep(0.06, max(rippleReach, 0.08), dx))
                        * smoothstep(0.0, 0.05, uv.x) * smoothstep(0.0, 0.05, 1.0 - uv.x);
        float vertFade = (1.0 - smoothstep(0.08, 0.48, dy));
        // Outward-traveling noise blended with asymmetric drift (continuous at center x = 0)
        float rnOut = wiNoise(vec2(dx * 18.0 - t * 0.45, uv.y * 7.5 + t * 0.10));
        float rnAsym = wiNoise(vec2(uv.x * 11.0, uv.y * 6.0 - t * 0.14));
        float rn = 0.55 * rnOut + 0.45 * rnAsym;
        float w1 = sin(dx * rippleFreq - t * 2.25 + rn * 2.4);
        float w2 = sin(dx * rippleFreq * 1.63 - t * 3.05 - rn * 1.5);
        // Sleek perspective-foreshortened horizontal streaks
        float crest = pow(max(clamp(0.5 + 0.32 * w1 + 0.18 * w2, 0.0, 1.0), 1e-4), 3.6);
        float band = 0.55 + 0.45 * cos(dy * 26.0 - t * 0.95 + rn * 3.0);
        float ra = crest * band * horizFade * vertFade * rippleStrength;
        rgbAcc += rippleColor * ra;
        aAcc += ra;
      }

      aAcc = clamp(aAcc, 0.0, 1.0);
      return vec4(rgbAcc, aAcc) * tintAlpha * vDepth;
    }
  `;

  /** @inheritDoc */
  _preRender(geoMesh, renderer) {
    this.uniforms.time += (canvas.app.ticker.elapsedMS / 1000) * this.speed;
    super._preRender(geoMesh, renderer);
  }
}

/* -------------------------------------------- */

/**
 * ShaftAtmosphereGeometryShader — registered in ARS_SHADERS as "shaft_atmosphere".
 *
 * Single-pass cavern atmosphere for a cutaway cenote:
 *   1) Humid depth haze thickening smoothly down the shaft toward the splash pool,
 *      pushing the back cave walls into recession behind tokens (hazeTop, hazeBottom).
 *   2) Slow-breathing volumetric daylight shafts pouring down from the circular
 *      cenote mouth above (shaftStrength).
 *   3) Soft drifting mist wisps — either rising/expanding off the lower splash zone
 *      or breathing faintly out of the upper pit mouth (mistStrength).
 *
 * Uses premultiplied NORMAL blending so veiling haze/mist (rgb + alpha) and pure
 * additive overhead light shafts (rgb with zero alpha) composite together in ONE
 * draw call with zero extra overdraw.
 *
 * GPU cost:
 *   Default (quality = 1.0): 2 to 3 lightweight 2D value-noise evaluations +
 *   2 cosine light-shaft envelopes, 0 loops.
 *   Cheaper laptop setting: set quality: 0.0 (1-octave mist, ~35% faster).
 *
 * Uniforms (defaults):
 *   time            (0)                 Seconds, advanced in _preRender via this.speed.
 *   speed           (instance prop 1.0) Overall drift/breathing speed multiplier.
 *   hazeTop         (0.02)              Haze opacity at the top of the polygon (0..1).
 *   hazeBottom      (0.22)              Haze opacity at the bottom of the polygon (0..1).
 *   hazePower       (1.45)              Exponent controlling how steeply haze thickens downward.
 *   hazeColor       ([0.16, 0.27, 0.32]) Cool misty cavern-air tint (RGB 0..1).
 *   shaftStrength   (0.13)              Additive brightness of overhead cenote light shafts (0 disables).
 *   shaftOriginX    (0.46)              Horizontal center of the sky opening in mesh UV (0..1).
 *   shaftAngle      (0.14)              Horizontal slant of light shafts per unit mesh height (+ slants right).
 *   shaftSpread     (5.5)               Horizontal confinement of shafts (higher = narrower bundle).
 *   shaftColor      ([0.74, 0.88, 0.90]) Pale cool overcast daylight tint (RGB 0..1).
 *   mistStrength    (0.15)              Opacity of drifting mist wisps (0 disables).
 *   mistScale       ([3.4, 2.6])        Spatial frequency of mist clouds in mesh UV.
 *   mistVelocity    ([0.05, -0.14])     Mist drift velocity in UV/sec (negative y drifts UPWARD).
 *   mistFocusY      (0.86)              Vertical center (0..1) where mist wisps are thickest.
 *   mistFocusSpread (0.34)              Vertical half-width (0..1) of the mist band.
 *   mistColor       ([0.72, 0.84, 0.88]) Pale cool spray-mist tint (RGB 0..1).
 *   edgeFeather     ([0.08, 0.07])      Soft horizontal and vertical polygon edge feather (mesh UV).
 *   quality         (1.0)               1.0 = 2-octave mist; 0.0 = 1-octave laptop mode.
 *
 * Paste into ars-shaders.mjs and register in ARS_SHADERS:
 *   shaft_atmosphere: ShaftAtmosphereGeometryShader,
 */
class ShaftAtmosphereGeometryShader extends BaseGeometryShader {

  /** @inheritdoc */
  static defaultUniforms = {
    ...super.defaultUniforms,
    time: 0,
    hazeTop: 0.02,
    hazeBottom: 0.22,
    hazePower: 1.45,
    hazeColor: [0.16, 0.27, 0.32],
    shaftStrength: 0.13,
    shaftOriginX: 0.46,
    shaftAngle: 0.14,
    shaftSpread: 5.5,
    shaftColor: [0.74, 0.88, 0.90],
    mistStrength: 0.15,
    mistScale: [3.4, 2.6],
    mistVelocity: [0.05, -0.14],
    mistFocusY: 0.86,
    mistFocusSpread: 0.34,
    mistColor: [0.72, 0.84, 0.88],
    edgeFeather: [0.08, 0.07],
    quality: 1.0
  };

  /**
   * Speed of the animation.
   * @type {number}
   */
  speed = 1.0;

  /** @override */
  static _fragmentShader = `
    uniform highp vec4 meshDimensions;
    uniform highp float time;
    uniform float hazeTop;
    uniform float hazeBottom;
    uniform float hazePower;
    uniform vec3 hazeColor;
    uniform float shaftStrength;
    uniform float shaftOriginX;
    uniform float shaftAngle;
    uniform float shaftSpread;
    uniform vec3 shaftColor;
    uniform float mistStrength;
    uniform vec2 mistScale;
    uniform vec2 mistVelocity;
    uniform float mistFocusY;
    uniform float mistFocusSpread;
    uniform vec3 mistColor;
    uniform vec2 edgeFeather;
    uniform float quality;

    float saHash(in vec2 p) {
      vec3 p3 = fract(vec3(p.xyx) * 0.1031);
      p3 += dot(p3, p3.yzx + 33.33);
      return fract((p3.x + p3.y) * p3.z);
    }

    float saNoise(in vec2 p) {
      vec2 i = floor(p);
      vec2 f = fract(p);
      vec2 u = f * f * (3.0 - 2.0 * f);
      float a = saHash(i);
      float b = saHash(i + vec2(1.0, 0.0));
      float c = saHash(i + vec2(0.0, 1.0));
      float d = saHash(i + vec2(1.0, 1.0));
      return mix(mix(a, b, u.x), mix(c, d, u.x), u.y);
    }

    vec4 _main() {
      vec2 uv = vMeshCoord;
      float t = mod(time, 3600.0);

      float fx = smoothstep(0.0, max(edgeFeather.x, 0.001), uv.x)
               * smoothstep(0.0, max(edgeFeather.x, 0.001), 1.0 - uv.x);
      float fy = smoothstep(0.0, max(edgeFeather.y, 0.001), uv.y)
               * smoothstep(0.0, max(edgeFeather.y, 0.001), 1.0 - uv.y);
      float edgeMask = fx * fy;

      // 1) Depth haze thickening down the shaft
      float hazeA = 0.0;
      if ( (hazeTop > 0.0005) || (hazeBottom > 0.0005) ) {
        float grad = mix(hazeTop, hazeBottom, pow(max(clamp(uv.y, 0.0, 1.0), 1e-4), max(hazePower, 0.1)));
        float airBreath = 0.90 + 0.10 * saNoise(vec2(uv.x * 2.2 + t * 0.02, uv.y * 1.8 - t * 0.03));
        hazeA = grad * airBreath;
      }

      // 2) Drifting mist wisps (subtracting velocity*t moves features along mistVelocity)
      float mistA = 0.0;
      if ( mistStrength > 0.0005 ) {
        vec2 mp = uv * mistScale - mistVelocity * t;
        float m1 = saNoise(mp);
        float m2 = (quality > 0.5)
          ? saNoise(mp * 2.05 + vec2(4.7, -2.3) - mistVelocity * t * 0.45)
          : m1;
        float wisps = smoothstep(0.36, 0.84, 0.62 * m1 + 0.38 * m2);
        float dy = (uv.y - mistFocusY) / max(mistFocusSpread, 0.05);
        float band = exp(-dy * dy);
        mistA = wisps * band * mistStrength;
      }

      // 3) Overhead cenote light shafts (pure additive light inside premultiplied NORMAL pass)
      float shaftLight = 0.0;
      if ( shaftStrength > 0.0005 ) {
        float rayX = (uv.x - shaftOriginX) - (uv.y * shaftAngle);
        float bundle = exp(-rayX * rayX * shaftSpread);
        // Broad, soft, slow-breathing shafts as canopy leaves filter overcast daylight
        float b1 = 0.5 + 0.5 * cos(rayX * 19.0 + sin(t * 0.19) * 0.55);
        float b2 = 0.5 + 0.5 * cos(rayX * 31.0 - 1.2 - cos(t * 0.13) * 0.45);
        float beams = pow(max(0.62 * b1 + 0.38 * b2, 1e-4), 2.2);
        // Slow canopy cloud swell (15-20s cycle, never strobing)
        float swell = 0.82 + 0.18 * sin(t * 0.31 + rayX * 2.5);
        float downFade = pow(max(clamp(1.0 - uv.y * 0.68, 0.0, 1.0), 1e-4), 1.15);
        shaftLight = bundle * beams * swell * downFade * shaftStrength;
      }

      float outA = clamp((hazeA + mistA) * edgeMask, 0.0, 0.75);
      vec3 outRgb = (hazeColor * hazeA + mistColor * mistA + shaftColor * shaftLight) * edgeMask;
      return vec4(outRgb, outA) * tintAlpha * vDepth;
    }
  `;

  /** @inheritDoc */
  _preRender(geoMesh, renderer) {
    this.uniforms.time += (canvas.app.ticker.elapsedMS / 1000) * this.speed;
    super._preRender(geoMesh, renderer);
  }
}

/* -------------------------------------------- */

/**
 * VistaFinishGeometryShader — registered in ARS_SHADERS as "vista_finish".
 *
 * Optional feather-light unifying pass drawn last over "sceneRect" (elevation 15,
 * blendMode "NORMAL"):
 *   1) Gentle viewport-locked vignette using vScreenCoord so whichever vertical
 *      band of the 6630 px vista the player is scrolled to stays softly framed.
 *   2) Subtle, slow-cadence painterly film/paper grain that knits smooth GPU
 *      effects (haze, caustics, waterfall) into the hand-painted brushwork.
 *   3) Optional whisper of cool depth cohesion below the waterline (defaults to 0
 *      so the approved painting's palette stays strictly untouched).
 *
 * Uses premultiplied NORMAL blending with zero framebuffer readback (no PIXI.Filter
 * screen-copy overhead). Positive grain lifts RGB; negative grain and vignette
 * darken via alpha.
 *
 * GPU cost:
 *   Negligible: 1 lightweight hash + 1 length() per screen pixel, 0 loops, 0 noise
 *   octaves. Cheaper laptop setting: set grainStrength: 0.0 (vignette only) or omit
 *   this entry from flags.json.
 *
 * Uniforms (defaults):
 *   time              (0)                 Seconds, advanced in _preRender via this.speed.
 *   speed             (instance prop 1.0) Grain cadence speed multiplier.
 *   vignetteStrength  (0.13)              Max edge darkening (keep <= 0.18 so edge tokens stay clear).
 *   vignetteInner     (0.58)              Normalized viewport radius where vignette begins.
 *   vignetteOuter     (1.22)              Normalized viewport radius where vignette reaches full strength.
 *   vignetteColor     ([0.04, 0.06, 0.08]) Deep cool-umber shadow tint at viewport edges (RGB 0..1).
 *   grainStrength     (0.016)             Peak grain amplitude (0.012..0.022 reads like painted tooth).
 *   grainFps          (10.0)              Temporal cadence in Hz (8..12 Hz feels hand-painted, not video static).
 *   waterLineFrac     (0.7276)            Waterline as fraction of scene height (4824 / 6630 = 0.7276).
 *   waterCohesion     (0.0)               Optional subtle cool veil below waterline (0.0 leaves approved grade exact).
 *   waterTint         ([0.08, 0.22, 0.28]) Tint for optional waterCohesion veil (RGB 0..1).
 *
 * Paste into ars-shaders.mjs and register in ARS_SHADERS:
 *   vista_finish: VistaFinishGeometryShader,
 */
class VistaFinishGeometryShader extends BaseGeometryShader {

  /** @inheritdoc */
  static defaultUniforms = {
    ...super.defaultUniforms,
    time: 0,
    vignetteStrength: 0.13,
    vignetteInner: 0.58,
    vignetteOuter: 1.22,
    vignetteColor: [0.04, 0.06, 0.08],
    grainStrength: 0.016,
    grainFps: 10.0,
    waterLineFrac: 0.7276,
    waterCohesion: 0.0,
    waterTint: [0.08, 0.22, 0.28]
  };

  /**
   * Speed of the animation.
   * @type {number}
   */
  speed = 1.0;

  /** @override */
  static _fragmentShader = `
    uniform highp float time;
    uniform float vignetteStrength;
    uniform float vignetteInner;
    uniform float vignetteOuter;
    uniform vec3 vignetteColor;
    uniform float grainStrength;
    uniform float grainFps;
    uniform float waterLineFrac;
    uniform float waterCohesion;
    uniform vec3 waterTint;

    float vfHash(in vec2 p) {
      vec3 p3 = fract(vec3(p.xyx) * 0.1031);
      p3 += dot(p3, p3.yzx + 33.33);
      return fract((p3.x + p3.y) * p3.z);
    }

    vec4 _main() {
      // Viewport-locked vignette (gentle oval so ultrawide 3440x1440 edges stay open)
      vec2 d = (vScreenCoord - 0.5) * vec2(0.92, 1.18);
      float r = length(d) * 1.41421356;
      float vig = smoothstep(vignetteInner, max(vignetteOuter, vignetteInner + 0.05), r) * vignetteStrength;

      // Optional subtle cool cohesion tint under waterline
      float wc = 0.0;
      if ( waterCohesion > 0.0005 ) {
        wc = smoothstep(waterLineFrac - 0.01, waterLineFrac + 0.04, vSceneCoord.y) * waterCohesion;
      }

      // Slow-cadence organic painterly grain
      float g = 0.0;
      if ( grainStrength > 0.0005 ) {
        float stepIdx = floor(mod(time, 3600.0) * max(grainFps, 1.0));
        vec2 seed = floor(gl_FragCoord.xy * 0.75) + vec2(stepIdx * 19.31, stepIdx * 47.17);
        g = (vfHash(seed) - 0.5) * 2.0 * grainStrength;
      }

      float darkA = clamp(vig + wc + max(-g, 0.0), 0.0, 0.45);
      vec3 rgb = vignetteColor * vig + waterTint * wc + vec3(max(g, 0.0));
      return vec4(rgb, darkA) * tintAlpha * vDepth;
    }
  `;

  /** @inheritDoc */
  _preRender(geoMesh, renderer) {
    this.uniforms.time += (canvas.app.ticker.elapsedMS / 1000) * this.speed;
    super._preRender(geoMesh, renderer);
  }
}

/* -------------------------------------------- */

/**
 * PlumeChurnSamplerShader — registered in ARS_SHADERS as "plume_churn".
 *
 * Sampler shader mounted on vista layer "plume" (1298 x 594 at x 1968, y 4824).
 * Redraws the painted underwater turquoise-and-white bubble plume with seamless
 * dual-phase flow advection (downward plunge in the core, curling outward along
 * the flanks) so the submerged vortex boils continuously with no seam and no
 * elastic snap-back. Adds a subtle surge pulse and faint micro-bubble glints
 * locked strictly inside the painted alpha.
 *
 * Handles KTX2 straight-alpha premultiplication (npm) and atlas clamping cleanly.
 *
 * GPU cost:
 *   Default (quality = 1.0): 2 texture fetches (dual-phase flow blend) + 2 tiny
 *   2D value-noise calls, 0 loops.
 *   Cheaper laptop setting: set quality: 0.0 (drops to 1 texture fetch with
 *   gentle cyclic swirl, ~45% faster).
 *
 * Uniforms (defaults):
 *   time            (0)                 Seconds, advanced in _preRender via this.speed.
 *   speed           (instance prop 1.0) Overall churn speed multiplier.
 *   flowStrength    (0.055)             Advection displacement distance in mesh UV (keep 0.04..0.075).
 *   cycleRate       (0.42)              Phase-reset frequency in Hz for dual-phase advection.
 *   swirlStrength   (0.35)              Outward eddy curl mixed into the downward plunge vector.
 *   surgeStrength   (0.11)              Subtle organic brightness swell (<= 0.15 keeps brushwork intact).
 *   sparkleStrength (0.14)              Faint rising micro-bubble glints confined strictly to painted alpha.
 *   sparkleColor    ([0.78, 0.96, 1.0]) Pale aerated turquoise highlight for micro-bubbles (RGB 0..1).
 *   quality         (1.0)               1.0 = dual-phase continuous flow; 0.0 = 1-tap cyclic swirl.
 *   npm             (auto, 0)           Set in _preRender when texture uses NO_PREMULTIPLIED_ALPHA.
 *   textureFrame    (auto, [1,1,0,0])   Atlas UV transform populated in _preRender.
 *   clampFrame      (auto, [0,0,1,1])   Atlas UV clamp bounds populated in _preRender.
 *
 * Paste into ars-shaders.mjs and register in ARS_SHADERS:
 *   plume_churn: PlumeChurnSamplerShader,
 */
class PlumeChurnSamplerShader extends foundry.canvas.rendering.shaders.PrimaryBaseSamplerShader {

  /** @override */
  static classPluginName = null;

  /** @override */
  static pausable = false;

  /** @inheritdoc */
  static defaultUniforms = {
    ...super.defaultUniforms,
    time: 0,
    flowStrength: 0.055,
    cycleRate: 0.42,
    swirlStrength: 0.35,
    surgeStrength: 0.11,
    sparkleStrength: 0.14,
    sparkleColor: [0.78, 0.96, 1.0],
    quality: 1.0,
    npm: 0,
    textureFrame: [1, 1, 0, 0],
    clampFrame: [0, 0, 1, 1]
  };

  /**
   * Speed of the animation.
   * @type {number}
   */
  speed = 1.0;

  _textureID = -1;
  _ownFrames = false;

  /** @inheritdoc */
  static _vertexShader = `
    uniform vec4 textureFrame;
    varying vec2 vMeshUvs;

    void _main(out vec2 vertexPosition, out vec2 textureCoord) {
      vertexPosition = aVertexPosition;
      textureCoord = aTextureCoord;
      vMeshUvs = (aTextureCoord - textureFrame.zw) * textureFrame.xy;
    }
  `;

  /** @inheritdoc */
  static _fragmentShader = `
    uniform highp float time;
    uniform float flowStrength;
    uniform float cycleRate;
    uniform float swirlStrength;
    uniform float surgeStrength;
    uniform float sparkleStrength;
    uniform vec3 sparkleColor;
    uniform float quality;
    uniform float npm;
    uniform vec4 textureFrame;
    uniform vec4 clampFrame;
    varying vec2 vMeshUvs;

    float pcHash(in vec2 p) {
      vec3 p3 = fract(vec3(p.xyx) * 0.1031);
      p3 += dot(p3, p3.yzx + 33.33);
      return fract((p3.x + p3.y) * p3.z);
    }

    float pcNoise(in vec2 p) {
      vec2 i = floor(p);
      vec2 f = fract(p);
      vec2 u = f * f * (3.0 - 2.0 * f);
      float a = pcHash(i);
      float b = pcHash(i + vec2(1.0, 0.0));
      float c = pcHash(i + vec2(0.0, 1.0));
      float d = pcHash(i + vec2(1.0, 1.0));
      return mix(mix(a, b, u.x), mix(c, d, u.x), u.y);
    }

    vec4 samplePremul(in vec2 meshUv) {
      vec2 safeMesh = clamp(meshUv, vec2(0.0005), vec2(0.9995));
      vec2 uv = clamp((safeMesh / textureFrame.xy) + textureFrame.zw, clampFrame.xy, clampFrame.zw);
      vec4 c = texture2D(sampler, uv);
      if ( npm > 0.5 ) c.rgb *= c.a;
      return c;
    }

    vec4 _main() {
      float t = mod(time, 3600.0);
      vec2 uv = vMeshUvs;

      // Pin top edge cleanly to the waterline (y = 0) and fade displacement near sprite borders
      float edgePin = smoothstep(0.0, 0.06, uv.y)
                    * smoothstep(0.0, 0.12, 1.0 - uv.y)
                    * smoothstep(0.0, 0.07, uv.x)
                    * smoothstep(0.0, 0.07, 1.0 - uv.x);

      // Plunge flow vector: downward in the core, smoothly curling outward left/right as it deepens
      float cx = uv.x - 0.5;
      float core = exp(-cx * cx * 9.0);
      float dirX = cx / sqrt(cx * cx + 0.015);
      float eddy = (pcNoise(vec2(uv.x * 7.5, uv.y * 5.5 - t * 0.45)) - 0.5) * 2.0;
      vec2 flow = vec2(
        dirX * (0.28 + 0.55 * uv.y) * (1.0 - 0.45 * core) + eddy * swirlStrength,
        0.75 * core + 0.25 + eddy * 0.22
      );
      flow *= edgePin;

      vec4 color;
      if ( quality > 0.5 ) {
        // Dual-phase continuous advection: subtracting flow*phase moves painted foam DOWN & OUT
        float p0 = fract(t * cycleRate);
        float p1 = fract(t * cycleRate + 0.5);
        float blend = abs(2.0 * p0 - 1.0);
        vec4 c0 = samplePremul(uv - flow * (p0 - 0.5) * flowStrength);
        vec4 c1 = samplePremul(uv - flow * (p1 - 0.5) * flowStrength);
        color = mix(c0, c1, blend);
      } else {
        // Cheaper 1-tap cyclic churn
        vec2 sway = vec2(sin(t * 2.1 + uv.y * 10.0), cos(t * 1.7 + uv.x * 9.0)) * 0.35;
        color = samplePremul(uv - (flow * 0.4 + sway * edgePin) * flowStrength);
      }

      if ( color.a <= 0.001 ) return vec4(0.0);

      // Organic downward surge pulse (brightens/dims gently in proportion to existing foam)
      float wave = 0.5 + 0.5 * sin(uv.y * 11.0 - t * 2.6 + cx * 3.0) * cos(t * 0.85 - uv.x * 5.0);
      float surge = 1.0 + surgeStrength * (wave - 0.5) * 2.0;
      color.rgb *= surge;

      // Subtle rising micro-bubble glints strictly inside the painted plume alpha
      if ( sparkleStrength > 0.001 ) {
        float sp = pcNoise(vec2(uv.x * 34.0 + sin(t * 0.5) * 0.8, uv.y * 20.0 + t * 1.35));
        float glint = smoothstep(0.76, 0.95, sp) * smoothstep(0.55, 0.08, uv.y);
        color.rgb += sparkleColor * glint * sparkleStrength * color.a;
      }

      return color * tintAlpha;
    }
  `;

  /** @inheritDoc */
  _preRender(mesh, renderer) {
    const u = this.uniforms;
    u.time += (canvas.app.ticker.elapsedMS / 1000) * this.speed;
    if ( !this._ownFrames ) {
      u.textureFrame = new Float32Array([1, 1, 0, 0]);
      u.clampFrame = new Float32Array([0, 0, 1, 1]);
      this._ownFrames = true;
    }
    const texture = mesh.texture;
    if ( texture && ((u.sampler !== texture) || (this._textureID !== texture._updateID)) ) {
      this._textureID = texture._updateID;
      const uvs = texture._uvs.uvsFloat32;
      const x0 = uvs[0], y0 = uvs[1], x1 = uvs[4], y1 = uvs[5];
      u.textureFrame[0] = 1 / ((x1 - x0) || 1);
      u.textureFrame[1] = 1 / ((y1 - y0) || 1);
      u.textureFrame[2] = x0;
      u.textureFrame[3] = y0;
      u.clampFrame[0] = Math.min(x0, x1);
      u.clampFrame[1] = Math.min(y0, y1);
      u.clampFrame[2] = Math.max(x0, x1);
      u.clampFrame[3] = Math.max(y0, y1);
    }
    u.npm = (texture?.baseTexture?.alphaMode === PIXI.ALPHA_MODES.NO_PREMULTIPLIED_ALPHA) ? 1 : 0;
    super._preRender(mesh, renderer);
  }
}

/* -------------------------------------------- */

/**
 * HaloclineDriftSamplerShader — registered in ARS_SHADERS as "halocline_drift".
 *
 * Sampler shader mounted on vista layer "water-lights" (3922 x 980 at x 1071, y 4827).
 * Animates the painted Van-Gogh brushstroke halocline veil (fresh water over deep
 * cenote water) with slow, hypnotic internal-wave undulation radiating outward from
 * the waterfall column plus a gentle pearlescent light ripple locked to the existing
 * painted strokes.
 *
 * Handles KTX2 straight-alpha premultiplication (npm) and atlas clamping cleanly.
 *
 * GPU cost:
 *   Negligible: 1 texture fetch + 5 trig calls, 0 loops, 0 noise octaves.
 *   Already at laptop-minimum cost; set shimmerStrength: 0.0 to skip the brightness
 *   ripple if desired.
 *
 * Uniforms (defaults):
 *   time             (0)                 Seconds, advanced in _preRender via this.speed.
 *   speed            (instance prop 1.0) Overall wave speed multiplier.
 *   centerU          (0.395)             Waterfall plunge X in layer UV ((2620 - 1071) / 3922).
 *   waveAmplitudeY   (0.011)             Vertical undulation amplitude in mesh UV (~10-11 px on 980 px layer).
 *   waveAmplitudeX   (0.0018)            Subtle horizontal current breathe in mesh UV (~7 px on 3922 px layer).
 *   waveFrequency    (14.0)              Spatial frequency of primary outward internal wave.
 *   shimmerStrength  (0.14)              Gentle pearlescent brightness swell along the painted strokes (0..0.2).
 *   npm              (auto, 0)           Set in _preRender when texture uses NO_PREMULTIPLIED_ALPHA.
 *   textureFrame     (auto, [1,1,0,0])   Atlas UV transform populated in _preRender.
 *   clampFrame       (auto, [0,0,1,1])   Atlas UV clamp bounds populated in _preRender.
 *
 * Paste into ars-shaders.mjs and register in ARS_SHADERS:
 *   halocline_drift: HaloclineDriftSamplerShader,
 */
class HaloclineDriftSamplerShader extends foundry.canvas.rendering.shaders.PrimaryBaseSamplerShader {

  /** @override */
  static classPluginName = null;

  /** @override */
  static pausable = false;

  /** @inheritdoc */
  static defaultUniforms = {
    ...super.defaultUniforms,
    time: 0,
    centerU: 0.395,
    waveAmplitudeY: 0.011,
    waveAmplitudeX: 0.0018,
    waveFrequency: 14.0,
    shimmerStrength: 0.14,
    npm: 0,
    textureFrame: [1, 1, 0, 0],
    clampFrame: [0, 0, 1, 1]
  };

  /**
   * Speed of the animation.
   * @type {number}
   */
  speed = 1.0;

  _textureID = -1;
  _ownFrames = false;

  /** @inheritdoc */
  static _vertexShader = `
    uniform vec4 textureFrame;
    varying vec2 vMeshUvs;

    void _main(out vec2 vertexPosition, out vec2 textureCoord) {
      vertexPosition = aVertexPosition;
      textureCoord = aTextureCoord;
      vMeshUvs = (aTextureCoord - textureFrame.zw) * textureFrame.xy;
    }
  `;

  /** @inheritdoc */
  static _fragmentShader = `
    uniform highp float time;
    uniform float centerU;
    uniform float waveAmplitudeY;
    uniform float waveAmplitudeX;
    uniform float waveFrequency;
    uniform float shimmerStrength;
    uniform float npm;
    uniform vec4 textureFrame;
    uniform vec4 clampFrame;
    varying vec2 vMeshUvs;

    vec4 _main() {
      float t = mod(time, 3600.0);
      vec2 uv = vMeshUvs;

      // Pin ends softly at the left/right rock walls and top/bottom borders
      float pinX = smoothstep(0.0, 0.06, uv.x) * smoothstep(0.0, 0.06, 1.0 - uv.x);
      float pinY = smoothstep(0.0, 0.05, uv.y) * smoothstep(0.0, 0.05, 1.0 - uv.y);
      float pin = pinX * pinY;

      // Distance from the waterfall plunge column
      float d = abs(uv.x - centerU);

      // Three incommensurate slow internal-wave harmonics (8..15 s periods)
      float w1 = sin(d * waveFrequency - t * 0.55);
      float w2 = sin(uv.x * (waveFrequency * 1.63) + t * 0.37 + 1.1);
      float w3 = cos(d * (waveFrequency * 2.71) - t * 0.89 + 2.4);

      float dy = (0.55 * w1 + 0.30 * w2 + 0.15 * w3) * waveAmplitudeY * pin;
      float dx = sin(uv.x * 9.5 - t * 0.28 + uv.y * 4.0) * waveAmplitudeX * pin;

      vec2 sampleMesh = clamp(uv + vec2(dx, dy), vec2(0.0005), vec2(0.9995));
      vec2 texUv = clamp((sampleMesh / textureFrame.xy) + textureFrame.zw, clampFrame.xy, clampFrame.zw);
      vec4 color = texture2D(sampler, texUv);
      if ( npm > 0.5 ) color.rgb *= color.a;

      if ( color.a <= 0.001 ) return vec4(0.0);

      // Delicate pearlescent shimmer traveling outward along the existing painted veil
      if ( shimmerStrength > 0.001 ) {
        float sh = sin(d * 18.0 - t * 0.72) * cos(uv.x * 11.3 + t * 0.31);
        color.rgb *= (1.0 + sh * shimmerStrength);
      }

      return color * tintAlpha;
    }
  `;

  /** @inheritDoc */
  _preRender(mesh, renderer) {
    const u = this.uniforms;
    u.time += (canvas.app.ticker.elapsedMS / 1000) * this.speed;
    if ( !this._ownFrames ) {
      u.textureFrame = new Float32Array([1, 1, 0, 0]);
      u.clampFrame = new Float32Array([0, 0, 1, 1]);
      this._ownFrames = true;
    }
    const texture = mesh.texture;
    if ( texture && ((u.sampler !== texture) || (this._textureID !== texture._updateID)) ) {
      this._textureID = texture._updateID;
      const uvs = texture._uvs.uvsFloat32;
      const x0 = uvs[0], y0 = uvs[1], x1 = uvs[4], y1 = uvs[5];
      u.textureFrame[0] = 1 / ((x1 - x0) || 1);
      u.textureFrame[1] = 1 / ((y1 - y0) || 1);
      u.textureFrame[2] = x0;
      u.textureFrame[3] = y0;
      u.clampFrame[0] = Math.min(x0, x1);
      u.clampFrame[1] = Math.min(y0, y1);
      u.clampFrame[2] = Math.max(x0, x1);
      u.clampFrame[3] = Math.max(y0, y1);
    }
    u.npm = (texture?.baseTexture?.alphaMode === PIXI.ALPHA_MODES.NO_PREMULTIPLIED_ALPHA) ? 1 : 0;
    super._preRender(mesh, renderer);
  }
}

/* -------------------------------------------- */

/**
 * FoliageSwaySamplerShader — registered in ARS_SHADERS as "foliage_sway".
 *
 * Sampler shader for full-width painted vista foliage layers ("near-frame" and
 * "forest"). Replaces TreeCanopySamplerShader (whose getExposedColor radial
 * spotlight alters approved painting exposure on wide vista plates) and
 * DistortionSamplerShader (which omits KTX2 straight-alpha premultiplication).
 *
 * Moves overhanging fronds, hanging vines, and background jungle crowns in slow,
 * heavy tropical air while leaving the painting's colours, lighting, and borders
 * completely untouched. Supports anchoring at the top edge (hanging "near-frame"
 * vines/leaves) or bottom edge (grounded "forest" trunks), per-layer phase offset
 * so planes breathe out-of-step, and an optional smooth calm window to keep the
 * distant sky/horizon in "forest" still.
 *
 * GPU cost:
 *   Negligible: 1 texture fetch + 4 trig calls, 0 loops, 0 noise octaves.
 *   Already at laptop-minimum cost; set flutterRatio: 0.0 for even simpler math.
 *
 * Uniforms (defaults):
 *   time          (0)                 Seconds, advanced in _preRender via this.speed.
 *   speed         (instance prop 0.5) Breeze cadence multiplier (keep 0.35..0.60 for humid jungle air).
 *   amplitude     (0.0024)            Peak horizontal sway in mesh UV (~14 px on 6144 px layer).
 *   verticalRatio (0.32)              Vertical pendulum arc as fraction of horizontal sway.
 *   flutterRatio  (0.18)              Fine secondary leaf-tip flutter relative to primary swell.
 *   anchorEdge    (0.0)               0.0 = anchored at top (near-frame); 1.0 = anchored at bottom (forest).
 *   anchorPower   (1.35)              Bending stiffness exponent (higher = stiffer root, looser tips).
 *   phaseOffset   (0.0)               Time phase offset in radians so multiple layers never sway in lockstep.
 *   calmCenter    ([0.38, 0.30])      Optional calm-window center in mesh UV (distant sky gap in "forest").
 *   calmRadius    ([0.16, 0.20])      Half-extents of the calm window in mesh UV.
 *   calmDamp      (0.0)               0.0 disables calm window; 0.75..0.90 quiets distant sky/horizon in "forest".
 *   npm           (auto, 0)           Set in _preRender when texture uses NO_PREMULTIPLIED_ALPHA.
 *   textureFrame  (auto, [1,1,0,0])   Atlas UV transform populated in _preRender.
 *   clampFrame    (auto, [0,0,1,1])   Atlas UV clamp bounds populated in _preRender.
 *
 * Paste into ars-shaders.mjs and register in ARS_SHADERS:
 *   foliage_sway: FoliageSwaySamplerShader,
 */
class FoliageSwaySamplerShader extends foundry.canvas.rendering.shaders.PrimaryBaseSamplerShader {

  /** @override */
  static classPluginName = null;

  /** @override */
  static pausable = false;

  /** @inheritdoc */
  static defaultUniforms = {
    ...super.defaultUniforms,
    time: 0,
    amplitude: 0.0024,
    verticalRatio: 0.32,
    flutterRatio: 0.18,
    anchorEdge: 0.0,
    anchorPower: 1.35,
    phaseOffset: 0.0,
    calmCenter: [0.38, 0.30],
    calmRadius: [0.16, 0.20],
    calmDamp: 0.0,
    npm: 0,
    textureFrame: [1, 1, 0, 0],
    clampFrame: [0, 0, 1, 1]
  };

  /**
   * Speed of the animation.
   * @type {number}
   */
  speed = 0.5;

  _textureID = -1;
  _ownFrames = false;

  /** @inheritdoc */
  static _vertexShader = `
    uniform vec4 textureFrame;
    varying vec2 vMeshUvs;

    void _main(out vec2 vertexPosition, out vec2 textureCoord) {
      vertexPosition = aVertexPosition;
      textureCoord = aTextureCoord;
      vMeshUvs = (aTextureCoord - textureFrame.zw) * textureFrame.xy;
    }
  `;

  /** @inheritdoc */
  static _fragmentShader = `
    uniform highp float time;
    uniform float amplitude;
    uniform float verticalRatio;
    uniform float flutterRatio;
    uniform float anchorEdge;
    uniform float anchorPower;
    uniform float phaseOffset;
    uniform vec2 calmCenter;
    uniform vec2 calmRadius;
    uniform float calmDamp;
    uniform float npm;
    uniform vec4 textureFrame;
    uniform vec4 clampFrame;
    varying vec2 vMeshUvs;

    vec4 _main() {
      float t = mod(time, 3600.0) + phaseOffset;
      vec2 uv = vMeshUvs;

      // Distance from anchored edge: 0 at top for near-frame, 0 at bottom for forest
      float dist = mix(uv.y, 1.0 - uv.y, clamp(anchorEdge, 0.0, 1.0));
      float lever = pow(max(clamp(dist, 0.0, 1.0), 1e-4), max(anchorPower, 0.2));

      // Keep extreme left/right viewport edges pinned so the frame never pulls inward
      float borderPin = smoothstep(0.0, 0.018, uv.x) * smoothstep(0.0, 0.018, 1.0 - uv.x);

      // Optional smooth Gaussian calm zone (quiets distant sky treeline in "forest")
      float calm = 1.0;
      if ( calmDamp > 0.001 ) {
        vec2 cd = (uv - calmCenter) / max(calmRadius, vec2(0.01));
        calm = 1.0 - calmDamp * exp(-dot(cd, cd));
      }

      // Two-frequency heavy jungle breeze + subtle high-frequency leaf-tip flutter
      float swell1 = sin(t * 0.65 + uv.x * 5.2 + uv.y * 1.4);
      float swell2 = cos(t * 0.41 - uv.x * 8.7 + uv.y * 2.3) * 0.55;
      float flutter = sin(t * 1.85 + uv.x * 23.0 + uv.y * 11.0) * flutterRatio;

      float weight = amplitude * lever * borderPin * calm;
      float dx = (swell1 * 0.65 + swell2 * 0.35 + flutter) * weight;
      float dy = (cos(t * 0.52 + uv.x * 6.4 - uv.y * 1.9) * 0.75 + flutter * 0.5) * weight * verticalRatio;

      vec2 sampleMesh = clamp(uv + vec2(dx, dy), vec2(0.0005), vec2(0.9995));
      vec2 texUv = clamp((sampleMesh / textureFrame.xy) + textureFrame.zw, clampFrame.xy, clampFrame.zw);
      vec4 color = texture2D(sampler, texUv);
      if ( npm > 0.5 ) color.rgb *= color.a;
      return color * tintAlpha;
    }
  `;

  /** @inheritDoc */
  _preRender(mesh, renderer) {
    const u = this.uniforms;
    u.time += (canvas.app.ticker.elapsedMS / 1000) * this.speed;
    if ( !this._ownFrames ) {
      u.textureFrame = new Float32Array([1, 1, 0, 0]);
      u.clampFrame = new Float32Array([0, 0, 1, 1]);
      this._ownFrames = true;
    }
    const texture = mesh.texture;
    if ( texture && ((u.sampler !== texture) || (this._textureID !== texture._updateID)) ) {
      this._textureID = texture._updateID;
      const uvs = texture._uvs.uvsFloat32;
      const x0 = uvs[0], y0 = uvs[1], x1 = uvs[4], y1 = uvs[5];
      u.textureFrame[0] = 1 / ((x1 - x0) || 1);
      u.textureFrame[1] = 1 / ((y1 - y0) || 1);
      u.textureFrame[2] = x0;
      u.textureFrame[3] = y0;
      u.clampFrame[0] = Math.min(x0, x1);
      u.clampFrame[1] = Math.min(y0, y1);
      u.clampFrame[2] = Math.max(x0, x1);
      u.clampFrame[3] = Math.max(y0, y1);
    }
    u.npm = (texture?.baseTexture?.alphaMode === PIXI.ALPHA_MODES.NO_PREMULTIPLIED_ALPHA) ? 1 : 0;
    super._preRender(mesh, renderer);
  }
}

/* -------------------------------------------- */

/**
 * PaintedRoilGeometryShader, registered as "painted_roil": moves what is already painted.
 * Our own code. His words 2026-11-29, of the foot of the Gigantic Waterfall: "the spot where the waterfall hits
 * the water - that needs its own custom shader I think, one that helps give motion to the roiling water as it
 * splashes down into the pool. the image already draws what is happening, we just need to augment what is
 * already there".
 *
 * It paints nothing of its own. The mesh entry's "source" is a cut of the painting at full size and "sourceRect"
 * where that cut lies in scene px; the shader draws that cut again over itself with every pixel carried a little
 * way along a flow: out and up from the place the water lands, with eddies. The carrying is the flow-map way
 * (two copies half a cycle apart, each fading out as it is carried furthest and the other fading in), so the
 * foam keeps moving and never snaps back. Only the bright paint moves (the foam and the mist); the dark rock
 * behind stays where it is. Put it just in front of the painting and behind the tokens, blend NORMAL.
 *
 * Uniforms (px are scene px):
 *   centre       [0.5, 0.9]  where the water lands, in the mesh's own 0..1
 *   reach        22          how far a pixel is carried, px
 *   cycleRate    0.33        how many times a second the carrying starts over
 *   outward      0.7         how much of the flow runs out from the centre
 *   lift         0.45        how much of it rises
 *   swirl        0.6         how much of it is eddies
 *   eddySize     150         how big an eddy is, px
 *   eddyRate     0.35        how fast the eddies change
 *   foamGate     0.42        paint brighter than this moves (0..1); darker paint is left alone
 *   foamSoft     0.22        how wide the edge of that gate is
 *   surge        0.1         how much the foam's brightness swells and falls
 *   sparkle      0.12        small glints that come and go on the brightest foam
 *   sparkleColor [1, 1, 1]
 *   edgeFade     0.35        how much of the mesh, from its rim inward, fades out (the mesh is treated as an oval)
 *   quality      1           0 is the cheap setting: one copy that sways instead of two that are carried
 * Cost: three texture reads and three small noises a pixel (one read and two noises at quality 0), no loops,
 * over a small mesh.
 */
class PaintedRoilGeometryShader extends BaseGeometryShader {

  /** @inheritdoc */
  static defaultUniforms = {
    ...super.defaultUniforms,
    time: 0,
    centre: [0.5, 0.9],
    reach: 22,
    cycleRate: 0.33,
    outward: 0.7,
    lift: 0.45,
    swirl: 0.6,
    eddySize: 150,
    eddyRate: 0.35,
    foamGate: 0.42,
    foamSoft: 0.22,
    surge: 0.1,
    sparkle: 0.12,
    sparkleColor: [1, 1, 1],
    edgeFade: 0.35,
    quality: 1,
    sourceMap: PIXI.Texture.WHITE,
    sourceRect: [0, 0, 1, 1],
    hasSource: 0
  };

  /**
   * Speed of the animation.
   * @type {number}
   */
  speed = 1;

  /** @override */
  static _fragmentShader = `
    uniform highp vec4 meshDimensions;
    uniform highp float time;
    uniform vec2 centre;
    uniform float reach;
    uniform float cycleRate;
    uniform float outward;
    uniform float lift;
    uniform float swirl;
    uniform float eddySize;
    uniform float eddyRate;
    uniform float foamGate;
    uniform float foamSoft;
    uniform float surge;
    uniform float sparkle;
    uniform vec3 sparkleColor;
    uniform float edgeFade;
    uniform float quality;
    uniform sampler2D sourceMap;
    uniform vec4 sourceRect;
    uniform float hasSource;

    float roilHash(in vec2 p) {
      vec3 p3 = fract(vec3(p.xyx) * 0.1031);
      p3 += dot(p3, p3.yzx + 33.33);
      return fract((p3.x + p3.y) * p3.z);
    }

    float roilNoise(in vec2 p) {
      vec2 i = floor(p);
      vec2 f = fract(p);
      vec2 u = f * f * (3.0 - 2.0 * f);
      float a = roilHash(i);
      float b = roilHash(i + vec2(1.0, 0.0));
      float c = roilHash(i + vec2(0.0, 1.0));
      float d = roilHash(i + vec2(1.0, 1.0));
      return mix(mix(a, b, u.x), mix(c, d, u.x), u.y);
    }

    // the painting at a place in scene px
    vec3 painted(in vec2 px) {
      vec2 uv = clamp((px - sourceRect.xy) / sourceRect.zw, vec2(0.001), vec2(0.999));
      return texture(sourceMap, uv).rgb;
    }

    float brightness(in vec3 c) {
      return dot(c, vec3(0.299, 0.587, 0.114));
    }

    vec4 _main() {
      if ( hasSource < 0.5 ) {
        return vec4(0.0);
      }
      float t = mod(time, 3600.0);
      vec2 px = meshDimensions.xy + vMeshCoord * meshDimensions.zw;

      // the mesh as an oval that fades out toward its rim
      float rim = length((vMeshCoord - 0.5) * 2.0);
      float inside = 1.0 - smoothstep(1.0 - clamp(edgeFade, 0.01, 1.0), 1.0, rim);

      // which way the water goes here: out from where it lands, up, and round in eddies
      vec2 from = (vMeshCoord - centre) * meshDimensions.zw;
      vec2 out2 = from / max(length(from), 1.0);
      vec2 grain = px / max(eddySize, 1.0);
      vec2 eddy = vec2(
        roilNoise(grain + vec2(0.0, -t * eddyRate)) - 0.5,
        roilNoise(grain * 1.31 + vec2(17.3, t * eddyRate * 0.8)) - 0.5
      ) * 2.0;
      vec2 flow = outward * out2 + lift * vec2(0.0, -1.0) + swirl * eddy;

      vec3 still = painted(px);
      vec3 moved;
      if ( quality > 0.5 ) {
        float p0 = fract(t * cycleRate);
        float p1 = fract(t * cycleRate + 0.5);
        vec3 c0 = painted(px - flow * reach * (p0 - 0.5));
        vec3 c1 = painted(px - flow * reach * (p1 - 0.5));
        moved = mix(c0, c1, abs(2.0 * p0 - 1.0));
      } else {
        vec2 sway = vec2(sin(t * 2.1 + px.y * 0.02), cos(t * 1.7 + px.x * 0.018));
        moved = painted(px - (0.4 * flow + 0.35 * sway) * reach);
      }

      // only the bright paint moves: the foam and the mist, not the rock behind them
      float foam = smoothstep(foamGate, foamGate + max(foamSoft, 0.001), max(brightness(still), brightness(moved)));

      // the foam swells and falls, and its brightest crests glint
      float wave = sin(from.y * 0.03 - t * 2.4 + from.x * 0.011) * cos(t * 0.8 - from.x * 0.014);
      moved *= 1.0 + surge * wave;
      float glint = smoothstep(0.78, 0.96, roilNoise(px * 0.09 + vec2(sin(t * 0.5) * 0.8, -t * 1.3)));
      moved += sparkleColor * glint * sparkle * smoothstep(0.6, 0.9, brightness(moved));

      float alpha = inside * foam;
      return vec4(clamp(moved, 0.0, 1.0) * alpha, alpha) * tintAlpha * vDepth;
    }
  `;

  /** @inheritDoc */
  _preRender(geoMesh, renderer) {
    this.uniforms.time += (canvas.app.ticker.elapsedMS / 1000 * this.speed);
    super._preRender(geoMesh, renderer);
  }
}

/* -------------------------------------------- */

Object.assign(ARS_SHADERS, {
  painted_roil: PaintedRoilGeometryShader,
  waterfall_flow: WaterfallFlowGeometryShader,
  waterfall_impact: WaterfallImpactGeometryShader,
  shaft_atmosphere: ShaftAtmosphereGeometryShader,
  vista_finish: VistaFinishGeometryShader,
  plume_churn: PlumeChurnSamplerShader,
  halocline_drift: HaloclineDriftSamplerShader,
  foliage_sway: FoliageSwaySamplerShader
});
