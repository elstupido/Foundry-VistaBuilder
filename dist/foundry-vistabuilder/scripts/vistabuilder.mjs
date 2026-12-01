/**
 * Ars Vistas — side-view diorama scenes with depth parallax and the ember
 * token model: elevation is the depth coordinate, and a token's y, width and
 * height are derived from it and written into the TokenDocument. Nothing
 * resizes meshes directly.
 *
 * A scene becomes a vista by carrying flags["foundry-vistabuilder"]:
 *
 *   {
 *     spritesheets: ["arsgame/vistas/x/0.json", ...],   // KTX2 atlas pages
 *     sprites: {
 *       sky: {
 *         frame: "sky",                    // atlas frame, or src: "path.webp"
 *         depth: {src: "elev.png", min, max}, // optional: per-pixel elevation, grey 0..1 = min..max;
 *                                          // the sprite stays put and each pixel takes the
 *                                          // parallax of its own elevation (DepthParallaxShader)
 *         shade: {src: "s.png"},           // optional (0.56.0): a still factor multiplied over the sprite
 *         glow: {src: "g.webp",            // optional (0.55.0): added light over the sprite, in register
 *                phase: "p.png",           //   with it: rgb the light, phase grey one value per emitter,
 *                kind: "twinkle",          //   "twinkle" (stars) or "flicker" (flames), gain, speed
 *                gain: 1, speed: 1},       //   (GlowShader)
 *         lighting: {normal: "n.png",      // optional: normal lighting (NormalLightShader). A
 *                    room: "D1",           //   (room: only lights standing in that room shade it)
 *                    position: "p.png",    //   world normal map (rgb = n * 0.5 + 0.5, alpha =
 *                    min: [x, y, z],       //   receives light) and a world position map (rgb
 *                    max: [x, y, z]},      //   across min..max feet) from the render; Foundry's
 *                                          //   light sources then shade each pixel in 3D
 *         placements: [{x, y, elevation, sort, scale, scaleX, scaleY,
 *                       skewX, skewY, angle, alpha, tint,
 *                       drift, driftY}]    // drift: the part of the view's move the sprite
 *                                          //   follows whatever the band's parallax (0 moves
 *                                          //   with the canvas, 1 holds still on screen): a
 *                                          //   sky behind a pinned vista (0.38.0)
 *       },
 *       ...
 *     },
 *     tokens: {                            // the walkable depth band
 *       nearest:  {elevation: 0,  y: 2800, scale: 1.0},
 *       farthest: {elevation: -10, y: 2050, scale: 0.8},
 *       distancePixels: 250,               // px per FOOT at the nearest plane
 *       parallaxScale: 1.0,                // multiplies the stock 0.2 parallax; 0 = none
 *       alwaysVisible: true,               // optional (0.58.0): a token behind a plate inside the
 *                                          //   band draws over it, so it shows at any depth
 *       holes: [{points: [[x, y], ...]}]   // optional (0.61.0): outlines in canvas px drawn on this
 *                                          //   band's floor where there is none; a token there is
 *                                          //   over the next floor down (vb-floors.mjs)
 *     },
 *     dimensions: {                        // view constraint (optional)
 *       canvas: {width: 5500, height: 2692},
 *       view: {width: 3440, height: 1440},
 *       initial: {x: 2750, y: 2692},
 *       maxZoom: 3                         //   optional (0.54.0): the mouse wheel zooms in up to
 *                                          //   this many times the fill scale and back out to
 *                                          //   it; absent, the scale stays locked at fill
 *     },
 *     bgDistance: -1000,                  // optional; else computed from sprites
 *     lighting: {pxPerFt: 96, a: 20.9,     // optional: the render cameras, so a Foundry light at
 *                rooms: [{x, y, w, h,      //   canvas x, y and depth d (flag foundry-vistabuilder.depth, or
 *                         cx, cz,          //   minus its elevation) is placed at world X = cx +
 *                         id, floor,       //   (x - (x + w/2)) / (pxPerFt s), Z = cz - (y -
 *                         horizon, level}],//   horizon) / (pxPerFt s), Y = d, s = a / (a + d).
 *                                          //   Optional per room: id; floor, the storey's floor
 *                                          //   Z in ft (default cz - h / 2 / pxPerFt); horizon,
 *                                          //   the canvas row of the camera's eye (0.42.0;
 *                                          //   default y + h / 2); level, the Level id the room
 *                                          //   belongs to (default the Level whose band's
 *                                          //   nearest row is y + h)
 *                strength: 0.85,
 *                ambient: 0.06, gain: 2.2,
 *                heldFt: 1.5},             //   a token's torch, lighting tokens: ft before its front
 *     dolly: {                             // optional: a camera trucking along the canvas
 *       stationWidth: 6542,                //   photos of the whole scene taken at canvas
 *       stations: [{center, src, depth}],  //   columns `center`, each with a 16-bit depth
 *                                          //   map (r = 1 - scale in red high, green low)
 *       camera: {vignette: 0.25,           //   optional screen effects: corners darkened by
 *                grain: 0.022},            //   this much, film grain of this deviation (0..1)
 *       strength: 0.05,                    //   optional (0.41.0): the fraction of a true dolly's
 *                                          //   parallax. Stations from one painting (Marigold depth)
 *                                          //   cannot show a full camera move; their depth maps hold
 *                                          //   r x strength, and tokens are placed by the same
 *                                          //   fraction: 1 - strength (1 - scale). Size is the band's.
 *       behind: {center, src, depth}       //   optional (0.41.0): a picture in register with the
 *                                          //   stations with near things painted out (a healed
 *                                          //   plate) and its depth; it fills what no station sees
 *     },
 *     storm: {                             // optional: lightning (0.38.0). One bolt mesh per strike
 *       bolts: [{src: "bolt-1.webp"}],     //   position, drawn as added light at `elevation`
 *       strikes: [{bolt: 0, x, y, h,       //   (behind the vista); every `every` seconds a random
 *                  drift}],                //   position strikes: three return strokes in half a
 *       sky: ["sky-"],                     //   second, the clouds round the bolt's top lit on every
 *       every: [5, 14], strength: 1,       //   sprite whose name starts with one of `sky`
 *       elevation: -34},                   //   (StormSkyShader). x, y is the bolt's top centre.
 *     zoom: {                              // optional (0.47.1): a push through an opening into
 *       outer: {src, depth},               //   another vista, on a fixed Foundry camera. Plates
 *       inner: {src, depth},               //   fill the canvas; depth maps are 16-bit r = 1 - scale
 *       opening: {x, y, width, height,     //   (red high, green low). The opening's rectangle in
 *                 r},                      //   outer plate px and the depth r of its plane.
 *       duration: 4000,                    //   ms of the push (ZoomShader); stage "outer" or
 *       stage: "outer",                    //   "inner" (inner: the inner plate is the vista);
 *       push: {at, user}                   //   push is written by the macro (arsVistas.zoomIn())
 *     },                                   //   and every client plays it
 *     glideMs: 200,                        // optional: a token's crossfade between two rooms' pictures
 *     stairs: [{id, bottom: [X, Z],        // optional: stair flights in world feet on the
 *               top: [X, Z], depth: [5, 11], //   section (X along it, Z up), their depth
 *               rise: 0.75, run: 0.75,     //   range behind the cut, tread size, and the
 *               above: -5.05}],            //   stair sprite's elevation; a token on one
 *                                          //   stands on its treads (lighting.rooms are
 *                                          //   the cameras that place it)
 *     levels: {                            // per-level overrides (optional); a token takes
 *       levelId: {sprites: {...}, tokens: {...}, spritesheets: [...],  // its own level's band
 *                 initial: {x, y}}         // the view a level opens on, else its band's rows
 *     }
 *   }
 *
 * A token lit in 3D (0.39.0) carries flags["foundry-vistabuilder"].lit, on its actor or itself:
 *
 *   {normal: "normal.png",    // rgb = n * 0.5 + 0.5: x right, y up, z toward the viewer
 *    depth: "depth.png",      // grey 0 nearest .. 1 farthest, spread over depthFt feet
 *    material: "material.png",// optional: r roughness, g metallicity (the shine)
 *    depthFt: 3, spec: 0.6,   //   centred on the token's own depth
 *    src: "picture.webp"}     // optional (0.39.1): the picture the maps were made from
 *
 * On any vista, TokenLightShader shades the token's own texture by the Foundry
 * lights around it: NormalLightShader's light, plus a highlight from the material
 * map, tinted by metallicity. A vista whose lighting names rooms places lights and
 * tokens by its Blender cameras and keeps its settings; any other (0.40.0) places
 * them by its token band and takes its dark from the scene's darkness. The maps
 * cover the whole picture and may be smaller than it. With src set, a token wearing
 * any other picture draws unlit (query string ignored): the magi's actors carry maps
 * of their portrait, which a vista puts on a token placed from the prototype.
 *
 * Model and formulas follow Ember's vista implementation, read from its
 * compiled source. Elevation 0 is the nearest token plane, negative is deeper
 * into the picture, positive is in front of the tokens. All depth math flows
 * from fovFactor a = (f.scale * -f.elevation) / (1 - f.scale). Parallax is
 * ratio = 1 - max(elevation / bgDistance, 0), so positive elevation pans with
 * the ground plane and never faster.
 */

import { ARS_SHADERS } from "./vb-shaders.mjs";
import "./fx-shrine.mjs";
import "./vb-transitions.mjs";
import { FALL_ACTION } from "./vb-walk.mjs";
import "./vb-action.mjs";
import "./vb-tiltshift.mjs";
import "./vb-minimap.mjs";
import "./vb-shapes.mjs";
import "./fx-motes.mjs";
import "./fx-waterfall.mjs";
import { canFly, fall, flightMoveAllowed, flightOf, isFlying, toggleFlight } from "./vb-fly.mjs";
import { firstFloorUnder, overHole } from "./vb-floors.mjs";

const MODULE = "foundry-vistabuilder";

/** Whether a texture holds straight (not premultiplied) alpha, as a vista's packed pages do. */
function isStraightAlpha(texture) {
  return texture?.baseTexture?.alphaMode === PIXI.ALPHA_MODES.NO_PREMULTIPLIED_ALPHA;
}

/**
 * How long the crossfade between two rooms' pictures of a token on a stair
 * takes, in ms, unless the scene sets flags.foundry-vistabuilder.glideMs.
 */
const GLIDE_MS = 200;

/**
 * The zoom's push (flags.zoom): how long it takes unless the scene sets
 * flags.foundry-vistabuilder.zoom.duration, and how many depth steps the shader marches
 * per pixel while it runs (then eight halvings).
 */
const ZOOM_MS = 4000;
const ZOOM_STEPS = 160;

/**
 * How far in front of a token's front a light it carries (a torch) stands when it
 * lights tokens, in feet, unless the scene sets flags.foundry-vistabuilder.lighting.heldFt.
 * Foundry puts a token's light at its body centre, which on a lit token is the middle
 * of its depth, behind its front, so the torch lit only the bearer's edges (his report,
 * 2026-09-27: "it looks like the light is behind the token"). Walls and floors still
 * take the light at the body centre.
 */
const HELD_FT = 1.5;

/**
 * A vertical key step on a projective band, as a share of a grid square on
 * screen (0.43.0). 0.75 since 0.43.4: core fires a held key's moves at most
 * every 100 ms plus a 50 ms delay, so at 0.5 (48 px on the Brass Tower's 96 px
 * grid) a held W ran about three quarters of a held D, whose token-width steps
 * are held back by their animation instead (his report 2026-09-29, "still
 * feels too slow" after 0.43.3). 0.46.1 made the step one token width and
 * 0.46.3 took it back: he wants the step's length kept and the slide quicker
 * (2026-10-03, "quit making the steps farther too, thats not what I want").
 */
const DEPTH_STEP_GRID = 0.75;

/** A file path without its query string, URL escapes or leading slash, for comparing two. */
function bareSrc(src) {
  const path = String(src ?? "").split("?")[0].replace(/^\/+/, "");
  try { return decodeURIComponent(path); } catch { return path; }
}

/** The active vista manager, referenced by the token mixin. */
let active = null;

/* -------------------------------------------- */
/*  Transform: skew as shear                    */
/* -------------------------------------------- */

class VistaTransform extends PIXI.Transform {

  #rebuildLocal() {
    const lt = this.localTransform;
    const sx = this.scale.x;
    const sy = this.scale.y;

    const RAD = Math.PI / 180;
    const CLAMP = 1.5533430342749532;

    const shx = Math.tan(Math.max(-CLAMP, Math.min(CLAMP, this.skew.x * RAD)));
    const shy = Math.tan(Math.max(-CLAMP, Math.min(CLAMP, this.skew.y * RAD)));

    const a = this._cx * sx + this._cy * sy * shy;
    const b = this._sx * sx + this._sy * sy * shy;
    const c = this._cx * sx * -shx + this._cy * sy;
    const d = this._sx * sx * -shx + this._sy * sy;

    lt.a = a;
    lt.b = b;
    lt.c = c;
    lt.d = d;

    lt.tx = this.position.x - (this.pivot.x * lt.a + this.pivot.y * lt.c);
    lt.ty = this.position.y - (this.pivot.x * lt.b + this.pivot.y * lt.d);
    this._currentLocalID = this._localID;
    this._parentID = -1;
  }

  /** @override */
  updateLocalTransform() {
    if ( this._localID !== this._currentLocalID ) this.#rebuildLocal();
  }

  /** @override */
  updateTransform(parentTransform) {
    if ( this._localID !== this._currentLocalID ) this.#rebuildLocal();

    if ( this._parentID !== parentTransform._worldID ) {
      const pt = parentTransform.worldTransform;
      const lt = this.localTransform;
      const wt = this.worldTransform;

      wt.a = lt.a * pt.a + lt.b * pt.c;
      wt.b = lt.a * pt.b + lt.b * pt.d;
      wt.c = lt.c * pt.a + lt.d * pt.c;
      wt.d = lt.c * pt.b + lt.d * pt.d;

      wt.tx = lt.tx * pt.a + lt.ty * pt.c + pt.tx;
      wt.ty = lt.tx * pt.b + lt.ty * pt.d + pt.ty;

      this._parentID = parentTransform._worldID;
      this._worldID++;
    }
  }

  /** @override */
  setFromMatrix(matrix) {
    matrix.decompose(this);
    this.skew.set(0, 0);
    this._localID++;
  }

  /** @override */
  updateSkew() {
    const r = this._rotation;
    this._cx = Math.cos(r);
    this._sx = Math.sin(r);
    this._cy = -Math.sin(r);
    this._sy = Math.cos(r);
    this._localID++;
  }
}

/* -------------------------------------------- */
/*  Token mixin                                 */
/* -------------------------------------------- */

/**
 * Installed by swapping CONFIG.Token.objectClass while a vista scene is
 * viewed, restored at teardown. Maps drags and keyboard movement onto the
 * elevation band, disables walls, pathfinding and the ruler, and renders the
 * token at its parallax position.
 *
 * arm5e has no per-round speed the ember systems expose, so
 * _getAnimationMovementSpeed is deliberately not overridden and core's
 * default speed applies; _getAnimationDuration leaves the depth out of a
 * move's length (0.43.3).
 */
const VistaTokenMixin = Token => class VistaToken extends Token {

  /** @override */
  static _getDropActorPosition(token, point, _options) {
    const position = active.getPositionFromCenter(token, point);
    return Object.assign(position, {
      level: canvas.level.id,
      depth: 1,
      shape: CONST.TOKEN_SHAPES.RECTANGLE_1
    });
  }

  /** @override */
  static _getCopiedObjectsOrigin(copies) {
    const origin = {x: 0, y: 0};
    for ( const copy of copies ) {
      origin.x += copy.position.x;
      origin.y += copy.position.y;
    }
    origin.x /= copies.length;
    origin.y /= copies.length;
    return origin;
  }

  /** @override */
  _pasteObject(offset, options) {
    const {x, y} = this.position;
    const data = this.document.toObject();
    delete data._id;
    data.hidden ||= options?.hidden ?? false;
    const document = this.scene === canvas.scene ? this.document
      : getDocumentClass("Token").fromSource(data, {parent: canvas.scene});
    const center = {x: x + offset.x, y: y + offset.y};
    const position = active.getPositionFromCenter(document, center);
    Object.assign(data, position);
    return data;
  }

  /** @override */
  _getDragOrigin() {
    return active.getParallaxPosition(this.document._source);
  }

  /** @override */
  _getDragWaypointPosition(current, changes, _options) {
    // In the air (vb-fly.mjs) the depth stays and the drag sets the height.
    if ( isFlying(this.document) ) {
      const elevation = this.document._source.elevation;
      const x = (changes.x === undefined) ? current.x
        : Math.round(active.dolly ? active.dollySourceX(changes.x, elevation) : changes.x);
      return active.flightPosition(this.document, changes.y ?? current.y, x);
    }
    const level = this.document._source.level;
    // Mounted on a stair a drag moves along the flight only; its depth stays.
    const mounted = active.mountedStair(this.document);
    const elevation = mounted ? this.document._source.elevation
      : (changes.elevation ?? active.getYElevation(changes.y ?? current.y, level)).toNearest(0.1);
    const position = active.getPositionAtElevation(this.document, elevation, changes.y ?? current.y);
    // The drag runs in drawn positions; under a dolly the document x is the
    // column at the token plane, so the drawn x is taken back through it.
    if ( changes.x === undefined ) position.x = current.x;
    else position.x = Math.round(active.dolly ? active.dollySourceX(changes.x, elevation) : changes.x);
    return position;
  }

  /** @override */
  _getShiftedPosition(dx, dy, _dz) {
    const {x: x0, y: y0, elevation: e0} = this.document._source;
    // In the air (vb-fly.mjs) the depth stays: W and S move the flyer up and down the screen by the step
    // a walker's W and S move it on a projective band (DEPTH_STEP_GRID of a grid square; a whole token
    // height a press took Xam from the ground to the top of the scene in one), A and D a token width across.
    if ( isFlying(this.document) ) {
      const wide = this.document.getSize().width;
      const x = Math.round(x0 + ((dx * wide) / (active.dolly ? active.dollyScale(e0) : 1)));
      return active.flightPosition(this.document, y0 + (dy * canvas.dimensions.size * DEPTH_STEP_GRID), x);
    }
    // Mounted on a stair: A and D walk the flight, W and S step off it
    // sideways (W to its far side, S to its near side), which asks to dismount.
    const stair = active.mountedStair(this.document);
    if ( stair ) {
      if ( dy ) return active.getPositionAtElevation(this.document, dy < 0 ? -(stair.depth[1] + 1) : -(stair.depth[0] - 1));
      const position = active.getPositionAtElevation(this.document, e0);
      position.x = Math.round(x0 + (dx * this.document.getSize(position).width));
      return position;
    }
    let elevation = e0 + (dy * 2);
    // On a projective band a vertical key step is a fixed distance up or down the
    // screen, DEPTH_STEP_GRID of a grid square, so the back of a deep band comes as
    // quickly as its front (0.43.0: at 2 ft a press the Brass Tower's 76 ft took 38
    // presses, the far half of them a few pixels each); never less than 2 ft.
    if ( dy && !active.flat ) {
      const level = this.document._source.level;
      let e1 = active.getYElevation(y0 + (dy * canvas.dimensions.size * DEPTH_STEP_GRID), level);
      // not past the band's back (getYElevation runs on to the horizon)
      const far = (active.config.levels?.[level]?.tokens ?? active.config.tokens)?.farthest?.elevation;
      if ( Number.isFinite(far) ) e1 = Math.max(e1, far);
      if ( Number.isFinite(e1) && (Math.abs(e1 - e0) > 2) ) elevation = e1.toNearest(0.1);
      if ( Number.isFinite(far) ) elevation = Math.max(elevation, far);
    }
    // On a flat band y is free, so a vertical key step is the same distance
    // as a horizontal one: one token width. The grid-size step is the
    // projective band's, where y follows elevation (his ask, 2026-09-15).
    const wpx = this.document.getSize().width;
    const yStep = active.flat ? wpx : canvas.dimensions.size;
    const position = active.getPositionAtElevation(this.document, elevation, y0 + (dy * yStep));
    // One step is one drawn token width; under a dolly a drawn pixel at depth
    // is 1/scale document pixels.
    const step = this.document.getSize(position).width / (active.dolly ? active.dollyScale(elevation) : 1);
    position.x = Math.round(x0 + (dx * step));
    return position;
  }

  /** @override */
  _getHUDMovementPosition(elevation) {
    return active.getPositionAtElevation(this.document, elevation);
  }

  /** @override */
  _getConfigMovementPosition(changes) {
    let position;
    if ( "elevation" in changes ) {
      position = active.getPositionAtElevation(this.document, changes.elevation);
    } else if ( "y" in changes ) {
      const elevation = active.getYElevation(changes.y, this.document._source.level);
      position = active.getPositionAtElevation(this.document, elevation, changes.y);
    } else {
      const {x, y, elevation, width, height, shape} = this.document._source;
      position = {x, y, elevation, width, height, shape};
    }
    if ( "x" in changes ) position.x = Math.round(changes.x);
    return position;
  }

  /** @override */
  checkCollision(_destination, {mode="any"}={}) {
    // Walls are disabled on vista scenes
    if ( mode === "any" ) return false;
    if ( mode === "all" ) return [];
    if ( mode === "closest" ) return null;
    throw new Error("Invalid mode");
  }

  /** @override */
  constrainMovementPath(waypoints, _options) {
    // No movement constraints
    const path = [];
    let {x: previousX, y: previousY, elevation: previousElevation,
      width: previousWidth, height: previousHeight, shape: previousShape} = this.document._source;
    for ( let i = 0; i < waypoints.length; i++ ) {
      let {x=previousX, y=previousY, elevation=previousElevation, width=previousWidth,
        height=previousHeight, shape=previousShape, action=CONFIG.Token.movement.defaultAction,
        teleport=false, forced=false, snapped=false, explicit=false, checkpoint=false} = waypoints[i];
      x = Math.round(x);
      y = Math.round(y);
      path.push({x, y, elevation, width, height, shape, action, teleport, forced, snapped, explicit, checkpoint});
      previousX = x;
      previousY = y;
      previousElevation = elevation;
      previousWidth = width;
      previousHeight = height;
      previousShape = shape;
    }
    return [path, false];
  }

  /** @override */
  findMovementPath(waypoints, options) {
    // No pathfinding
    const [path] = this.constrainMovementPath(waypoints, options?.constrainOptions);
    return {result: path, promise: Promise.resolve(path), cancel: () => {}};
  }

  /** @override */
  createTerrainMovementPath(waypoints, _options) {
    // No terrain effects
    const path = [];
    let {x: previousX, y: previousY, elevation: previousElevation, width: previousWidth,
      height: previousHeight, depth: previousDepth, shape: previousShape,
      level: previousLevel} = this.document._source;
    for ( let i = 0; i < waypoints.length; i++ ) {
      let {x=previousX, y=previousY, elevation=previousElevation, width=previousWidth,
        height=previousHeight, depth=previousDepth, shape=previousShape, level=previousLevel,
        action=CONFIG.Token.movement.defaultAction, teleport=false, forced=false, snapped=false,
        explicit=false, checkpoint=false} = waypoints[i];
      x = Math.round(x);
      y = Math.round(y);
      path.push({x, y, elevation, width, height, depth, shape, level, action, teleport, forced, terrain: null,
        snapped, explicit, checkpoint, intermediate: false});
      previousX = x;
      previousY = y;
      previousElevation = elevation;
      previousWidth = width;
      previousHeight = height;
      previousDepth = depth;
      previousShape = shape;
      previousLevel = level;
    }
    return path;
  }

  /** @inheritDoc */
  async _draw(options) {
    await super._draw(options);
    // Undo the out-of-bounds y constraint core applies in Token##cleanData:
    // nearest.y routinely sits below the canvas edge.
    this.document.x = this.document._source.x;
    this.document.y = this.document._source.y;
    this.#litMaps = await this.#loadLitMaps();
    if ( this.#litMaps ) this.renderFlags.set({refreshShader: true});
  }

  /** The token's lighting maps (flag foundry-vistabuilder.lit), or null: it then draws as any token. */
  #litMaps = null;

  /** How deep this token's depth map spreads, in feet; 0 while it draws unlit (flat). */
  get litDepthFt() {
    return this.#litMaps?.depthFt ?? 0;
  }

  async #loadLitMaps() {
    const lit = this.document.getFlag(MODULE, "lit") ?? this.document.actor?.getFlag(MODULE, "lit");
    if ( !lit?.normal || !lit?.depth || !active?.litTokens ) return null;
    // Maps made from another picture would put its normals on this one
    if ( lit.src && (bareSrc(lit.src) !== bareSrc(this.document.texture.src)) ) return null;
    try {
      const srcs = [lit.normal, lit.depth, lit.material ?? null];
      const [normal, depth, material] = await Promise.all(srcs.map(s => s ? foundry.canvas.loadTexture(s) : null));
      // loadTexture answers a failed load with null, not an error
      if ( !normal || !depth || (lit.material && !material) ) throw new Error("a map did not load");
      // Filtered but never read from mipmaps: a token drawn below its file's size
      // would otherwise average an edge's normal with the empty space round it.
      for ( const t of [normal, depth, material] ) {
        if ( !t ) continue;
        t.baseTexture.mipmap = PIXI.MIPMAP_MODES.OFF;
        t.baseTexture.scaleMode = PIXI.SCALE_MODES.LINEAR;
      }
      return {normal, depth, material, depthFt: lit.depthFt ?? 3, spec: lit.spec ?? 0.6};
    } catch(err) {
      console.error(`${MODULE} | could not load the lighting maps of token ${this.document.name}`, err);
      return null;
    }
  }

  /**
   * A token with lighting maps is lit in 3D by the room's Foundry lights
   * (TokenLightShader); core's _refreshShader is where Foundry sets a token's
   * shader after every mesh refresh, so this is where ours is kept.
   * @inheritDoc
   */
  _refreshShader() {
    const maps = this.#litMaps;
    // A change or flight clip in a frame bigger than the picture (vb-shapes.mjs fitClip) is not the picture
    // the maps were made from: stretched over the frame they shaded the figure as one half again as big.
    const framed = this.mesh?.arsPadded && (this.mesh.arsPadded.texture === this.mesh.texture);
    if ( !maps || framed || this.hasDynamicRing || !active?.litTokens ) return super._refreshShader();
    this.mesh.setShaderClass(TokenLightShader);
    const u = this.mesh.shader.uniforms;
    u.normalMap = maps.normal;
    u.depthMap = maps.depth;
    u.materialMap = maps.material ?? maps.normal;
    u.hasMaterial = maps.material ? 1 : 0;
    u.depthFt = maps.depthFt;
    u.spec = maps.spec;
  }

  /** @override */
  // The only _getAnimationDuration in this class: a second definition placed
  // above it (0.43.3 to 0.46.8) was silently replaced by this one and never ran.
  // Depth moves get their speed from #preMoveToken instead.
  _getAnimationDuration(from, to, options) {
    // The x-axis scale varies with elevation: a canvas pixel near the camera
    // is less physical distance than the same pixel deep in the scene, so dx
    // is rescaled to feet using the scale at the midpoint elevation. dy is
    // zeroed because y is a projection of elevation; the depth distance is
    // already carried by the core formula's dz term.
    const {dp: vdp} = active.tokenBand(this.document);
    const midElevation = (from.elevation + (to.elevation ?? from.elevation)) * 0.5;
    const scale = active.getElevationScale(midElevation, this.document._source.level);
    const xFactor = canvas.dimensions.distancePixels / (scale * vdp);
    const dx = from.x - (to.x ?? from.x);
    // A walker's y is a projection of its depth; a flyer's (vb-fly.mjs) is its height, a distance like dx.
    const dy = isFlying(this.document) ? from.y - (to.y ?? from.y) : 0;
    return super._getAnimationDuration(from, {
      ...to,
      x: from.x - (dx * xFactor),
      y: from.y - (dy * xFactor)
    }, options);
  }

  /** @override */
  _initializeRuler() {
    return null; // Ruler off
  }

  /** @inheritDoc */
  _refreshState() {
    super._refreshState();
    this.tooltip.visible = false; // No elevation tooltip
  }

  /**
   * The document point is the token's feet and the sprite is drawn above it,
   * so the centre is half a height UP from the document point. Core reads
   * x + w/2, y + h/2, half a height DOWN, and pans the camera there while a
   * token moves; on a vertical vista that kept the token at the top of the
   * window (2026-09-14).
   * @override
   */
  get center() {
    // vb-transitions reads the centre in canvasTearDown, after this vista's
    // teardown has cleared `active` (his console, 2026-09-29)
    if ( !active ) return super.center;
    const {height} = this.document.getSize();
    const p = active.getTokenPosition(this.document);
    return new PIXI.Point(p.x, p.y - (height / 2));
  }

  /**
   * Core pans only once the centre leaves the window, then recentres. On a
   * vertical vista the controlled token is kept mid-window on every step
   * instead (his ask 2026-09-14: "it keeps the token at the very top").
   * @inheritDoc
   */
  async panCanvas(options={}) {
    if ( this.controlled && (active?.config?.dimensions?.fill === "width") ) options = {...options, force: true};
    return super.panCanvas(options);
  }

  /** @override */
  get bounds() {
    if ( !active ) return super.bounds;
    const {width, height} = this.document.getSize();
    const p = active.getTokenPosition(this.document);
    return new PIXI.Rectangle(p.x - (width / 2), p.y - height, width, height);
  }

  /**
   * A crossfade across a change of the room drawing a token (a storey change
   * on a stair, a mount, a dismount). The two rooms' pictures put one tread
   * 250 to 500 px apart, set only by the depth behind the cut (the cameras
   * are 13.3 ft apart sideways and 15 ft up), so no spot on a flight makes
   * the change smaller. A glide across that gap read as a long slide (his
   * word, 2026-09-26); instead a copy stays where the old room drew the
   * token and fades out while the token fades in where the new room draws
   * it, over glideMs, and nothing crosses the screen.
   */
  #drawnRoom;
  #drawn = null;
  #fade = null;

  #crossfadeAt(p) {
    const room = active.flightRoom(this.document);
    if ( (this.#drawnRoom !== undefined) && (room !== this.#drawnRoom) && room && this.#drawnRoom && this.#drawn
      && this.mesh && ((Math.hypot(this.#drawn.x - p.x, this.#drawn.y - p.y) > 120)) ) {
      this.#fade?.ghost.destroy();
      const ghost = new foundry.canvas.primary.PrimarySpriteMesh({texture: this.mesh.texture, name: "stair-ghost"});
      ghost.anchor.copyFrom(this.mesh.anchor);
      ghost.scale.copyFrom(this.mesh.scale);
      ghost.position.set(this.#drawn.x, this.#drawn.y);
      ghost.elevation = this.mesh.elevation;
      ghost.sort = this.mesh.sort;
      canvas.primary.addChild(ghost);
      const alpha = this.mesh.alpha;
      this.#fade = {ghost, alpha, start: performance.now()};
      const tick = () => {
        const f = this.#fade;
        if ( this.destroyed || !f ) return canvas.app.ticker.remove(tick);
        const u = Math.min((performance.now() - f.start) / (active?.config.glideMs ?? GLIDE_MS), 1);
        f.ghost.alpha = f.alpha * (1 - u);
        if ( this.mesh ) this.mesh.alpha = f.alpha * u;
        if ( u >= 1 ) {
          f.ghost.destroy();
          this.#fade = null;
          canvas.app.ticker.remove(tick);
          this.renderFlags.set({refreshState: true});
        }
      };
      if ( this.mesh ) this.mesh.alpha = 0;
      canvas.app.ticker.add(tick);
    }
    this.#drawnRoom = room;
    this.#drawn = {x: p.x, y: p.y};
    return p;
  }

  /** @inheritDoc */
  _destroy(options) {
    this.#fade?.ghost.destroy();
    this.#fade = null;
    super._destroy(options);
  }

  /** @override */
  _refreshPosition() {
    const {width, height} = this.document.getSize();
    const p = this.#crossfadeAt(active.getTokenPosition(this.document));
    const x = p.x - (width / 2);
    const y = p.y - height;
    if ( (this.position.x !== x) || (this.position.y !== y) ) {
      foundry.canvas.interaction.MouseInteractionManager.emulateMoveEvent();
    }
    this.position.set(x, y);
    this.mesh.position = p;
    // Walking along a flight changes which sprite the token draws over
    this._refreshElevation();
  }

  /**
   * The token's light stands at its drawn body centre. Foundry puts it at the
   * document centre, half a token right of and below a vista token's feet;
   * toward the front of the band that point falls below the room, outside its
   * walls, and the light was clipped to nothing (his report, 2026-09-26: the
   * light showed only at the back of the band). The body centre is also the
   * height NormalLightShader places it at in 3D: halfway up the figure.
   * @inheritDoc
   */
  _getLightSourceData() {
    const data = super._getLightSourceData();
    const c = this.center;
    data.x = c.x;
    data.y = c.y;
    return data;
  }

  /** @override */
  _refreshElevation() {
    if ( !this.mesh ) return;
    this.mesh.elevation = active.getTokenElevation(this.document);
  }

  /** @inheritDoc */
  _refreshMesh() {
    super._refreshMesh();
    const {anchorX, anchorY} = active.getPortraitData(this.document);
    this.mesh.anchor.set(anchorX, anchorY);
    this.mesh.restrictsLight = true;
    this.#refreshPop();
  }

  /** This token's TokenPopFilter, while the scene sets flags.tokenPop (0.56.0). */
  #pop = null;

  /**
   * A vista that sets tokenPop gives every token a soft contact shadow at its
   * feet, a dark halo round its outline and a faint warm rim on its top edge,
   * so a figure reads against a busy painted scene (The Fairy City, his words
   * 2026-11-04: "characters tend to wash-in-to it and dissapear").
   */
  #refreshPop() {
    const cfg = active?.config.tokenPop;
    const filters = (this.mesh.filters ?? []).filter(f => f !== this.#pop);
    if ( cfg ) {
      this.#pop ??= new TokenPopFilter(this.mesh);
      // The contact shadow lies at the feet: a token in the air (vb-fly.mjs) has none.
      this.#pop.configure(isFlying(this.document) ? {...cfg, shadow: 0} : cfg);
      filters.push(this.#pop);
    }
    this.mesh.filters = filters.length ? filters : null;
  }
};

/**
 * TokenPopFilter (0.56.0): over the token's own picture, a dark halo (the
 * strongest alpha within halo.radius screen px, outside the figure), a warm
 * rim on the figure's top edge (its alpha minus the alpha rim.width px above),
 * and a soft elliptical contact shadow centred at the feet (the bottom middle of
 * the mesh's bounds), rx = shadow.width x the token's width, ry = 0.22 rx.
 * Everything is in screen points, so it holds its size at any zoom.
 */
class TokenPopFilter extends PIXI.Filter {
  constructor(mesh) {
    super(undefined, TokenPopFilter.FRAG, {
      foot: new Float32Array([0, 0, 1, 1]),
      halo: 0.6, haloRadius: 4, rim: 0.45, rimWidth: 2, rimColor: new Float32Array([1, 0.88, 0.66]),
      shadow: 0.55
    });
    this.mesh = mesh;
    this.shadowWidth = 0.42;
  }

  configure(cfg) {
    const u = this.uniforms;
    u.halo = cfg.halo ?? 0.6;
    u.haloRadius = cfg.haloRadius ?? 4;
    u.rim = cfg.rim ?? 0.45;
    u.rimWidth = cfg.rimWidth ?? 2;
    u.shadow = cfg.shadow ?? 0.55;
    this.shadowWidth = cfg.shadowWidth ?? 0.42;
  }

  apply(filterManager, input, output, clearMode, currentState) {
    const b = this.mesh.getBounds();
    // A clip in a frame bigger than the token's picture (vb-shapes.mjs fitClip): the shadow keeps the
    // picture's width and lies at the picture's bottom inside the frame, not the frame's.
    const padded = this.mesh.arsPadded;
    const pad = (padded && (padded.texture === this.mesh.texture)) ? padded.pad : 1;
    const rx = Math.max((b.width / pad) * this.shadowWidth, 4);
    const u = this.uniforms;
    u.foot[0] = b.x + (b.width / 2);
    u.foot[1] = b.y + (b.height * (0.5 + (0.5 / pad))) - (rx * 0.05);
    u.foot[2] = rx;
    u.foot[3] = rx * 0.22;
    this.padding = Math.ceil(Math.max(rx * 0.5, u.haloRadius * 2) + 2);
    filterManager.applyFilter(this, input, output, clearMode);
  }

  static FRAG = `
    varying vec2 vTextureCoord;
    uniform sampler2D uSampler;
    uniform vec4 inputSize;
    uniform vec4 inputClamp;
    uniform vec4 outputFrame;
    uniform vec4 foot;
    uniform float halo;
    uniform float haloRadius;
    uniform float rim;
    uniform float rimWidth;
    uniform vec3 rimColor;
    uniform float shadow;

    float alphaAt(vec2 uv) {
      return texture2D(uSampler, clamp(uv, inputClamp.xy, inputClamp.zw)).a;
    }

    void main() {
      vec4 c = texture2D(uSampler, vTextureCoord);
      vec2 px = inputSize.zw;
      float near = 0.0;
      for ( int i = 0; i < 12; i++ ) {
        float t = float(i) * 0.5235988;
        vec2 d = vec2(cos(t), sin(t));
        near = max(near, alphaAt(vTextureCoord + (d * haloRadius * px)));
        near = max(near, 0.6 * alphaAt(vTextureCoord + (d * haloRadius * 2.0 * px)));
      }
      float above = alphaAt(vTextureCoord - vec2(0.0, rimWidth * px.y));
      float edge = clamp(c.a - above, 0.0, 1.0);
      vec2 sp = (vTextureCoord * inputSize.xy) + outputFrame.xy;
      vec2 q = (sp - foot.xy) / foot.zw;
      float sh = shadow * exp(-2.5 * dot(q, q));
      float back = max(halo * near, sh);
      vec3 rgb = c.rgb + (rim * edge * rimColor * c.a);
      gl_FragColor = vec4(rgb, c.a + ((1.0 - c.a) * back));
    }
  `;
}

/* -------------------------------------------- */
/*  Scene manager                               */
/* -------------------------------------------- */

class ArsVistaManager extends foundry.canvas.SceneManager {

  /** Sprites drawn by this manager, for parallax updates. */
  #sprites = [];

  /** Current view point, updated on canvasPan. */
  #view = {x: 0, y: 0};

  /** The point of zero parallax: the center of the canvas. */
  #center = {x: 0, y: 0};

  /** Dolly mode config (flags.dolly), the view x the pinned sprites are placed for, the loaded stations. */
  #dolly = null;
  #dollyRest = 0;
  #dollyStations = [];

  /** The dolly's gap fill (flags.dolly.behind), loaded: {center, color, depth}, or null. */
  #dollyBehind = null;

  /**
   * The storm (flags.storm): one bolt mesh per strike position, the sky
   * sprites a strike lights, the strike under way, when the next one falls,
   * and the ticker callback that runs it.
   */
  #stormBolts = [];
  #stormSky = [];
  #stormStrike = null;
  #stormNext = 0;
  #stormTick = null;

  /**
   * The zoom (flags.zoom): an outer vista with an inner vista in an opening of
   * it. The mesh the push draws through (ZoomShader), its ticker while a push
   * runs, the push's numbers, and whether the inner vista has taken over here.
   */
  #zoom = null;
  #zoomMesh = null;
  #zoomTick = null;
  #zoomPush = null;
  #zoomSettled = false;

  /** Constrained bounds for the view point. */
  #bounds = {};

  /** Depth-to-scale constant, from the farthest band point. */
  #fovFactor = 10;

  /**
   * A flat band: nearest and farthest share one elevation, so scale is 1
   * everywhere and y is a free coordinate between the two rows instead of a
   * function of elevation. Vertical scenes (a stair cut open in section)
   * use this; the projective solve divides by zero on it otherwise.
   */
  #flat = false;

  /** Whether the token band is flat (equal elevations): y free, scale 1. */
  get flat() { return this.#flat; }

  /** Token band for the viewed level: config.tokens with the level's overrides merged. */
  #tokenScaling = null;

  /** Sprite config for the viewed level: config.sprites with the level's overrides merged. */
  #spriteConfig = {};

  /** Spritesheet paths for the viewed level. */
  #spritesheets = [];

  /** Elevation of the deepest plane. */
  #bgDistance = -100;

  /** Elevation of the nearest plate at or behind the band's nearest plane. */
  #topPlate = -Infinity;

  /** The original and mixed-in CONFIG.Token.objectClass. */
  #originalTokenClass = null;
  #extendedTokenClass = null;

  /** The drag speed modifier in use on normal scenes. */
  #priorDragSpeedModifier;

  get config() {
    return this.scene.getFlag(MODULE, "config") ?? this.scene.flags[MODULE] ?? {};
  }

  get tokenScaling() {
    return this.#tokenScaling;
  }

  /**
   * Token bands by level id. A token takes the band of the level it stands
   * on, not the viewed one: on a scene with one level per storey, a token on
   * another storey drawn with the viewed storey's rows stands in the wrong
   * room.
   */
  #bands = new Map();

  /**
   * The band of a level: config.tokens with that level's overrides merged,
   * with its fovFactor and whether it is flat. No level means the viewed one.
   * @returns {{scaling: object, n: object, f: object, dp: number, a: number, flat: boolean}}
   */
  #band(levelId) {
    levelId ??= canvas.level?.id ?? "";
    let band = this.#bands.get(levelId);
    if ( band ) return band;
    const shared = this.config;
    const scaling = foundry.utils.mergeObject(shared.tokens ?? {}, shared.levels?.[levelId]?.tokens ?? {}, {inplace: false});
    foundry.utils.deepFreeze(scaling);
    const n = scaling.nearest, f = scaling.farthest;
    band = {scaling, n, f, dp: scaling.distancePixels ?? 250, a: 10, flat: false};
    if ( n && f ) {
      band.flat = (f.elevation === n.elevation) || (f.scale >= 1);
      if ( !band.flat ) band.a = (f.scale * -f.elevation) / (1 - f.scale);
    }
    this.#bands.set(levelId, band);
    return band;
  }

  /** The band a token's level gives it (the working copy's level, else the source's). */
  tokenBand(document) {
    return this.#band(document?._source?.level ?? document?.level);
  }

  get bgDistance() {
    return this.#bgDistance;
  }

  get fovFactor() {
    return this.#fovFactor;
  }

  /* ------------------------------------------ */
  /*  Life-cycle                                */
  /* ------------------------------------------ */

  async _onInit() {
    active = this;
    this.#configureLevel();
    this.#configureView();

    // Mixin the Token object class
    this.#originalTokenClass = CONFIG.Token.objectClass;
    this.#extendedTokenClass = VistaTokenMixin(this.#originalTokenClass);
    CONFIG.Token.objectClass = this.#extendedTokenClass;
  }

  /** @override */
  _registerHooks() {
    this.registerHook("canvasPan", this.#onCanvasPan.bind(this));
    this.registerHook("updateScene", this.#onUpdateScene.bind(this));
    this.registerHook("preCreateToken", this.#preCreateToken.bind(this));
    this.registerHook("preUpdateToken", this.#preUpdateToken.bind(this));
    this.registerHook("preMoveToken", this.#preMoveToken.bind(this));
    this.registerHook("updateToken", this.#fallThroughHole.bind(this));
    this.registerHook("updateToken", this.#onUpdateToken.bind(this));
    this.registerHook("createToken", this.#onFogTokenCreate.bind(this));
    this.registerHook("updateToken", this.#onFogTokenUpdate.bind(this));
    this.registerHook("getSceneContextOptions", this.#getSceneContextOptions.bind(this));
  }

  async _onDraw() {
    this.#sprites = [];

    // Sprites come from KTX2 atlases when the vista has them: one
    // GPU-compressed page holds every layer, so the whole scene is a couple
    // of texture uploads instead of a dozen full-size RGBA images. A sprite
    // names its `frame` in the sheet; `src` remains for a layer kept as its
    // own file.
    const frames = {};
    for ( const path of this.#spritesheets ) {
      try {
        const sheet = await PIXI.Assets.load(path);
        Object.assign(frames, sheet?.textures ?? {});
      } catch(err) {
        console.error(`${MODULE} | could not load spritesheet ${path}`, err);
      }
    }

    // Every sprite's own textures (its file, depth map, lighting maps) are
    // requested at once and the sprites are then built in their order: one
    // sprite after another made the Ziggurat's 65 lit sprites 65 rounds of
    // fetch and decode in a row (2026-09-27). The sheets above stay one by
    // one: PIXI caches a load by URL alone, so asking for a multi-pack's
    // pages together started pages 1-6 without ignoreMultiPack, each waited
    // on page 0 while page 0 waited on them, and the scene drew black (0.37.1).
    const entries = Object.entries(this.#spriteConfig);
    const loaded = await Promise.all(entries.map(([name, cfg]) => this.#loadSpriteTextures(name, cfg, frames)));
    const glows = [];
    // A layer's own sprite can be redrawn by a registered shader (smoke that wobbles, a frame of
    // leaves that sways): flags["vistabuilder-fx"].sprites = {"<sprite name>": {shader, speed, uniforms}},
    // or "<name>.<placement>" for one placement. A sprite with a depth map or light maps keeps those.
    const spriteFx = canvas.scene?.flags?.["vistabuilder-fx"]?.sprites ?? {};
    entries.forEach(([name, cfg], k) => {
      const {texture, depthMap, lightMaps} = loaded[k];
      if ( !texture ) return;
      cfg.restrictsLight ??= true;
      cfg.restrictsWeather ??= true;
      cfg.textureAlphaThreshold ??= 0.75;
      (cfg.placements ?? []).forEach((placement, i) => {
        const sprite = this.#drawSprite(`${name}.${i}`, cfg, texture, placement);
        if ( depthMap ) {
          sprite.setShaderClass(DepthParallaxShader);
          const u = sprite.shader.uniforms;
          u.depthMap = depthMap;
          u.depthRange = [cfg.depth.min ?? -200, cfg.depth.max ?? 0];
          sprite._depthParallax = true;
        }
        else if ( lightMaps ) {
          sprite.setShaderClass(NormalLightShader);
          const u = sprite.shader.uniforms;
          u.normalMap = lightMaps[0];
          u.positionMap = lightMaps[1];
          u.posMin = cfg.lighting.min;
          u.posMax = cfg.lighting.max;
          sprite.shader.room = cfg.lighting.room ?? null;
          // eight baked lights a layer (the Brass Tower basement's lamp and four glows, 2026-09-29)
          const bakes = (cfg.lighting.bake ?? []).slice(0, 8);
          sprite.shader.bakes = bakes.map(bk => ({light: bk.light, gain: bk.gain ?? 16}));
          bakes.forEach((bk, j) => { u[`bakeMap${j}`] = lightMaps[2 + j]; });
          u.bakeCount = bakes.length;
          sprite._lit = true;
        }
        else if ( spriteFx[name] || spriteFx[`${name}.${i}`] ) {
          this.#mountSpriteShader(sprite, spriteFx[`${name}.${i}`] ?? spriteFx[name]);
        }
        this.#sprites.push(sprite);
        canvas.primary.addChild(sprite);
        if ( cfg.glow?.src ) {
          glows.push({host: sprite, glow: cfg.glow});
        }
        if ( cfg.shade?.src ) {
          glows.push({host: sprite, glow: {...cfg.shade, kind: "shade"}});
        }
      });
    });
    if ( glows.length ) {
      await this.#drawGlows(glows);
    }
    if ( this.#dolly?.stations?.length ) await this.#drawDolly();
    if ( this.#zoom && !this.#zoomSettled ) await this.#drawZoom();
    if ( this.config.storm ) await this.#drawStorm();
    if ( this.fogOn ) {
      await this.#drawFog();
    }
    this.#updatePositions();
  }

  /**
   * The storm: every strike position gets a bolt mesh (hidden, drawn as added
   * light behind the vista), every sprite whose name starts with one of
   * storm.sky gets the StormSkyShader, and a ticker fires a strike at a random
   * position every storm.every seconds: three return strokes in half a second
   * (stormEnvelope), the bolt shown and the clouds round its top lit.
   */
  async #drawStorm() {
    const S = this.config.storm;
    const prefixes = S.sky ?? ["sky"];
    this.#stormSky = this.#sprites.filter(s => prefixes.some(p => s.name.startsWith(p)));
    for ( const s of this.#stormSky ) s.setShaderClass(StormSkyShader);
    const srcs = (S.bolts ?? []).map(b => b.src);
    const textures = await Promise.all(srcs.map(src => foundry.canvas.loadTexture(src).catch(err => {
      console.error(`${MODULE} | could not load bolt ${src}`, err);
      return null;
    })));
    this.#stormBolts = [];
    (S.strikes ?? []).forEach((st, i) => {
      const texture = textures[st.bolt ?? 0];
      if ( !texture ) return;
      const mesh = new foundry.canvas.primary.PrimarySpriteMesh({texture, name: `storm-bolt-${i}`});
      const h = st.h ?? texture.height;
      mesh.resize(texture.width * (h / texture.height), h);
      mesh.anchor.set(0.5, 0);
      mesh.elevation = S.elevation ?? -34;
      mesh.sort = 0;
      mesh.blendMode = PIXI.BLEND_MODES.ADD;
      mesh.visible = false;
      mesh.restrictsLight = false;
      mesh.restrictsWeather = false;
      mesh._config = {x: st.x, y: st.y, drift: st.drift ?? 0, driftY: 0, pinned: true};
      canvas.primary.addChild(mesh);
      this.#stormBolts.push({mesh, h});
    });
    this.#stormStrike = null;
    this.#stormNext = (performance.now() / 1000) + 2 + (Math.random() * 3);
    this.#stormTick = this.#tickStorm.bind(this);
    canvas.app.ticker.add(this.#stormTick);
  }

  /**
   * Glows (0.55.0): a sprite whose config has glow: {src, phase, kind, gain, speed}
   * gets a second mesh in register with it (the same placement, so the same
   * parallax and drift), drawn as added light just above it. src is the glow
   * picture (rgb = the light each pixel adds, black elsewhere), phase a grey
   * picture giving every emitter its own phase (one grey per star or flame), so
   * no two pulse together. kind "twinkle" (stars) or "flicker" (flames); gain
   * scales the light, speed the pulse. A sprite's shade: {src} (0.56.0) is drawn
   * the same way but multiplied and still, between the layer and its glow: its
   * colour is the factor (white leaves the layer as painted), to grade a layer
   * darker round the pools of light. The Fairy City's stars and flames,
   * his words 2026-11-04: "I want every star glowing and every torch flickering."
   */
  async #drawGlows(jobs) {
    const load = src => {
      if ( !src ) {
        return Promise.resolve(null);
      }
      return foundry.canvas.loadTexture(src).catch(err => {
        console.error(`${MODULE} | could not load glow ${src}`, err);
        return null;
      });
    };
    const textures = await Promise.all(jobs.map(j => Promise.all([load(j.glow.src), load(j.glow.phase)])));
    jobs.forEach(({host, glow}, i) => {
      const [texture, phase] = textures[i];
      if ( !texture ) {
        return;
      }
      const shade = glow.kind === "shade";
      const mesh = new foundry.canvas.primary.PrimarySpriteMesh({texture, name: `${host.name}.${shade ? "shade" : "glow"}`});
      const z = host._size;
      mesh.resize(z.width, z.height, {scaleX: z.scaleX, scaleY: z.scaleY});
      mesh.elevation = host.elevation;
      // a shade sits between its layer and that layer's glow
      mesh.sort = host.sort + (shade ? 0.25 : 0.5);
      mesh.angle = host.angle;
      mesh.skew.set(host.skew.x, host.skew.y);
      mesh.anchor.set(host.anchor.x, host.anchor.y);
      mesh.position.copyFrom(host.position);
      mesh.blendMode = shade ? PIXI.BLEND_MODES.MULTIPLY : PIXI.BLEND_MODES.ADD;
      mesh.restrictsLight = false;
      mesh.restrictsWeather = false;
      mesh.hoverFade = false;
      this.#replaceTransform(mesh);
      mesh.setShaderClass(GlowShader);
      const u = mesh.shader.uniforms;
      u.phaseMap = phase ?? texture;
      u.hasPhase = phase ? 1 : 0;
      u.kind = shade ? 2 : ((glow.kind === "flicker") ? 1 : 0);
      u.gain = glow.gain ?? 1;
      u.speed = glow.speed ?? 1;
      mesh._config = host._config;
      this.#sprites.push(mesh);
      canvas.primary.addChild(mesh);
    });
  }

  /**
   * The vista fog (0.58.0): the parts of the vista the players have not yet seen,
   * covered in the Novi Orbis unexplored look (parchment, grunge, vignette and the
   * animated mist of EmberRegionVisibilityFilter), his words 2026-11-04: "I want to
   * mask the portion of the vista players have not yet seen - in a similar fashion
   * to how we did the novi-orbis fog of war". A vista is seen as columns, so the fog
   * covers columns: flags.fog.spans [[x0, x1], ...] in canvas px are revealed, a
   * player-owned token reveals radius px either side of it, feather px soften the
   * edge. Core vision is not used: at darkness 0 with no walls a token would see the
   * whole canvas. The GM's client writes the spans; the GM sees the fog at gmAlpha.
   * A reveal fades away over fog.fadeMs (default 1500; 0 opens at once) (0.62.3), sweeping
   * outward from the ground already seen to the new edge (0.62.4).
   *
   * Foundry's own Fog of War controls drive it (0.63.0, his words 2026-12-01: "our fog,
   * foundry controls"). The drawing stays ours; the scene's settings decide:
   *   Exploration Mode   None: no fog. Shared: one uncovered ground for everyone
   *                      (flags.fog.spans). Individual: each player uncovers their own
   *                      (flags.fog.users[userId]), by the tokens they own; the GM sees
   *                      all of it; flags.fog.spans is still open to everyone.
   *   Unexplored Image   the picture the fog is made of, unless flags.fog.seamless names one
   *   Unexplored Color   tints the fog
   *   Explored Color     not used: a vista has no "seen once but out of sight now"
   *   Reset Fog of War   covers the vista again, then the tokens standing on it uncover
   *                      their ground
   * flags.fog now only tunes it (radius, feather, fadeMs, revealers, the look) and may be
   * absent.
   */
  get fogOn() {
    return (this.scene?.fog?.mode ?? 0) > CONST.FOG_EXPLORATION_MODES.DISABLED;
  }

  /** The spans this client sees uncovered, by the scene's Exploration Mode. */
  #fogSpans() {
    const F = this.scene.getFlag(MODULE, "fog") ?? {};
    const spans = [...(F.spans ?? [])];
    if ( this.scene.fog.mode === CONST.FOG_EXPLORATION_MODES.INDIVIDUAL ) {
      const users = F.users ?? {};
      const mine = game.user.isGM ? Object.values(users) : [users[game.user.id] ?? []];
      for ( const list of mine ) {
        spans.push(...(list ?? []));
      }
    }
    return spans;
  }

  /** Spans sorted and joined where they touch. */
  static #mergeSpans(spans) {
    const merged = [];
    for ( const s of [...spans].sort((p, q) => p[0] - q[0]) ) {
      const last = merged.at(-1);
      if ( last && (s[0] <= last[1]) ) {
        last[1] = Math.max(last[1], s[1]);
      }
      else {
        merged.push([Math.round(s[0]), Math.round(s[1])]);
      }
    }
    return merged;
  }

  /**
   * Foundry's Reset Fog of War (the "resetFog" socket event every client receives): the
   * GM's client covers the vista again, then the tokens standing on it uncover their ground.
   */
  async resetFog() {
    if ( !this.fogOn || !game.users.activeGM?.isSelf ) {
      return;
    }
    clearTimeout(this.#fogPending);
    await this.scene.update({[`flags.${MODULE}.fog.spans`]: [], [`flags.${MODULE}.fog.-=users`]: null});
    this.#revealFrom(this.scene.tokens.contents);
  }
  #fogMesh = null;
  #fogTexture = null;
  #fogData = null;
  #fogPending = null;
  /** The reveal strip as shown and as it is to become, 0..1 a column; the tick walks one to the other (0.62.3). */
  #fogNow = null;
  #fogGoal = null;
  #fogTick = null;
  #fogFade = null;

  async #drawFog() {
    const F = this.config.fog ?? {};
    const load = src => src ? foundry.canvas.loadTexture(src).catch(() => null) : Promise.resolve(null);
    // Foundry's Unexplored Image (the level's fog picture in v14) is the fog's picture unless the flags name one
    const picture = F.seamless ?? canvas.level?.fog?.src ?? this.scene.fog?.overlay ?? null;
    const [seamless, grunge] = await Promise.all([load(picture), load(F.grunge)]);
    const W = canvas.dimensions.width, H = canvas.dimensions.height;
    const n = Math.max(2, Math.ceil(W / 8));
    this.#fogData = new Uint8Array(n * 4);
    this.#fogTexture = PIXI.Texture.fromBuffer(this.#fogData, n, 1, {scaleMode: PIXI.SCALE_MODES.LINEAR});
    const mesh = new foundry.canvas.primary.PrimarySpriteMesh({texture: PIXI.Texture.WHITE, name: "vista-fog"});
    mesh.resize(W, H);
    mesh.position.set(0, 0);
    mesh.elevation = F.elevation ?? 1000;
    mesh.sort = 1e6;
    mesh.restrictsLight = false;
    mesh.restrictsWeather = false;
    mesh.hoverFade = false;
    mesh.setShaderClass(VistaFogShader);
    const u = mesh.shader.uniforms;
    u.revealTex = this.#fogTexture;
    u.seamlessTex = seamless ?? PIXI.Texture.WHITE;
    u.grungeTex = grunge ?? PIXI.Texture.WHITE;
    for ( const t of [seamless, grunge] ) {
      if ( t ) {
        t.baseTexture.wrapMode = PIXI.WRAP_MODES.REPEAT;
      }
    }
    u.seamlessSize = seamless ? [seamless.width, seamless.height] : [512, 512];
    u.grungeSize = grunge ? [grunge.width, grunge.height] : [512, 512];
    u.grungePower = grunge ? (F.grungePower ?? 0.2) : 0;
    u.vignetteColor = F.vignetteColor ?? [0.3, 0.2, 0.2];
    // Foundry's Unexplored Color tints the fog; unset, the fog keeps its picture's own colour
    const tint = this.scene.fog?.colors?.unexplored;
    u.fogTint = (tint != null) ? [...foundry.utils.Color.from(tint).rgb] : [1, 1, 1];
    u.animateFog = (F.animateFog ?? true) ? 1 : 0;
    u.canvasSize = [W, H];
    u.alpha = game.user.isGM ? (F.gmAlpha ?? 0.5) : 1;
    canvas.primary.addChild(mesh);
    this.#fogMesh = mesh;
    this.refreshFog();
    // the tokens already standing on the vista reveal their ground (any player-owned token
    // does: the far reveal on 2026-11-04 was the Xilbalba Guard, owned by a player)
    this.#revealFrom(canvas.scene.tokens.contents);
  }

  /** Paint the reveal strip from the scene's spans: 1 revealed, 0 not, feathered. */
  refreshFog() {
    if ( !this.#fogData || !this.#fogTexture ) {
      return;
    }
    const F = this.scene.getFlag(MODULE, "fog") ?? {};
    const spans = this.#fogSpans();
    const feather = Math.max(1, F.feather ?? 400);
    const n = this.#fogData.length / 4;
    const goal = new Float32Array(n);
    for ( let i = 0; i < n; i++ ) {
      const x = (i + 0.5) * 8;
      let r = 0;
      for ( const [x0, x1] of spans ) {
        const d = (x < x0) ? (x0 - x) : ((x > x1) ? (x - x1) : 0);
        r = Math.max(r, 1 - Math.min(d / feather, 1));
      }
      goal[i] = r * r * (3 - (2 * r));
    }
    // The first paint shows the fog as it stands. After that a reveal fades away over
    // fog.fadeMs (0.62.3, his words 2026-12-01: "when fog is revealed, it does not 'fade
    // away' it just instantly dissapears"), and it sweeps (0.62.4, his words: "the fade
    // should start at the revealed edge and fade toward the unrevealed edge"): a column
    // starts to clear later the farther it lies from ground that was already seen, so the
    // clearing runs outward from the old edge and reaches the new one as fadeMs ends.
    const fadeMs = F.fadeMs ?? 1500;
    if ( !this.#fogNow || (this.#fogNow.length !== n) || !(fadeMs > 0) ) {
      this.#fogNow = Float32Array.from(goal);
      this.#fogGoal = goal;
      this.#paintFog();
      return;
    }
    // each reveal starts from the strip as it is shown now, even in the middle of a fade
    const from = Float32Array.from(this.#fogNow);
    const far = new Float32Array(n).fill(Infinity);        // columns to the nearest ground already seen
    let last = -Infinity;
    for ( let i = 0; i < n; i++ ) {
      if ( from[i] >= 0.999 ) {
        last = i;
      }
      far[i] = i - last;
    }
    last = Infinity;
    for ( let i = n - 1; i >= 0; i-- ) {
      if ( from[i] >= 0.999 ) {
        last = i;
      }
      far[i] = Math.min(far[i], last - i);
    }
    let reach = 0;
    for ( let i = 0; i < n; i++ ) {
      if ( (goal[i] !== from[i]) && Number.isFinite(far[i]) ) {
        reach = Math.max(reach, far[i]);
      }
    }
    const SWEEP = 0.6;                                      // the share of fadeMs the front takes to cross; the rest is each column's own fade
    this.#fogGoal = goal;
    this.#fogFade = {from, far, reach, t: 0, fadeMs, sweep: SWEEP};
    if ( this.#fogTick ) {
      return;
    }
    this.#fogTick = () => {
      const A = this.#fogFade, now = this.#fogNow, to = this.#fogGoal;
      A.t += canvas.app.ticker.deltaMS;
      const own = A.fadeMs * (1 - A.sweep);
      for ( let i = 0; i < now.length; i++ ) {
        if ( to[i] === A.from[i] ) {
          now[i] = to[i];
          continue;
        }
        // nothing seen yet anywhere: no edge to start from, so the whole reveal fades together
        const wait = ((A.reach > 0) && Number.isFinite(A.far[i])) ? ((A.far[i] / A.reach) * A.fadeMs * A.sweep) : 0;
        const k = Math.clamp((A.t - wait) / own, 0, 1);
        now[i] = A.from[i] + ((to[i] - A.from[i]) * k * k * (3 - (2 * k)));
      }
      this.#paintFog();
      if ( A.t >= A.fadeMs ) {
        this.#fogNow.set(to);
        this.#paintFog();
        canvas.app.ticker.remove(this.#fogTick);
        this.#fogTick = null;
        this.#fogFade = null;
      }
    };
    canvas.app.ticker.add(this.#fogTick);
  }

  /** Write the strip as shown into the reveal texture. */
  #paintFog() {
    if ( !this.#fogData || !this.#fogTexture || !this.#fogNow ) {
      return;
    }
    const now = this.#fogNow;
    for ( let i = 0; i < now.length; i++ ) {
      const v = Math.round(255 * now[i]);
      this.#fogData.set([v, v, v, 255], i * 4);
    }
    this.#fogTexture.baseTexture.resource?.update?.();
    this.#fogTexture.baseTexture.update();
  }

  /** A player-owned token placed on this vista reveals its columns (the GM's client writes). */
  #onFogTokenCreate(document) {
    if ( (document.parent !== this.scene) || !this.fogOn ) {
      return;
    }
    this.#revealFrom([document]);
  }

  /** ... and so does one that moves or is shown. */
  #onFogTokenUpdate(document, change) {
    if ( (document.parent !== this.scene) || !this.fogOn ) {
      return;
    }
    if ( !(("x" in change) || ("hidden" in change)) ) {
      return;
    }
    this.#revealFrom([document]);
  }

  #revealFrom(documents) {
    if ( !game.users.activeGM?.isSelf || !this.fogOn ) {
      return;
    }
    const F = this.scene.getFlag(MODULE, "fog") ?? {};
    const R = F.radius ?? 1000;
    const own = this.scene.fog.mode === CONST.FOG_EXPLORATION_MODES.INDIVIDUAL;
    const shared = (F.spans ?? []).map(s => [...s]);
    const users = Object.fromEntries(Object.entries(F.users ?? {}).map(([id, list]) => [id, (list ?? []).map(s => [...s])]));
    const grew = new Set();
    // fog.revealers names the only tokens that reveal (0.58.5; The Fairy City: Nabu Nabu
    // alone, his words 2026-11-04: "ONLY nabu-nabu should reveal fog on this specifc map");
    // without it, any player-owned token does
    const names = Array.isArray(F.revealers) ? F.revealers : null;
    for ( const doc of documents ) {
      const reveals = names ? (names.includes(doc.name) || names.includes(doc.actor?.name)) : doc.hasPlayerOwner;
      if ( !reveals || doc.hidden ) {
        continue;
      }
      // a vista token's x is its centre (its object's center.x is x), not its left edge
      const cx = doc._source?.x ?? doc.x;
      const a = Math.max(0, cx - R), b = Math.min(canvas.dimensions.width, cx + R);
      // Individual: the token uncovers for the players who own it; one nobody owns (a named
      // revealer run by the GM) uncovers for everyone, as in Shared
      const owners = own ? game.users.filter(u => !u.isGM && doc.testUserPermission(u, "OWNER")) : [];
      const lists = owners.length ? owners.map(u => [u.id, (users[u.id] ??= [])]) : [["", shared]];
      for ( const [id, list] of lists ) {
        if ( list.some(([x0, x1]) => (x0 <= a) && (x1 >= b)) ) {
          continue;
        }
        list.push([a, b]);
        grew.add(id);
      }
    }
    if ( !grew.size ) {
      return;
    }
    const update = {};
    for ( const id of grew ) {
      if ( id === "" ) {
        update[`flags.${MODULE}.fog.spans`] = ArsVistaManager.#mergeSpans(shared);
      }
      else {
        update[`flags.${MODULE}.fog.users.${id}`] = ArsVistaManager.#mergeSpans(users[id]);
      }
    }
    clearTimeout(this.#fogPending);
    this.#fogPending = setTimeout(() => this.scene.update(update), 250);
  }

  #tickStorm() {
    const S = this.config.storm ?? {};
    const t = performance.now() / 1000;
    if ( !this.#stormStrike && (t >= this.#stormNext) && this.#stormBolts.length ) {
      this.#stormStrike = {k: Math.floor(Math.random() * this.#stormBolts.length), t0: t};
    }
    let e = 0;
    const st = this.#stormStrike;
    if ( st ) {
      const dt = t - st.t0;
      e = stormEnvelope(dt);
      if ( dt > STORM_STROKES.at(-1)[1] ) {
        this.#stormStrike = null;
        const [lo, hi] = S.every ?? [5, 14];
        this.#stormNext = t + lo + (Math.random() * (hi - lo));
      }
    }
    const bolt = this.#stormStrike ? this.#stormBolts[this.#stormStrike.k] : null;
    for ( const b of this.#stormBolts ) {
      const on = (b === bolt) && (e > 0);
      b.mesh.visible = on;
      if ( !on ) continue;
      b.mesh.alpha = Math.min(e, 1);
      const p = this.getParallaxPosition(b.mesh._config);
      b.mesh.position.set(p.x, p.y);
    }
    const flash = e * (S.strength ?? 1);
    for ( const sky of this.#stormSky ) {
      const u = sky.shader?.uniforms;
      if ( !u ) continue;
      if ( !bolt || (flash <= 0) ) {
        u.flash = 0;
        continue;
      }
      // the bolt's top in the sprite's own 0..1 coordinates, the glow's size likewise
      const w = sky.texture.width * Math.abs(sky.scale.x);
      const h = sky.texture.height * Math.abs(sky.scale.y);
      u.flash = flash;
      u.glowCenter[0] = (bolt.mesh.position.x - sky.position.x) / w;
      u.glowCenter[1] = (bolt.mesh.position.y - sky.position.y) / h;
      u.glowSize[0] = (bolt.h * 0.9) / w;
      u.glowSize[1] = (bolt.h * 0.45) / h;
    }
  }

  /**
   * One sprite's textures: its colour (a sheet frame or its own file), its
   * depth map and its lighting maps, the last two requested together. A
   * failure is logged and leaves that texture null; with no colour the sprite
   * is skipped.
   */
  async #loadSpriteTextures(name, cfg, frames) {
    let texture = null;
    try {
      texture = cfg.frame ? frames[cfg.frame]
                          : await foundry.canvas.loadTexture(cfg.src);
      if ( !texture ) throw new Error(`no frame "${cfg.frame ?? cfg.src}"`);
    } catch(err) {
      console.error(`${MODULE} | could not load ${cfg.frame ?? cfg.src}`, err);
      return {texture: null, depthMap: null, lightMaps: null};
    }
    const depth = cfg.depth?.src ? foundry.canvas.loadTexture(cfg.depth.src).catch(err => {
      console.error(`${MODULE} | could not load depth map ${cfg.depth.src}`, err);
      return null;
    }) : null;
    const lit = (cfg.lighting?.normal && this.config.lighting) ? this.#loadLightMaps(name, cfg) : null;
    const [depthMap, lightMaps] = await Promise.all([depth, lit]);
    return {texture, depthMap, lightMaps};
  }

  /**
   * A lit sprite's normal map, position map and up to four baked passes, or
   * null when any of them fails (the sprite then draws unlit).
   */
  async #loadLightMaps(name, cfg) {
    try {
      const maps = await Promise.all([foundry.canvas.loadTexture(cfg.lighting.normal),
        foundry.canvas.loadTexture(cfg.lighting.position),
        ...(cfg.lighting.bake ?? []).slice(0, 8).map(bk => foundry.canvas.loadTexture(bk.src))]);
      // loadTexture answers a failed load with null, not an error: the sprite
      // got the lit shader with an empty sampler before (v7 review, 2026-09-27)
      if ( maps.some(t => !t) ) throw new Error("a map did not load");
      // Each pixel's own normal and position, never an average: with the
      // canvas drawn below full size the GPU read the maps from mipmaps,
      // where an object's edge averages with the empty space round it,
      // and every silhouette took a light rim in a dark room (2026-09-25).
      for ( const t of maps ) {
        t.baseTexture.mipmap = PIXI.MIPMAP_MODES.OFF;
        t.baseTexture.scaleMode = PIXI.SCALE_MODES.NEAREST;
      }
      return maps;
    } catch(err) {
      console.error(`${MODULE} | could not load lighting maps for ${name}`, err);
      return null;
    }
  }

  /**
   * One sprite over the whole canvas whose shader composes the view from the
   * two stations either side of the camera (DollyShader). It sits at
   * elevation -100 like a plate, so tokens draw over it.
   */
  async #drawDolly() {
    this.#dollyStations = [];
    for ( const st of this.#dolly.stations ) {
      try {
        const [color, depth] = await Promise.all([foundry.canvas.loadTexture(st.src), foundry.canvas.loadTexture(st.depth)]);
        this.#dollyStations.push({center: st.center, color, depth});
      } catch(err) {
        console.error(`${MODULE} | could not load dolly station ${st.src}`, err);
      }
    }
    if ( !this.#dollyStations.length ) return;
    this.#dollyStations.sort((a, b) => a.center - b.center);
    this.#dollyBehind = null;
    const bh = this.#dolly.behind;
    if ( bh?.src ) {
      try {
        const [color, depth] = await Promise.all([foundry.canvas.loadTexture(bh.src), foundry.canvas.loadTexture(bh.depth)]);
        this.#dollyBehind = {center: bh.center ?? this.#dollyStations[0].center, color, depth};
      } catch(err) {
        console.error(`${MODULE} | could not load dolly behind ${bh.src}`, err);
      }
    }
    const d = canvas.dimensions;
    const sprite = new foundry.canvas.primary.PrimarySpriteMesh({texture: this.#dollyStations[0].color, name: "dolly"});
    sprite.resize(d.width, d.height, {scaleX: 1, scaleY: 1});
    sprite.position.set(0, 0);
    sprite.elevation = -100;
    sprite.sort = -1;
    sprite.restrictsLight = true;
    sprite.restrictsWeather = true;
    sprite.setShaderClass(DollyShader);
    const u = sprite.shader.uniforms;
    u.canvasSize = [d.width, d.height];
    u.stW = this.#dolly.stationWidth;
    u.vignette = this.#dolly.camera?.vignette ?? 0;
    u.grain = this.#dolly.camera?.grain ?? 0;
    sprite._config = {x: 0, y: 0, elevation: -100, pinned: true};
    sprite._dolly = true;
    this.#sprites.push(sprite);
    canvas.primary.addChild(sprite);
  }

  /**
   * The inner vista as an ordinary sprite: its plate over the whole canvas,
   * pinned at the back like any one-plate vista.
   */
  #zoomInnerSprite() {
    const d = canvas.dimensions;
    return {src: this.#zoom.inner.src, placements: [{x: 0, y: 0, width: d.width, height: d.height,
      elevation: -100, sort: -1, pinned: true}]};
  }

  /**
   * The zoom's outer vista: one sprite over the canvas drawn by ZoomShader,
   * which at rest is the outer plate with the inner plate shown through the
   * opening, and during a push grows every pixel by its own depth.
   */
  async #drawZoom() {
    const Z = this.#zoom;
    let tex;
    try {
      tex = await Promise.all([Z.outer.src, Z.outer.depth, Z.inner.src].map(p => foundry.canvas.loadTexture(p)));
      if ( tex.some(t => !t) ) {
        throw new Error("a zoom picture did not load");
      }
    } catch(err) {
      console.error(`${MODULE} | could not load the zoom pictures`, err);
      return;
    }
    const [outer, depth, inner] = tex;
    const d = canvas.dimensions;
    const sprite = new foundry.canvas.primary.PrimarySpriteMesh({texture: outer, name: "zoom"});
    sprite.resize(d.width, d.height, {scaleX: 1, scaleY: 1});
    sprite.position.set(0, 0);
    sprite.elevation = -100;
    sprite.sort = -1;
    sprite.restrictsLight = true;
    sprite.restrictsWeather = true;
    sprite.setShaderClass(ZoomShader);
    const u = sprite.shader.uniforms;
    // The opening is given in the outer plate's pixels; the plate fills the canvas.
    const o = Z.opening;
    const kx = d.width / outer.width, ky = d.height / outer.height;
    u.depO = depth;
    u.texI = inner;
    u.canvasSize = [d.width, d.height];
    u.centre = [d.width / 2, d.height / 2];
    u.rect = [o.x * kx, o.y * ky, o.width * kx, o.height * ky];
    u.rOpen = Math.clamp(o.r ?? 0.5, 0, 0.99);
    u.zOpen = 1 / (1 - u.rOpen);
    u.d = 0;
    u.g = 0;
    u.steps = 0;
    sprite._config = {x: 0, y: 0, elevation: -100, pinned: true};
    sprite._zoom = true;
    this.#zoomMesh = sprite;
    this.#sprites.push(sprite);
    canvas.primary.addChild(sprite);
  }

  /**
   * Called by the module's updateScene hook with the changed foundry-vistabuilder flags,
   * flattened. A change that only starts a push or settles the zoom is played
   * here without redrawing the canvas; anything else (going back out) returns
   * false and the canvas redraws.
   */
  onZoomFlags(scene, flat) {
    if ( (scene.id !== this.scene.id) || !this.#zoom ) {
      return false;
    }
    const keys = Object.keys(flat);
    if ( !keys.length || !keys.every(k => k.startsWith("zoom.push") || (k === "zoom.stage")) ) {
      return false;
    }
    const push = keys.some(k => k.startsWith("zoom.push"));
    if ( flat["zoom.stage"] === "outer" ) {
      // Back to the outer vista in place, then push again if asked: the macro
      // writes both at once, so every run is one push however often it runs.
      this.#unsettle().then(() => {
        if ( push ) {
          this.#startPush();
        }
      });
      return true;
    }
    if ( flat["zoom.stage"] === "inner" ) {
      // The push settles it here itself; a client that missed the push (it
      // joined late, or its canvas was busy) is brought in now.
      if ( !this.#zoomSettled && !this.#zoomTick ) {
        this.#settleInner();
      }
      return true;
    }
    if ( push ) {
      this.#startPush();
    }
    return true;
  }

  /**
   * The outer vista again, drawn in place of the settled inner plate: the
   * inner sprite goes and the zoom mesh is rebuilt at rest. A push running
   * here is stopped.
   */
  async #unsettle() {
    if ( this.#zoomTick ) {
      canvas.app.ticker.remove(this.#zoomTick);
      this.#zoomTick = null;
    }
    if ( this.#zoomMesh && !this.#zoomMesh.destroyed ) {
      this.#zoomMesh.destroy();
    }
    this.#zoomMesh = null;
    for ( const s of this.#sprites ) {
      if ( (s.name === "zoomInner.0") && !s.destroyed ) {
        s.destroy();
      }
    }
    this.#sprites = this.#sprites.filter(s => !s.destroyed);
    this.#zoomSettled = false;
    await this.#drawZoom();
  }

  /**
   * Push into the opening. The camera moves toward the opening's plane by d
   * (in units where a pixel of depth r lies 1 / (1 - r) away: the token plane
   * at 1, the sky at infinity) and sideways by g of the way to straight in
   * front of it, so a pixel at distance Z grows Z / (Z - d) times: near things
   * grow fastest and slide off the edges, the sky holds. The push ends when
   * the opening has grown F times and fills the view; the opening's growth
   * runs on a log scale with ease-in-out, so the move reads as steady.
   */
  #startPush() {
    const mesh = this.#zoomMesh;
    if ( !mesh || mesh.destroyed || this.#zoomSettled || this.#zoomTick ) {
      return;
    }
    const u = mesh.shader.uniforms;
    const F = Math.max(u.canvasSize[0] / u.rect[2], u.canvasSize[1] / u.rect[3]);
    const dEnd = u.zOpen * (1 - (1 / F));
    const duration = this.config.zoom?.duration ?? ZOOM_MS;
    const start = performance.now();
    this.#zoomPush = {F, dEnd, duration, start};
    this.#zoomTick = () => {
      const t = Math.clamp((performance.now() - start) / duration, 0, 1);
      const e = (t < 0.5) ? (4 * t * t * t) : (1 - (Math.pow((-2 * t) + 2, 3) / 2));
      const m = Math.pow(F, e);
      u.d = u.zOpen * (1 - (1 / m));
      u.g = (dEnd > 0) ? (u.d / dEnd) : 1;
      u.steps = ZOOM_STEPS;
      if ( t >= 1 ) {
        canvas.app.ticker.remove(this.#zoomTick);
        this.#zoomTick = null;
        this.#settleInner();
      }
    };
    canvas.app.ticker.add(this.#zoomTick);
  }

  /**
   * The inner vista takes over: its plate drawn as an ordinary sprite in place
   * of the zoom mesh, which at the end of the push showed exactly that. The
   * active GM records it on the scene, so every later draw is the inner vista.
   */
  #settleInner() {
    if ( this.#zoomSettled ) {
      return;
    }
    this.#zoomSettled = true;
    const mesh = this.#zoomMesh;
    const cfg = this.#zoomInnerSprite();
    const texture = mesh?.shader?.uniforms?.texI;
    const place = texture => {
      const sprite = this.#drawSprite("zoomInner.0", cfg, texture, cfg.placements[0]);
      this.#sprites.push(sprite);
      canvas.primary.addChild(sprite);
      if ( mesh && !mesh.destroyed ) {
        mesh.destroy();
      }
      this.#zoomMesh = null;
    };
    if ( texture ) {
      place(texture);
    }
    else {
      foundry.canvas.loadTexture(cfg.src).then(t => {
        if ( t ) {
          place(t);
        }
      });
    }
    if ( game.users.activeGM?.isSelf && (this.scene.getFlag(MODULE, "zoom.stage") !== "inner") ) {
      this.scene.update({[`flags.${MODULE}.zoom.stage`]: "inner"});
    }
  }

  async _onReady() {
    canvas._constrainView = this._constrainView.bind(this);
    canvas.pan({scale: 0}); // Apply the constraint to the initial view, at the fill scale
    // A token that changed storey takes its user's view with it
    const token = canvas.tokens.controlled.find(t => t.document._source.level === canvas.level?.id);
    if ( token ) canvas.pan(token.center);
  }

  async _onTearDown() {
    // Restore the Token object class
    if ( CONFIG.Token.objectClass === this.#extendedTokenClass ) {
      CONFIG.Token.objectClass = this.#originalTokenClass;
    }
    this.#extendedTokenClass = this.#originalTokenClass = null;

    for ( const s of this.#sprites ) {
      if ( !s.destroyed ) s.destroy();
    }
    this.#sprites = [];

    if ( this.#fogMesh && !this.#fogMesh.destroyed ) {
      this.#fogMesh.destroy();
    }
    this.#fogMesh = null;
    this.#fogTexture?.destroy(true);
    this.#fogTexture = null;
    if ( this.#fogTick ) canvas.app.ticker.remove(this.#fogTick);
    this.#fogTick = null;
    this.#fogNow = this.#fogGoal = this.#fogData = this.#fogFade = null;
    if ( this.#stormTick ) canvas.app.ticker.remove(this.#stormTick);
    this.#stormTick = null;
    for ( const b of this.#stormBolts ) {
      if ( !b.mesh.destroyed ) b.mesh.destroy();
    }
    this.#stormBolts = [];
    this.#stormSky = [];
    this.#stormStrike = null;

    if ( this.#zoomTick ) {
      canvas.app.ticker.remove(this.#zoomTick);
    }
    this.#zoomTick = null;
    this.#zoomPush = null;
    this.#zoomMesh = null;

    if ( this.#priorDragSpeedModifier !== undefined ) {
      CONFIG.Canvas.dragSpeedModifier = this.#priorDragSpeedModifier;
    }
    canvas._constrainView = foundry.canvas.Canvas.prototype._constrainView.bind(canvas);
    if ( active === this ) active = null;
  }

  /* ------------------------------------------ */
  /*  Level configuration                       */
  /* ------------------------------------------ */

  /**
   * Merge the viewed level's overrides over the shared config: token band,
   * sprites, spritesheets. Recompute fovFactor and bgDistance from the
   * result. Runs at init, so the band exists before core draws tokens.
   */
  #configureLevel() {
    const shared = this.config;
    const levelCfg = shared.levels?.[canvas.level?.id] ?? {};

    this.#bands.clear();
    this.#bandCameras.clear();
    const band = this.#band(canvas.level?.id);
    this.#tokenScaling = band.scaling;
    this.#flat = band.flat;
    this.#fovFactor = band.a;

    // Deep-cloned: drawing copies shared props into placements and assigns
    // defaults, which must never write through into the scene's flag data.
    this.#spriteConfig = foundry.utils.deepClone(
      foundry.utils.mergeObject(shared.sprites ?? {}, levelCfg.sprites ?? {}, {inplace: false}));
    this.#spritesheets = [...(shared.spritesheets ?? []), ...(levelCfg.spritesheets ?? [])];

    this.#dolly = shared.dolly ?? null;

    // A zoom whose push has run is the inner vista: its plate is an ordinary
    // sprite, nothing of the outer is drawn.
    this.#zoom = shared.zoom ?? null;
    this.#zoomSettled = false;
    if ( this.#zoom && (this.#zoom.stage === "inner") ) {
      this.#spriteConfig.zoomInner = this.#zoomInnerSprite();
      this.#zoomSettled = true;
    }

    // Background distance: explicit config wins, else the floor of the
    // deepest sprite placement, baseline -100.
    if ( shared.bgDistance ) this.#bgDistance = shared.bgDistance;
    else {
      let deepest = -100;
      for ( const s of Object.values(this.#spriteConfig) ) {
        for ( const p of (s.placements ?? []) ) {
          if ( Number.isNumeric(p.elevation) && (p.elevation < deepest) ) deepest = p.elevation;
        }
      }
      this.#bgDistance = Math.floor(deepest);
    }

    // The nearest plate inside the token band (at or behind its nearest plane),
    // for tokens.alwaysVisible.
    const near = this.#tokenScaling?.nearest?.elevation ?? 0;
    this.#topPlate = -Infinity;
    for ( const s of Object.values(this.#spriteConfig) ) {
      for ( const p of (s?.placements ?? []) ) {
        const e = p.elevation;
        if ( Number.isNumeric(e) && (e <= near) && (e > this.#topPlate) ) this.#topPlate = e;
      }
    }
  }

  /**
   * Configure the view point, center, and drag speed. When the config
   * carries dimensions, the initial view position is set from them and
   * _constrainView fills the window vertically.
   */
  #configureView() {
    const d = canvas.dimensions;
    this.#center = {x: d.width / 2, y: d.height / 2};

    const dims = this.config.dimensions;
    if ( dims?.canvas && ((dims.canvas.width !== d.width) || (dims.canvas.height !== d.height)) ) {
      console.warn(`${MODULE} | configured canvas ${dims.canvas.width}x${dims.canvas.height} does not match `
        + `scene dimensions ${d.width}x${d.height}`);
    }

    // A level's own initial view, else one centred on its band's rows: on a
    // scene with a level per storey the storey switched to is the one shown.
    const levelCfg = this.config.levels?.[canvas.level?.id];
    let initial = levelCfg?.initial ?? dims?.initial ?? {x: this.#center.x, y: 0.6 * (dims?.view?.height ?? d.height)};
    const n = this.#tokenScaling?.nearest;
    if ( !levelCfg?.initial && levelCfg?.tokens?.nearest && dims?.view && n ) {
      initial = {x: initial.x, y: n.y - (dims.view.height / 2)};
    }
    this.#view = {x: initial.x, y: initial.y};
    this.#dollyRest = initial.x;
    canvas.scene._viewPosition = {...this.#view, scale: 1.0};

    this.#priorDragSpeedModifier = CONFIG.Canvas.dragSpeedModifier;
    CONFIG.Canvas.dragSpeedModifier = 0.1;
  }

  /* ------------------------------------------ */
  /*  View constraint                           */
  /* ------------------------------------------ */

  /**
   * Fill the window vertically and clamp the view point so the visible
   * rectangle stays inside the canvas. Bound over Canvas#_constrainView
   * while the vista is active. CONFIG.debug.vista = true shows the whole
   * canvas instead.
   */
  _constrainView({x, y, scale}={}) {
    const dims = this.config.dimensions;
    if ( !dims?.view ) {
      return foundry.canvas.Canvas.prototype._constrainView.call(globalThis.canvas, {x, y, scale});
    }
    x ??= this.#view.x;
    y ??= this.#view.y;
    const {view: v, canvas: c} = dims;

    if ( CONFIG.debug.vista ) {
      const debugScale = window.innerWidth / (1.5 * v.width);
      this.#bounds.minX = this.#bounds.minY = 0;
      this.#bounds.maxX = c.width;
      this.#bounds.maxY = c.height;
      return foundry.canvas.Canvas.prototype._constrainView.call(globalThis.canvas, {x, y, scale: debugScale});
    }

    // dimensions.fill === "width": a vertical vista. The canvas width fills
    // the window, x is locked to the centre, and only y scrolls.
    const fillWidth = dims.fill === "width";
    const fillScale = fillWidth ? (window.innerWidth / c.width) : (window.innerHeight / v.height);

    // dimensions.maxZoom: the wheel zooms between the fill scale and maxZoom
    // times it (core's own maximum caps it too). Never below fill: there is
    // no picture past the canvas edges. A pan that names no scale keeps the
    // current one.
    let s = fillScale;
    if ( Number.isNumeric(dims.maxZoom) && (dims.maxZoom > 1) ) {
      const top = Math.max(fillScale, Math.min(fillScale * dims.maxZoom, canvas.dimensions.scale.max));
      s = Math.clamp(Number.isNumeric(scale) ? scale : canvas.stage.scale.x, fillScale, top);
    }

    // At the fill scale this is the old lock: a vertical vista's x held at
    // the centre, a horizontal vista's y held at the centre of its rows.
    const tx = (window.innerWidth / s) / 2;
    const ty = (window.innerHeight / s) / 2;
    this.#bounds.minX = Math.min(tx, c.width / 2);
    this.#bounds.maxX = Math.max(c.width - tx, c.width / 2);
    this.#bounds.minY = ty;
    this.#bounds.maxY = c.height - ty;

    x = Math.clamp(x, this.#bounds.minX, this.#bounds.maxX);
    y = Math.clamp(y, this.#bounds.minY, this.#bounds.maxY);
    return foundry.canvas.Canvas.prototype._constrainView.call(globalThis.canvas, {x, y, scale: s});
  }

  /* ------------------------------------------ */
  /*  Parallax                                  */
  /* ------------------------------------------ */

  /**
   * The offset of the parallax position from the source position. The clamp
   * means positive elevation (in front of the tokens) pans with the token
   * plane, never faster. A sprite with pinned: true instead moves with the
   * backdrop (zero offset, like a sprite at bgDistance) while its elevation
   * still decides draw order — a foreground tree the tokens pass behind that
   * stays glued to the painted background.
   *
   * tokens.parallaxScale multiplies the stock 0.2 factor (1 = ember's
   * behaviour, small values = the slight drift a close-up room wants,
   * 0 = none). It rides the merged band, so per-level overrides apply.
   */
  getParallaxOffset(elevation) {
    const ratio = 1 - Math.max(elevation / this.#bgDistance, 0);
    const s = 0.2 * (this.#tokenScaling?.parallaxScale ?? 1);
    return {x: s * ratio * (this.#view.x - this.#center.x),
            y: s * ratio * (this.#view.y - this.#center.y)};
  }

  /** Whether this vista is in dolly mode. */
  get dolly() {
    return !!this.#dolly;
  }

  /**
   * Dolly mode: the camera trucks along the canvas with the view. A point whose
   * document x is its column at the token plane is drawn at
   * view + scale(e) * (x - view): the token plane moves with the canvas, the
   * horizon holds still on screen, and everything between moves in proportion
   * to its distance. Pinned sprites hold still on screen.
   */
  /** A token's sideways scale under the dolly: the band's scale, reduced by dolly.strength. */
  dollyScale(elevation) {
    const k = this.#dolly?.strength ?? 1;
    return 1 - (k * (1 - this.getElevationScale(elevation)));
  }

  dollyDrawnX(x, elevation) {
    const v = this.#view.x;
    return v + (this.dollyScale(elevation) * (x - v));
  }

  /** The document x of a point drawn at xDrawn at this elevation. */
  dollySourceX(xDrawn, elevation) {
    const v = this.#view.x;
    return v + ((xDrawn - v) / this.dollyScale(elevation));
  }

  getParallaxPosition({x, y, elevation, pinned, drift, driftY}) {
    // A drifting layer (a sky behind a pinned vista) follows that part of the
    // view's move whatever the band's parallax: 0 moves with the canvas like a
    // pinned layer, 1 holds still on screen. Tokens carry no drift.
    if ( drift || driftY ) return {x: x + ((drift ?? 0) * (this.#view.x - this.#center.x)),
                                   y: y + ((driftY ?? 0) * (this.#view.y - this.#center.y))};
    if ( this.#dolly ) {
      if ( pinned ) return {x: x + (this.#view.x - this.#dollyRest), y};
      return {x: this.dollyDrawnX(x, elevation), y};
    }
    const point = this.getParallaxOffset(pinned ? this.#bgDistance : elevation);
    point.x = x + point.x;
    point.y = y + point.y;
    return point;
  }

  getSourcePosition({x, y, elevation, pinned, drift, driftY}) {
    if ( drift || driftY ) return {x: x - ((drift ?? 0) * (this.#view.x - this.#center.x)),
                                   y: y - ((driftY ?? 0) * (this.#view.y - this.#center.y))};
    if ( this.#dolly ) {
      if ( pinned ) return {x: x - (this.#view.x - this.#dollyRest), y};
      return {x: this.dollySourceX(x, elevation), y};
    }
    const point = this.getParallaxOffset(pinned ? this.#bgDistance : elevation);
    point.x = x - point.x;
    point.y = y - point.y;
    return point;
  }

  #onCanvasPan(_canvas, view) {
    this.#view.x = view.x;
    this.#view.y = view.y;
    this.#updatePositions();
  }

  #updatePositions() {
    if ( CONFIG.debug.vista ) return;

    for ( let i = this.#sprites.length - 1; i >= 0; i-- ) {
      const sprite = this.#sprites[i];
      if ( sprite.destroyed ) { this.#sprites.splice(i, 1); continue; }
      // The zoom draws over the whole canvas whatever the view; its ticker moves it.
      if ( sprite._zoom ) {
        continue;
      }
      if ( sprite._dolly ) {
        // The two stations either side of the camera, and how far it is from each.
        const v = this.#view.x;
        const st = this.#dollyStations;
        let k0 = 0;
        while ( (k0 < st.length - 1) && (st[k0 + 1].center <= v) ) k0++;
        const k1 = (v <= st[0].center) ? 0 : Math.min(k0 + 1, st.length - 1);
        if ( v <= st[0].center ) k0 = 0;
        const a = st[k0], b = st[k1];
        const u = sprite.shader.uniforms;
        u.tex0 = a.color; u.dep0 = a.depth; u.cen0 = a.center;
        u.tex1 = b.color; u.dep1 = b.depth; u.cen1 = b.center;
        u.viewX = v;
        u.mixW = (k0 === k1) ? 0 : Math.clamp((v - a.center) / (b.center - a.center), 0, 1);
        u.steps0 = Math.clamp(Math.ceil(Math.abs(v - a.center) / 3), 1, 160);
        u.steps1 = Math.clamp(Math.ceil(Math.abs(v - b.center) / 3), 1, 160);
        const bh = this.#dollyBehind;
        u.hasB = bh ? 1 : 0;
        if ( bh ) {
          u.texB = bh.color; u.depB = bh.depth; u.cenB = bh.center;
          u.stepsB = Math.clamp(Math.ceil(Math.abs(v - bh.center) / 3), 1, 160);
        }
        // The visible window in canvas px, for the screen effects.
        const zoom = canvas.stage.scale.x;
        const sw = canvas.screenDimensions[0] / zoom, sh = canvas.screenDimensions[1] / zoom;
        u.viewRect = [v - (sw / 2), this.#view.y - (sh / 2), sw, sh];
        continue;
      }
      if ( sprite._depthParallax ) {
        // The sprite stays where it is; its shader moves each pixel by the
        // offset of that pixel's own elevation. `pan` is the offset of the
        // token plane (ratio 1) in the sprite's own 0..1 coordinates.
        sprite.position.set(sprite._config.x ?? 0, sprite._config.y ?? 0);
        const o = this.getParallaxOffset(0);
        const u = sprite.shader.uniforms;
        u.pan[0] = o.x / sprite.width;
        u.pan[1] = o.y / sprite.height;
        u.bgDistance = this.#bgDistance;
        u.steps = Math.min(128, Math.ceil(Math.max(Math.abs(o.x), Math.abs(o.y)) / 1.5));
        continue;
      }
      const p = this.getParallaxPosition(sprite._config);
      sprite.position.set(p.x, p.y);
    }

    for ( const token of canvas.tokens.placeables ) {
      token.renderFlags.set({refreshPosition: true});
    }
  }

  /* ------------------------------------------ */
  /*  Token math                                */
  /* ------------------------------------------ */

  /**
   * The portrait record for a token: physical dimensions in feet plus render
   * hints. Token flag first, then actor flag, then a person-sized default.
   */
  getPortraitData(document) {
    const flag = document.getFlag(MODULE, "portrait") ?? document.actor?.getFlag(MODULE, "portrait") ?? {};
    return {width: 3, height: 6, anchorX: 0.5, anchorY: 1, flip: false, ...flag};
  }

  /**
   * Document fields derived from an x-coordinate, an elevation, and portrait
   * dimensions in feet. Width and height come out in fractional grid units.
   */
  #getPosition(x, elevation, w0, h0, yFree, level) {
    const {n, f, dp: distancePixels, flat} = this.#band(level);
    const r = distancePixels / this.scene.dimensions.size;
    if ( flat ) {
      const width = w0 * r, height = h0 * r;
      const hpx = height * this.scene.dimensions.size;
      // y is the feet (the sprite is drawn above it, anchor 0.5,1), so the
      // sprite sits between the rows when the feet run from f.y + hpx to n.y.
      // The earlier clamp read y as the top and left the feet one token
      // height short of nearest.y (The Lower Passage, 2026-09-14).
      const y = Math.round(Math.clamp(yFree ?? n.y, f.y + hpx, n.y));
      return {x: Math.round(x), y, elevation: n.elevation, width, height};
    }
    elevation = Math.clamp(elevation, f.elevation, n.elevation);
    const y = Math.round(this.getElevationY(elevation, level));
    const scale = this.getElevationScale(elevation, level);
    const width = w0 * r * scale;
    const height = h0 * r * scale;
    return {x: Math.round(x), y, elevation, width, height};
  }

  /**
   * The floors of the scene under a token's column and depth (vb-floors.mjs): where it would stand on each
   * level's band, less the bands that are holed there. A vista with one band has one floor. A flat band has no
   * ground line of its own, so on it a flyer's floor is the y it took off from (flag foundry-vistabuilder.flight.ground)
   * and a walker's is where it stands.
   */
  #floorsUnder(document, x) {
    const {width: w0, height: h0} = this.getPortraitData(document);
    const src = document._source;
    const levels = Object.keys(this.config.levels ?? {}).filter(id => this.config.levels[id]?.tokens);
    if ( !levels.includes(src.level) ) {
      levels.push(src.level);
    }
    const floors = [];
    for ( const level of levels ) {
      const position = this.#getPosition(x, src.elevation, w0, h0, flightOf(document)?.ground ?? src.y, level);
      if ( !overHole(this.#band(level).scaling.holes, position.x, position.y) ) {
        floors.push({...position, level});
      }
    }
    return floors;
  }

  /**
   * The ground under a token: its document fields standing on the first floor under its feet, and that floor's
   * level. x is the column asked about, the token's own unless a move names another.
   */
  groundPosition(document, x = document._source.x) {
    const src = document._source;
    const ground = firstFloorUnder(this.#floorsUnder(document, x), src.y);
    if ( ground ) {
      return ground;
    }
    // Under every floor of the scene (it should not happen): the token's own band, as it was before floors.
    const {width: w0, height: h0} = this.getPortraitData(document);
    return {...this.#getPosition(x, src.elevation, w0, h0, flightOf(document)?.ground ?? src.y, src.level), level: src.level};
  }

  /**
   * Where a token in the air (vb-fly.mjs) is, asked for a height y at column x: its depth, and so its size,
   * stay as they are, and its feet run from the ground under it up to where its head meets the top of the
   * scene. Its level is left alone in the air; landing gives it the level of the floor it lands on.
   */
  flightPosition(document, y, x = document._source.x) {
    const {level: _level, ...ground} = this.groundPosition(document, x);
    const {sceneY, size} = this.scene.dimensions;
    const top = Math.min(sceneY + (ground.height * size), ground.y);
    return {...ground, y: Math.round(Math.clamp(y ?? document._source.y, top, ground.y))};
  }

  /**
   * The fall of a token to the ground under it (vb-fly.mjs fall): straight down, and onto that floor's level
   * when it is another's. It is the movement action "fall", which lasts one loop of the token's animation
   * (vb-walk.mjs). Let through preMoveToken as the module's own move.
   */
  fallTo(document, ground) {
    this.#handovers.add(document.id);
    const {x} = document._source;
    const {y, elevation, width, height, level} = ground;
    return document.move({x, y, elevation, width, height, level, action: FALL_ACTION},
      {constrainOptions: {ignoreWalls: true}})
      .finally(() => this.#handovers.delete(document.id));
  }

  /**
   * After a walker's own step: when the first floor under it is another level's, it has stepped over a hole
   * in its own, and it falls there once the step has been drawn. Run by the client that moved it.
   */
  async #fallThroughHole(document, changes, _options, userId) {
    if ( (document.parent.id !== this.scene.id) || (userId !== game.user.id) ) {
      return;
    }
    const moved = ("x" in changes) || ("y" in changes) || ("elevation" in changes);
    if ( !moved || isFlying(document) || this.mountedStair(document) ) {
      return;
    }
    const ground = this.groundPosition(document);
    if ( ground.level === document._source.level ) {
      return;
    }
    await (document.object?.movementAnimationPromise ?? null);
    await fall(document, this, ground);
  }

  /** y is read only by a flat band; a projective band derives it from elevation. A flyer keeps its depth. */
  getPositionAtElevation(document, elevation, y) {
    if ( isFlying(document) ) {
      return this.flightPosition(document, y);
    }
    const {width: w0, height: h0} = this.getPortraitData(document);
    return this.#getPosition(document._source.x, elevation, w0, h0, y ?? document._source.y, document._source.level);
  }

  /**
   * Solve elevation back from a canvas point, accounting for the token's own
   * height so the feet land where the cursor is.
   */
  getPositionFromCenter(document, center) {
    const {nearest: n, farthest: f, distancePixels=250} = this.#tokenScaling;
    const {width: w0, height: h0} = this.getPortraitData(document);
    if ( this.#flat ) return this.#getPosition(center.x, n.elevation, w0, h0, center.y + (0.5 * h0 * distancePixels));
    const a = this.#fovFactor;
    const b = 0.5 * h0 * distancePixels;
    const c = Math.clamp(center.y, this.getElevationY(f.elevation) - (b * f.scale), n.y - b);
    let elevation = (a * (n.y - b - c)) / (f.y - c);
    // The clamp bounds coincide when the portrait height equals
    // 2 * (nearest.y - farthest.y) / distancePixels, and the solve is then
    // 0/0 for every drop point. Land such tokens at the nearest plane
    // rather than writing NaN into the document.
    if ( !Number.isFinite(elevation) ) elevation = n.elevation;
    const x = this.#dolly ? this.dollySourceX(center.x, elevation) : center.x;
    return this.#getPosition(x, elevation, w0, h0);
  }

  /* ------------------------------------------ */
  /*  Stairs                                    */
  /* ------------------------------------------ */

  /**
   * The render room a document point lies in (config.lighting.rooms). A room
   * belongs to the level whose nearest row is its floor's front row, the
   * bottom of its cell, unless it names its level.
   */
  #roomAt(x, y) {
    const rooms = this.config.lighting?.rooms ?? [];
    return rooms.find(r => (x >= r.x) && (x <= r.x + r.w) && (y >= r.y) && (y <= r.y + r.h)) ?? null;
  }

  #roomOnLevel(room, levelId) {
    if ( room.level ) return room.level === levelId;
    return this.#band(levelId).n?.y === room.y + room.h;
  }

  /**
   * The stair flight (config.stairs) a token stands on, from its document
   * point: the room's camera turns the column into a world X (feet along the
   * section), the elevation is the depth behind the cut. On a flight whose X
   * range and depth range hold the point, the tread under it is
   *   top.z - rise * (floor(|top.x - X| / run) + 1), clamped to the flight,
   * and the feet are drawn (tread - room floor) * pxPerFt * scale above the
   * document row. Null off every flight. A stair record:
   *   {id, bottom: [X, Z], top: [X, Z], depth: [near, far], rise: 0.75, run: 0.75,
   *    above: -5.05 | {roomId: -5.05}}   // the stair sprite's elevation, drawn over
   * `only` restricts the search to the flight with that id (mount: the region
   * names its flight).
   * @returns {{stair: object, room: object, X: number, tread: number, lift: number}|null}
   */
  stairAt({x, y, elevation, level}, only = null) {
    const L = this.config.lighting;
    const stairs = this.config.stairs;
    if ( !L?.rooms?.length || !stairs?.length ) return null;
    const room = this.#roomAt(x, y);
    if ( !room ) return null;
    const depth = -elevation;
    const k = L.pxPerFt * this.getElevationScale(elevation, level);
    const X = room.cx + ((x - (room.x + (room.w / 2))) / k);
    const floor = room.floor ?? (room.cz - (room.h / 2 / L.pxPerFt));
    // a point the region test put inside lands a rounding error outside the flight
    const edge = 0.05;
    for ( const stair of stairs ) {
      if ( only && (stair.id !== only) ) continue;
      const [xb, zb] = stair.bottom;
      const [xt, zt] = stair.top;
      // only a flight this room's floor lies on (0.43.1): stacked flights share a
      // footprint (the Brass Tower's A and C), and the first one listed answered
      // for both, so mounting C found A and did nothing
      if ( (floor < Math.min(zb, zt) - 0.5) || (floor > Math.max(zb, zt) + 0.5) ) continue;
      if ( (X < Math.min(xb, xt) - edge) || (X > Math.max(xb, xt) + edge) ) continue;
      if ( (depth < stair.depth[0] - edge) || (depth > stair.depth[1] + edge) ) continue;
      const rise = stair.rise ?? 0.75, run = stair.run ?? 0.75;
      const tread = Math.clamp(zt - (rise * (Math.floor(Math.abs(xt - X) / run) + 1)), zb, zt);
      return {stair, room, X, tread, lift: (tread - floor) * k};
    }
    return null;
  }

  /** The stair a token is mounted on (flag foundry-vistabuilder.mounted), or null. */
  mountedStair(document) {
    const id = document.flags?.[MODULE]?.mounted;
    return id ? (this.config.stairs ?? []).find(s => s.id === id) ?? null : null;
  }

  /**
   * The tread a mounted token stands on, or null for any other token. A
   * mounted token keeps the Level and room it mounted in (flag
   * foundry-vistabuilder.mountRoom) for the whole ride: its document x is read through
   * that room's camera as world X along the flight, whatever storey the tread
   * is in. Refiling it at every floor line refused the crossing press and
   * remade it unanimated, moved the document between rooms and made Foundry
   * redraw the view for the new storey: three jumps (his report, 2026-09-26).
   */
  #treadOf(document) {
    const stair = this.mountedStair(document);
    if ( !stair ) return null;
    const L = this.config.lighting;
    const id = document.flags?.[MODULE]?.mountRoom;
    const room = (id && L?.rooms?.find(r => r.id === id)) || this.#roomAt(document.x, document.y);
    if ( !room ) return null;
    const k = L.pxPerFt * this.getElevationScale(document.elevation, document._source.level);
    const X = room.cx + ((document.x - (room.x + (room.w / 2))) / k);
    const [xb] = stair.bottom, [xt] = stair.top;
    const tread = this.#tread(stair, Math.clamp(X, Math.min(xb, xt), Math.max(xb, xt)));
    return {stair, room, X, tread};
  }

  /** Where a token is drawn: its parallax position, or its place on the flight when mounted on a stair. */
  getTokenPosition(document) {
    const p = this.getParallaxPosition(document);
    const on = this.#treadOf(document);
    if ( !on ) return p;
    const at = this.#flightPoint(on.X, -document.elevation, on.tread, on.stair);
    return at ? {x: at.x + (p.x - document.x), y: at.y + (p.y - document.y)} : p;
  }

  /** Feet on a tread at world X and a depth, drawn by one room's camera on its own level's band. */
  #cameraPoint(room, X, depth, tread) {
    const L = this.config.lighting;
    const level = this.scene.levels.find(l => this.#roomOnLevel(room, l.id));
    if ( !level ) return null;
    const k = L.pxPerFt * this.getElevationScale(-depth, level.id);
    const floor = room.floor ?? (room.cz - (room.h / 2 / L.pxPerFt));
    return {x: room.x + (room.w / 2) + ((X - room.cx) * k),
      y: this.getElevationY(-depth, level.id) - ((tread - floor) * k)};
  }

  /**
   * Where a mounted token's feet are drawn, from its place on the flight
   * alone. Two rooms' pictures put one tread 250 to 500 px apart, so drawing
   * the token by the room of its storey made it jump that far in the one
   * press that crossed a floor line (his word, 2026-09-26: "It should just go
   * up one step"). Instead the drawing hands over across the whole storey: at
   * the middle of a storey it is that room's picture exactly, and from there
   * it moves toward the next room's picture a little on every tread, halfway
   * at the floor line, so one press is one step everywhere. Returns {x, y,
   * room}, room being the picture that dominates.
   */
  #flightPoint(X, depth, tread, stair) {
    const at = this.#roomForTread(X, tread);
    if ( !at ) return null;
    const p = this.#cameraPoint(at.room, X, depth, tread);
    if ( !p ) return null;
    const id = r => r.id ?? `${r.x},${r.y}`;
    const storey = at.room.h / this.config.lighting.pxPerFt;
    const mid = at.floor + (storey / 2);
    // The neighbouring picture is the room the flight passes through at that
    // floor line, not the room over the token: past X -13.3 on B1's flight
    // the room below the token is C2, not C1, and its camera is 26.7 ft away.
    const line = (tread >= mid) ? at.floor + storey : at.floor;
    const [xb, zb] = stair.bottom, [xt, zt] = stair.top;
    const Xline = xb + (((line - zb) / (zt - zb)) * (xt - xb));
    // no blend below a flight's own bottom floor (0.42.0; else the Brass Tower's B and C bottom treads draw 390 px low)
    const other = (tread >= mid) ? this.#roomForTread(Xline, line + 1e-3) : ((line <= stair.bottom[1] + 1e-6) ? null : this.#roomForTread(Xline, line - 1e-3));
    const q = other ? this.#cameraPoint(other.room, X, depth, tread) : null;
    if ( !q ) return {...p, room: id(at.room)};
    const w = Math.abs(tread - mid) / storey;
    return {x: p.x + ((q.x - p.x) * w), y: p.y + ((q.y - p.y) * w), room: id(at.room)};
  }

  /**
   * The room whose picture draws a token: for a mounted token the room of
   * its tread's storey, for any other the room its document point is in.
   * The token mixin glides when it changes, so mounting, dismounting and
   * changing storey on a stair never pop.
   */
  flightRoom(document) {
    const on = this.#treadOf(document);
    if ( on ) return this.#flightPoint(on.X, -document.elevation, on.tread, on.stair)?.room ?? null;
    const r = this.#roomAt(document.x, document.y);
    return r ? (r.id ?? `${r.x},${r.y}`) : null;
  }

  /**
   * The elevation a token draws at. On a stair it stands on the treads, so it
   * draws just over the stair's own sprite (whose front edge is nearer than
   * the middle of the flight), else at its depth.
   */
  getTokenElevation(document) {
    const e = document.elevation;
    const on = this.#treadOf(document);
    const above = on?.stair.above;
    const s = (typeof above === "object") ? above?.[this.flightRoom(document)] : above;
    const drawn = Number.isFinite(s) ? Math.max(e, s + 0.01) : e;
    return this.#overPlates(drawn, document);
  }

  /**
   * tokens.alwaysVisible (0.58.0): a token behind the nearest plate inside the
   * band draws just over that plate instead of under it, so it stays visible
   * however far back in the band it stands (The Fairy City, his words
   * 2026-11-04: "no matter how far back in the band a token is, it always
   * remains visible"). The deeper of two such tokens still draws behind the
   * nearer: their depths are squeezed into the 0.04 just over the plate, below
   * the next 0.1 step a token in front of the plate can stand at. Only the draw
   * order changes; scale, y and lighting keep the token's real elevation.
   * Plates in front of the band's nearest plane still cover tokens.
   */
  #overPlates(e, document) {
    const top = this.#topPlate;
    if ( !Number.isFinite(top) || (e > top) ) {
      return e;
    }
    const {scaling, f} = this.tokenBand(document);
    if ( !scaling?.alwaysVisible ) {
      return e;
    }
    const far = Math.min(f?.elevation ?? top, top);
    const u = (top > far) ? Math.clamp((e - far) / (top - far), 0, 1) : 1;
    return top + 0.001 + (0.04 * u);
  }

  /* ------------------------------------------ */
  /*  Riding a stair                            */
  /* ------------------------------------------ */

  /**
   * The room whose storey holds a tread at world X: the room over X whose
   * floor is at or below the tread and whose ceiling is above it, and the
   * level that room belongs to.
   */
  #roomForTread(X, tread) {
    const L = this.config.lighting;
    for ( const r of L?.rooms ?? [] ) {
      if ( Math.abs(X - r.cx) > r.w / 2 / L.pxPerFt ) continue;
      const floor = r.floor ?? (r.cz - (r.h / 2 / L.pxPerFt));
      if ( (tread < floor - 1e-6) || (tread >= floor + (r.h / L.pxPerFt) - 1e-6) ) continue;
      const level = this.scene.levels.find(l => this.#roomOnLevel(r, l.id));
      if ( level ) return {room: r, levelId: level.id, floor};
    }
    return null;
  }

  /** The tread height at world X on a flight, clamped to it. */
  #tread(stair, X) {
    const [, zb] = stair.bottom;
    const [xt, zt] = stair.top;
    const rise = stair.rise ?? 0.75, run = stair.run ?? 0.75;
    return Math.clamp(zt - (rise * (Math.floor(Math.abs(xt - X) / run) + 1)), zb, zt);
  }

  /** Document fields for a point at world X and a depth, in a room's camera on a level. */
  #placeAt(document, room, levelId, X, depth) {
    const L = this.config.lighting;
    const {width: w0, height: h0} = this.getPortraitData(document);
    const x = room.x + (room.w / 2) + ((X - room.cx) * L.pxPerFt * this.getElevationScale(-depth, levelId));
    return {...this.#getPosition(x, -depth, w0, h0, undefined, levelId), level: levelId};
  }

  /** The module's own move: let through preMoveToken once, never animated between storeys. */
  #ownMove(document, position, animate) {
    this.#handovers.add(document.id);
    // A move Foundry drops as a no-op never reaches preMoveToken; the guard
    // must not outlive it and wave through the next real move.
    return document.move(position, {animate, constrainOptions: {ignoreWalls: true}})
      .finally(() => this.#handovers.delete(document.id));
  }

  /**
   * Put a token on a stair (the stair region's "Mount the staircase?"): its
   * depth is brought inside the flight and it moves to the storey of the
   * tread under it, in that room's camera.
   */
  async mount(document, stairId) {
    const stair = (this.config.stairs ?? []).find(s => s.id === stairId);
    const src = document._source;
    // the region names its flight (0.43.2): where two flights meet (B's foot and
    // C's foot at X 0 on the Brass Tower's upper floor) a search of every flight
    // could answer with the neighbour
    const on = this.stairAt({x: src.x, y: src.y, elevation: src.elevation, level: src.level}, stairId);
    if ( !stair || !on ) {
      console.warn(`${MODULE} | mount ${stairId}: the token's feet are not on that flight`,
        {x: src.x, y: src.y, elevation: src.elevation, level: src.level});
      return;
    }
    const depth = Math.clamp(-src.elevation, stair.depth[0], stair.depth[1]);
    await document.update({[`flags.${MODULE}.mounted`]: stairId, [`flags.${MODULE}.mountRoom`]: on.room.id});
    if ( depth !== -src.elevation ) {
      await this.#ownMove(document, this.#placeAt(document, on.room, src.level, on.X, depth), false);
    }
  }

  /** The Staircase region under a document point on a level, or null. */
  #stairRegionAt(levelId, x, y) {
    for ( const region of this.scene.regions ) {
      if ( !region.includedInLevel(levelId) ) continue;
      const b = region.behaviors.find(b => (b.type === `${MODULE}.stair`) && !b.disabled);
      if ( b && region.polygonTree.testPoint({x, y}, 0) ) return {region, stair: b.system.stair};
    }
    return null;
  }

  /**
   * Where an unmounted token's feet first step onto a Staircase region it was
   * not already on, along the straight line of a move: {t, point, stair}, t
   * being the fraction of the move, or null.
   */
  #stairEntry(document, destination) {
    const src = document._source;
    if ( destination.level && (destination.level !== src.level) ) return null;
    const from = this.#stairRegionAt(src.level, src.x, src.y);
    const N = 24;
    for ( let i = 1; i <= N; i++ ) {
      const t = i / N;
      const x = src.x + ((destination.x - src.x) * t);
      const y = src.y + ((destination.y - src.y) * t);
      const on = this.#stairRegionAt(src.level, x, y);
      if ( on && (on.region !== from?.region) ) {
        return {t, stair: on.stair,
          point: {x: Math.round(x), y: Math.round(y),
            elevation: src.elevation + ((destination.elevation - src.elevation) * t)}};
      }
    }
    return null;
  }

  /** Tokens to ask "Mount the staircase?" once their move lands, by id: the stair. */
  #mountAsks = new Map();

  /** After the move that stepped onto a stair: wait for it to be drawn, then ask. */
  async #onUpdateToken(document, change, _options, userId) {
    if ( (userId !== game.user.id) || !this.#mountAsks.has(document.id) ) return;
    if ( !("x" in change) && !("y" in change) && !("elevation" in change) ) return;
    const stair = this.#mountAsks.get(document.id);
    this.#mountAsks.delete(document.id);
    if ( document.rendered && document.object.movementAnimationPromise ) {
      await game.raceWithWindowHidden(document.object.movementAnimationPromise);
    }
    const yes = await foundry.applications.api.DialogV2.confirm({window: {title: "Staircase"},
      content: `<p>Mount the staircase, ${foundry.utils.escapeHTML(document.name)}?</p>`});
    if ( yes ) await this.mount(document, stair);
  }

  /**
   * "Do you want to dismount?" asked when a mounted token would leave its
   * flight. Yes: the token goes to the floor of the storey it is over, at
   * world X and the depth it was moving to. No: it stays where it is.
   */
  async #askDismount(document, X, depth) {
    const DialogV2 = foundry.applications.api.DialogV2;
    const yes = await DialogV2.confirm({window: {title: "Staircase"},
      content: `<p>Do you want to dismount, ${foundry.utils.escapeHTML(document.name)}?</p>`});
    if ( !yes ) return;
    const stair = this.mountedStair(document);
    const [xb, zb] = stair.bottom, [xt, zt] = stair.top;
    const lo = Math.min(xb, xt), hi = Math.max(xb, xt);
    // Off an end the token lands on that end's own floor: the top tread is a
    // step below the top floor (44.25 against 45 at the summit), so the tread
    // under it would put it back on the storey below. Off a side it lands on
    // the floor of the storey the tread is in.
    let tread;
    if ( (X < lo) || (X > hi) ) tread = ((X > hi) === (xt > xb)) ? zt : zb;
    else tread = this.#tread(stair, X);
    const at = this.#roomForTread(X, tread) ?? this.#roomForTread(Math.clamp(X, lo, hi), tread);
    // Foundry 14's deletion operator: the legacy "-=key" still works but logs a
    // compatibility warning on every dismount (his console, 2026-09-29)
    const {ForcedDeletion} = foundry.data.operators;
    await document.update({[`flags.${MODULE}.mounted`]: new ForcedDeletion(),
      [`flags.${MODULE}.mountRoom`]: new ForcedDeletion()});
    if ( at ) await this.#ownMove(document, this.#placeAt(document, at.room, at.levelId, X, depth), false);
  }

  /**
   * A move of a mounted token, seen in preMoveToken. Along the flight it is
   * let through as it is, an ordinary animated move; the storey never changes
   * while mounted. Past either end of the flight, or off its depth range, it
   * is refused and the dismount question asked. Returns false to refuse.
   */
  #rideMove(document, movement) {
    const on = this.#treadOf(document);
    if ( !on ) return;
    const {stair, room} = on;
    const src = document._source;
    const d = movement.destination;
    const k = this.config.lighting.pxPerFt * this.getElevationScale(src.elevation, src.level);
    const X = room.cx + ((d.x - (room.x + (room.w / 2))) / k);
    const depth = -d.elevation;
    const [xb] = stair.bottom, [xt] = stair.top;
    const lo = Math.min(xb, xt), hi = Math.max(xb, xt);
    if ( (depth < stair.depth[0]) || (depth > stair.depth[1]) ) {
      this.#askDismount(document, on.X, depth);
      return false;
    }
    if ( (X < lo) || (X > hi) ) {
      this.#askDismount(document, X, -src.elevation);
      return false;
    }
  }

  /**
   * The document fields of a token moved to another level. Foundry's own
   * level change puts the token at the level's base elevation, which on a
   * vista is the front plane, at the old x and y, which are the old storey's
   * rows. Here the depth is kept and the rows are the new level's band; on a
   * stair the column is taken through the world X into the camera of the
   * new level's room over that X, so the token stays on the same tread.
   */
  #handoverPosition(document, levelId) {
    const {x, y, elevation, level} = document._source;
    const {width: w0, height: h0} = this.getPortraitData(document);
    let x1 = x;
    const on = this.stairAt({x, y, elevation, level});
    const L = this.config.lighting;
    if ( on ) {
      const room = L.rooms.find(r => this.#roomOnLevel(r, levelId) && (Math.abs(on.X - r.cx) <= r.w / 2 / L.pxPerFt));
      if ( room ) x1 = room.x + (room.w / 2) + ((on.X - room.cx) * L.pxPerFt * this.getElevationScale(elevation, levelId));
    }
    return this.#getPosition(x1, elevation, w0, h0, undefined, levelId);
  }

  /** Tokens whose next move is the module's own level handover, let through once. */
  #handovers = new Set();

  /**
   * Foundry's active light sources as world points for NormalLightShader and
   * TokenLightShader, the 16 nearest the view: canvas x, y and the source's depth
   * placed through the camera #lightCamera gives (the render room the point lies in,
   * else the token band of its level). Depth is the placeable's foundry-vistabuilder.depth flag,
   * else minus its elevation (a token's elevation is its depth). Reach in feet is the
   * flag foundry-vistabuilder.reach, else the dim radius. Recomputed once per frame.
   */
  litSources() {
    const now = canvas.app.ticker.lastTime;
    if ( this.#litCache && (this.#litCache.at === now) ) return this.#litCache.list;
    let list = [];
    if ( this.litTokens ) {
      const ppu = canvas.dimensions.distancePixels;
      for ( const src of canvas.effects.lightSources ) {
        if ( !src.active ) continue;
        const d = src.data;
        if ( !(d.dim > 0) && !(d.bright > 0) ) continue;
        const obj = src.object;
        const doc = obj?.document;
        const flag = doc?.getFlag?.(MODULE, "depth");
        // a token's light by its token's level; a map light by the viewed one
        const cam = this.#lightCamera(d.x, d.y, (doc?.documentName === "Token") ? doc._source.level : undefined);
        if ( !cam ) {
          continue;
        }
        // A map light's depth flag may be negative (0.57.2): the light then floats that many
        // feet in front of the front plane, toward the viewer, so it shines onto a painted
        // token's face rather than along it (his words 2026-11-04: "the lights are far back
        // on the vista. they are collapsing to near darkness in the z plane"). Kept short of
        // the camera: k = pxPerFt * a / (a + depth) needs a + depth > 0.
        const depth = (flag != null) ? Math.max(flag, -0.8 * cam.a)
          : Math.max(0, -(doc?.elevation ?? d.elevation ?? 0));
        const {room} = cam;
        const k = cam.pxPerFt * cam.a / (cam.a + depth);
        const reach = doc?.getFlag?.(MODULE, "reach") ?? (Math.max(d.dim, d.bright) / ppu);
        const color = d.color == null ? [1, 0.85, 0.6] : foundry.utils.Color.from(d.color).rgb;
        const anim = src.animation?.type ?? doc?.config?.animation?.type ?? doc?.light?.animation?.type ?? null;
        // A painted vista is a long scroll, not one photo: the band camera's axis at the canvas
        // centre puts a surface 10 ft deeper than a light tens of feet sideways of it far from
        // the centre (2026-10-05, the Upper Passage). band carries the light's column offset in
        // px and the camera, so the shaders measure sideways from the light's own column at each
        // surface's depth: dX = (x_light - x_surface) / k(surface depth).
        const band = String(cam.id ?? "").startsWith("band:") ? [d.x - (room.x + (room.w / 2)), cam.a, 1 / (cam.pxPerFt * cam.a)] : null;
        list.push({pos: [room.cx + ((d.x - (room.x + (room.w / 2))) / k), depth, room.cz - ((d.y - (room.horizon ?? (room.y + (room.h / 2)))) / k)], band,
          reach, color, flicker: ["torch", "flame", "fire", "candle"].includes(anim) ? 1 : 0, room: cam.id,
          bake: doc?.getFlag?.(MODULE, "bake") ?? null, object: obj ?? null,
          near: Math.hypot(d.x - this.#view.x, d.y - this.#view.y)});
      }
      // the shader takes 16: the nearest to the view
      if ( list.length > 16 ) list = list.sort((a, b) => a.near - b.near).slice(0, 16);
    }
    this.#litCache = {at: now, list};
    return list;
  }

  #litCache = null;

  /**
   * Where a lit token's picture stands in the render cameras' world, in feet,
   * for TokenLightShader: the world X of its drawn left and right edges and Z
   * of its top and bottom, all at the token's depth (a vista token's elevation
   * is minus its depth), through the camera #lightCamera gives for its body centre.
   * mirror is -1 while the E key has it facing the other way. Null when the
   * token stands in no room. The edges are the mesh's, not the token's box: a
   * vista token's texture is fit to the box's height, so a square portrait in
   * the default 3 x 6 ft box is drawn 6 ft wide (0.39.1).
   */
  tokenLightFrame(token) {
    const m = token.mesh;
    if ( !m || !this.litTokens ) return null;
    const doc = token.document;
    const depth = Math.max(0, -(doc.elevation ?? 0));
    const c = token.center;
    const cam = this.#lightCamera(c.x, c.y, doc._source.level);
    if ( !cam ) return null;
    const {room} = cam;
    const k = cam.pxPerFt * cam.a / (cam.a + depth);
    const mirror = m.scale.x < 0 ? -1 : 1;
    // A mirrored mesh flips about its anchor
    const left = m.position.x - (m.width * ((mirror > 0) ? m.anchor.x : (1 - m.anchor.x)));
    const top = m.position.y - (m.height * m.anchor.y);
    const X = x => room.cx + ((x - (room.x + (room.w / 2))) / k);
    const Z = y => room.cz - ((y - (room.horizon ?? (room.y + (room.h / 2)))) / k);
    return {x: [X(left), X(left + m.width)], z: [Z(top), Z(top + m.height)], depth, mirror, room: cam.id};
  }

  /**
   * Whether this vista lights tokens in 3D: it names render rooms (a Blender
   * vista), or it has a token band, which every vista with tokens has (0.40.0).
   */
  get litTokens() {
    return !!(this.config.lighting?.rooms?.length || (this.#tokenScaling?.nearest && this.#tokenScaling?.farthest));
  }

  /** Whether the vista's lighting comes from Blender render rooms (their settings kept as set). */
  get renderRooms() {
    return !!this.config.lighting?.rooms?.length;
  }

  /**
   * The camera that turns a canvas point at a depth into feet: {room, pxPerFt, a, id}.
   * A vista that names render rooms uses the room the point lies in (null outside
   * them). Any other vista uses one camera per level, built from that level's token
   * band (0.40.0): the band is a pinhole camera fovFactor ft in front of the nearest
   * token plane, distancePixels px to the foot there, its horizon on the farthest row
   * and its eye (nearest.y - farthest.y) / distancePixels ft above the floor, its
   * axis the canvas's centre column. A flat band is the same camera infinitely far
   * away: every depth drawn at distancePixels, heights measured from the nearest row.
   */
  #lightCamera(x, y, levelId) {
    const L = this.config.lighting;
    if ( L?.rooms?.length ) {
      const room = L.rooms.find(r => (x >= r.x) && (x <= r.x + r.w) && (y >= r.y) && (y <= r.y + r.h));
      return room ? {room, pxPerFt: L.pxPerFt, a: L.a, id: room.id ?? null} : null;
    }
    levelId ??= canvas.level?.id ?? "";
    let cam = this.#bandCameras.get(levelId);
    if ( cam !== undefined ) return cam;
    const {n, f, dp, a, flat} = this.#band(levelId);
    cam = null;
    if ( n && f ) {
      const horizon = flat ? n.y : f.y;
      const eye = flat ? 0 : (n.y - f.y) / dp;
      // one room over the whole canvas: its centre column the axis, its centre row the horizon
      cam = {room: {x: this.#center.x - 1e7, w: 2e7, y: horizon - 1e7, h: 2e7, cx: 0, cz: eye},
        pxPerFt: dp, a: flat ? 1e9 : a, id: `band:${levelId}`};
    }
    this.#bandCameras.set(levelId, cam);
    return cam;
  }

  /** The band cameras by level id, rebuilt with the bands. */
  #bandCameras = new Map();

  /** Scale at a depth: a / (-elevation + a). Halves every fovFactor units. */
  getElevationScale(elevation, level) {
    const {n, a, flat} = this.#band(level);
    if ( flat ) return 1;
    elevation = Math.min(elevation, n.elevation);
    return a / (-elevation + a);
  }

  /** The un-rounded elevation corresponding to a y coordinate. */
  getYElevation(y, level) {
    const {n, f, a, flat} = this.#band(level);
    if ( flat ) return n.elevation;
    y = Math.clamp(y, f.y, n.y);
    if ( f.y === y ) return -Infinity;
    return (a * (n.y - y)) / (f.y - y);
  }

  /** The un-rounded y coordinate corresponding to an elevation. */
  getElevationY(elevation, level) {
    const {n: nearest, f: farthest, flat} = this.#band(level);
    if ( flat ) return nearest.y;
    const scale = this.getElevationScale(elevation, level);
    return Math.mix(farthest.y, nearest.y, scale);
  }

  /* ------------------------------------------ */
  /*  Token hooks                               */
  /* ------------------------------------------ */

  #preCreateToken(document, createData, _options, _userId) {
    if ( document.parent.id !== this.scene.id ) return;
    if ( !this.#tokenScaling?.nearest || !this.#tokenScaling?.farthest ) {
      ui.notifications.warn(`The ${this.scene.name} vista has no token band configured; tokens cannot be placed.`);
      return false;
    }

    // Prefer the actor portrait to the prototype token art unless customized.
    // A walk cycle (vb-walk.mjs) keeps its video: the portrait is a still. So does any other video token, an idle
    // loop (Blood Moon, 2026-11-04: placed, she wore her still portrait, so she neither moved nor took her lit maps,
    // which name the clip).
    const walk = document.getFlag(MODULE, "walkCycle") ?? document.actor?.getFlag(MODULE, "walkCycle");
    const video = /\.(webm|mp4|m4v|ogv)(\?|$)/i.test(document.texture.src ?? "");
    // Nor does a token that wears a form (flag formHome, vb-shapes.mjs): its picture is the form's, and the
    // portrait is the shape it left (0.63.2, his report 2026-12-01: Lucian, an eagle on his sheet, dragged onto
    // a vista "LOOKS LIKE A ... MAN").
    const formed = !!document.flags?.[MODULE]?.formHome;
    if ( !walk && !video && !formed && (document.texture.src === document.actor?.prototypeToken.texture.src) ) {
      document.updateSource({texture: {src: document.actor.img}});
      if ( "texture" in createData ) delete createData.texture.src;
    }

    const portrait = this.getPortraitData(document);
    const position = this.getPositionAtElevation(document, createData.elevation ?? -10, createData.y);
    const scaleX = (createData.rotation === 270 ? 1.0 : -1) * (portrait.flip ? -1 : 1);

    foundry.utils.mergeObject(createData, {
      texture: {fit: "height", scaleX, scaleY: 1},
      displayBars: CONST.TOKEN_DISPLAY_MODES.NONE,
      displayName: CONST.TOKEN_DISPLAY_MODES.OWNER_HOVER,
      disposition: CONST.TOKEN_DISPOSITIONS.SECRET,
      lockRotation: true,
      sight: {enabled: false},
      [`flags.${MODULE}.portrait`]: portrait,
      level: createData.level ?? canvas.scene._view,
      ...position
    });
    document.updateSource(createData);
  }

  #preUpdateToken(document, updateData, options, _userId) {
    if ( document.parent.id !== this.scene.id ) return;

    // Rotation 90/270 means face right/left: flip the texture, no rotation
    if ( ("rotation" in updateData) && ((updateData.rotation === 270) || (updateData.rotation === 90)) ) {
      const {flip} = this.getPortraitData(document);
      updateData.texture ??= {};
      // _source, not the working copy: Token#animate merges each interpolated
      // frame onto the document, and the mirror sweeps scaleX through 0. A
      // second press mid-flip would read the squash as the token's real width
      // and save it, shrinking the token a little more on every fast press.
      updateData.texture.scaleX = Math.abs(updateData.texture?.scaleX ?? document._source.texture.scaleX)
        * ((updateData.rotation === 270 ? 1.0 : -1) * (flip ? -1 : 1));
      options.animation ??= {};
      options.animation.duration = 250;
    }
  }

  #preMoveToken(document, movement, operation) {
    if ( document.parent.id !== this.scene.id ) return;
    movement.autoRotate = false;
    operation.animation ??= {};
    operation.animation.linkToMovement = true;

    // A move into or out of the room sets its own animation speed, which core
    // hands to every waypoint's animation. Core's speed counts the depth change
    // as distance at the grid's pixels per foot, so a 72 px press at the Brass
    // Tower's back wall (11 ft deep) slid for 1.9 s. The speed here makes the
    // slide take as long as an A or D press from the same spot: one token width
    // at core's speed (0.46.9). Matching the on-screen speed instead (0.46.8) made
    // a 72 px W press 125 ms against 350-500 ms for a token-width A press.
    const o = movement.origin, d = movement.destination;
    if ( o && d && (operation.animation.movementSpeed === undefined) && (d.elevation !== o.elevation) ) {
      const {size, distancePixels} = canvas.dimensions;
      const counted = Math.hypot(d.x - o.x, d.y - o.y, (d.elevation - o.elevation) * distancePixels) / size;
      const seconds = (o.width ?? document._source.width) / CONFIG.Token.movement.defaultSpeed;
      if ( (counted > 0) && (seconds > 0) ) operation.animation.movementSpeed = counted / seconds;
    }

    // A token in flight (vb-fly.mjs) moves only in the air and in its own fall, and meets no stair or
    // level change on the way.
    if ( isFlying(document) ) {
      return flightMoveAllowed(document) ? undefined : false;
    }

    // A level change (Foundry's Change Level behavior, a stair region's
    // dialog) is refused and made again with the depth kept and the new
    // storey's rows: the waypoints are frozen here, so they cannot be edited.
    if ( this.#handovers.delete(document.id) ) return;
    if ( this.mountedStair(document) ) return this.#rideMove(document, movement);
    const entry = this.#stairEntry(document, movement.destination);
    if ( entry ) {
      this.#mountAsks.set(document.id, entry.stair);
      // A move that goes on past the stair stops on its first tread's floor
      if ( entry.t < 1 ) {
        const {width: w0, height: h0} = this.getPortraitData(document);
        const position = this.#getPosition(entry.point.x, entry.point.elevation, w0, h0, entry.point.y,
          document._source.level);
        setTimeout(() => this.#ownMove(document, position, true), 0);
        return false;
      }
      return;
    }
    const to = movement.destination.level;
    if ( !to || (to === document._source.level) ) return;
    const position = this.#handoverPosition(document, to);
    setTimeout(() => this.#ownMove(document, {...position, level: to}, false), 0);
    return false;
  }

  /* ------------------------------------------ */
  /*  Scene hooks                               */
  /* ------------------------------------------ */

  /**
   * Deleting the vista flags un-manages the scene and redraws it plain.
   * Flag writes are redrawn by the module-level updateScene hook, which
   * outlives this manager: in a delete-then-write rebake the delete tears
   * this manager down, so a handler here would never see the write.
   */
  #onUpdateScene(document, change, _options, _userId) {
    if ( document.id !== this.scene.id ) return;
    // Foundry 14 keeps a deletion in the change as a ForcedDeletion under the
    // key itself; "-=key" is the pre-14 form
    const deleted = change.flags && ((`-=${MODULE}` in change.flags)
      || (change.flags[MODULE] instanceof foundry.data.operators.ForcedDeletion));
    if ( deleted ) {
      delete CONFIG.Canvas.managedScenes[document.id];
      canvas.draw();
    }
    // Every other flag write is redrawn by the module-level updateScene hook (0.58.1
    // took out 0.56.1's second redraw here: each flag change drew the scene twice).
  }

  /**
   * GM context option on a level entry in the scene navigation: view that
   * level and pull every user to it.
   */
  #getSceneContextOptions(_nav, options) {
    if ( !game.user.isGM ) return;
    options.unshift({
      label: "Pull All to This Level",
      icon: "fa-solid fa-bullseye",
      visible: li => !!li.dataset.levelId && (li.dataset.sceneId === this.scene.id),
      onClick: (_event, li) => {
        const level = li.dataset.levelId;
        if ( !level ) return;
        canvas.scene.view({level});
        canvas.scene.pullUsers(game.users, {level});
      }
    });
  }

  /* ------------------------------------------ */
  /*  Sprites                                   */
  /* ------------------------------------------ */

  /**
   * Put a registered shader (ARS_SHADERS) on one of the vista's sprites. The Ember sampler shaders
   * read the sprite's frame inside its atlas page themselves, each frame, so a packed layer needs
   * nothing more; what a wobble needs is clear margin round the painting inside its own frame.
   * @param {PrimarySpriteMesh} sprite
   * @param {{shader: string, speed?: number, uniforms?: object}} fx
   */
  #mountSpriteShader(sprite, fx) {
    const cls = ARS_SHADERS[fx.shader];
    if ( !cls ) {
      console.error(`${MODULE} | sprite ${sprite.name}: no shader named "${fx.shader}"`);
      return;
    }
    sprite.setShaderClass(cls);
    if ( fx.speed !== undefined ) {
      sprite.shader.speed = fx.speed;
    }
    // a packed layer is straight alpha: a shader that can premultiply is told to (the flag may say otherwise)
    if ( "premultiply" in sprite.shader.uniforms ) {
      sprite.shader.uniforms.premultiply = isStraightAlpha(sprite.texture);
    }
    Object.assign(sprite.shader.uniforms, fx.uniforms ?? {});
    sprite._arsShader = fx.shader;
  }

  #drawSprite(spriteId, config, texture, placement) {
    // Shared config props copy down into each placement unless it overrides
    for ( const k in config ) {
      if ( (k === "placements") || (k in placement) ) continue;
      placement[k] = config[k];
    }
    const cfg = placement;

    const sprite = new foundry.canvas.primary.PrimarySpriteMesh({texture, name: spriteId});

    // Dimensions and scale. A negative scaleX/scaleY mirrors; a lone axis
    // fills the other with its magnitude.
    const width = cfg.width ?? texture.width;
    const height = cfg.height ?? texture.height;
    let scaleX = cfg.scaleX ?? cfg.scale ?? 1.0;
    let scaleY = cfg.scaleY ?? cfg.scale ?? 1.0;
    if ( ("scaleX" in cfg) && !("scaleY" in cfg) ) scaleY = Math.abs(scaleX);
    else if ( ("scaleY" in cfg) && !("scaleX" in cfg) ) scaleX = Math.abs(scaleY);
    else if ( ("scale" in cfg) && !("scaleY" in cfg) ) scaleY = Math.abs(scaleX);
    sprite.resize(width, height, {scaleX, scaleY});
    sprite._size = {width, height, scaleX, scaleY};   // a glow over it is sized the same (0.55.0)

    // A grounded sprite with no explicit elevation gets it from its y; only
    // valid when y is the ground-contact point. Anything deeper than the
    // background clamps up to it.
    if ( cfg.elevation === undefined ) {
      cfg.elevation = this.#tokenScaling?.farthest ? this.getYElevation(cfg.y ?? 0) : 0;
    }
    if ( cfg.elevation < this.#bgDistance ) {
      cfg.elevation = this.#bgDistance;
      cfg.sort ??= 1;
    }

    sprite.position.set(cfg.x ?? 0, cfg.y ?? 0);
    sprite.elevation = cfg.elevation;
    sprite.sort = cfg.sort ?? 0;
    sprite.angle = cfg.angle ?? 0;
    sprite.skew.set(cfg.skewX ?? 0, cfg.skewY ?? 0);
    sprite.anchor.set(cfg.anchorX ?? cfg.anchor?.x ?? 0,
                      cfg.anchorY ?? cfg.anchor?.y ?? 0);
    sprite.alpha = cfg.alpha ?? 1.0;
    sprite.tint = cfg.tint ?? 0xFFFFFF;
    sprite.restrictsLight = cfg.restrictsLight ?? true;
    sprite.restrictsWeather = cfg.restrictsWeather ?? true;
    sprite.hoverFade = cfg.hoverFade ?? false;
    sprite.textureAlphaThreshold = cfg.textureAlphaThreshold ?? 0.75;

    // Skew renders as shear
    this.#replaceTransform(sprite);

    // The source position parallax offsets are computed from
    sprite._config = cfg;
    return sprite;
  }

  #replaceTransform(sprite) {
    const t0 = sprite.transform;
    const t = new VistaTransform();
    t.position.copyFrom(t0.position);
    t.pivot.copyFrom(t0.pivot);
    t.scale.copyFrom(t0.scale);
    t.rotation = t0.rotation;
    t.skew.copyFrom(t0.skew);
    sprite.transform = t;
  }
}

/* -------------------------------------------- */
/*  Depth parallax                              */
/* -------------------------------------------- */

/**
 * A sprite whose pixels each carry an elevation (a grey depth map, 0..1 =
 * depthRange). Parallax moves a sprite at elevation e by ratio(e) times the
 * token plane's offset, ratio = 1 - clamp(e / bgDistance, 0, 1); here every
 * pixel moves by its own ratio, so ground rendered with its depth slides row
 * by row and a token keeps its feet on the ground it stands on.
 *
 * The fragment for screen point p shows the source point q with
 * q + ratio(q) * pan = p. It is found by marching t = ratio from 1 (nearest)
 * down to 0 and taking the first q = p - t * pan whose own ratio reaches t,
 * then halving the bracket six times; the nearest surface wins.
 */
class DepthParallaxShader extends foundry.canvas.rendering.shaders.PrimaryBaseSamplerShader {

  /** @override */
  static classPluginName = null;

  /** @inheritdoc */
  static defaultUniforms = {
    ...super.defaultUniforms,
    depthMap: null,
    depthRange: [-200, 0],
    bgDistance: -100,
    pan: [0, 0],
    steps: 0,
    textureFrame: [1, 1, 0, 0]
  };

  _textureID = -1;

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
    uniform sampler2D depthMap;
    uniform vec2 depthRange;
    uniform float bgDistance;
    uniform vec2 pan;
    uniform float steps;
    uniform vec4 textureFrame;
    varying vec2 vMeshUvs;

    float ratioAt(in vec2 m) {
      float e = mix(depthRange.x, depthRange.y, texture2D(depthMap, m).r);
      return 1.0 - clamp(e / bgDistance, 0.0, 1.0);
    }

    vec4 _main() {
      vec2 p = vMeshUvs;
      float t = 0.0;
      if ( steps > 0.5 ) {
        float hit = 0.0;
        float prev = 1.0;
        for ( int i = 0; i <= 128; i++ ) {
          if ( float(i) > steps ) break;
          float s = 1.0 - (float(i) / steps);
          if ( ratioAt(p - (s * pan)) >= s ) { hit = s; break; }
          prev = s;
        }
        float lo = hit;
        float hi = prev;
        if ( hi > lo ) {
          for ( int j = 0; j < 6; j++ ) {
            float mid = 0.5 * (lo + hi);
            if ( ratioAt(p - (mid * pan)) >= mid ) lo = mid;
            else hi = mid;
          }
        }
        t = lo;
      }
      vec2 q = p - (t * pan);
      if ( any(lessThan(q, vec2(0.0))) || any(greaterThan(q, vec2(1.0))) ) return vec4(0.0);
      vec2 uv = (q / textureFrame.xy) + textureFrame.zw;
      return texture2D(sampler, uv) * tintAlpha;
    }
  `;

  /** @inheritDoc */
  _preRender(mesh, renderer) {
    const u = this.uniforms;
    const texture = mesh.texture;
    if ( (u.sampler !== texture) || (this._textureID !== texture._updateID) ) {
      this._textureID = texture._updateID;
      const uvs = texture._uvs.uvsFloat32;
      u.textureFrame[0] = 1 / (uvs[4] - uvs[0]);
      u.textureFrame[1] = 1 / (uvs[5] - uvs[1]);
      u.textureFrame[2] = uvs[0];
      u.textureFrame[3] = uvs[1];
    }
    super._preRender(mesh, renderer);
  }
}

/* -------------------------------------------- */
/*  Normal lighting                             */
/* -------------------------------------------- */

/**
 * Foundry's light sources shading a rendered picture in 3D. The render gave
 * every pixel its world normal and world position; each active light (placed
 * in the world by ArsVistaManager#litSources) adds colour * falloff * n.l, and
 * the picture is multiplied by ambient + gain * that sum where the normal
 * map's alpha says the pixel receives light. Foundry's own darkness and
 * illumination apply on top, as for any placeable: this shader gives the
 * light its direction and its fall across surfaces, Foundry decides where
 * light reaches at all (walls, radius, darkness).
 */
class NormalLightShader extends foundry.canvas.rendering.shaders.PrimaryBaseSamplerShader {

  /** @override */
  static classPluginName = null;

  /** @inheritdoc */
  static defaultUniforms = {
    ...super.defaultUniforms,
    normalMap: null,
    positionMap: null,
    posMin: [0, 0, 0],
    posMax: [1, 1, 1],
    lightCount: 0,
    lightPos: new Float32Array(48),
    lightBand: new Float32Array(48),
    lightColor: new Float32Array(48),
    lightReach: new Float32Array(16),
    lightFlicker: new Float32Array(16),
    strength: 0.85,
    ambient: 0.06,
    gain: 2.2,
    time: 0,
    npm: 0,
    bakeMap0: null, bakeMap1: null, bakeMap2: null, bakeMap3: null,
    bakeMap4: null, bakeMap5: null, bakeMap6: null, bakeMap7: null,
    bakeCount: 0,
    bakeColor: new Float32Array(24),
    bakeGain: new Float32Array(8),
    bakeAmbient: 0.08,
    textureFrame: [1, 1, 0, 0]
  };

  _textureID = -1;

  /** The room this layer belongs to (flags lighting.rooms[].id), or null. */
  room = null;

  /** Baked light passes on this layer: [{light, gain}], the light named by its flag foundry-vistabuilder.bake. */
  bakes = [];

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
    uniform sampler2D normalMap;
    uniform sampler2D positionMap;
    uniform vec3 posMin;
    uniform vec3 posMax;
    uniform float lightCount;
    uniform vec3 lightPos[16];
    uniform vec3 lightBand[16];
    uniform vec3 lightColor[16];
    uniform float lightReach[16];
    uniform float lightFlicker[16];
    uniform float strength;
    uniform float ambient;
    uniform float gain;
    uniform float time;
    uniform float npm;
    uniform sampler2D bakeMap0;
    uniform sampler2D bakeMap1;
    uniform sampler2D bakeMap2;
    uniform sampler2D bakeMap3;
    uniform sampler2D bakeMap4;
    uniform sampler2D bakeMap5;
    uniform sampler2D bakeMap6;
    uniform sampler2D bakeMap7;
    uniform float bakeCount;
    uniform vec3 bakeColor[8];
    uniform float bakeGain[8];
    uniform float bakeAmbient;
    uniform vec4 textureFrame;
    varying vec2 vMeshUvs;

    // Film shoulder: linear below the knee, rolls off toward 1 above it, so a
    // wall beside a fire glows instead of clipping to a flat colour.
    vec3 shoulder(vec3 x) {
      const float k = 0.7;
      return mix(x, k + ((1.0 - k) * (1.0 - exp(-(x - k) / (1.0 - k)))), step(k, x));
    }

    vec4 _main() {
      vec2 uv = (vMeshUvs / textureFrame.xy) + textureFrame.zw;
      vec4 color = texture2D(sampler, uv) * tintAlpha;
      // Drawn outside the batch, this mesh blends as premultiplied whatever
      // its texture is; a straight-alpha page (our KTX2) must be premultiplied
      // here, or every half-covered edge pixel is added at full brightness and
      // draws a light rim (2026-09-25).
      if ( npm > 0.5 ) color.rgb *= color.a;
      vec4 nm = texture2D(normalMap, vMeshUvs);
      if ( (color.a <= 0.0) || (nm.a <= 0.0) ) return color;
      vec3 n = normalize((nm.rgb * 2.0) - 1.0);
      vec3 p = mix(posMin, posMax, texture2D(positionMap, vMeshUvs).rgb);
      vec3 light = vec3(0.0);
      for ( int i = 0; i < 16; i++ ) {
        if ( float(i) >= lightCount ) break;
        vec3 lp = lightPos[i];
        // band light: x from the light's own column at this surface's depth (litSources)
        if ( lightBand[i].z > 0.0 ) lp.x = lightBand[i].x * (lightBand[i].y + p.y) * lightBand[i].z;
        vec3 l = lp - p;
        float d = max(length(l), 0.001);
        float fall = clamp(1.0 - (d / lightReach[i]), 0.0, 1.0);
        float lam = max(dot(n, l / d), 0.0);
        float f = 1.0;
        if ( lightFlicker[i] > 0.5 ) {
          float t = (time * 7.0) + (float(i) * 7.31);
          f = 0.84 + (0.08 * sin(t)) + (0.05 * sin((t * 2.37) + 1.3)) + (0.03 * sin((t * 5.11) + 0.4));
        }
        light += lightColor[i] * (fall * fall) * lam * f;
      }
      if ( bakeCount > 0.5 ) {
        // Baked path: the light is the rendered pass of each baked Foundry
        // light, tinted and flickered by that light, over the plate at a
        // low ambient; moving lights (tokens) add through the normal map.
        // Worked in linear light, through the shoulder, back to sRGB.
        vec3 base = color.rgb / max(color.a, 0.0001);
        vec3 pl = pow(base, vec3(2.2));
        vec3 acc = (pl * bakeAmbient) + (pl * gain * light);
        acc += pow(texture2D(bakeMap0, vMeshUvs).rgb, vec3(2.2)) * bakeColor[0] * bakeGain[0];
        if ( bakeCount > 1.5 ) acc += pow(texture2D(bakeMap1, vMeshUvs).rgb, vec3(2.2)) * bakeColor[1] * bakeGain[1];
        if ( bakeCount > 2.5 ) acc += pow(texture2D(bakeMap2, vMeshUvs).rgb, vec3(2.2)) * bakeColor[2] * bakeGain[2];
        if ( bakeCount > 3.5 ) acc += pow(texture2D(bakeMap3, vMeshUvs).rgb, vec3(2.2)) * bakeColor[3] * bakeGain[3];
        if ( bakeCount > 4.5 ) acc += pow(texture2D(bakeMap4, vMeshUvs).rgb, vec3(2.2)) * bakeColor[4] * bakeGain[4];
        if ( bakeCount > 5.5 ) acc += pow(texture2D(bakeMap5, vMeshUvs).rgb, vec3(2.2)) * bakeColor[5] * bakeGain[5];
        if ( bakeCount > 6.5 ) acc += pow(texture2D(bakeMap6, vMeshUvs).rgb, vec3(2.2)) * bakeColor[6] * bakeGain[6];
        if ( bakeCount > 7.5 ) acc += pow(texture2D(bakeMap7, vMeshUvs).rgb, vec3(2.2)) * bakeColor[7] * bakeGain[7];
        vec3 lit = pow(clamp(shoulder(acc), 0.0, 1.0), vec3(1.0 / 2.2));
        return vec4(mix(base, lit, nm.a) * color.a, color.a);
      }
      vec3 shade = mix(vec3(1.0), vec3(ambient) + (gain * light), strength * nm.a);
      return vec4(color.rgb * shade, color.a);
    }
  `;

  /** @inheritDoc */
  _preRender(mesh, renderer) {
    const u = this.uniforms;
    const texture = mesh.texture;
    if ( (u.sampler !== texture) || (this._textureID !== texture._updateID) ) {
      this._textureID = texture._updateID;
      const uvs = texture._uvs.uvsFloat32;
      u.textureFrame[0] = 1 / (uvs[4] - uvs[0]);
      u.textureFrame[1] = 1 / (uvs[5] - uvs[1]);
      u.textureFrame[2] = uvs[0];
      u.textureFrame[3] = uvs[1];
    }
    u.npm = (texture.baseTexture.alphaMode === PIXI.ALPHA_MODES.NO_PREMULTIPLIED_ALPHA) ? 1 : 0;
    const manager = active;
    // a lit layer that names its room takes only that room's lights: the
    // shader does not see Foundry's walls, so a torch would light the far side
    let list = manager?.litSources() ?? [];
    if ( this.room ) list = list.filter(s => s.room === this.room);
    // baked lights paint through their pass, not the normal map
    const all = list;
    if ( this.bakes.length ) list = list.filter(s => !s.bake);
    // own arrays: the defaults are shared between instances
    if ( !this._ownArrays ) {
      u.lightPos = new Float32Array(48); u.lightBand = new Float32Array(48); u.lightColor = new Float32Array(48);
      u.lightReach = new Float32Array(16); u.lightFlicker = new Float32Array(16);
      this._ownArrays = true;
    }
    const L = manager?.config.lighting ?? {};
    u.strength = L.strength ?? 0.85;
    u.ambient = L.ambient ?? 0.06;
    // A daylight room (a roofless storey open to the sky) takes its dark from the
    // scene's darkness, as a painted vista does (0.43.0): drawn as rendered at 0,
    // lit like the closed rooms at 1. Closed rooms keep the fixed ambient.
    const room = this.room ? (L.rooms ?? []).find(r => r.id === this.room) : null;
    if ( room?.daylight ) {
      const dark = Math.clamp(canvas.environment?.darknessLevel ?? 0, 0, 1);
      u.ambient = 1 - (dark * (1 - u.ambient));
    }
    u.gain = L.gain ?? 2.2;
    u.time = canvas.app.ticker.lastTime / 1000;
    u.lightCount = list.length;
    list.forEach((s, i) => {
      u.lightPos.set(s.pos, i * 3);
      u.lightBand.set(s.band ?? [0, 0, 0], i * 3);
      u.lightColor.set(s.color, i * 3);
      u.lightReach[i] = Math.max(s.reach, 0.1);
      u.lightFlicker[i] = s.flicker;
    });
    if ( this.bakes.length ) {
      if ( !this._ownBake ) { u.bakeColor = new Float32Array(24); u.bakeGain = new Float32Array(8); this._ownBake = true; }
      u.bakeAmbient = L.bakeAmbient ?? 0.08;
      this.bakes.forEach((bk, j) => {
        // an off, hidden or deleted light contributes nothing
        const src = all.find(s => s.bake === bk.light);
        let f = 0;
        if ( src ) {
          f = 1;
          if ( src.flicker ) {
            const t = (u.time * 7.0) + (j * 7.31);
            f = 0.84 + (0.08 * Math.sin(t)) + (0.05 * Math.sin((t * 2.37) + 1.3)) + (0.03 * Math.sin((t * 5.11) + 0.4));
          }
        }
        const c = src?.color ?? [0, 0, 0];
        u.bakeColor.set([c[0] * f, c[1] * f, c[2] * f], j * 3);
        u.bakeGain[j] = bk.gain;
      });
    }
    super._preRender(mesh, renderer);
  }
}

/* -------------------------------------------- */
/*  Storm                                       */
/* -------------------------------------------- */

/**
 * A lightning strike's return strokes: [start, end, strength] in seconds from
 * the strike. Each stroke fades by 60% across its length.
 */
const STORM_STROKES = [[0.00, 0.07, 1.0], [0.13, 0.20, 0.75], [0.30, 0.45, 0.9]];

/** Brightness of a strike dt seconds after it starts. */
function stormEnvelope(dt) {
  for ( const [t0, t1, s] of STORM_STROKES ) {
    if ( (dt >= t0) && (dt < t1) ) return s * (1 - (0.6 * (dt - t0) / (t1 - t0)));
  }
  return 0;
}

/**
 * A sky layer lit by a lightning strike: in linear light, the colour times
 * 1 + flash * (3 g + 0.12) plus flash * 0.08 g, tinted blue-white, g a
 * gaussian round the bolt's top (glowCenter, glowSize in the sprite's own
 * 0..1 coordinates); then a shoulder above 0.8 so the flash never clips flat.
 * The clouds brighten in proportion to their own light, so their shapes stay.
 * With flash 0 the layer draws as it is. Same numbers as the preview,
 * tools/vista/pan_preview.py.
 */
class StormSkyShader extends foundry.canvas.rendering.shaders.PrimaryBaseSamplerShader {

  /** @override */
  static classPluginName = null;

  /** @inheritdoc */
  static defaultUniforms = {
    ...super.defaultUniforms,
    flash: 0,
    glowCenter: [0.5, 0],
    glowSize: [0.1, 0.1],
    npm: 0,
    textureFrame: [1, 1, 0, 0]
  };

  _textureID = -1;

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
    uniform float flash;
    uniform vec2 glowCenter;
    uniform vec2 glowSize;
    uniform float npm;
    uniform vec4 textureFrame;
    varying vec2 vMeshUvs;

    vec3 stormShoulder(vec3 x) {
      const float k = 0.8;
      return mix(x, k + ((1.0 - k) * (1.0 - exp(-(x - k) / (1.0 - k)))), step(k, x));
    }

    vec4 _main() {
      vec2 uv = (vMeshUvs / textureFrame.xy) + textureFrame.zw;
      vec4 color = texture2D(sampler, uv) * tintAlpha;
      // drawn outside the batch: a straight-alpha page must be premultiplied here
      if ( npm > 0.5 ) color.rgb *= color.a;
      if ( (flash <= 0.0) || (color.a <= 0.0) ) return color;
      vec2 d = (vMeshUvs - glowCenter) / glowSize;
      float g = exp(-0.5 * dot(d, d));
      vec3 tint = vec3(0.82, 0.86, 1.0);
      vec3 base = pow(color.rgb / max(color.a, 0.0001), vec3(2.2));
      vec3 lit = (base * (1.0 + (flash * ((3.0 * g) + 0.12) * tint))) + (flash * 0.08 * g * tint);
      lit = pow(clamp(stormShoulder(lit), 0.0, 1.0), vec3(1.0 / 2.2));
      return vec4(lit * color.a, color.a);
    }
  `;

  /** @inheritDoc */
  _preRender(mesh, renderer) {
    const u = this.uniforms;
    const texture = mesh.texture;
    if ( (u.sampler !== texture) || (this._textureID !== texture._updateID) ) {
      this._textureID = texture._updateID;
      const uvs = texture._uvs.uvsFloat32;
      u.textureFrame[0] = 1 / (uvs[4] - uvs[0]);
      u.textureFrame[1] = 1 / (uvs[5] - uvs[1]);
      u.textureFrame[2] = uvs[0];
      u.textureFrame[3] = uvs[1];
    }
    u.npm = (texture.baseTexture.alphaMode === PIXI.ALPHA_MODES.NO_PREMULTIPLIED_ALPHA) ? 1 : 0;
    super._preRender(mesh, renderer);
  }
}

/* -------------------------------------------- */
/*  Vista fog                                   */
/* -------------------------------------------- */

/**
 * The vista fog (0.58.0), drawn over the whole canvas: the Novi Orbis unexplored look on a
 * vista's columns. In foundry-vistabuilder the mist and the way the fog is put together are
 * EmberRegionVisibilityFilter's (vb-shaders.mjs); the public build swaps both blocks for
 * its own (module/patches/fog-mist.glsl and fog-look.glsl in the public repo). The
 * parchment and grunge tile in canvas px; the vignette darkens toward the canvas
 * edges; the mist (at the Novi Orbis density of 80 across 16383 px) lives in the soft band at the edge of the revealed ground. revealed
 * comes from the reveal strip, one texel per 8 canvas px.
 */
class VistaFogShader extends foundry.canvas.rendering.shaders.PrimaryBaseSamplerShader {

  /** @override */
  static classPluginName = null;

  /** @inheritdoc */
  static defaultUniforms = {
    ...super.defaultUniforms,
    revealTex: null,
    seamlessTex: null,
    grungeTex: null,
    seamlessSize: [512, 512],
    grungeSize: [512, 512],
    grungePower: 0.2,
    vignetteColor: [0.3, 0.2, 0.2],
    fogTint: [1, 1, 1],
    animateFog: 1,
    canvasSize: [1, 1],
    alpha: 1,
    time: 0,
    textureFrame: [1, 1, 0, 0]
  };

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
    uniform sampler2D revealTex;
    uniform sampler2D seamlessTex;
    uniform sampler2D grungeTex;
    uniform vec2 seamlessSize;
    uniform vec2 grungeSize;
    uniform float grungePower;
    uniform vec3 vignetteColor;
    uniform vec3 fogTint;
    uniform float animateFog;
    uniform vec2 canvasSize;
    uniform float alpha;
    uniform float time;
    varying vec2 vMeshUvs;

    // The fog's drifting mist. Our own, written for the public module (2026-12-01): value noise summed over four
    // sizes, two sheets of it sliding across each other, the second pushed about by the first.
    float vbFogHash(in vec2 p) {
      return fract(sin(dot(p, vec2(41.3, 289.1))) * 45758.5453);
    }

    float vbFogNoise(in vec2 p) {
      vec2 cell = floor(p);
      vec2 f = fract(p);
      vec2 s = f * f * (3.0 - (2.0 * f));
      float a = vbFogHash(cell);
      float b = vbFogHash(cell + vec2(1.0, 0.0));
      float c = vbFogHash(cell + vec2(0.0, 1.0));
      float d = vbFogHash(cell + vec2(1.0, 1.0));
      return mix(mix(a, b, s.x), mix(c, d, s.x), s.y);
    }

    float vbFogSum(in vec2 p) {
      float total = 0.0;
      float weight = 0.5;
      for ( int i = 0; i < 4; i++ ) {
        total += weight * vbFogNoise(p);
        p = (p * 2.03) + vec2(17.0, 9.0);
        weight *= 0.5;
      }
      return total;
    }

    vec3 mist(in vec2 uv) {
      float slow = vbFogSum((uv * 3.0) + vec2(time * 0.050, time * 0.020));
      float fast = vbFogSum((uv * 5.5) - vec2(time * 0.030, time * -0.040) + (slow * 1.5));
      return vec3((mix(slow, fast, 0.5) * 1.7) - 0.25);
    }

    // The fog's look. Our own, written for the public module (2026-12-01) from what the fog has to do: lay the
    // fog's picture over the ground not yet seen, darker toward the canvas's corners, dirtied by the grunge
    // picture, and let the mist eat at the soft edge where seen ground meets unseen.
    vec4 _main() {
      vec2 px = vMeshUvs * canvasSize;
      float seen = texture2D(revealTex, vec2(vMeshUvs.x, 0.5)).r;

      vec3 cloth = texture2D(seamlessTex, px / seamlessSize).rgb * fogTint;
      float corner = smoothstep(0.6, 1.5, length((vMeshUvs - 0.5) * 2.0));
      cloth *= mix(vec3(1.0), vignetteColor, corner);
      cloth *= mix(vec3(1.0), texture2D(grungeTex, px / grungeSize).rgb, grungePower);

      float cover = 1.0 - seen;
      if ( animateFog > 0.5 ) {
        float edge = 4.0 * seen * (1.0 - seen);
        cover += edge * (0.5 - mist(px / 205.0).r) * 0.9;
      }
      cover = clamp(cover, 0.0, 1.0) * alpha;
      return vec4(cloth * cover, cover);
    }
  `;

  /** @inheritDoc */
  _preRender(mesh, renderer) {
    this.uniforms.time = canvas.app.ticker.lastTime / 1000;
    super._preRender(mesh, renderer);
  }
}

/* -------------------------------------------- */
/*  Glow                                        */
/* -------------------------------------------- */

/**
 * A glow over a sprite (0.55.0), drawn with additive blending: the glow
 * picture's colour times gain times a pulse k in 0..~1.2 that each emitter runs
 * on its own phase p (the phase map's grey). Twinkle (stars): a slow swell and
 * fade, 0.2 + 0.95 * s^2 with s a sine at 0.2 to 0.5 Hz x speed. Flicker
 * (flames): 0.65 plus three sines at 0.5 to 1.3 Hz, between about 0.25 and 1.05.
 * Slow on purpose: 6 to 13 Hz, core's torch rate, flashed (his words 2026-11-04:
 * "flicker and blinking is WAY TOO FAST, you're gonna give me epilepsy"); and deep
 * enough to see: at 0.6 to 1 and 4 to 12 s a star it read as gone ("the
 * glow/flicker seems to be gone now"). Every rate stays under 1.3 Hz. Same numbers
 * as tools/vista/glow_preview.py.
 */
class GlowShader extends foundry.canvas.rendering.shaders.PrimaryBaseSamplerShader {

  /** @override */
  static classPluginName = null;

  /** @inheritdoc */
  static defaultUniforms = {
    ...super.defaultUniforms,
    phaseMap: null,
    hasPhase: 0,
    kind: 0,
    gain: 1,
    speed: 1,
    time: 0,
    npm: 0,
    textureFrame: [1, 1, 0, 0]
  };

  _textureID = -1;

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
    uniform sampler2D phaseMap;
    uniform float hasPhase;
    uniform float kind;
    uniform float gain;
    uniform float speed;
    uniform float time;
    uniform float npm;
    uniform vec4 textureFrame;
    varying vec2 vMeshUvs;

    vec4 _main() {
      vec2 uv = (vMeshUvs / textureFrame.xy) + textureFrame.zw;
      vec4 color = texture2D(sampler, uv) * tintAlpha;
      // drawn outside the batch: a straight-alpha picture must be premultiplied here
      if ( npm > 0.5 ) {
        color.rgb *= color.a;
      }
      // a shade (multiplied): the picture is the factor, white leaves the layer as it is
      if ( kind > 1.5 ) {
        return vec4(color.rgb, 1.0);
      }
      if ( max(color.r, max(color.g, color.b)) <= 0.002 ) {
        return vec4(0.0);
      }
      float p = (hasPhase > 0.5) ? texture2D(phaseMap, vMeshUvs).r : 0.0;
      float a = p * 6.2831853;
      float k;
      if ( kind < 0.5 ) {
        float f = mix(0.2, 0.5, fract(p * 7.31)) * speed;
        float s = 0.5 + (0.5 * sin((time * f * 6.2831853) + a));
        k = 0.2 + (0.95 * s * s);
      } else {
        float t = time * speed;
        k = 0.65 + (0.2 * sin((t * 3.1) + a)) + (0.12 * sin((t * 5.3) + (a * 3.0) + 1.3))
                 + (0.08 * sin((t * 8.2) + (a * 5.0) + 0.4));
      }
      return vec4(color.rgb * gain * max(k, 0.0), 0.0);
    }
  `;

  /** @inheritDoc */
  _preRender(mesh, renderer) {
    const u = this.uniforms;
    const texture = mesh.texture;
    if ( (u.sampler !== texture) || (this._textureID !== texture._updateID) ) {
      this._textureID = texture._updateID;
      const uvs = texture._uvs.uvsFloat32;
      u.textureFrame[0] = 1 / (uvs[4] - uvs[0]);
      u.textureFrame[1] = 1 / (uvs[5] - uvs[1]);
      u.textureFrame[2] = uvs[0];
      u.textureFrame[3] = uvs[1];
    }
    u.npm = (texture.baseTexture.alphaMode === PIXI.ALPHA_MODES.NO_PREMULTIPLIED_ALPHA) ? 1 : 0;
    u.time = canvas.app.ticker.lastTime / 1000;
    super._preRender(mesh, renderer);
  }
}

/* -------------------------------------------- */
/*  Token lighting                              */
/* -------------------------------------------- */

/**
 * A token lit in 3D by the Foundry lights around it (0.39.0; every vista 0.40.0).
 * The colour is the token's own texture; its normal map (Marigold's camera
 * space: x right, y up, z toward the viewer, which is world (x, -z, y)) and
 * depth map place each pixel on and behind the token's plane in the render
 * cameras' world, the frame the manager's tokenLightFrame gives. The light is
 * NormalLightShader's: colour x (1 - d / reach)^2 x max(n . l, 0) x flicker,
 * and the colour times mix(1, ambient + gain x sum, strength). The shine is
 * the preview's (tools/vista/token_light_preview.py): normalised Blinn-Phong
 * with the exponent from roughness (alpha = r^2), Schlick Fresnel, the
 * highlight tinted by the colour in proportion to metallicity, added in
 * linear light. A light a token carries (its own included) lights tokens from
 * HELD_FT in front of its bearer's front, not from the body centre where Foundry
 * puts it (0.39.2).
 */
class TokenLightShader extends foundry.canvas.rendering.shaders.PrimaryBaseSamplerShader {

  /** @override */
  static classPluginName = null;

  /** @inheritdoc */
  static defaultUniforms = {
    ...super.defaultUniforms,
    normalMap: null,
    depthMap: null,
    materialMap: null,
    hasMaterial: 0,
    frameX: [0, 1],
    frameZ: [1, 0],
    tokenDepth: 0,
    depthFt: 3,
    mirror: 1,
    lightCount: 0,
    lightPos: new Float32Array(48),
    lightBand: new Float32Array(48),
    lightColor: new Float32Array(48),
    lightReach: new Float32Array(16),
    lightFlicker: new Float32Array(16),
    strength: 0.85,
    ambient: 0.06,
    gain: 2.2,
    spec: 0.6,
    time: 0,
    npm: 0,
    textureFrame: [1, 1, 0, 0]
  };

  _textureID = -1;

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
    uniform sampler2D normalMap;
    uniform sampler2D depthMap;
    uniform sampler2D materialMap;
    uniform float hasMaterial;
    uniform vec2 frameX;
    uniform vec2 frameZ;
    uniform float tokenDepth;
    uniform float depthFt;
    uniform float mirror;
    uniform float lightCount;
    uniform vec3 lightPos[16];
    uniform vec3 lightBand[16];
    uniform vec3 lightColor[16];
    uniform float lightReach[16];
    uniform float lightFlicker[16];
    uniform float strength;
    uniform float ambient;
    uniform float gain;
    uniform float spec;
    uniform float time;
    uniform float npm;
    uniform vec4 textureFrame;
    varying vec2 vMeshUvs;

    const vec3 VIEWDIR = vec3(0.0, -1.0, 0.0);

    vec4 _main() {
      vec2 uv = (vMeshUvs / textureFrame.xy) + textureFrame.zw;
      vec4 color = texture2D(sampler, uv) * tintAlpha;
      if ( npm > 0.5 ) color.rgb *= color.a;
      if ( color.a <= 0.0 ) return color;
      vec3 nt = normalize((texture2D(normalMap, vMeshUvs).rgb * 2.0) - 1.0);
      vec3 n = normalize(vec3(nt.x * mirror, -nt.z, nt.y));
      float fx = (mirror > 0.0) ? vMeshUvs.x : (1.0 - vMeshUvs.x);
      float dz = texture2D(depthMap, vMeshUvs).r;
      vec3 p = vec3(mix(frameX.x, frameX.y, fx), tokenDepth + ((dz - 0.5) * depthFt),
                    mix(frameZ.x, frameZ.y, vMeshUvs.y));
      vec4 mtl = texture2D(materialMap, vMeshUvs);
      float rough = max(mtl.r, 0.05);
      float metal = mtl.g * hasMaterial;
      float alpha = max(rough * rough, 0.03);
      float sh = clamp((2.0 / (alpha * alpha)) - 2.0, 1.0, 2048.0);
      vec3 base = color.rgb / max(color.a, 0.0001);
      vec3 f0 = mix(vec3(0.04), pow(base, vec3(2.2)), metal);
      vec3 light = vec3(0.0);
      vec3 shine = vec3(0.0);
      for ( int i = 0; i < 16; i++ ) {
        if ( float(i) >= lightCount ) break;
        vec3 lp = lightPos[i];
        // band light: x from the light's own column at this surface's depth (litSources)
        if ( lightBand[i].z > 0.0 ) lp.x = lightBand[i].x * (lightBand[i].y + p.y) * lightBand[i].z;
        vec3 l = lp - p;
        float d = max(length(l), 0.001);
        vec3 ld = l / d;
        float fall = clamp(1.0 - (d / lightReach[i]), 0.0, 1.0);
        fall *= fall;
        float lam = max(dot(n, ld), 0.0);
        float f = 1.0;
        if ( lightFlicker[i] > 0.5 ) {
          float t = (time * 7.0) + (float(i) * 7.31);
          f = 0.84 + (0.08 * sin(t)) + (0.05 * sin((t * 2.37) + 1.3)) + (0.03 * sin((t * 5.11) + 0.4));
        }
        light += lightColor[i] * fall * lam * f;
        if ( hasMaterial > 0.5 ) {
          // a light straight behind the pixel along the view line makes the half
          // vector zero; normalising that is NaN, which would blacken the pixel
          vec3 hv = ld + VIEWDIR;
          float hl = length(hv);
          vec3 h = (hl > 0.0001) ? (hv / hl) : n;
          float ndh = max(dot(n, h), 0.0);
          float vdh = max(dot(VIEWDIR, h), 0.0);
          vec3 fres = f0 + ((1.0 - f0) * pow(1.0 - vdh, 5.0));
          shine += fres * ((sh + 2.0) / 6.2831853) * pow(ndh, sh) * lam * lightColor[i] * fall * f;
        }
      }
      vec3 shade = mix(vec3(1.0), vec3(ambient) + (gain * light), strength);
      vec3 lit = clamp(base * shade, 0.0, 1.0);
      lit = pow(pow(lit, vec3(2.2)) + (shine * spec), vec3(1.0 / 2.2));
      return vec4(clamp(lit, 0.0, 1.0) * color.a, color.a);
    }
  `;

  /** @inheritDoc */
  _preRender(mesh, renderer) {
    const u = this.uniforms;
    const texture = mesh.texture;
    if ( (u.sampler !== texture) || (this._textureID !== texture._updateID) ) {
      this._textureID = texture._updateID;
      const uvs = texture._uvs.uvsFloat32;
      u.textureFrame[0] = 1 / (uvs[4] - uvs[0]);
      u.textureFrame[1] = 1 / (uvs[5] - uvs[1]);
      u.textureFrame[2] = uvs[0];
      u.textureFrame[3] = uvs[1];
    }
    u.npm = (texture.baseTexture.alphaMode === PIXI.ALPHA_MODES.NO_PREMULTIPLIED_ALPHA) ? 1 : 0;
    const token = mesh.object;
    const frame = token ? active?.tokenLightFrame(token) : null;
    // own arrays: the defaults are shared between instances
    if ( !this._ownArrays ) {
      u.frameX = [0, 1]; u.frameZ = [1, 0];
      u.lightPos = new Float32Array(48); u.lightBand = new Float32Array(48); u.lightColor = new Float32Array(48);
      u.lightReach = new Float32Array(16); u.lightFlicker = new Float32Array(16);
      this._ownArrays = true;
    }
    const L = active?.config.lighting ?? {};
    let list = [];
    if ( frame ) {
      u.frameX[0] = frame.x[0]; u.frameX[1] = frame.x[1];
      u.frameZ[0] = frame.z[0]; u.frameZ[1] = frame.z[1];
      u.tokenDepth = frame.depth;
      u.mirror = frame.mirror;
      // The room's lights only (the shader does not see Foundry's walls). A light a
      // token carries is moved to held feet before its bearer's front; a copy, since
      // the walls' shaders share the list.
      const held = L.heldFt ?? HELD_FT;
      list = (active.litSources() ?? []).filter(s => s.room === frame.room).slice(0, 16)
        .map(s => ((s.object?.document?.documentName === "Token")
          ? {...s, pos: [s.pos[0], s.pos[1] - ((s.object.litDepthFt ?? 0) / 2) - held, s.pos[2]]} : s));
    }
    // A Blender vista keeps its lighting settings. Any other vista takes its dark from
    // the scene's darkness (0.40.0): at 0 the token is drawn as painted and a torch adds
    // nothing, at 1 it is lit as on a Blender vista.
    // ... and a token in a daylight room of a Blender vista takes it too (0.43.0).
    // ... unless the vista sets lighting.tokenDarkness (0.57.0): the tokens' own dark,
    // so a painted night scene kept at darkness 0 still has its torches light the
    // tokens (The Fairy City, his words 2026-11-04: "lets make those torches use
    // foundry light so tokens react to them").
    const room = frame ? (L.rooms ?? []).find(r => r.id === frame.room) : null;
    const dark = (active?.renderRooms && !room?.daylight) ? 1
      : Math.clamp(L.tokenDarkness ?? canvas.environment?.darknessLevel ?? 0, 0, 1);
    u.strength = L.strength ?? 0.85;
    u.ambient = 1 - (dark * (1 - (L.ambient ?? 0.06)));
    u.gain = L.gain ?? 2.2;
    u.time = canvas.app.ticker.lastTime / 1000;
    u.lightCount = list.length;
    list.forEach((s, i) => {
      u.lightPos.set(s.pos, i * 3);
      u.lightBand.set(s.band ?? [0, 0, 0], i * 3);
      // with lighting.tokenDarkness the torches keep their full strength (0.57.1): scaled by
      // the same dark that darkens the token they cancelled, so 0.35 and 0.6 looked alike on
      // a torch-lit token (his words 2026-11-04: "i percieve no difference")
      const lit = (L.tokenDarkness != null) ? 1 : dark;
      u.lightColor[i * 3] = s.color[0] * lit;
      u.lightColor[(i * 3) + 1] = s.color[1] * lit;
      u.lightColor[(i * 3) + 2] = s.color[2] * lit;
      u.lightReach[i] = Math.max(s.reach, 0.1);
      u.lightFlicker[i] = s.flicker;
    });
    super._preRender(mesh, renderer);
  }
}

/* -------------------------------------------- */
/*  Dolly                                       */
/* -------------------------------------------- */

/**
 * Composes the view of a camera trucking along the canvas from photos taken at
 * fixed stations. A station's depth map holds r = 1 - scale for every pixel:
 * when the camera sits `pan` canvas px from the station, that pixel is drawn
 * r * pan further along (the token plane, r = 0, moves with the canvas; the
 * horizon, r = 1, holds still on screen). For each drawn point p the source
 * point q with q + r(q) * pan = p is found by marching s = r from 0 (nearest)
 * upward to the first q whose own r is no more than s, then halving the
 * bracket eight times. A hit whose own r is well short of s is the side of a
 * nearer object seen across a gap this station cannot see into; the other
 * station fills it. Both stations are warped; they blend by the camera's
 * position between them where both see the point.
 */
class DollyShader extends foundry.canvas.rendering.shaders.PrimaryBaseSamplerShader {

  /** @override */
  static classPluginName = null;

  /** @inheritdoc */
  static defaultUniforms = {
    ...super.defaultUniforms,
    tex0: null, dep0: null, cen0: 0, steps0: 1,
    tex1: null, dep1: null, cen1: 0, steps1: 1,
    texB: null, depB: null, cenB: 0, stepsB: 1, hasB: 0,
    viewX: 0, mixW: 0, stW: 1, canvasSize: [1, 1],
    viewRect: [0, 0, 1, 1], vignette: 0, grain: 0, grainSeed: 0,
    textureFrame: [1, 1, 0, 0]
  };

  _textureID = -1;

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
    precision highp float;

    uniform sampler2D tex0;
    uniform sampler2D dep0;
    uniform float cen0;
    uniform float steps0;
    uniform sampler2D tex1;
    uniform sampler2D dep1;
    uniform float cen1;
    uniform float steps1;
    uniform sampler2D texB;
    uniform sampler2D depB;
    uniform float cenB;
    uniform float stepsB;
    uniform float hasB;
    uniform float viewX;
    uniform float mixW;
    uniform float stW;
    uniform vec2 canvasSize;
    uniform vec4 viewRect;
    uniform float vignette;
    uniform float grain;
    uniform float grainSeed;
    varying vec2 vMeshUvs;

    float hash(in vec2 p) {
      vec3 q = fract(vec3(p.xyx) * 0.1031);
      q += dot(q, q.yzx + 33.33);
      return fract((q.x + q.y) * q.z);
    }

    float rAt(in sampler2D d, in vec2 uv) {
      vec4 c = texture2D(d, uv);
      return ((c.r * 65280.0) + (c.g * 255.0)) / 65535.0;
    }

    bool inside(in vec2 uv) {
      return (uv.x >= 0.0) && (uv.x <= 1.0) && (uv.y >= 0.0) && (uv.y <= 1.0);
    }

    vec4 warp(in sampler2D tex, in sampler2D dep, in float cen, in float steps, in vec2 p, out float ok) {
      vec2 base = vec2(((p.x - cen) / stW) + 0.5, p.y / canvasSize.y);
      float pan = (viewX - cen) / stW;
      ok = 0.0;
      if ( abs(pan * stW) < 0.5 ) {
        if ( !inside(base) ) return texture2D(tex, clamp(base, 0.0, 1.0));
        ok = 1.0;
        return texture2D(tex, base);
      }
      // The last step is exactly 1: a GPU divides by multiplying by an
      // approximate reciprocal, so i / steps could land just under 1 and the
      // sky (r = 1) was never met; it drew as the level colour and flashed.
      float lo = 0.0;
      float hi = -1.0;
      for ( int i = 0; i <= 160; i++ ) {
        if ( float(i) > steps ) break;
        float s = (float(i) >= steps) ? 1.0 : (float(i) / steps);
        if ( rAt(dep, base - vec2(s * pan, 0.0)) <= (s + 0.0001) ) { hi = s; break; }
        lo = s;
      }
      if ( hi < 0.0 ) hi = 1.0;
      if ( hi > lo ) {
        for ( int j = 0; j < 8; j++ ) {
          float mid = 0.5 * (lo + hi);
          if ( rAt(dep, base - vec2(mid * pan, 0.0)) <= (mid + 0.0001) ) hi = mid;
          else lo = mid;
        }
      }
      vec2 q = base - vec2(hi * pan, 0.0);
      // Never draw nothing: past the photo's edge take the edge pixel, unmarked.
      if ( !inside(q) ) return texture2D(tex, clamp(q, 0.0, 1.0));
      // A hit is good when the ray met the surface at its own depth and the
      // surface is not the ramp at an object's edge: warped, that ramp
      // stretches across the whole gap (64 px at the headland's tip at
      // mid-station). Along a row a real surface here changes r by ~1e-4 a texel.
      float rq = rAt(dep, q);
      float du = 1.0 / stW;
      float rl = rAt(dep, q - vec2(2.0 * du, 0.0));
      float rr = rAt(dep, q + vec2(2.0 * du, 0.0));
      bool good = ((hi - rq) < 0.002) && (abs(rr - rl) < 0.01);
      ok = good ? 1.0 : 0.0;
      if ( good ) return texture2D(tex, q);
      // Not a clean hit (an edge ramp, or the ray passed behind a nearer
      // object into ground this station cannot see): fill with the farther
      // side, the background, so the object's edge stays crisp instead of
      // smearing across the gap; sand and sea take the stretch.
      vec2 qf = ((hi - rq) >= 0.002) ? (base - vec2(lo * pan, 0.0)) : q;
      float fl = rAt(dep, qf - vec2(2.0 * du, 0.0));
      float fr = rAt(dep, qf + vec2(2.0 * du, 0.0));
      qf += vec2(((fr > fl) ? 2.0 : -2.0) * du, 0.0);
      return texture2D(tex, clamp(qf, 0.0, 1.0));
    }

    vec4 _main() {
      vec2 p = vMeshUvs * canvasSize;
      float ok0;
      float ok1;
      vec4 c0 = warp(tex0, dep0, cen0, steps0, p, ok0);
      vec4 c1 = warp(tex1, dep1, cen1, steps1, p, ok1);
      float w = mixW;
      if ( (ok0 > 0.5) && (ok1 < 0.5) ) w = 0.0;
      else if ( (ok1 > 0.5) && (ok0 < 0.5) ) w = 1.0;
      // Neither is clean (behind hanging fringe every texel is an edge): the
      // station nearer the camera shifts least, so its smear is smallest.
      else if ( (ok0 < 0.5) && (ok1 < 0.5) ) w = (abs(viewX - cen0) <= abs(viewX - cen1)) ? 0.0 : 1.0;
      vec4 c = mix(c0, c1, w);
      // Neither station sees this point cleanly: the picture behind (a healed
      // plate with the near things painted out) fills it, warped by its own depth.
      if ( (hasB > 0.5) && (ok0 < 0.5) && (ok1 < 0.5) ) {
        float okB;
        c = warp(texB, depB, cenB, stepsB, p, okB);
      }
      // Screen effects, fixed to the window (tools/vista/screen_fx.py is the
      // reference): the vignette multiplies by 1 - k r^2, r the distance from
      // the window centre over its half-diagonal; the grain is luminance noise,
      // new 24 times a second, strongest in the midtones.
      if ( vignette > 0.0 ) {
        vec2 h = 0.5 * viewRect.zw;
        vec2 dv = p - (viewRect.xy + h);
        c.rgb *= 1.0 - (vignette * dot(dv, dv) / dot(h, h));
      }
      if ( grain > 0.0 ) {
        vec2 f = floor(gl_FragCoord.xy) + vec2(grainSeed * 37.0, grainSeed * 17.0);
        float n = (hash(f) + hash(f + vec2(113.0, 71.0)) - 1.0) / 0.408;
        float l = dot(c.rgb, vec3(0.2126, 0.7152, 0.0722));
        c.rgb += grain * n * (0.35 + (0.65 * 4.0 * l * (1.0 - l)));
      }
      return clamp(c, 0.0, 1.0) * tintAlpha;
    }
  `;

  /** @inheritDoc */
  _preRender(mesh, renderer) {
    const u = this.uniforms;
    const texture = mesh.texture;
    if ( (u.sampler !== texture) || (this._textureID !== texture._updateID) ) {
      this._textureID = texture._updateID;
      const uvs = texture._uvs.uvsFloat32;
      u.textureFrame[0] = 1 / (uvs[4] - uvs[0]);
      u.textureFrame[1] = 1 / (uvs[5] - uvs[1]);
      u.textureFrame[2] = uvs[0];
      u.textureFrame[3] = uvs[1];
    }
    if ( u.grain > 0 ) u.grainSeed = Math.floor(canvas.app.ticker.lastTime / (1000 / 24)) % 997;
    super._preRender(mesh, renderer);
  }
}

/* -------------------------------------------- */
/*  Zoom                                        */
/* -------------------------------------------- */

/**
 * The push into a vista's opening (flags.zoom), drawn on a fixed Foundry
 * camera: the picture moves, the canvas never does. DollyShader's march, with
 * the camera moving forward and the shift radial instead of sideways.
 *
 * A depth map holds r = 1 - scale (16 bits, red high, green low), so a pixel
 * lies Z = 1 / (1 - r) away: the token plane at 1, the sky at infinity. With
 * the camera moved d toward the picture and g of the way sideways to stand
 * square in front of the opening (centre c, depth Zo), a pixel at p0 and
 * distance Z is drawn at P + ((p0 - P) Z - g (c - P) Zo) / (Z - d), P the
 * window centre. For a drawn point p the source along candidate depth s is
 *   q(s) = P + (p - P)(1 - d (1 - s)) + g (c - P) Zo (1 - s),
 * marched from the nearest depth still in front of the camera (s > 1 - 1/d)
 * to the sky; the first q whose own r is no more than s is what lands at p,
 * then the bracket is halved eight times. Where the found point is in the
 * opening (inside its rectangle and at or behind its plane) the inner plate
 * is drawn instead, flat at the opening's depth: at the push's end the
 * opening fills the view and the picture is the inner plate exactly.
 */
class ZoomShader extends foundry.canvas.rendering.shaders.PrimaryBaseSamplerShader {

  /** @override */
  static classPluginName = null;

  /** @inheritdoc */
  static defaultUniforms = {
    ...super.defaultUniforms,
    depO: null, texI: null,
    canvasSize: [1, 1], centre: [0, 0], rect: [0, 0, 1, 1],
    rOpen: 0.5, zOpen: 2, d: 0, g: 0, steps: 0,
    textureFrame: [1, 1, 0, 0]
  };

  _textureID = -1;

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
    precision highp float;

    uniform sampler2D depO;
    uniform sampler2D texI;
    uniform vec2 canvasSize;
    uniform vec2 centre;
    uniform vec4 rect;
    uniform float rOpen;
    uniform float zOpen;
    uniform float d;
    uniform float g;
    uniform float steps;
    uniform vec4 textureFrame;
    varying vec2 vMeshUvs;

    bool inRect(in vec2 q) {
      return (q.x >= rect.x) && (q.x <= rect.x + rect.z) && (q.y >= rect.y) && (q.y <= rect.y + rect.w);
    }

    float rRaw(in vec2 q) {
      vec4 c = texture2D(depO, clamp(q / canvasSize, 0.0, 1.0));
      return ((c.r * 65280.0) + (c.g * 255.0)) / 65535.0;
    }

    // The opening counts as one flat plane at its own depth.
    float rAt(in vec2 q) {
      float r = rRaw(q);
      if ( inRect(q) && (r >= rOpen - 0.003) ) {
        return rOpen;
      }
      return r;
    }

    vec2 src(in vec2 p, in float s) {
      float iz = 1.0 - s;
      return centre + ((p - centre) * (1.0 - (d * iz))) + ((g * zOpen * iz) * (rect.xy + (0.5 * rect.zw) - centre));
    }

    vec4 colourAt(in vec2 q) {
      if ( inRect(q) && (rRaw(q) >= rOpen - 0.003) ) {
        return texture2D(texI, clamp((q - rect.xy) / rect.zw, 0.0, 1.0));
      }
      vec2 uv = (clamp(q / canvasSize, 0.0, 1.0) / textureFrame.xy) + textureFrame.zw;
      return texture2D(sampler, uv);
    }

    vec4 _main() {
      vec2 p = vMeshUvs * canvasSize;
      if ( steps < 0.5 ) {
        return colourAt(p) * tintAlpha;
      }
      // Nothing nearer than the camera is drawn: it has passed out of view.
      float sMin = (d > 1.0) ? (1.0 - (1.0 / d) + 0.0005) : 0.0;
      float lo = sMin;
      float hi = -1.0;
      for ( int i = 0; i <= 200; i++ ) {
        if ( float(i) > steps ) {
          break;
        }
        float s = (float(i) >= steps) ? 1.0 : (sMin + ((1.0 - sMin) * float(i) / steps));
        float r = rAt(src(p, s));
        if ( (r <= s + 0.0001) && (r >= sMin) ) {
          hi = s;
          break;
        }
        lo = s;
      }
      if ( hi < 0.0 ) {
        hi = 1.0;
      }
      if ( hi > lo ) {
        for ( int j = 0; j < 8; j++ ) {
          float mid = 0.5 * (lo + hi);
          float r = rAt(src(p, mid));
          if ( (r <= mid + 0.0001) && (r >= sMin) ) {
            hi = mid;
          }
          else {
            lo = mid;
          }
        }
      }
      vec2 q = src(p, hi);
      // The ray went behind the edge of a nearer thing: the ground it uncovers
      // is not in the picture, so take the farther side rather than stretch the edge.
      if ( (hi - rAt(q)) >= 0.01 ) {
        q = src(p, lo);
      }
      return colourAt(q) * tintAlpha;
    }
  `;

  /** @inheritDoc */
  _preRender(mesh, renderer) {
    const u = this.uniforms;
    const texture = mesh.texture;
    if ( (u.sampler !== texture) || (this._textureID !== texture._updateID) ) {
      this._textureID = texture._updateID;
      const uvs = texture._uvs.uvsFloat32;
      u.textureFrame[0] = 1 / (uvs[4] - uvs[0]);
      u.textureFrame[1] = 1 / (uvs[5] - uvs[1]);
      u.textureFrame[2] = uvs[0];
      u.textureFrame[3] = uvs[1];
    }
    super._preRender(mesh, renderer);
  }
}

/* -------------------------------------------- */
/*  Stair region                                */
/* -------------------------------------------- */

/**
 * Region behavior "Staircase" (foundry-vistabuilder.stair): the floor under a flight on
 * one storey. A token whose feet step onto it is asked "Mount the
 * staircase?"; on yes it is mounted (flag foundry-vistabuilder.mounted) and rides the
 * flight named by `stair` (config.stairs[].id) until it steps off and is
 * asked to dismount. The step is tested by the manager at the token's feet
 * (its document point), not by Foundry's region events, which test the point
 * half a token right of and below it (#stairEntry).
 */
class StairRegionBehaviorType extends foundry.data.regionBehaviors.RegionBehaviorType {
  static defineSchema() {
    const f = foundry.data.fields;
    return {
      stair: new f.StringField({required: true, blank: false, initial: "stair",
        label: "Stair", hint: "The id of the flight in the scene's foundry-vistabuilder stairs flag."})
    };
  }

  static events = {};
}

/* -------------------------------------------- */
/*  Registration                                */
/* -------------------------------------------- */

function registerVistaScenes() {
  for ( const scene of game.scenes ) {
    if ( scene.flags?.[MODULE] ) CONFIG.Canvas.managedScenes[scene.id] = ArsVistaManager;
  }
}

Hooks.once("init", () => {
  CONFIG.RegionBehavior.dataModels[`${MODULE}.stair`] = StairRegionBehaviorType;
  CONFIG.RegionBehavior.typeIcons[`${MODULE}.stair`] = "fa-solid fa-stairs";
  CONFIG.RegionBehavior.typeLabels ??= {};
  CONFIG.RegionBehavior.typeLabels[`${MODULE}.stair`] = "Staircase";
  // One key toggles facing: there are only two states, so E flips between
  // them. Writing rotation (270 = right, 90 = left) rides the same
  // preUpdateToken hook as every other facing change, which mirrors the
  // texture over 250ms. Rotation 0 (a fresh drop) counts as facing left.
  game.keybindings.register(MODULE, "flipFacing", {
    name: "Flip vista token facing",
    hint: "Mirror the controlled tokens on a vista scene to face the other way.",
    editable: [{key: "KeyE"}],
    // Core binds KeyE to ascend at NORMAL precedence and would consume the
    // press first. PRIORITY runs this before it; off a vista (or with
    // nothing controlled) the false return hands E straight back to core.
    precedence: CONST.KEYBINDING_PRECEDENCE.PRIORITY,
    onDown: () => {
      if ( !active ) return false;
      const controlled = canvas.tokens?.controlled ?? [];
      if ( !controlled.length ) return false;
      for ( const token of controlled ) {
        // _source, not the working copy: the working rotation lags while the
        // flip animation plays, and a quick second press would misread it
        // and recompute the same target.
        token.document.update({rotation: token.document._source.rotation === 270 ? 90 : 270});
      }
      return true;
    }
  });
  // Flying mode (vb-fly.mjs), his order 2026-11-15: "The user selects a token, and presses Q (shift-q)".
  // Off a vista, or with no flyer controlled, the false return hands the key back to core.
  game.keybindings.register(MODULE, "fly", {
    name: "Take off or land (vista flyers)",
    hint: "A controlled token that can fly takes off; pressed again in the air, it drops to the ground and lands.",
    editable: [{key: "KeyQ", modifiers: ["Shift"]}],
    precedence: CONST.KEYBINDING_PRECEDENCE.PRIORITY,
    onDown: () => {
      if ( !active ) {
        return false;
      }
      const flyers = (canvas.tokens?.controlled ?? []).filter(token => canFly(token.document));
      if ( !flyers.length ) {
        return false;
      }
      for ( const token of flyers ) {
        toggleFlight(token, active);
      }
      return true;
    }
  });
});

Hooks.once("ready", () => {
  const module = game.modules.get(MODULE);
  module.api = {...module.api, toggleFlight: token => (active ? toggleFlight(token, active) : null)};
});

Hooks.once("i18nInit", () => {
  game.i18n.translations.TYPES ??= {};
  game.i18n.translations.TYPES.RegionBehavior ??= {};
  game.i18n.translations.TYPES.RegionBehavior[`${MODULE}.stair`] = "Staircase";
});

Hooks.once("setup", registerVistaScenes);
Hooks.on("createScene", scene => {
  if ( scene.flags?.[MODULE] ) CONFIG.Canvas.managedScenes[scene.id] = ArsVistaManager;
});
Hooks.on("updateScene", (scene, change) => {
  if ( foundry.utils.hasProperty(change, `flags.${MODULE}`) ) {
    CONFIG.Canvas.managedScenes[scene.id] = ArsVistaManager;
    // A zoom push, or the zoom settling, plays on the drawn canvas: no redraw.
    const own = change.flags[MODULE];
    const flat = (own && (own.constructor === Object)) ? foundry.utils.flattenObject(own) : {};
    if ( (canvas.scene?.id === scene.id) && active?.onZoomFlags(scene, flat) ) {
      return;
    }
    // A reveal (fog.spans, written by the GM's client as player tokens explore) only
    // repaints the fog: redrawing put up the loading screen on every client each time
    // ground was revealed (0.58.1, his words 2026-11-04: "why is there loading when
    // fog clears?").
    const keys = Object.keys(flat);
    const reveal = k => k.startsWith("fog.spans") || k.startsWith("fog.users") || k.startsWith("fog.-=users");
    if ( (canvas.scene?.id === scene.id) && keys.length && keys.every(reveal) ) {
      active?.refreshFog();
      return;
    }
    // Repeated draw calls chain safely, so this may overlap the removal
    // redraw during a delete-then-write rebake.
    if ( canvas.scene?.id === scene.id ) canvas.draw();
  }
});

// Foundry's Fog of War settings drive the vista fog (0.63.0): a change of Exploration Mode
// or Unexplored Color on the viewed vista redraws it (draw calls chain safely) ...
Hooks.on("updateScene", (scene, change) => {
  if ( ("fog" in change) && scene.flags?.[MODULE] && (canvas.scene?.id === scene.id) ) {
    canvas.draw();
  }
});
// ... and so does a change of the Unexplored Image, which v14 keeps on the level
Hooks.on("updateLevel", (level, change) => {
  if ( ("fog" in change) && level.parent?.flags?.[MODULE] && (canvas.scene?.id === level.parent.id) ) {
    canvas.draw();
  }
});
// Foundry's Reset Fog of War reaches every client as this socket event
Hooks.once("ready", () => {
  game.socket.on("resetFog", ({sceneId}) => {
    if ( canvas.scene?.id === sceneId ) {
      active?.resetFog();
    }
  });
});

/**
 * The zoom macro: on a scene with flags.zoom, push into the opening (every
 * client plays it); once inside, offer to go back out to the outer vista.
 * GM only, since it writes the scene.
 */
async function zoomIn(scene=canvas.scene) {
  const zoom = scene?.flags?.[MODULE]?.zoom;
  if ( !zoom ) {
    ui.notifications.warn("This scene has no vista zoom.");
    return;
  }
  if ( !game.user.isGM ) {
    ui.notifications.warn("Only a GM can start the vista zoom.");
    return;
  }
  // Every run is a push from the outer vista: once inside, the same write
  // puts the outer vista back and pushes again, so it can be watched over and over.
  console.log(`${MODULE} | zoom: push on ${scene.name} (was ${zoom.stage ?? "outer"})`);
  await scene.update({[`flags.${MODULE}.zoom.stage`]: "outer",
    [`flags.${MODULE}.zoom.push`]: {at: Date.now(), user: game.user.id}});
}

/** Back to the outer vista at rest, no push (GM). */
async function zoomOut(scene=canvas.scene) {
  if ( !scene?.flags?.[MODULE]?.zoom || !game.user.isGM ) {
    return;
  }
  await scene.update({[`flags.${MODULE}.zoom.stage`]: "outer"});
}

globalThis.arsVistas = {
  ArsVistaManager,
  VistaTokenMixin,
  zoomIn,
  zoomOut,
  get active() { return active; }
};
