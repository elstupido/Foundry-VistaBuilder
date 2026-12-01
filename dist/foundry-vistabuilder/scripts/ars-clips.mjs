/**
 * ars-clips — a token's one-shot and looping clips: a clip file fetched whole, its length, its video texture,
 * and the fit of a clip's bigger frame onto a token so the figure inside lands on the token's own picture.
 *
 * Our own code. These four were written in ars-shapes.mjs (the shape change, 2026-11-08 onward) and are used by
 * ars-fly.mjs as well; they stand alone here since 0.63.1 so that flying does not need the shapes file.
 */

const MODULE = "foundry-vistabuilder";

/** Clip files fetched whole into memory once per client: path -> Promise of a blob URL. Foundry serves
 * files no-store and players come through Cloudflare, so a streamed clip stalls (ars-action.mjs). */
const files = new Map();

export function clipFile(path) {
  if ( !files.has(path) ) {
    const url = fetch(path).then(async response => {
      if ( !response.ok ) {
        throw new Error(`${path}: HTTP ${response.status}`);
      }
      return URL.createObjectURL(await response.blob());
    });
    url.catch(() => files.delete(path));
    files.set(path, url);
  }
  return files.get(path);
}

/** The length of a clip in seconds, read from its metadata. */
export async function clipSeconds(path) {
  const video = document.createElement("video");
  video.muted = true;
  video.preload = "metadata";
  video.src = await clipFile(path);
  if ( !Number.isFinite(video.duration) || video.duration <= 0 ) {
    await new Promise(resolve => {
      video.addEventListener("loadedmetadata", resolve, { once: true });
      video.addEventListener("error", resolve, { once: true });
    });
  }
  return Number.isFinite(video.duration) ? video.duration : 0;
}

/**
 * A clip whose frame is the token picture's square made pad times bigger about the same centre, put on the
 * token's mesh so the picture inside the frame lands exactly on the token's own picture (used here and by
 * ars-fly.mjs). Three things follow from the frame being bigger than the picture (0.60.3, his report
 * 2026-11-15 on Lucian's eagle-to-man: "the final frames before he takes on the idle token, he grows large and
 * then pops back small"; the clip file itself holds the man at the idle picture's size and place for its last
 * 14 frames):
 *  - the scale is the picture's fit times pad, worked out from the document every time (0.59.3);
 *  - the mesh hangs by the picture's own anchor carried into the frame. A vista hangs a token by its feet
 *    (the portrait's anchor, 0.5 across and 1 down unless flag portrait says otherwise), and until 0.60.3 the
 *    clip hung by the bottom of its FRAME, so the figure stood (pad - 1) / (2 pad) of the clip's height above
 *    its place for the whole change and dropped when the still took over;
 *  - mesh.arsPadded = { texture, pad } tells the vista that the mesh wears a frame, not the picture: it draws
 *    unlit (the lighting maps are the picture's and were stretched over the whole frame, a man half again as
 *    big shading the figure) and the contact shadow keeps the picture's width and feet (TokenPopFilter).
 * Answers false when the clip is not on the mesh or not ready.
 */
export function fitClip(token, texture, pad) {
  const mesh = token.mesh;
  if ( !mesh || token.destroyed || (mesh.texture !== texture) || !texture.baseTexture.valid ) {
    return false;
  }
  const doc = token.document;
  const { width, height } = doc.getSize();
  const { fit, scaleX, scaleY } = doc.texture;
  mesh.resize(width, height, { fit, scaleX, scaleY });
  mesh.scale.set(mesh.scale.x * pad, mesh.scale.y * pad);
  const vista = !!canvas.scene?.flags?.[MODULE];
  const portrait = doc.getFlag(MODULE, "portrait") ?? doc.actor?.getFlag(MODULE, "portrait") ?? {};
  const ax = vista ? (portrait.anchorX ?? 0.5) : (doc.texture.anchorX ?? 0.5);
  const ay = vista ? (portrait.anchorY ?? 1) : (doc.texture.anchorY ?? 0.5);
  mesh.anchor.set(0.5 + ((ax - 0.5) / pad), 0.5 + ((ay - 0.5) / pad));
  if ( mesh.arsPadded?.texture !== texture ) {
    mesh.arsPadded = { texture, pad };
    token.renderFlags.set({ refreshShader: true });
  }
  return true;
}

/**
 * Each clip as a paused video texture decoded to frame 1, made when the token is drawn and not at the
 * click: made at the click, the first change on a token started late (2026-11-08 test: the sheet's clip
 * at 1.73 s, the token still showing the man), as ars-action.mjs found before 0.48.1. One per clip per
 * client, kept for the session across redraws.
 */
const textures = new Map();

/** loop: the clip plays round and round (the flying clip of ars-fly.mjs), kept apart from a one-shot of the same file. */
export function clipTexture(path, loop = false) {
  const key = loop ? `loop:${path}` : path;
  // A redraw that destroys the old mesh may take its texture with it: then make the clip again.
  const cached = textures.get(key);
  if ( cached?.done?.texture.baseTexture?.destroyed ) {
    textures.delete(key);
  }
  if ( !textures.has(key) ) {
    const made = (async () => {
      const video = document.createElement("video");
      video.muted = true;
      video.loop = loop;
      video.playsInline = true;
      video.preload = "auto";
      video.src = await clipFile(path).catch(() => path);
      const resource = new PIXI.VideoResource(video, { autoPlay: false });
      resource.internal = true;
      await resource.load();
      const alphaMode = await PIXI.utils.detectVideoAlphaMode();
      const result = { video, texture: new PIXI.Texture(new PIXI.BaseTexture(resource, { alphaMode })) };
      made.done = result;
      return result;
    })();
    made.catch(error => {
      textures.delete(key);
      console.warn(`${MODULE} | shape clip ${path} failed to decode`, error);
    });
    textures.set(key, made);
  }
  return textures.get(key);
}
