/**
 * ars-action: a token plays one action clip once, for everyone watching.
 * Our own code. His order 2026-11-01: "one shot from a foundry macro."
 *
 * The token's texture stays its walk webm (ars-walk.mjs). Its action clips are listed in
 * flag foundry-vistabuilder.actions, on the token or its actor: { laugh: "<path>", dance: "<path>" }.
 * Each clip is a VP9-alpha webm that starts and ends on the walk's frame 1.
 *
 * Playing is a token update: playAction() writes flag foundry-vistabuilder.play = { name, at } and
 * every client's updateToken hook sees the change, so every client plays the clip on its
 * own copy of the token. The clip replaces the picture on the token's mesh only; token.texture
 * (the walk, which ars-walk reads) is left alone. When the clip ends the mesh gets the walk
 * back, held on frame 1.
 *
 * The clips are 3 to 19 MB, so each client downloads them whole when the token is drawn, not at
 * the click (0.48.1: 0.48.0 loaded at the click and lagged or lost overlapping clicks), and
 * keeps them in memory for the session, across redraws and scene changes.
 *
 * A move during an action: the action plays on while the token slides, the walk video plays
 * under it unseen and rests on frame 1 as usual. An action during a move: it starts at once
 * and the token goes on sliding. A new action while one plays replaces it. A token redraw
 * (scene change, texture edit) drops the action and shows the walk.
 */

const MODULE = "foundry-vistabuilder";

/** Extra time past the clip's length before we give up waiting for it to end, in milliseconds. */
const GRACE_MS = 1500;

/** The action each token is playing: { video, walkTexture, timer, ticket }. */
const playing = new WeakMap();

/** Clips made ready ahead of the click: token -> Map of "name|path" -> Promise of { texture, video }. */
const prepared = new WeakMap();

/** Counts plays per token, so a slow earlier play cannot override a later one. */
const tickets = new WeakMap();

/** The path of a token's clip for this action name, token flag first, else its actor's. */
function clipPath(document, name) {
  const own = document.getFlag(MODULE, "actions") ?? {};
  const fromActor = document.actor?.getFlag(MODULE, "actions") ?? {};
  return own[name] ?? fromActor[name] ?? null;
}

/**
 * Each clip file, downloaded whole into memory once per client: path -> Promise of a blob URL.
 * Shared by every token and kept across redraws. Foundry serves the clips no-store and players
 * come through Cloudflare, so a video element left to stream buffered only a few seconds ahead
 * and fetched the rest at the click: at 10 Mbit/s the 19 MB dance showed 1.8 s late and stalled
 * twice (2026-11-04). His words 2026-11-04: "I dont want huge delays from when I trigger the
 * animation as the GM and when connected player clients see it".
 */
const files = new Map();

/** The clip files already in memory: path -> blob URL. */
const inMemory = new Map();

/** The downloads run one at a time, in the order asked, so the first clips are ready early. */
let downloads = Promise.resolve();

/** The clip at this path as a blob URL, fetched whole the first time it is asked for. */
function clipFile(path) {
  if ( !files.has(path) ) {
    const url = downloads.then(async () => {
      const response = await fetch(path);
      if ( !response.ok ) {
        throw new Error(`${path}: HTTP ${response.status}`);
      }
      const blobUrl = URL.createObjectURL(await response.blob());
      inMemory.set(path, blobUrl);
      return blobUrl;
    });
    downloads = url.catch(() => {});
    url.catch(() => files.delete(path));
    files.set(path, url);
  }
  return files.get(path);
}

/** Wait for a media event on a video once. */
function once(video, eventName) {
  return new Promise(resolve => video.addEventListener(eventName, resolve, { once: true }));
}

/** A paused video of the clip at this source (a blob URL or the server path), decoded to frame 1. */
async function makeClip(src, path) {
  const video = document.createElement("video");
  video.muted = true;
  video.loop = false;
  video.playsInline = true;
  video.preload = "auto";
  video.src = src;
  const resource = new PIXI.VideoResource(video, { autoPlay: false });
  resource.internal = true;
  await resource.load();
  const alphaMode = await PIXI.utils.detectVideoAlphaMode();
  return { video, path, texture: new PIXI.Texture(new PIXI.BaseTexture(resource, { alphaMode })) };
}

/**
 * Make the clip ready when the token is drawn, not when the macro is clicked: the whole file is
 * downloaded into memory (clipFile) and a video of it decoded to frame 1, paused at 0. The
 * promise is kept, so later clicks reuse the same video.
 */
function prepare(token, name) {
  const path = clipPath(token.document, name);
  if ( !path ) {
    return null;
  }
  const key = `${name}|${path}`;
  if ( !prepared.has(token) ) {
    prepared.set(token, new Map());
  }
  const clips = prepared.get(token);
  if ( !clips.has(key) ) {
    const ready = clipFile(path).then(blobUrl => makeClip(blobUrl, path));
    ready.catch(() => clips.delete(key));
    clips.set(key, ready);
  }
  return clips.get(key);
}

/** Make every clip of a token ready. */
function prepareAll(token) {
  const names = new Set([
    ...Object.keys(token.document.getFlag(MODULE, "actions") ?? {}),
    ...Object.keys(token.document.actor?.getFlag(MODULE, "actions") ?? {})
  ]);
  for ( const name of names ) {
    prepare(token, name)?.catch(error => console.warn(`${MODULE} | clip "${name}" failed to load`, error));
  }
}

/** Put the walk back on the mesh, on frame 1; the clip stays ready for the next time. */
function finish(token) {
  const action = playing.get(token);
  if ( !action ) {
    return;
  }
  playing.delete(token);
  clearTimeout(action.timer);
  action.video.pause();
  if ( token.mesh && !token.destroyed ) {
    token.mesh.texture = action.walkTexture;
  }
}

/** Play the named clip once on this client's copy of the token. */
async function show(token, name) {
  let ready = prepare(token, name);
  if ( !ready || !token.mesh || !token.texture ) {
    return;
  }
  // A click before the whole file is in: stream this one play from the server rather than
  // wait for the download; the in-memory copy carries on for the next click.
  const path = clipPath(token.document, name);
  if ( !inMemory.has(path) ) {
    ready = makeClip(path, path);
  }
  const ticket = (tickets.get(token) ?? 0) + 1;
  tickets.set(token, ticket);
  finish(token);
  const { video, texture } = await ready;
  // A later click, or a redraw, came while the clip was loading: that one wins.
  if ( tickets.get(token) !== ticket || !token.mesh || token.destroyed ) {
    return;
  }
  if ( video.currentTime !== 0 ) {
    const seeked = once(video, "seeked");
    video.currentTime = 0;
    await seeked;
  }
  if ( tickets.get(token) !== ticket || !token.mesh || token.destroyed ) {
    return;
  }
  const action = { video, walkTexture: token.texture, timer: null };
  playing.set(token, action);
  video.addEventListener("ended", () => {
    if ( playing.get(token) === action ) {
      finish(token);
    }
  }, { once: true });
  action.timer = setTimeout(() => {
    if ( playing.get(token) === action ) {
      finish(token);
    }
  }, (video.duration * 1000 || 0) + GRACE_MS);
  await video.play().catch(() => finish(token));
  if ( playing.get(token) === action ) {
    token.mesh.texture = texture;
  }
}

/**
 * Every client plays the action when the token's play flag changes. The name is read from the
 * document, not from the change: Foundry sends only the keys that differ, so a repeat of the
 * token's last action arrives as { play: { at } } with no name (fixed in 0.50.2; before, every
 * repeat was dropped, so a token with one action played only its first click). His words 2026-11-04:
 * "the macros simply dont work sometimes".
 */
Hooks.on("updateToken", (document, changes) => {
  if ( !foundry.utils.hasProperty(changes, `flags.${MODULE}.play`) ) {
    return;
  }
  const play = document.getFlag(MODULE, "play");
  if ( !play?.name || !document.object ) {
    return;
  }
  show(document.object, play.name);
});

/** A redraw makes a new mesh: the action ends and the walk shows; the clips get ready. */
Hooks.on("drawToken", token => {
  tickets.set(token, (tickets.get(token) ?? 0) + 1);
  finish(token);
  prepareAll(token);
});

/**
 * Play the named action once on the given tokens (default: the selected ones), for
 * everyone. Returns the names of the tokens it started, and warns about the ones without that clip.
 */
async function playAction(name, tokens = canvas.tokens.controlled) {
  const started = [];
  if ( !tokens.length ) {
    ui.notifications.warn("Select a token first.");
  }
  for ( const token of tokens ) {
    if ( !clipPath(token.document, name) ) {
      ui.notifications.warn(`${token.name} has no "${name}" action (flag ${MODULE}.actions).`);
      continue;
    }
    await token.document.setFlag(MODULE, "play", { name, at: Date.now() });
    started.push(token.name);
  }
  return started;
}

Hooks.once("ready", () => {
  const module = game.modules.get(MODULE);
  module.api = { ...module.api, playAction };
});
