/**
 * The effects foundation of Foundry VistaBuilder: what a shader effect stands on, the registry of effects by name,
 * and the applier that puts them on a scene from its flags.
 *
 * Our own code, written for the public module (2026-12-01). In the private module this file's place is taken by
 * one that holds another party's licensed classes; none of that is here and none of it was read to write this.
 * What this file must provide was taken only from the files that use it (fx-motes.mjs, fx-shrine.mjs,
 * fx-waterfall.mjs and the vista manager), which are ours:
 *
 *   BaseGeometryShader   an effect drawn over a polygon. A subclass gives `static _fragmentShader`, GLSL that
 *                        (ES 3.00: `texture()`, not `texture2D()`) that declares its own uniforms and defines
 *                        `vec4 _main()`, and `static defaultUniforms`
 *                        spread from `super.defaultUniforms`. Its GLSL may use
 *                          vMeshCoord    0..1 across the polygon's bounding box
 *                          vSceneCoord   0..1 across the scene
 *                          vScreenCoord  0..1 across the screen, y down
 *                          vDepth        1 where the effect shows (kept for effects that multiply by it)
 *                          tintAlpha     the mesh's tint and alpha, premultiplied
 *                          meshDimensions  when it declares `uniform highp vec4 meshDimensions`: the bounding
 *                                          box in scene px, xy its corner, zw its size
 *                        and it advances its own `time` in `_preRender(mesh, renderer)`, then calls super.
 *   VistaGLSL.HASH       GLSL: `vec2 hashVec2To2D(vec2)`, two numbers 0..1 from a point
 *   PolygonGeometry      triangles for polygons with holes, in scene px
 *   GeometryMesh         a polygon geometry drawn with one of those shaders, sorted by elevation like a tile
 *   ARS_SHADERS          effect name -> class; an effect file adds its own with Object.assign
 *
 * The applier reads scene.flags["vistabuilder-fx"]:
 *   tiles:   { <tileId>: {shader, speed, uniforms} }             a tile drawn with a sampler effect
 *   meshes:  [ {shader, polygons | "sceneRect", elevation, sort, sortLayer, blendMode, speed, uniforms,
 *               band, bandDepths, sheets, source, sourceRect} ]   an effect over a polygon
 *   patches: [ {name, spritesheets, frames, x, y, width, height, fps, elevation, sort, alpha} ]
 *                                                                 a frame sequence played in place on the map
 * The flags are in their own namespace because any flag under the module's id makes a scene a vista.
 */

const MODULE = "foundry-vistabuilder";
const FX = "vistabuilder-fx";

/* -------------------------------------------- */
/*  GLSL shared by effects                      */
/* -------------------------------------------- */

const VistaGLSL = {
  /** Two numbers 0..1 from a point: the same point always gives the same two. */
  HASH: `
    vec2 hashVec2To2D(in vec2 p) {
      vec2 q = vec2(dot(p, vec2(127.1, 311.7)), dot(p, vec2(269.5, 183.3)));
      return fract(sin(q) * 43758.5453123);
    }
  `
};

/* -------------------------------------------- */
/*  Polygons as triangles                       */
/* -------------------------------------------- */

class PolygonGeometry extends PIXI.Geometry {

  /**
   * @param {object} options
   * @param {{points: number[]|{x: number, y: number}[], holes?: Array}[]} options.polygons  each in scene px;
   *        points flat [x0, y0, x1, y1, ...] or as {x, y}; holes are polygons cut out of it
   */
  constructor({polygons = []} = {}) {
    super();
    const flat = list => (typeof list[0] === "number") ? [...list] : list.flatMap(p => [p.x, p.y]);
    const positions = [];
    const indices = [];
    let minX = Infinity;
    let minY = Infinity;
    let maxX = -Infinity;
    let maxY = -Infinity;
    for ( const polygon of polygons ) {
      const outline = flat(polygon.points ?? polygon);
      const coords = [...outline];
      const holeStarts = [];
      for ( const hole of (polygon.holes ?? []) ) {
        holeStarts.push(coords.length / 2);
        coords.push(...flat(hole.points ?? hole));
      }
      const first = positions.length / 2;
      const triangles = PIXI.utils.earcut(coords, holeStarts.length ? holeStarts : null, 2);
      positions.push(...coords);
      for ( const i of triangles ) {
        indices.push(first + i);
      }
      for ( let i = 0; i < outline.length; i += 2 ) {
        minX = Math.min(minX, outline[i]);
        maxX = Math.max(maxX, outline[i]);
        minY = Math.min(minY, outline[i + 1]);
        maxY = Math.max(maxY, outline[i + 1]);
      }
    }
    if ( !positions.length ) {
      minX = minY = 0;
      maxX = maxY = 1;
    }
    /** The bounding box in scene px: [x, y, width, height]. */
    this.bounds = [minX, minY, Math.max(maxX - minX, 1), Math.max(maxY - minY, 1)];
    this.addAttribute("aVertexPosition", new Float32Array(positions), 2);
    const big = (positions.length / 2) > 65535;
    this.addIndex(big ? new Uint32Array(indices) : new Uint16Array(indices));
  }

  /** The whole scene (inside its padding) as one polygon. */
  static getSceneRectPolygon() {
    const r = canvas.dimensions.sceneRect;
    return [{points: [r.x, r.y, r.x + r.width, r.y, r.x + r.width, r.y + r.height, r.x, r.y + r.height], holes: []}];
  }
}

/* -------------------------------------------- */
/*  The base of an effect over a polygon        */
/* -------------------------------------------- */

class BaseGeometryShader extends PIXI.Shader {

  /** The vertex shader of every polygon effect: scene px in, the coordinates an effect may use out. */
  static vertexShader = `#version 300 es
    precision highp float;
    in vec2 aVertexPosition;
    uniform mat3 projectionMatrix;
    uniform mat3 translationMatrix;
    uniform highp vec4 meshDimensions;
    uniform highp vec4 sceneDimensions;
    out vec2 vMeshCoord;
    out vec2 vSceneCoord;
    out vec2 vScreenCoord;
    out float vDepth;

    void main() {
      vec3 clip = projectionMatrix * translationMatrix * vec3(aVertexPosition, 1.0);
      gl_Position = vec4(clip.xy, 0.0, 1.0);
      vMeshCoord = (aVertexPosition - meshDimensions.xy) / meshDimensions.zw;
      vSceneCoord = (aVertexPosition - sceneDimensions.xy) / sceneDimensions.zw;
      vScreenCoord = vec2(0.5 + (clip.x * 0.5), 0.5 - (clip.y * 0.5));
      vDepth = 1.0;
    }
  `;

  /** A subclass's GLSL: its uniforms and `vec4 _main()`. */
  static _fragmentShader = `
    vec4 _main() {
      return vec4(0.0);
    }
  `;

  /** The whole fragment shader: what every effect may use, then the subclass's own. */
  static get fragmentShader() {
    return `#version 300 es
      precision highp float;
      in vec2 vMeshCoord;
      in vec2 vSceneCoord;
      in vec2 vScreenCoord;
      in float vDepth;
      uniform vec4 tintAlpha;
      out vec4 vbFragColor;
      ${this._fragmentShader}
      void main() {
        vbFragColor = _main();
      }
    `;
  }

  /** Uniforms every polygon effect has; a subclass spreads these into its own. */
  static defaultUniforms = {
    tintAlpha: [1, 1, 1, 1],
    meshDimensions: [0, 0, 1, 1],
    sceneDimensions: [0, 0, 1, 1]
  };

  /** One compiled program a class: every mesh of an effect shares it. */
  static #programs = new Map();

  /**
   * Make a shader of this class with its default uniforms, each array its own copy (an effect may count in them).
   * @param {object} [uniforms]  values that replace the defaults
   */
  static create(uniforms = {}) {
    let program = BaseGeometryShader.#programs.get(this);
    if ( !program ) {
      program = PIXI.Program.from(this.vertexShader, this.fragmentShader);
      BaseGeometryShader.#programs.set(this, program);
    }
    const values = {};
    for ( const [k, v] of Object.entries({...this.defaultUniforms, ...uniforms}) ) {
      values[k] = Array.isArray(v) ? [...v] : v;
    }
    return new this(program, values);
  }

  /**
   * Called by the mesh before each draw. A subclass advances its time here and then calls this.
   * @param {GeometryMesh} mesh
   * @param {PIXI.Renderer} renderer
   */
  _preRender(mesh, renderer) {
    const u = this.uniforms;
    u.meshDimensions = mesh.geometry.bounds;
    const r = canvas.dimensions.sceneRect;
    u.sceneDimensions = [r.x, r.y, r.width, r.height];
    const a = mesh.worldAlpha;
    const [red, green, blue] = PIXI.Color.shared.setValue(mesh.tint ?? 0xFFFFFF).toArray();
    u.tintAlpha = [red * a, green * a, blue * a, a];
  }
}

/* -------------------------------------------- */
/*  A polygon drawn with an effect              */
/* -------------------------------------------- */

class GeometryMesh extends PIXI.Mesh {

  /**
   * @param {PolygonGeometry} geometry
   * @param {typeof BaseGeometryShader} shaderClass
   */
  constructor(geometry, shaderClass) {
    super(geometry, shaderClass.create());
    /** Foundry's primary group sorts its children by these three, as it does a tile. */
    this.elevation = 0;
    this.sort = 0;
    this.sortLayer = 700;
    this.tint = 0xFFFFFF;
    this.eventMode = "none";
  }

  /** @override */
  _render(renderer) {
    this.shader._preRender?.(this, renderer);
    super._render(renderer);
  }

  /** A polygon effect takes no clicks. */
  containsPoint() {
    return false;
  }
}

/* -------------------------------------------- */
/*  The registry                                */
/* -------------------------------------------- */

/** Effect name -> class. An effect file adds its own: Object.assign(ARS_SHADERS, {name: Class}). */
const ARS_SHADERS = {};

/* -------------------------------------------- */
/*  The applier                                 */
/* -------------------------------------------- */

const shaderMeshes = [];
const patches = [];
let canvasGeneration = 0;

function applyTileShader(tile, cfg) {
  const cls = ARS_SHADERS[cfg.shader];
  if ( !cls || !tile?.mesh ) {
    return;
  }
  if ( tile.mesh._vbShader === cfg.shader ) {
    return;   // the same effect is already on it: a tile refreshes often
  }
  tile.mesh.setShaderClass(cls);
  tile.mesh._vbShader = cfg.shader;
  const shader = tile.mesh.shader;
  if ( cfg.speed !== undefined ) {
    shader.speed = cfg.speed;
  }
  Object.assign(shader.uniforms, cfg.uniforms ?? {});
}

/**
 * A mesh entry that stands in a vista's token band ("band": true for the scene's band, or a level's id) becomes
 * several sheets, each at its own depth in the band (fx-motes.mjs says what a sheet does with it). The band is a
 * pinhole camera: scale(e) = a / (a - e) and the ground at depth e is on row
 * horizon + (front - horizon) * scale(e). Each sheet gets
 *   elevation   its depth, so Foundry sorts it with the tokens and the occluders: nearer ones cover it
 *   bandScale   the band's scale there, which sizes its motes as it sizes a token
 *   floorY      the ground's row there, under which it draws nothing
 * and a seed and a strength of its own (further sheets dimmer by the entry's "depth"). An entry with no band, or
 * a scene whose band has no depth (a flat band), is returned as it is.
 */
function bandSheets(scene, def) {
  if ( !def.band ) {
    return [def];
  }
  const vista = scene.flags?.[MODULE] ?? {};
  const band = (typeof def.band === "string") ? vista.levels?.[def.band]?.tokens : vista.tokens;
  const n = band?.nearest;
  const f = band?.farthest;
  if ( !n || !f || (f.elevation === n.elevation) || !(f.scale < 1) ) {
    return [def];
  }
  const a = f.scale * (n.elevation - f.elevation) / (1 - f.scale);
  const [near, far] = def.bandDepths ?? [n.elevation, f.elevation];
  const count = Math.max(1, Math.round(def.sheets ?? 3));
  const base = ARS_SHADERS[def.shader]?.defaultUniforms ?? {};
  const given = def.uniforms ?? {};
  const dim = given.depth ?? base.depth ?? 0;
  const sheets = [];
  for ( let k = 0; k < count; k++ ) {
    const t = (k + 0.5) / count;
    const elevation = near + ((far - near) * t);
    const scale = a / (a + (n.elevation - elevation));
    sheets.push({...def, band: undefined, elevation, uniforms: {
      ...given,
      layers: given.layers ?? 1,
      bandScale: scale,
      floorY: f.y + ((n.y - f.y) * scale),
      seed: (given.seed ?? base.seed ?? 0) + (k * 0.173),
      strength: (given.strength ?? base.strength ?? 1) * (1 - (0.45 * dim * t))
    }});
  }
  return sheets;
}

function applyMeshes(scene, defs) {
  for ( const def of defs.flatMap(d => bandSheets(scene, d)) ) {
    const cls = ARS_SHADERS[def.shader];
    if ( !cls ) {
      console.warn(`${MODULE} | no effect named "${def.shader}"`);
      continue;
    }
    if ( !(cls.prototype instanceof BaseGeometryShader) ) {
      console.warn(`${MODULE} | "${def.shader}" is an effect for a sprite or a tile, not for a polygon`);
      continue;
    }
    const polygons = (def.polygons === "sceneRect")
      ? PolygonGeometry.getSceneRectPolygon()
      : def.polygons.map(p => ({points: p.points ?? p, holes: p.holes ?? []}));
    const mesh = new GeometryMesh(new PolygonGeometry({polygons}), cls);
    if ( def.blendMode ) {
      mesh.blendMode = PIXI.BLEND_MODES[def.blendMode] ?? PIXI.BLEND_MODES.NORMAL;
    }
    mesh.elevation = def.elevation ?? 0;
    mesh.sort = def.sort ?? 0;
    mesh.sortLayer = def.sortLayer ?? 700;
    if ( def.speed !== undefined ) {
      mesh.shader.speed = def.speed;
    }
    Object.assign(mesh.shader.uniforms, def.uniforms ?? {});
    if ( def.source && ("sourceMap" in mesh.shader.uniforms) ) {
      loadMeshSource(mesh, def);
    }
    canvas.primary.addChild(mesh);
    shaderMeshes.push(mesh);
  }
}

/**
 * Give a mesh's shader a picture of the scene to read (fx-motes.mjs: how bright and what colour the painting is
 * under each mote). The entry's "source" is a small picture of the scene; "sourceRect" [x, y, width, height] is
 * what it covers in scene px, the whole scene when left out. Until it has loaded the shader reads none.
 */
async function loadMeshSource(mesh, def) {
  const texture = await foundry.canvas.loadTexture(def.source);
  if ( !texture || mesh.destroyed ) {
    return;
  }
  const scene = canvas.dimensions.sceneRect;
  const u = mesh.shader.uniforms;
  u.sourceMap = texture;
  u.sourceRect = def.sourceRect ?? [scene.x, scene.y, scene.width, scene.height];
  u.hasSource = 1;
}

/**
 * A frame sequence packed into KTX2 atlas pages and played back on a sprite. Every frame on a page shares one
 * GPU texture, so advancing a frame moves which rectangle is sampled and costs no upload and no video decoder.
 * Built for animating a square cut of a map in place: the patch sits over its own pixels, so at rest it reads
 * as part of the plate.
 */
async function applyPatches(defs) {
  for ( const def of defs ) {
    const generation = canvasGeneration;
    const frames = {};
    for ( const path of (def.spritesheets ?? []) ) {
      try {
        const sheet = await PIXI.Assets.load(path);
        Object.assign(frames, sheet?.textures ?? {});
      }
      catch(err) {
        console.error(`${MODULE} | patch "${def.name}": could not load ${path}`, err);
      }
    }
    // the canvas can be torn down while those pages are on their way
    if ( generation !== canvasGeneration ) {
      return;
    }
    const textures = (def.frames ?? []).map(n => frames[n]).filter(t => t);
    if ( !textures.length ) {
      console.error(`${MODULE} | patch "${def.name}": no frames loaded`);
      continue;
    }
    if ( textures.length !== (def.frames ?? []).length ) {
      console.warn(`${MODULE} | patch "${def.name}": ${textures.length} of ${def.frames.length} frames found`);
    }
    const mesh = new foundry.canvas.primary.PrimarySpriteMesh({texture: textures[0], name: `vb-patch.${def.name}`});
    mesh.resize(def.width ?? textures[0].width, def.height ?? textures[0].height);
    mesh.anchor.set(0, 0);
    mesh.position.set(def.x ?? 0, def.y ?? 0);
    mesh.elevation = def.elevation ?? 0;
    mesh.sort = def.sort ?? 0;
    mesh.sortLayer = def.sortLayer ?? 700;
    mesh.alpha = def.alpha ?? 1.0;
    // the patch is map, not scenery: it hides nothing and casts nothing
    mesh.restrictsLight = false;
    mesh.restrictsWeather = false;
    mesh.hoverFade = false;
    canvas.primary.addChild(mesh);

    const rec = {mesh, textures, step: 1000 / (def.fps || 12), acc: 0, i: 0, tick: null};
    rec.tick = () => {
      rec.acc += canvas.app.ticker.elapsedMS;
      if ( rec.acc < rec.step ) {
        return;
      }
      // whole frames at a time, so a tab that stalled picks up in step
      const n = Math.floor(rec.acc / rec.step);
      rec.acc -= n * rec.step;
      rec.i = (rec.i + n) % rec.textures.length;
      rec.mesh.texture = rec.textures[rec.i];
    };
    canvas.app.ticker.add(rec.tick);
    patches.push(rec);
  }
}

function tearDownPatches() {
  for ( const p of patches ) {
    canvas.app?.ticker?.remove(p.tick);
    if ( !p.mesh.destroyed ) {
      p.mesh.destroy();
    }
  }
  patches.length = 0;
}

Hooks.on("canvasReady", () => {
  shaderMeshes.length = 0;
  const flags = canvas.scene?.flags?.[FX];
  if ( !flags ) {
    return;
  }
  for ( const [tileId, cfg] of Object.entries(flags.tiles ?? {}) ) {
    applyTileShader(canvas.tiles.get(tileId), cfg);
  }
  applyMeshes(canvas.scene, flags.meshes ?? []);
  if ( flags.patches ) {
    applyPatches(flags.patches);
  }
});

// a tile's mesh is made again whenever its texture loads: put the effect back
Hooks.on("refreshTile", tile => {
  const cfg = canvas.scene?.flags?.[FX]?.tiles?.[tile.id];
  if ( cfg ) {
    applyTileShader(tile, cfg);
  }
});

Hooks.on("canvasTearDown", () => {
  canvasGeneration++;
  tearDownPatches();
  for ( const m of shaderMeshes ) {
    if ( !m.destroyed ) {
      m.destroy();
    }
  }
  shaderMeshes.length = 0;
});

export { ARS_SHADERS, BaseGeometryShader, GeometryMesh, PolygonGeometry, VistaGLSL };
