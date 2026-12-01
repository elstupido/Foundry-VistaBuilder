/**
 * fx-shrine — the shaders written for the Shrine to a Nonlocal God's outside (2026-11-29), usable on
 * any side-view vista: smoke that rises, sun shafts, an ember bed, foliage that sways, tree-line mist,
 * a sky that breathes, canopy shadow on the ground, a warm air pass.
 *
 * Our own code (written by Gemini 4 Neon as the scene's animator, to his order "we need shaders and
 * finishing touches here"), not Ember's. Each class is registered in ARS_SHADERS under the name in
 * its header and is put on a scene through flags["vistabuilder-fx"]: a geometry shader as a "meshes"
 * entry, a sampler shader as a "sprites" entry (the vista sprite's name).
 */
import { ARS_SHADERS, BaseGeometryShader } from "./ars-shaders.mjs";

/**
 * ShrineSmokeSamplerShader — registered in ARS_SHADERS as "shrine_smoke".
 *
 * Redraws a painted smoke layer (such as the Aztec shrine vista's "smoke"
 * sprite) so its two hand-painted plumes — the delicate incense wisp above the
 * standing censer and the tall curling column rising from the near burn heap —
 * billow and rise continuously without detaching from their physical origins or
 * blurring the painter's brushwork.
 *
 * Paste beside the other sampler shaders in ars-shaders.mjs and register:
 *   shrine_smoke: ShrineSmokeSamplerShader
 *
 * Atlas safety: reads the sprite's frame inside its KTX2 atlas page each frame
 * (half-texel inset clampFrame + getClip) and premultiplies straight-alpha pages
 * (npm > 0.5) so soft smoke edges never gain a bright rim.
 * Needs ~24 scene px of clear margin around the painted smoke inside its frame
 * (top canvas edge naturally clips at y = 0).
 *
 * GPU cost: 2 value-noise lookups per pixel (1 octave of 2D curl-offset noise
 * + 2 analytic upward-traveling sine waves), 1 texture sample. Very cheap.
 * Cheaper setting: set noiseAmpPx = 0 (analytic waves only, 0 noise lookups).
 *
 * Uniforms (defaults):
 *   time           (0)            Elapsed animation time in seconds (advanced in _preRender).
 *   layerSize      ([8192, 2048]) Sprite dimensions in scene px, used to express sway in scene px.
 *   splitX         (0.475)        Normalized X separating censer wisp (left) from burn plume (right).
 *   censerBaseY    (0.686)        Normalized Y of the standing censer bowl mouth (pinned root = 0 motion).
 *   censerHeight   (0.18)         Normalized vertical span of the censer wisp.
 *   censerAmpPx    (6.0)          Peak horizontal billow of the censer wisp near its top, in scene px.
 *   burnBaseY      (0.806)        Normalized Y of the near burn heap coals (pinned root = 0 motion).
 *   burnHeight     (0.806)        Normalized vertical span of the tall burn plume.
 *   burnAmpPx      (16.0)         Peak horizontal billow of the burn plume near its top, in scene px.
 *   noiseAmpPx     (4.5)          Secondary organic eddy amplitude in scene px (0 disables noise lookup).
 *   riseRate       (1.35)         Upward wave-travel rate (radians/sec at speed 1).
 *   heatShimmerPx  (1.8)          Subtle higher-frequency heat quiver right above the coals/censer root.
 *   sunBreath      (0.06)         Gentle luminance breathing as upper wisps catch morning sunlight.
 *   npm            (0)            Set automatically in _preRender: 1 for straight-alpha KTX2 pages.
 *   textureFrame   ([1,1,0,0])    Set automatically in _preRender: maps atlas UV <-> 0..1 mesh UV.
 *   clampFrame     ([0,0,1,1])    Set automatically in _preRender: half-texel-inset atlas frame bounds.
 */
class ShrineSmokeSamplerShader extends foundry.canvas.rendering.shaders.PrimaryBaseSamplerShader {

  /** @override */
  static classPluginName = null;

  /** @override */
  static pausable = false;

  /** @inheritdoc */
  static defaultUniforms = {
    ...super.defaultUniforms,
    time: 0,
    layerSize: [8192, 2048],
    splitX: 0.475,
    censerBaseY: 0.686,
    censerHeight: 0.18,
    censerAmpPx: 6.0,
    burnBaseY: 0.806,
    burnHeight: 0.806,
    burnAmpPx: 16.0,
    noiseAmpPx: 4.5,
    riseRate: 1.35,
    heatShimmerPx: 1.8,
    sunBreath: 0.06,
    npm: 0,
    textureFrame: [1, 1, 0, 0],
    clampFrame: [0, 0, 1, 1]
  };

  /**
   * Animation speed multiplier.
   * @type {number}
   */
  speed = 1.0;

  /** @protected */
  _textureID = -1;

  /** @protected */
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
    uniform vec2 layerSize;
    uniform float splitX;
    uniform float censerBaseY;
    uniform float censerHeight;
    uniform float censerAmpPx;
    uniform float burnBaseY;
    uniform float burnHeight;
    uniform float burnAmpPx;
    uniform float noiseAmpPx;
    uniform float riseRate;
    uniform float heatShimmerPx;
    uniform float sunBreath;
    uniform float npm;
    uniform vec4 textureFrame;
    uniform vec4 clampFrame;
    varying vec2 vMeshUvs;

    float smokeHash(in vec2 p) {
      p = fract(p * vec2(123.34, 456.21));
      p += dot(p, p + 45.32);
      return fract(p.x * p.y);
    }

    float smokeNoise(in vec2 p) {
      vec2 i = floor(p);
      vec2 f = fract(p);
      vec2 u = f * f * (3.0 - 2.0 * f);
      float a = smokeHash(i);
      float b = smokeHash(i + vec2(1.0, 0.0));
      float c = smokeHash(i + vec2(0.0, 1.0));
      float d = smokeHash(i + vec2(1.0, 1.0));
      return mix(mix(a, b, u.x), mix(c, d, u.x), u.y);
    }

    float smokeClip(in vec2 uv) {
      return step(3.5,
        step(clampFrame.x, uv.x) +
        step(clampFrame.y, uv.y) +
        step(uv.x, clampFrame.z) +
        step(uv.y, clampFrame.w));
    }

    vec4 _main() {
      // Smoothly select censer wisp (left of splitX) vs tall burn plume (right of splitX)
      float isBurn = smoothstep(splitX - 0.015, splitX + 0.015, vMeshUvs.x);
      float baseY  = mix(censerBaseY, burnBaseY, isBurn);
      float spanY  = max(mix(censerHeight, burnHeight, isBurn), 0.05);
      float ampPx  = mix(censerAmpPx, burnAmpPx, isBurn);

      // Height above this plume's physical origin: 0 at coals/bowl rim, 1 at top
      float h = clamp((baseY - vMeshUvs.y) / spanY, 0.0, 1.0);
      // Root pin: zero motion right at the source, smooth growth as smoke rises
      float rootPin = smoothstep(0.0, 0.14, h) * pow(max(h, 0.0), 0.65);

      // Upward-traveling coordinate (-t pushes crests toward increasing h = upward)
      float t = time * riseRate;
      float phaseShift = isBurn * 2.1;

      // Primary and secondary upward-rolling ribbon waves (incommensurate wavelengths)
      float w1 = sin((h * 8.2) - (t * 1.00) + phaseShift);
      float w2 = sin((h * 14.7) - (t * 1.53) + (vMeshUvs.x * 18.0) - phaseShift);
      float dxPx = ((w1 * 0.68) + (w2 * 0.32)) * ampPx * rootPin;

      // Gentle vertical stretch/billow so curls appear to roll upward continuously
      float dyPx = sin((h * 6.5) - (t * 0.85) + 1.1) * (ampPx * 0.22) * rootPin;

      // Optional 1-octave organic eddy noise advected upward and slightly left
      float eddy = 0.0;
      if ( noiseAmpPx > 0.001 ) {
        vec2 np = vec2(vMeshUvs.x * 26.0 + (t * 0.16), vMeshUvs.y * 10.0 + (t * 0.42));
        float n1 = smokeNoise(np) - 0.5;
        float n2 = smokeNoise(np * 2.03 + vec2(7.3, t * 0.31)) - 0.5;
        eddy = (n1 * 0.7 + n2 * 0.3) * 2.0;
        dxPx += eddy * noiseAmpPx * rootPin * mix(0.55, 1.0, isBurn);
        dyPx += n1 * (noiseAmpPx * 0.45) * rootPin;
      }

      // Subtle rising heat shimmer localized just above the coals and censer rim
      float heatZone = smoothstep(0.0, 0.06, h) * (1.0 - smoothstep(0.12, 0.34, h));
      float shimmer = sin((vMeshUvs.y * 120.0) + (time * 4.6) + (vMeshUvs.x * 40.0));
      dxPx += shimmer * heatShimmerPx * heatZone;

      vec2 displacedMeshUv = vMeshUvs + (vec2(dxPx, dyPx) / max(layerSize, vec2(1.0)));
      vec2 atlasUv = (displacedMeshUv / textureFrame.xy) + textureFrame.zw;

      float clip = smokeClip(atlasUv);
      vec4 tex = texture2D(sampler, clamp(atlasUv, clampFrame.xy, clampFrame.zw)) * clip;
      if ( npm > 0.5 ) tex.rgb *= tex.a;

      // Soft sunlit breathing along the upper wisps as they drift through morning air
      float breath = 1.0 + (sunBreath * smoothstep(0.25, 0.85, h) * sin((h * 5.0) - (t * 0.7) + (eddy * 1.5)));
      tex.rgb *= breath;

      return tex * tintAlpha;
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
    if ( !texture?._uvs ) {
      return super._preRender(mesh, renderer);
    }
    if ( (u.sampler !== texture) || (this._textureID !== texture._updateID) ) {
      this._textureID = texture._updateID;
      const uvs = texture._uvs.uvsFloat32;
      const x0 = uvs[0];
      const y0 = uvs[1];
      const x1 = uvs[4];
      const y1 = uvs[5];
      u.textureFrame[0] = 1 / (x1 - x0);
      u.textureFrame[1] = 1 / (y1 - y0);
      u.textureFrame[2] = x0;
      u.textureFrame[3] = y0;
      const padX = 0.5 / (texture.baseTexture.realWidth || 4096);
      const padY = 0.5 / (texture.baseTexture.realHeight || 4096);
      u.clampFrame[0] = Math.min(x0, x1) + padX;
      u.clampFrame[1] = Math.min(y0, y1) + padY;
      u.clampFrame[2] = Math.max(x0, x1) - padX;
      u.clampFrame[3] = Math.max(y0, y1) - padY;
    }
    u.npm = (texture.baseTexture.alphaMode === PIXI.ALPHA_MODES.NO_PREMULTIPLIED_ALPHA) ? 1 : 0;
    super._preRender(mesh, renderer);
  }
}

/**
 * SunShaftsGeometryShader — registered in ARS_SHADERS as "sun_shafts".
 *
 * Soft, slanted morning god rays pouring through a canopy opening from upper
 * right to lower left. Designed for SCREEN blending so warm golden light lifts
 * shadows and creates depth in the humid morning air without ever blowing out
 * the bright pale limestone shrine to flat white.
 *
 * Paste beside the other geometry shaders in ars-shaders.mjs and register:
 *   sun_shafts: SunShaftsGeometryShader
 *
 * GPU cost: 0 loops, 0 noise octaves — pure analytic sum of 5 incommensurate
 * oblique sine bands with slow canopy-dapple breathing. Virtually free even
 * across a 4900x2048 viewport.
 * Cheaper setting: already at minimum cost (analytic math only); lower strength
 * or disable the second foreground mesh on ultra-low-end GPUs.
 *
 * Uniforms (defaults):
 *   time          (0)                  Elapsed animation time in seconds (advanced in _preRender).
 *   color         ([1.0, 0.91, 0.68])  Warm morning sunlight RGB tint (0..1).
 *   strength      (0.20)               Overall brightness of the shafts.
 *   angle         (0.64)               Ray slant in radians clockwise from vertical (+ leans down-left).
 *   density       (5.5)                Number of broad beam groups across the mesh width.
 *   softness      (1.8)                Beam edge shaping exponent (higher = tighter, narrower shafts).
 *   shimmer       (0.26)               Depth of slow canopy-leaf breathing modulation (0..0.5).
 *   fadeStart     (0.38)               Normalized mesh Y where vertical downward fade begins.
 *   fadeEnd       (0.92)               Normalized mesh Y where shafts fade completely to zero.
 *   edgeFeather   (0.14)               Normalized horizontal fade at left/right polygon edges (no hard seam).
 */
class SunShaftsGeometryShader extends BaseGeometryShader {

  /** @inheritdoc */
  static defaultUniforms = {
    ...super.defaultUniforms,
    time: 0,
    color: [1.0, 0.91, 0.68],
    strength: 0.20,
    angle: 0.64,
    density: 5.5,
    softness: 1.8,
    shimmer: 0.26,
    fadeStart: 0.38,
    fadeEnd: 0.92,
    edgeFeather: 0.14
  };

  /**
   * Animation speed multiplier.
   * @type {number}
   */
  speed = 0.25;

  /** @override */
  static _fragmentShader = `
    uniform highp vec4 meshDimensions;
    uniform highp float time;
    uniform vec3 color;
    uniform float strength;
    uniform float angle;
    uniform float density;
    uniform float softness;
    uniform float shimmer;
    uniform float fadeStart;
    uniform float fadeEnd;
    uniform float edgeFeather;

    vec4 _main() {
      // Aspect-correct coordinates so ray angle is true in scene pixels
      float aspect = meshDimensions.z / max(meshDimensions.w, 1.0);
      vec2 p = vec2(vMeshCoord.x * aspect, vMeshCoord.y);

      // Project perpendicular to the sun-ray direction (upper-right -> lower-left for angle > 0)
      float ca = cos(angle);
      float sa = sin(angle);
      float u = (p.x * ca) + (p.y * sa);
      float along = (-p.x * sa) + (p.y * ca);

      float k = (density / max(aspect, 0.5)) * 6.2831853;

      // Five incommensurate shaft bands: broad canopy gaps + finer twig rays
      float b1 = 0.5 + 0.5 * sin((u * k * 0.73) + 0.4 + sin(time * 0.31) * 0.22);
      float b2 = 0.5 + 0.5 * sin((u * k * 1.19) + 2.1 - (time * 0.17));
      float b3 = 0.5 + 0.5 * sin((u * k * 2.07) + 4.3 + (time * 0.23));
      float b4 = 0.5 + 0.5 * sin((u * k * 3.31) + 1.2 - (time * 0.29));
      float rays = (b1 * 0.36) + (b2 * 0.30) + (b3 * 0.22) + (b4 * 0.12);
      rays = pow(clamp(rays, 0.0, 1.0), softness);

      // Slow organic canopy-leaf breathing along each shaft (well under 0.3 Hz)
      float breath = 1.0 - (shimmer * (0.5 + 0.5 * sin((u * k * 0.47) - (time * 0.55) + (along * 1.4))));
      rays *= breath;

      // Soft top entry, gentle downward attenuation (keeps token band clear), soft left/right edges
      float topFade = smoothstep(0.0, 0.08, vMeshCoord.y);
      float bottomFade = 1.0 - smoothstep(fadeStart, fadeEnd, vMeshCoord.y);
      float ef = max(edgeFeather, 0.001);
      float sideFade = smoothstep(0.0, ef, vMeshCoord.x) * smoothstep(0.0, ef, 1.0 - vMeshCoord.x);

      // Subtle atmospheric scatter slightly stronger near the upper canopy opening
      float scatter = (0.14 * (1.0 - vMeshCoord.y)) + (rays * 0.86);
      float intensity = scatter * strength * topFade * bottomFade * sideFade * vDepth;
      vec3 rgb = color * intensity;

      // Output premultiplied/screen-friendly color (works cleanly with SCREEN or ADD)
      return vec4(rgb, intensity) * tintAlpha;
    }
  `;

  /** @inheritDoc */
  _preRender(geoMesh, renderer) {
    this.uniforms.time += (canvas.app.ticker.elapsedMS / 1000) * this.speed;
    super._preRender(geoMesh, renderer);
  }
}

/**
 * EmberBedGeometryShader — registered in ARS_SHADERS as "ember_bed".
 *
 * Brings a smoldering brush heap to quiet life:
 *   1. Deep, slow breathing orange-red coal glow nestled inside the charred
 *      branches (all frequencies kept well below 0.7 Hz — smooth organic breath,
 *      never harsh strobe flicker).
 *   2. Sparse, tiny warm embers/sparks lifting gently upward and slightly left
 *      into the base of the smoke plume before cooling and winking out.
 *
 * Designed for ADD or SCREEN blending over a tight polygon sitting just in
 * front of occ-burn-near (-3.26, behind smoke -3.21) and occ-burn-far (-9.95).
 *
 * Paste beside the other geometry shaders in ars-shaders.mjs and register:
 *   ember_bed: EmberBedGeometryShader
 *
 * GPU cost: 1 small 2-octave value-noise lookup for coal pockets + a fixed
 * 6-spark loop (or fewer via sparkCount uniform). Because each polygon is only
 * ~500x400 scene px (~2% of the screen), total frame cost is negligible.
 * Cheaper setting: set sparkCount = 0 (breathing coal bed only, 0 loops).
 *
 * Uniforms (defaults):
 *   time           (0)                   Elapsed animation time in seconds (advanced in _preRender).
 *   coalCenter     ([0.52, 0.80])        Normalized mesh UV center of the smoldering coal bed.
 *   coalRadius     ([0.24, 0.11])        Normalized mesh UV X/Y ellipse radii of the coal bed.
 *   coalColor      ([1.0, 0.34, 0.06])   Deep ember orange-red RGB color.
 *   hotColor       ([1.0, 0.72, 0.24])   Peak coal core highlight RGB color.
 *   coalStrength   (0.55)                Brightness of the breathing coal bed.
 *   sparkColor     ([1.0, 0.58, 0.18])   Color of tiny rising ash-sparks.
 *   sparkStrength  (0.65)                Brightness of rising sparks (0 hides sparks).
 *   sparkCount     (6)                   Number of sparse rising spark slots (0..8).
 *   windDrift      (-0.18)               Horizontal drift per unit rise (- drifts left with smoke).
 */
class EmberBedGeometryShader extends BaseGeometryShader {

  /** @inheritdoc */
  static defaultUniforms = {
    ...super.defaultUniforms,
    time: 0,
    coalCenter: [0.52, 0.80],
    coalRadius: [0.24, 0.11],
    coalColor: [1.0, 0.34, 0.06],
    hotColor: [1.0, 0.72, 0.24],
    coalStrength: 0.55,
    sparkColor: [1.0, 0.58, 0.18],
    sparkStrength: 0.65,
    sparkCount: 6,
    windDrift: -0.18
  };

  /**
   * Animation speed multiplier.
   * @type {number}
   */
  speed = 0.55;

  /** @override */
  static _fragmentShader = `
    uniform highp vec4 meshDimensions;
    uniform highp float time;
    uniform vec2 coalCenter;
    uniform vec2 coalRadius;
    uniform vec3 coalColor;
    uniform vec3 hotColor;
    uniform float coalStrength;
    uniform vec3 sparkColor;
    uniform float sparkStrength;
    uniform float sparkCount;
    uniform float windDrift;

    float emberHash(in vec2 p) {
      p = fract(p * vec2(127.1, 311.7));
      p += dot(p, p + 19.19);
      return fract(p.x * p.y);
    }

    float emberNoise(in vec2 p) {
      vec2 i = floor(p);
      vec2 f = fract(p);
      vec2 u = f * f * (3.0 - 2.0 * f);
      return mix(
        mix(emberHash(i), emberHash(i + vec2(1.0, 0.0)), u.x),
        mix(emberHash(i + vec2(0.0, 1.0)), emberHash(i + vec2(1.0, 1.0)), u.x),
        u.y
      );
    }

    vec4 _main() {
      vec3 rgb = vec3(0.0);

      // 1. Slow breathing coal bed nestled inside the charred heap
      vec2 cd = (vMeshCoord - coalCenter) / max(coalRadius, vec2(0.01));
      float r2 = dot(cd, cd);
      if ( r2 < 2.25 ) {
        float envelope = exp(-r2 * 1.85);
        // 2-octave stationary coal-pocket texture so glow peaks in crevices between sticks
        vec2 cp = vMeshCoord * vec2(26.0, 18.0);
        float pockets = (emberNoise(cp) * 0.65) + (emberNoise(cp * 2.15 + vec2(4.2, 1.7)) * 0.35);
        float hotSpots = smoothstep(0.32, 0.82, pockets);

        // Slow organic breathing (under 0.6 Hz at speed 0.55)
        float b1 = 0.5 + 0.5 * sin((time * 1.45) + (pockets * 4.5));
        float b2 = 0.5 + 0.5 * sin((time * 2.35) + (vMeshCoord.x * 11.0) + 1.7);
        float breath = 0.45 + (0.35 * b1) + (0.20 * b2);

        float glow = envelope * (0.28 + 0.72 * hotSpots) * breath * coalStrength;
        vec3 col = mix(coalColor, hotColor, smoothstep(0.45, 0.92, hotSpots * breath));
        rgb += col * glow;
      }

      // 2. Sparse rising sparks lifting gently into the smoke base
      if ( (sparkStrength > 0.001) && (sparkCount > 0.5) ) {
        float aspect = meshDimensions.z / max(meshDimensions.w, 1.0);
        for ( int i = 0; i < 8; i++ ) {
          float fi = float(i);
          if ( fi >= sparkCount ) break;

          float seed = fi * 13.73 + 1.91;
          float period = 3.8 + (2.4 * emberHash(vec2(seed, 2.3)));
          float rawT = (time * 0.85) + (seed * 3.17);
          float cycle = floor(rawT / period);
          float life = fract(rawT / period); // 0 at coal bed -> 1 faded out above

          // Per-cycle random spawn point across the coal bed
          float rx = emberHash(vec2(seed, cycle + 11.1)) - 0.5;
          float ry = emberHash(vec2(seed + 5.7, cycle + 3.4)) - 0.5;
          float swayFreq = 3.2 + (2.5 * emberHash(vec2(seed + 2.1, cycle)));

          vec2 pos;
          pos.x = coalCenter.x + (rx * coalRadius.x * 1.35)
                + (windDrift * life * life)
                + (sin((life * swayFreq * 6.2831853) + seed) * 0.032 * life);
          pos.y = coalCenter.y + (ry * coalRadius.y * 0.6) - (life * 0.72);

          vec2 d = (vMeshCoord - pos) * vec2(aspect, 1.0);
          float dist = length(d);

          // Tiny crisp ember dot (~2-3 px) with soft micro-halo
          float dotRadius = mix(0.009, 0.004, life);
          float core = exp(-(dist * dist) / max(dotRadius * dotRadius, 1e-6));

          // Fade in quickly off the coals, cool and vanish smoothly as it rises
          float fade = smoothstep(0.0, 0.12, life) * (1.0 - smoothstep(0.42, 0.96, life));
          // Gentle slow glint as the tiny ash fleck tumbles
          float glint = 0.65 + (0.35 * sin((life * 9.0) + seed));
          vec3 sCol = mix(hotColor, sparkColor, smoothstep(0.0, 0.65, life));

          rgb += sCol * core * fade * glint * sparkStrength;
        }
      }

      // Soft polygon boundary safety fade
      float edge = smoothstep(0.0, 0.08, vMeshCoord.x)
                 * smoothstep(0.0, 0.08, 1.0 - vMeshCoord.x)
                 * smoothstep(0.0, 0.08, vMeshCoord.y)
                 * smoothstep(0.0, 0.06, 1.0 - vMeshCoord.y);

      rgb *= edge * vDepth;
      float alpha = clamp(max(rgb.r, max(rgb.g, rgb.b)), 0.0, 1.0);
      return vec4(rgb, alpha) * tintAlpha;
    }
  `;

  /** @inheritDoc */
  _preRender(geoMesh, renderer) {
    this.uniforms.time += (canvas.app.ticker.elapsedMS / 1000) * this.speed;
    super._preRender(geoMesh, renderer);
  }
}

/**
 * VistaFoliageSwaySamplerShader — registered in ARS_SHADERS as "leaf_sway".
 *
 * Side-view painterly foliage breathing and hanging-vine sway for KTX2-packed
 * vista layers ("near", "forest", "occ-fern-right", or optional cut-out vines
 * and banner strips). Unlike Ember's top-down TreeCanopySamplerShader, this
 * shader preserves the painter's original lighting (no circular zenith
 * spotlight), measures sway in exact scene pixels regardless of atlas packing,
 * clamps safely to the sprite's KTX2 frame, and premultiplies straight-alpha
 * pages (npm > 0.5) so leaf edges never acquire a pale rim.
 *
 * Paste beside the other sampler shaders in ars-shaders.mjs and register:
 *   foliage_sway: VistaFoliageSwaySamplerShader
 *
 * Anchor modes (uniform `mode`):
 *   0 — Split foreground frame ("near"): pixels above `splitY` are anchored at
 *       the top edge (y = 0) so overhanging canopy and long dangling lianas
 *       pendulum more strongly toward their hanging tips; pixels below `splitY`
 *       are anchored at the bottom edge (y = 1) so rooted foreground broadleaves
 *       sway most at their upper tips.
 *   1 — Bottom-rooted foliage ("forest", "occ-fern-right"): rigid at the bottom
 *       (trunks/stems stay planted below `rootHold`), gentle breathing sway
 *       growing smoothly upward into the crowns and fern tips.
 *   2 — Top-hanging strip (optional cut-out vines or banners): pinned at y = 0,
 *       pendulum sway growing smoothly downward toward y = 1.
 *
 * Atlas margin needed: at least (amplitudePx + 4) scene px of clear transparent
 * margin inside the sprite's atlas frame on non-canvas-border edges
 * (14 px for "near", 8 px for "forest", 10 px for "occ-fern-right").
 *
 * GPU cost: 0 loops, 0 noise octaves — 3 analytic sine waves + 1 texture read.
 * Extremely cheap even across full-width 8192x2048 vista layers.
 * Cheaper setting: already minimal; set secondaryAmp = 0 to drop 1 sine term.
 *
 * Uniforms (defaults):
 *   time           (0)            Elapsed animation time in seconds (advanced in _preRender).
 *   layerSize      ([8192, 2048]) Sprite dimensions in scene px.
 *   mode           (0)            Anchor mode: 0 = split frame, 1 = bottom-rooted, 2 = top-hanging.
 *   splitY         (0.55)         Normalized Y dividing top overhang from bottom leaves (mode 0)
 *                                 or trunk/stem base from swaying crown (mode 1).
 *   amplitudePx    (6.0)          Peak horizontal sway in scene pixels.
 *   verticalAmpPx  (1.5)          Subtle vertical lift/bob in scene pixels.
 *   freqX          (3.5)          Horizontal wave cycles across the sprite width (breaks robotic unison).
 *   freqY          (2.2)          Vertical phase ripple cycles across the sprite height.
 *   secondaryAmp   (0.30)         Ratio of finer, slightly faster leaf-tip flutter (0..0.5).
 *   npm            (0)            Set automatically in _preRender: 1 for straight-alpha KTX2 pages.
 *   textureFrame   ([1,1,0,0])    Set automatically in _preRender: atlas UV <-> 0..1 mesh UV mapping.
 *   clampFrame     ([0,0,1,1])    Set automatically in _preRender: half-texel-inset atlas frame bounds.
 */
class VistaFoliageSwaySamplerShader extends foundry.canvas.rendering.shaders.PrimaryBaseSamplerShader {

  /** @override */
  static classPluginName = null;

  /** @override */
  static pausable = false;

  /** @inheritdoc */
  static defaultUniforms = {
    ...super.defaultUniforms,
    time: 0,
    layerSize: [8192, 2048],
    mode: 0,
    splitY: 0.55,
    amplitudePx: 6.0,
    verticalAmpPx: 1.5,
    freqX: 3.5,
    freqY: 2.2,
    secondaryAmp: 0.30,
    npm: 0,
    textureFrame: [1, 1, 0, 0],
    clampFrame: [0, 0, 1, 1]
  };

  /**
   * Animation speed multiplier.
   * @type {number}
   */
  speed = 0.45;

  /** @protected */
  _textureID = -1;

  /** @protected */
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
    uniform vec2 layerSize;
    uniform float mode;
    uniform float splitY;
    uniform float amplitudePx;
    uniform float verticalAmpPx;
    uniform float freqX;
    uniform float freqY;
    uniform float secondaryAmp;
    uniform float npm;
    uniform vec4 textureFrame;
    uniform vec4 clampFrame;
    varying vec2 vMeshUvs;

    float foliageClip(in vec2 uv) {
      return step(3.5,
        step(clampFrame.x, uv.x) +
        step(clampFrame.y, uv.y) +
        step(uv.x, clampFrame.z) +
        step(uv.y, clampFrame.w));
    }

    vec4 _main() {
      float weight;
      if ( mode < 0.5 ) {
        // Split frame: top canopy & hanging vines anchored at y=0, bottom broadleaves anchored at y=1
        float topWeight = smoothstep(0.02, splitY, vMeshUvs.y);
        float botWeight = smoothstep(0.98, splitY, vMeshUvs.y);
        weight = (vMeshUvs.y < splitY) ? topWeight : botWeight;
        weight = pow(clamp(weight, 0.0, 1.0), 1.35);
      } else if ( mode < 1.5 ) {
        // Bottom-rooted forest or fern: trunks/roots below splitY stay planted, upper crowns breathe
        weight = smoothstep(splitY + 0.18, 0.08, vMeshUvs.y);
        weight = pow(clamp(weight, 0.0, 1.0), 1.25);
      } else {
        // Top-hanging vines or banners: pinned at y=0, free at y=1
        weight = pow(smoothstep(0.0, 1.0, vMeshUvs.y), 1.35);
      }

      // Lazy primary tropical breath + gentle secondary leaf flutter (incommensurate rates)
      float px = vMeshUvs.x * freqX * 6.2831853;
      float py = vMeshUvs.y * freqY * 6.2831853;
      float w1 = sin((time * 0.72) + px + (py * 0.45));
      float w2 = sin((time * 1.27) - (px * 1.63) + (py * 1.35) + 1.9);
      float wv = cos((time * 0.61) + (px * 1.15) - (py * 0.7) + 0.8);

      float dxPx = ((w1 * (1.0 - secondaryAmp)) + (w2 * secondaryAmp)) * amplitudePx * weight;
      float dyPx = wv * verticalAmpPx * weight;

      vec2 displacedMeshUv = vMeshUvs + (vec2(dxPx, dyPx) / max(layerSize, vec2(1.0)));
      vec2 atlasUv = (displacedMeshUv / textureFrame.xy) + textureFrame.zw;

      float clip = foliageClip(atlasUv);
      vec4 tex = texture2D(sampler, clamp(atlasUv, clampFrame.xy, clampFrame.zw)) * clip;
      if ( npm > 0.5 ) tex.rgb *= tex.a;

      return tex * tintAlpha;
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
    if ( !texture?._uvs ) {
      return super._preRender(mesh, renderer);
    }
    if ( (u.sampler !== texture) || (this._textureID !== texture._updateID) ) {
      this._textureID = texture._updateID;
      const uvs = texture._uvs.uvsFloat32;
      const x0 = uvs[0];
      const y0 = uvs[1];
      const x1 = uvs[4];
      const y1 = uvs[5];
      u.textureFrame[0] = 1 / (x1 - x0);
      u.textureFrame[1] = 1 / (y1 - y0);
      u.textureFrame[2] = x0;
      u.textureFrame[3] = y0;
      const padX = 0.5 / (texture.baseTexture.realWidth || 4096);
      const padY = 0.5 / (texture.baseTexture.realHeight || 4096);
      u.clampFrame[0] = Math.min(x0, x1) + padX;
      u.clampFrame[1] = Math.min(y0, y1) + padY;
      u.clampFrame[2] = Math.max(x0, x1) - padX;
      u.clampFrame[3] = Math.max(y0, y1) - padY;
    }
    u.npm = (texture.baseTexture.alphaMode === PIXI.ALPHA_MODES.NO_PREMULTIPLIED_ALPHA) ? 1 : 0;
    super._preRender(mesh, renderer);
  }
}

/**
 * JungleMistGeometryShader — registered in ARS_SHADERS as "jungle_mist".
 *
 * A thin, humid morning mist veil drifting lazily along the jungle tree line
 * between the background "forest" layer (-60) and the foreground "slice" (-30).
 * Sitting behind the ground slice keeps player tokens and the bright pale
 * shrine completely crisp while pushing the dark jungle backdrop into true
 * atmospheric depth.
 *
 * Designed for NORMAL (premultiplied alpha) blending so mist softly lowers
 * contrast in the deep jungle shadows instead of glowing neon.
 *
 * Paste beside the other geometry shaders in ars-shaders.mjs and register:
 *   jungle_mist: JungleMistGeometryShader
 *
 * GPU cost: 2 value-noise lookups (2 octaves, or 1 octave when detail = 0),
 * 0 loops. Very light across a 4900px viewport.
 * Cheaper setting: set detail = 0 (single-octave mist, half the noise cost).
 *
 * Uniforms (defaults):
 *   time         (0)                   Elapsed animation time in seconds (advanced in _preRender).
 *   coolColor    ([0.62, 0.76, 0.75])  Shaded humid teal-grey mist RGB in deep jungle trunks.
 *   warmColor    ([0.92, 0.88, 0.74])  Sun-warmed morning mist RGB near the clearing sky gap.
 *   sunCenterX   (0.50)                Normalized mesh X where morning sunlight warms the mist most.
 *   sunSpreadX   (0.28)                Normalized horizontal half-width of the sun-warmed zone.
 *   strength     (0.18)                Maximum opacity of the mist veil (keep under 0.25).
 *   scaleX       (5.0)                 Horizontal wisp frequency across the mesh width.
 *   scaleY       (2.2)                 Vertical wisp frequency across the mesh height.
 *   driftX       (-0.028)              Horizontal mist drift rate (- drifts left with the smoke).
 *   driftY       (-0.008)              Subtle upward humidity rise rate.
 *   bandPeak     (0.56)                Normalized mesh Y where mist density peaks.
 *   detail       (0.38)                Weight of the second noise octave (0 disables octave 2).
 *   edgeFeather  (0.04)                Normalized horizontal fade at left/right polygon edges.
 */
class JungleMistGeometryShader extends BaseGeometryShader {

  /** @inheritdoc */
  static defaultUniforms = {
    ...super.defaultUniforms,
    time: 0,
    coolColor: [0.62, 0.76, 0.75],
    warmColor: [0.92, 0.88, 0.74],
    sunCenterX: 0.50,
    sunSpreadX: 0.28,
    strength: 0.18,
    scaleX: 5.0,
    scaleY: 2.2,
    driftX: -0.028,
    driftY: -0.008,
    bandPeak: 0.56,
    detail: 0.38,
    edgeFeather: 0.04
  };

  /**
   * Animation speed multiplier.
   * @type {number}
   */
  speed = 0.35;

  /** @override */
  static _fragmentShader = `
    uniform highp float time;
    uniform vec3 coolColor;
    uniform vec3 warmColor;
    uniform float sunCenterX;
    uniform float sunSpreadX;
    uniform float strength;
    uniform float scaleX;
    uniform float scaleY;
    uniform float driftX;
    uniform float driftY;
    uniform float bandPeak;
    uniform float detail;
    uniform float edgeFeather;

    float mistHash(in vec2 p) {
      p = fract(p * vec2(127.1, 311.7));
      p += dot(p, p + 34.23);
      return fract(p.x * p.y);
    }

    float mistNoise(in vec2 p) {
      vec2 i = floor(p);
      vec2 f = fract(p);
      vec2 u = f * f * (3.0 - 2.0 * f);
      return mix(
        mix(mistHash(i), mistHash(i + vec2(1.0, 0.0)), u.x),
        mix(mistHash(i + vec2(0.0, 1.0)), mistHash(i + vec2(1.0, 1.0)), u.x),
        u.y
      );
    }

    vec4 _main() {
      // Base mist layer drifting gently leftward (matching painted smoke wind)
      vec2 uv1 = vec2(
        (vMeshCoord.x * scaleX) - (time * driftX),
        (vMeshCoord.y * scaleY) - (time * driftY)
      );
      float n = mistNoise(uv1);

      // Optional second softer octave at rotated/offset scale for organic wisps
      if ( detail > 0.001 ) {
        vec2 uv2 = vec2(
          (vMeshCoord.x * scaleX * 2.13) - (time * driftX * 1.45) + 4.7,
          (vMeshCoord.y * scaleY * 1.87) - (time * driftY * 1.30) + 1.9
        );
        n = mix(n, mistNoise(uv2), detail);
      }

      // Shape noise into soft drifting ribbons rather than flat gray haze
      float wisp = smoothstep(0.24, 0.84, n);

      // Vertical bell envelope peaking along the jungle floor/mid-trunks
      float topFade = smoothstep(0.0, max(bandPeak, 0.05), vMeshCoord.y);
      float botFade = 1.0 - smoothstep(bandPeak, 1.0, vMeshCoord.y);
      float vertEnv = pow(clamp(topFade * botFade, 0.0, 1.0), 0.75);

      float ef = max(edgeFeather, 0.001);
      float sideEnv = smoothstep(0.0, ef, vMeshCoord.x) * smoothstep(0.0, ef, 1.0 - vMeshCoord.x);

      // Warm the mist where morning sunlight filters through the central canopy gap
      float sx = (vMeshCoord.x - sunCenterX) / max(sunSpreadX, 0.05);
      float sunBias = exp(-0.5 * sx * sx) * (1.0 - (0.35 * vMeshCoord.y));
      vec3 col = mix(coolColor, warmColor, clamp(sunBias, 0.0, 1.0));

      float alpha = clamp(wisp * vertEnv * sideEnv * strength * vDepth, 0.0, 1.0);
      // Premultiplied RGBA for Pixi NORMAL blending
      return vec4(col * alpha, alpha) * tintAlpha;
    }
  `;

  /** @inheritDoc */
  _preRender(geoMesh, renderer) {
    this.uniforms.time += (canvas.app.ticker.elapsedMS / 1000) * this.speed;
    super._preRender(geoMesh, renderer);
  }
}

/**
 * VistaSkyDriftSamplerShader — registered in ARS_SHADERS as "sky_drift".
 *
 * Gives life to a painted full-bleed vista sky ("sky" layer, elevation -100,
 * drift 0.35) without breaking its Codex Borgia scroll-cloud brushwork or
 * exposing atlas edges:
 *   1. Ultra-slow, silky thermal curl drift inside the sprite's KTX2 atlas
 *      frame so the painted clouds and morning haze gently breathe and shift.
 *   2. Soft, barely perceptible golden morning sun-breath radiating from the
 *      upper-right sun direction where the sky gap opens behind the shrine.
 *
 * Mount directly on the "sky" sprite so the effect drifts in lockstep with
 * sky's parallax (drift: 0.35).
 *
 * Paste beside the other sampler shaders in ars-shaders.mjs and register:
 *   sky_drift: VistaSkyDriftSamplerShader
 *
 * Atlas safety: clamps displaced UVs inside a half-texel-inset clampFrame so
 * no neighbor sprite in the KTX2 atlas can ever bleed in. Because "sky" is
 * opaque and its left/right edges are hidden behind "forest", 0 px of extra
 * transparent margin is required.
 *
 * GPU cost: 0 loops, 0 noise octaves — 2 analytic sine curls + 1 radial sun
 * term + 1 texture sample. Virtually free.
 * Cheaper setting: already at minimum cost.
 *
 * Uniforms (defaults):
 *   time          (0)                   Elapsed animation time in seconds (advanced in _preRender).
 *   layerSize     ([8192, 2048])        Sprite dimensions in scene px.
 *   swayPx        (12.0)                Peak horizontal cloud thermal curl in scene px.
 *   vertSwayPx    (3.5)                 Peak vertical cloud swell in scene px.
 *   sunCenter     ([0.56, 0.08])        Normalized sky UV of the morning sky-gap glow center.
 *   sunRadius     (0.28)                Normalized horizontal radius of the warm sun-breath halo.
 *   sunTint       ([1.0, 0.93, 0.76])   Warm morning sunlight RGB tint.
 *   sunPulse      (0.055)               Peak fractional luminance breath in the sky opening (0..0.15).
 *   npm           (0)                   Set automatically in _preRender: 1 for straight-alpha KTX2 pages.
 *   textureFrame  ([1,1,0,0])           Set automatically in _preRender: atlas UV <-> 0..1 mesh UV.
 *   clampFrame    ([0,0,1,1])           Set automatically in _preRender: half-texel-inset atlas frame.
 */
class VistaSkyDriftSamplerShader extends foundry.canvas.rendering.shaders.PrimaryBaseSamplerShader {

  /** @override */
  static classPluginName = null;

  /** @override */
  static pausable = false;

  /** @inheritdoc */
  static defaultUniforms = {
    ...super.defaultUniforms,
    time: 0,
    layerSize: [8192, 2048],
    swayPx: 12.0,
    vertSwayPx: 3.5,
    sunCenter: [0.56, 0.08],
    sunRadius: 0.28,
    sunTint: [1.0, 0.93, 0.76],
    sunPulse: 0.055,
    npm: 0,
    textureFrame: [1, 1, 0, 0],
    clampFrame: [0, 0, 1, 1]
  };

  /**
   * Animation speed multiplier.
   * @type {number}
   */
  speed = 0.22;

  /** @protected */
  _textureID = -1;

  /** @protected */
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
    uniform vec2 layerSize;
    uniform float swayPx;
    uniform float vertSwayPx;
    uniform vec2 sunCenter;
    uniform float sunRadius;
    uniform vec3 sunTint;
    uniform float sunPulse;
    uniform float npm;
    uniform vec4 textureFrame;
    uniform vec4 clampFrame;
    varying vec2 vMeshUvs;

    vec4 _main() {
      // Pin displacement smoothly toward 0 near the outer sky boundaries so it never stretches edges
      float edgePin = smoothstep(0.0, 0.08, vMeshUvs.x)
                    * smoothstep(0.0, 0.08, 1.0 - vMeshUvs.x)
                    * smoothstep(0.0, 0.06, 1.0 - vMeshUvs.y);

      // Slow thermal curl across the painted scroll clouds
      float dxPx = (
        (sin((vMeshUvs.y * 7.5) + (time * 0.42) + (vMeshUvs.x * 6.0)) * 0.65) +
        (sin((vMeshUvs.y * 13.0) - (time * 0.29) + (vMeshUvs.x * 11.5)) * 0.35)
      ) * swayPx * edgePin;

      float dyPx = sin((vMeshUvs.x * 9.5) + (time * 0.34) - (vMeshUvs.y * 5.0)) * vertSwayPx * edgePin;

      vec2 meshUv = vMeshUvs + (vec2(dxPx, dyPx) / max(layerSize, vec2(1.0)));
      vec2 atlasUv = clamp((meshUv / textureFrame.xy) + textureFrame.zw, clampFrame.xy, clampFrame.zw);

      vec4 tex = texture2D(sampler, atlasUv);
      if ( npm > 0.5 ) tex.rgb *= tex.a;

      // Subtle slow morning sun-glow breathing in the sky opening (16s+ cycle)
      vec2 d = (vMeshUvs - sunCenter) / vec2(max(sunRadius, 0.05), max(sunRadius * 1.8, 0.05));
      float halo = exp(-0.5 * dot(d, d));
      float pulse = 0.5 + 0.5 * sin(time * 0.38);
      vec3 lift = sunTint * (halo * pulse * sunPulse * tex.a);
      // Soft shoulder prevents clipping bright cream clouds to flat white
      tex.rgb = tex.rgb + (lift * (1.0 - (tex.rgb * 0.72)));

      return tex * tintAlpha;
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
    if ( !texture?._uvs ) {
      return super._preRender(mesh, renderer);
    }
    if ( (u.sampler !== texture) || (this._textureID !== texture._updateID) ) {
      this._textureID = texture._updateID;
      const uvs = texture._uvs.uvsFloat32;
      const x0 = uvs[0];
      const y0 = uvs[1];
      const x1 = uvs[4];
      const y1 = uvs[5];
      u.textureFrame[0] = 1 / (x1 - x0);
      u.textureFrame[1] = 1 / (y1 - y0);
      u.textureFrame[2] = x0;
      u.textureFrame[3] = y0;
      const padX = 0.5 / (texture.baseTexture.realWidth || 4096);
      const padY = 0.5 / (texture.baseTexture.realHeight || 4096);
      u.clampFrame[0] = Math.min(x0, x1) + padX;
      u.clampFrame[1] = Math.min(y0, y1) + padY;
      u.clampFrame[2] = Math.max(x0, x1) - padX;
      u.clampFrame[3] = Math.max(y0, y1) - padY;
    }
    u.npm = (texture.baseTexture.alphaMode === PIXI.ALPHA_MODES.NO_PREMULTIPLIED_ALPHA) ? 1 : 0;
    super._preRender(mesh, renderer);
  }
}

/**
 * CanopyDappleGeometryShader — registered in ARS_SHADERS as "canopy_dapple".
 *
 * Subtle, slow-drifting dappled leaf shadows projected across the sunlit
 * clearing floor as unseen high canopy boughs shift in the morning air.
 * Placed at elevation -28 (just in front of "slice" at -30, and strictly
 * behind all player tokens -25..0 and all 14 cut-out occluders -14.3..+1),
 * so dappled light plays across the painted grass and dirt trail without ever
 * dimming player tokens or touching the bright pale limestone shrine.
 *
 * Designed for MULTIPLY blending. In PixiJS premultiplied MULTIPLY
 * (blendFunc DST_COLOR, ONE_MINUS_SRC_ALPHA), outputting premultiplied
 * vec4(shadowColor * a, a) yields dstRGB * mix(1.0, shadowColor, a), leaving
 * zero-alpha regions 100% untouched.
 *
 * Paste beside the other geometry shaders in ars-shaders.mjs and register:
 *   canopy_dapple: CanopyDappleGeometryShader
 *
 * GPU cost: 2 value-noise lookups (2 octaves, or 1 when detail = 0), 0 loops.
 * Very light — only covers the lower ground strip (y 1340..2048).
 * Cheaper setting: set detail = 0 (single octave) or omit this mesh entirely.
 *
 * Uniforms (defaults):
 *   time         (0)                   Elapsed animation time in seconds (advanced in _preRender).
 *   shadowColor  ([0.52, 0.56, 0.74])  Cool blue-violet shadow RGB matching the painted ground shadows.
 *   strength     (0.18)                Max shadow modulation depth (keep 0.14..0.24 for subtle realism).
 *   scaleX       (5.5)                 Horizontal dapple patch frequency across the mesh width.
 *   scaleY       (3.2)                 Vertical dapple patch frequency across the mesh height.
 *   shear        (0.55)                Diagonal slant aligning dapple patches with upper-right sunlight.
 *   swayAmount   (0.18)                Amplitude of slow canopy wind sway in noise-space units.
 *   detail       (0.35)                Weight of the second leaf-dapple octave (0 disables octave 2).
 *   edgeFeather  (0.10)                Normalized edge fade on all 4 sides so no polygon border shows.
 */
class CanopyDappleGeometryShader extends BaseGeometryShader {

  /** @inheritdoc */
  static defaultUniforms = {
    ...super.defaultUniforms,
    time: 0,
    shadowColor: [0.52, 0.56, 0.74],
    strength: 0.18,
    scaleX: 5.5,
    scaleY: 3.2,
    shear: 0.55,
    swayAmount: 0.18,
    detail: 0.35,
    edgeFeather: 0.10
  };

  /**
   * Animation speed multiplier.
   * @type {number}
   */
  speed = 0.16;

  /** @override */
  static _fragmentShader = `
    uniform highp float time;
    uniform vec3 shadowColor;
    uniform float strength;
    uniform float scaleX;
    uniform float scaleY;
    uniform float shear;
    uniform float swayAmount;
    uniform float detail;
    uniform float edgeFeather;

    float dappleHash(in vec2 p) {
      p = fract(p * vec2(123.34, 456.21));
      p += dot(p, p + 29.17);
      return fract(p.x * p.y);
    }

    float dappleNoise(in vec2 p) {
      vec2 i = floor(p);
      vec2 f = fract(p);
      vec2 u = f * f * (3.0 - 2.0 * f);
      return mix(
        mix(dappleHash(i), dappleHash(i + vec2(1.0, 0.0)), u.x),
        mix(dappleHash(i + vec2(0.0, 1.0)), dappleHash(i + vec2(1.0, 1.0)), u.x),
        u.y
      );
    }

    vec4 _main() {
      // Shear along the morning sun angle (upper-right -> lower-left)
      vec2 baseUv = vec2(
        (vMeshCoord.x * scaleX) + (vMeshCoord.y * scaleY * shear),
        vMeshCoord.y * scaleY
      );

      // Slow oscillating sway (branches sway back and forth rather than marching forever)
      vec2 sway = vec2(
        sin((time * 0.85) + (vMeshCoord.y * 2.2)) * swayAmount,
        cos((time * 0.63) + (vMeshCoord.x * 3.1)) * (swayAmount * 0.55)
      );

      float n = dappleNoise(baseUv + sway);
      if ( detail > 0.001 ) {
        vec2 sway2 = vec2(
          sin((time * 1.37) - (vMeshCoord.x * 4.0) + 1.5) * (swayAmount * 0.7),
          cos((time * 1.11) + (vMeshCoord.y * 3.0)) * (swayAmount * 0.45)
        );
        n = mix(n, dappleNoise((baseUv * 2.25) + sway2 + vec2(6.1, 3.3)), detail);
      }

      float patchMask = smoothstep(0.36, 0.78, n);

      float ef = max(edgeFeather, 0.001);
      float fade = smoothstep(0.0, ef, vMeshCoord.x)
                 * smoothstep(0.0, ef, 1.0 - vMeshCoord.x)
                 * smoothstep(0.0, ef * 1.4, vMeshCoord.y)
                 * smoothstep(0.0, ef * 0.6, 1.0 - vMeshCoord.y);

      float a = clamp(patchMask * fade * strength * vDepth, 0.0, 1.0);
      // Premultiplied output for Pixi MULTIPLY: dst * (shadowColor * a + (1 - a))
      return vec4(shadowColor * a, a) * tintAlpha;
    }
  `;

  /** @inheritDoc */
  _preRender(geoMesh, renderer) {
    this.uniforms.time += (canvas.app.ticker.elapsedMS / 1000) * this.speed;
    super._preRender(geoMesh, renderer);
  }
}

/**
 * MorningGradeGeometryShader — registered in ARS_SHADERS as "morning_grade".
 *
 * A feather-light whole-view finishing pass drawn above the near frame
 * (elevation +20, polygons: "sceneRect", blendMode: "SCREEN"). Rather than
 * applying heavy film grain or dark vignette (which would fight the painter's
 * impasto brushwork and already-dark foreground leaf frame), this pass adds a
 * barely perceptible warm morning-air sun veil radiating from the off-screen
 * upper-right sun — uniting the drifting sky, forest, clearing, smoke, and near
 * frame into one shared atmosphere — while cutting cleanly to 0.0 before the
 * token walking band (rows 1440..2030) so player tokens stay 100% crisp.
 *
 * Paste beside the other geometry shaders in ars-shaders.mjs and register:
 *   morning_grade: MorningGradeGeometryShader
 *
 * GPU cost: 0 loops, 0 noise octaves — pure smooth radial distance + 1 slow
 * sine breath. Practically zero GPU overhead.
 * Cheaper setting: already at minimum cost; omit mesh if no finishing pass is
 * desired.
 *
 * Uniforms (defaults):
 *   time            (0)                   Elapsed animation time in seconds (advanced in _preRender).
 *   sunPos          ([0.72, -0.08])       Normalized scene UV of the off-screen upper-right sun.
 *   sunRadii        ([0.48, 0.72])        Normalized X/Y spread of the warm upper-air veil.
 *   sunColor        ([1.0, 0.89, 0.64])   Warm morning sunlight RGB tint.
 *   bloomStrength   (0.065)               Peak screen-blend strength in the upper right (keep <= 0.09).
 *   breathAmount    (0.18)                Fractional slow breathing depth of the morning haze.
 *   groundCutStart  (0.46)                Normalized scene Y where downward fade starts (~row 940).
 *   groundCutEnd    (0.69)                Normalized scene Y where veil reaches 0.0 (~row 1413, above tokens).
 */
class MorningGradeGeometryShader extends BaseGeometryShader {

  /** @inheritdoc */
  static defaultUniforms = {
    ...super.defaultUniforms,
    time: 0,
    sunPos: [0.72, -0.08],
    sunRadii: [0.48, 0.72],
    sunColor: [1.0, 0.89, 0.64],
    bloomStrength: 0.065,
    breathAmount: 0.18,
    groundCutStart: 0.46,
    groundCutEnd: 0.69
  };

  /**
   * Animation speed multiplier.
   * @type {number}
   */
  speed = 0.18;

  /** @override */
  static _fragmentShader = `
    uniform highp float time;
    uniform vec2 sunPos;
    uniform vec2 sunRadii;
    uniform vec3 sunColor;
    uniform float bloomStrength;
    uniform float breathAmount;
    uniform float groundCutStart;
    uniform float groundCutEnd;

    vec4 _main() {
      vec2 d = (vSceneCoord - sunPos) / max(sunRadii, vec2(0.05));
      float glow = exp(-0.5 * dot(d, d));

      // Fade completely to 0 above row 1440 so the token walking band is 100% unaffected
      float airMask = 1.0 - smoothstep(groundCutStart, groundCutEnd, vSceneCoord.y);

      // Imperceptibly slow ~20-second morning air breath
      float breath = 1.0 - (breathAmount * (0.5 + 0.5 * sin(time * 0.31)));

      float intensity = clamp(glow * airMask * breath * bloomStrength * vDepth, 0.0, 1.0);
      vec3 rgb = sunColor * intensity;
      return vec4(rgb, intensity) * tintAlpha;
    }
  `;

  /** @inheritDoc */
  _preRender(geoMesh, renderer) {
    this.uniforms.time += (canvas.app.ticker.elapsedMS / 1000) * this.speed;
    super._preRender(geoMesh, renderer);
  }
}

Object.assign(ARS_SHADERS, {
  shrine_smoke: ShrineSmokeSamplerShader,
  sun_shafts: SunShaftsGeometryShader,
  ember_bed: EmberBedGeometryShader,
  leaf_sway: VistaFoliageSwaySamplerShader,
  jungle_mist: JungleMistGeometryShader,
  sky_drift: VistaSkyDriftSamplerShader,
  canopy_dapple: CanopyDappleGeometryShader,
  morning_grade: MorningGradeGeometryShader
});
