/**
 * ars-minimap: a small map of the whole scene in the bottom left of the screen, with the view
 * drawn on it as a box. Our own code. His ask 2026-11-29: "mayapan minimap in the bottom left.
 * clickable, dragable etc...".
 *
 * A scene opts in with flags["vistabuilder-fx"].minimap = {
 *   width: 300    // the minimap's width on the screen, in pixels (default 300); its height follows the scene
 * }
 * The flag is in the vistabuilder-fx namespace for the same reason tiltShift's is: any flag under
 * foundry-vistabuilder makes the scene a vista (ars-vistas.mjs, managedScenes).
 *
 * The picture is the scene itself: once the canvas is ready, the primary group (background, tiles) is
 * drawn once into a texture 1024 px wide and that becomes the minimap's image, so whatever the scene's
 * art is (one picture, or pieces in tiles), the minimap shows it. While the picture is being made the
 * scene's thumb stands in.
 *
 *   click      the view jumps there (animated)
 *   drag       the view follows the pointer (the box is dragged, or the map under it)
 *   wheel      zooms the view, about its centre, as the canvas does
 * The box is redrawn on every canvasPan. The panel sits above the players list in the left column.
 */

const FLAG = "minimap";
const PICTURE_WIDTH = 1024;

let panel = null;      // the <div> in the page, or null when the viewed scene has no flag
let box = null;        // the view box <div>
let img = null;        // the <img>
let scale = 1;         // minimap pixels per scene pixel
let dragging = false;

function remove() {
  if ( panel ) {
    panel.remove();
  }
  panel = box = img = null;
  dragging = false;
}

/** Scene-pixel point under a pointer event on the panel. */
function scenePoint(ev) {
  const r = img.getBoundingClientRect();
  const d = canvas.dimensions;
  return {
    x: d.sceneX + Math.min(Math.max(ev.clientX - r.left, 0), r.width) / scale,
    y: d.sceneY + Math.min(Math.max(ev.clientY - r.top, 0), r.height) / scale,
  };
}

/** Redraw the view box from the stage's pivot and scale. */
function drawBox() {
  if ( !box || !canvas.ready ) {
    return;
  }
  const d = canvas.dimensions;
  const s = canvas.stage.scale.x;
  const screen = canvas.app.renderer.screen;
  const w = screen.width / s, h = screen.height / s;
  const x = canvas.stage.pivot.x - w / 2, y = canvas.stage.pivot.y - h / 2;
  const left = (x - d.sceneX) * scale, top = (y - d.sceneY) * scale;
  const W = d.sceneWidth * scale, H = d.sceneHeight * scale;
  // clamp to the picture so the box never spills out of the panel
  const l = Math.max(0, left), t = Math.max(0, top);
  const r = Math.min(W, left + w * scale), b = Math.min(H, top + h * scale);
  box.style.left = `${l}px`;
  box.style.top = `${t}px`;
  box.style.width = `${Math.max(0, r - l)}px`;
  box.style.height = `${Math.max(0, b - t)}px`;
}

/** Draw the primary group (background and tiles) once into a small texture, as a data URL. */
async function picture() {
  const d = canvas.dimensions;
  const k = PICTURE_WIDTH / d.sceneWidth;
  const rt = PIXI.RenderTexture.create({ width: PICTURE_WIDTH, height: Math.round(d.sceneHeight * k), resolution: 1 });
  const m = new PIXI.Matrix(k, 0, 0, k, -d.sceneX * k, -d.sceneY * k);
  // Not the live primary group: it is a CachedContainer that draws its own screen-sized cache
  // whatever transform it is given, and some of its meshes carry transforms of their own (a
  // canopy piece came out at its own scale in a corner, his report 2026-11-29). The picture is
  // built from the scene's documents instead: the background over the scene rectangle, then
  // every shown tile at its own place, lowest elevation first, as plain sprites on the
  // textures Foundry has already loaded. Tokens are not drawn.
  const renderer = canvas.app.renderer;
  const scene = canvas.scene;
  const root = new PIXI.Container();
  const texture = async src => {
    if ( !src ) {
      return null;
    }
    const load = foundry.canvas.loadTexture ?? globalThis.loadTexture;
    return foundry.canvas.getTexture?.(src) ?? await load(src);
  };
  const place = (tex, x, y, w, h) => {
    const sp = new PIXI.Sprite(tex);
    sp.position.set(x, y);
    sp.width = w;
    sp.height = h;
    root.addChild(sp);
  };
  try {
    // the background texture the canvas already drew (the level's, on a scene with levels), else by its src
    const bgTex = canvas.primary.background?.texture;
    const bg = (bgTex && bgTex !== PIXI.Texture.EMPTY) ? bgTex
      : await texture(canvas.level?.background?.src ?? scene.background?.src);
    if ( bg ) {
      place(bg, d.sceneX, d.sceneY, d.sceneWidth, d.sceneHeight);
    }
    const tiles = scene.tiles.filter(t => !t.hidden && t.texture?.src)
      .sort((a, b) => (a.elevation - b.elevation) || (a.sort - b.sort));
    for ( const t of tiles ) {
      const tex = await texture(t.texture.src);
      if ( tex ) {
        place(tex, t.x, t.y, t.width, t.height);
      }
    }
    renderer.render(root, { renderTexture: rt, transform: m, clear: true, skipUpdateTransform: false });
    return await renderer.extract.base64(rt, "image/webp", 0.85);
  } finally {
    root.destroy({ children: true });    // the sprites only; the textures are Foundry's
    rt.destroy(true);
  }
}

function build(cfg) {
  remove();
  const d = canvas.dimensions;
  const width = Number(cfg.width) || 300;
  scale = width / d.sceneWidth;
  const height = Math.round(d.sceneHeight * scale);

  panel = document.createElement("div");
  panel.id = "ars-minimap";
  panel.style.cssText = `position:relative; width:${width}px; height:${height}px; margin:0 0 6px 0; flex:none;
    border:1px solid #6b5a3e; border-radius:4px; overflow:hidden; background:#1b1b1b; cursor:crosshair;
    box-shadow:0 0 8px rgba(0,0,0,.6); pointer-events:all; user-select:none;`;
  img = document.createElement("img");
  img.draggable = false;
  img.style.cssText = `display:block; width:${width}px; height:${height}px; pointer-events:none;`;
  if ( canvas.scene.thumb ) {
    img.src = canvas.scene.thumb;
  }
  box = document.createElement("div");
  box.style.cssText = `position:absolute; box-sizing:border-box; border:2px solid #ffd27a; background:rgba(255,210,122,.12);
    pointer-events:none; box-shadow:0 0 4px rgba(0,0,0,.8);`;
  panel.append(img, box);

  // above the players list in the left column, else fixed in the page's bottom left
  const column = document.getElementById("ui-left-column-1") ?? document.getElementById("ui-left");
  const players = document.getElementById("players");
  if ( column && players && players.parentElement === column ) {
    column.insertBefore(panel, players);
  } else if ( column ) {
    column.append(panel);
  } else {
    panel.style.position = "fixed";
    panel.style.left = "12px";
    panel.style.bottom = "12px";
    document.body.append(panel);
  }

  panel.addEventListener("pointerdown", ev => {
    if ( ev.button !== 0 ) {
      return;
    }
    ev.preventDefault();
    ev.stopPropagation();
    dragging = true;
    panel.setPointerCapture(ev.pointerId);
    canvas.animatePan({ ...scenePoint(ev), duration: 250 });
  });
  panel.addEventListener("pointermove", ev => {
    if ( !dragging ) {
      return;
    }
    canvas.pan(scenePoint(ev));
  });
  const end = ev => {
    if ( !dragging ) {
      return;
    }
    dragging = false;
    try {
      panel.releasePointerCapture(ev.pointerId);
    } catch (_) {
      // the capture was already released
    }
  };
  panel.addEventListener("pointerup", end);
  panel.addEventListener("pointercancel", end);
  panel.addEventListener("wheel", ev => {
    ev.preventDefault();
    ev.stopPropagation();
    const s = canvas.stage.scale.x * (ev.deltaY < 0 ? 1.1 : 1 / 1.1);
    canvas.pan({ scale: s });
  }, { passive: false });
  panel.addEventListener("contextmenu", ev => ev.preventDefault());

  drawBox();
  picture().then(url => {
    if ( img && url ) {
      img.src = url;
    }
  }).catch(e => console.warn("ars-minimap: picture failed, the thumb stays", e));
}

/** Put the minimap up when the viewed scene carries the flag; take it down when it does not. */
function sync() {
  const cfg = canvas.scene?.flags?.["vistabuilder-fx"]?.[FLAG];
  if ( !cfg ) {
    remove();
    return;
  }
  build(cfg);
}

Hooks.on("canvasReady", sync);
Hooks.on("canvasTearDown", remove);
Hooks.on("canvasPan", drawBox);
Hooks.on("updateScene", (scene, change) => {
  if ( scene.id !== canvas.scene?.id ) {
    return;
  }
  if ( foundry.utils.hasProperty(change, "flags.vistabuilder-fx") ) {
    sync();
  }
});
Hooks.on("renderPlayers", () => {
  if ( panel && !panel.isConnected ) {
    sync();
  }
});
