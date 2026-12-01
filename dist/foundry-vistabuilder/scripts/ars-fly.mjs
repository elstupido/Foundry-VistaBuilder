/**
 * ars-fly: flying mode on a vista.
 * Our own code. His order 2026-11-15: "now I want to add 'flying mode' and animations to the bird forms for both
 * lucian and Xam. The user selects a token, and presses Q (shift-q), if they have a flying form, their
 * transformation animation should play, then their take-off-to flying animation should transition them into a
 * flying pose. then when they move their token, we play a flying animation. In addition, when they press the fly
 * key, their token is 'locked' in the z direction and allowed to leave the band in the y direction. When in
 * flying mode, if the user presses Q (shift-q) again, the token should 'fall' in the y direction untill it
 * 'lands' on the band. then the z direction is unlocked, and tokens behave as they do in walking mode." and
 * "flying mode should be supported on ALL vista's". His two answers the same day: the flyer stays the bird when
 * it lands, and the fall ends in a landing clip.
 *
 * Who can fly: an actor with flag foundry-vistabuilder.fly =
 *   { form: "eagle" | null, takeoff: "<clip>", loop: "<clip>", land: "<clip>", pad: 1.5 }
 * form is the shape that flies, a key of the actor's forms (ars-shapes.mjs), or null when the actor's own shape
 * flies (Xam is the toucan). The three clips are VP9-alpha webms in one square frame: the token's picture's
 * square made pad times bigger about the same centre. takeoff runs from the standing picture to the flying
 * pose, loop starts and ends on the flying pose, land runs from the flying pose to the standing picture; the
 * lift off the ground is inside the frame.
 *
 * A token in the air carries flag foundry-vistabuilder.flight = { state, at, ground }:
 *   takeoff  the take-off clip is playing; the token does not move
 *   air      the flying pose; the flying clip plays while Foundry animates a move
 *   fall     the token is dropping to its ground line in the flying pose
 *   land     the landing clip is playing; when it has run the flag is cleared
 * ground is the token's y when it took off (a flat band has no other ground line). While the flag is set the
 * vista keeps the token's depth and lets its y run from its ground line up to the top of the scene
 * (ArsVistaManager#flightPosition); the depth still sets its size and what it draws behind. The ground is the
 * first floor under the token (ars-floors.mjs), so a flyer goes down through a hole in a floor and lands on the
 * floor below it.
 *
 * The flag is written by the client that pressed the key; every client's updateToken hook shows the state on
 * its own copy of the token, and a token drawn later (a reload, a scene change) is shown in the state it has.
 */

import { change as changeShape, clipFile, clipSeconds, clipTexture, fitClip, formOf } from "./ars-shapes.mjs";

const MODULE = "foundry-vistabuilder";

/** How long after the last moving frame the flying clip stops, in milliseconds (as ars-walk.mjs). */
const IDLE_MS = 180;

const wait = ms => new Promise(resolve => setTimeout(resolve, ms));

/** The flight a token is in, or null when it walks. */
export function flightOf(document) {
  return document?.flags?.[MODULE]?.flight || null;
}

export function isFlying(document) {
  return !!flightOf(document);
}

/**
 * The token's own actor: for an unlinked token the copy its sheet opens, which is where its shape buttons
 * write the shape it is in. 0.60.0 read the world actor instead, so a token that was the man by its own sheet
 * (Xam's on the Cloud Forest) counted as the toucan and took off without changing.
 */
function actorOf(document) {
  return document.actor ?? game.actors.get(document.actorId) ?? null;
}

function flyOf(document) {
  const fly = actorOf(document)?.getFlag(MODULE, "fly");
  return (fly?.takeoff && fly?.loop && fly?.land) ? fly : null;
}

/** Whether the fly key means anything to this token. */
export function canFly(document) {
  return !!flyOf(document) || isFlying(document);
}

/* ---------------------------------------------------------------------------------------------- */
/* The key                                                                                          */
/* ---------------------------------------------------------------------------------------------- */

/** Tokens this client is taking off or landing, by id. */
const busy = new Set();

/** Tokens this client is dropping to the ground, by id: the one move a token in "fall" may make. */
const falls = new Set();

/** Whether a move of this token is let through: a walker's always, a flyer's in the air or when it is the fall. */
export function flightMoveAllowed(document) {
  const flight = flightOf(document);
  return !flight || (flight.state === "air") || falls.has(document.id);
}

/**
 * The fly key on one token: take off when it walks, land when it is in the air. vista is the scene's
 * ArsVistaManager (groundPosition, mountedStair).
 */
export async function toggleFlight(token, vista) {
  const doc = token.document;
  if ( busy.has(doc.id) || !doc.isOwner ) {
    return;
  }
  busy.add(doc.id);
  try {
    const flight = flightOf(doc);
    if ( !flight ) {
      await takeOff(doc, vista);
    } else if ( flight.state === "takeoff" ) {
      // Left behind by a client that went away mid take-off: it is in the air.
      await setFlight(doc, { ...flight, state: "air" });
    } else {
      await land(doc, vista);
    }
  } catch(error) {
    console.error(`${MODULE} | flying: ${doc.name}`, error);
    ui.notifications.error(`${doc.name}: flying failed (see the console).`);
  } finally {
    busy.delete(doc.id);
  }
}

function setFlight(doc, flight) {
  return doc.update({ [`flags.${MODULE}.flight`]: flight ? { ...flight, at: Date.now() } : null });
}

async function takeOff(doc, vista) {
  const fly = flyOf(doc);
  const actor = actorOf(doc);
  if ( !fly || !actor ) {
    return;
  }
  if ( vista.mountedStair(doc) ) {
    ui.notifications.warn(`${doc.name} cannot take off from a stair.`);
    return;
  }
  // The shape that flies first: its change clip plays and the tokens are set before the take-off.
  const want = fly.form ?? null;
  if ( (formOf(actor).name ?? null) !== want ) {
    const before = doc.object?.texture ?? null;
    const changed = await changeShape(actor, want);
    if ( !changed ) {
      return;
    }
    // The token's new picture loads a moment after its document changes: the take-off waits for it (at most
    // 2.5 s), so the clip is not put on a mesh that is about to be given the new picture.
    for ( let i = 0; (i < 50) && doc.object && (doc.object.texture === before); i++ ) {
      await wait(50);
    }
  }
  const seconds = await clipSeconds(fly.takeoff).catch(() => 0);
  const ground = doc._source.y;
  await setFlight(doc, { state: "takeoff", ground });
  await wait((seconds * 1000) + 100);
  if ( flightOf(doc)?.state === "takeoff" ) {
    await setFlight(doc, { state: "air", ground });
  }
}

/**
 * Drop a token straight down to the ground under it (ArsVistaManager#groundPosition): the first floor under
 * its feet, which is another level's when it is over a hole in its own. A flyer's landing and a walker's step
 * over a hole are this one fall, and it lasts one loop of the token's animation (ars-walk.mjs, the "fall"
 * movement action). Nothing happens to a token already standing on that ground.
 */
export async function fall(doc, vista, ground) {
  const drop = ground.y - doc._source.y;
  if ( (drop <= 0.5) && (ground.level === doc._source.level) ) {
    return;
  }
  falls.add(doc.id);
  try {
    await vista.fallTo(doc, ground);
    await (doc.object?.movementAnimationPromise ?? null);
  } finally {
    falls.delete(doc.id);
  }
}

async function land(doc, vista) {
  const fly = flyOf(doc);
  const flight = flightOf(doc);
  const ground = vista.groundPosition(doc);
  if ( ((ground.y - doc._source.y) > 0.5) || (ground.level !== doc._source.level) ) {
    await setFlight(doc, { ...flight, state: "fall" });
    await fall(doc, vista, ground);
  }
  const seconds = fly ? await clipSeconds(fly.land).catch(() => 0) : 0;
  await setFlight(doc, { ...flight, state: "land" });
  await wait((seconds * 1000) + 100);
  await setFlight(doc, null);
}

/* ---------------------------------------------------------------------------------------------- */
/* The token on this client's canvas                                                                */
/* ---------------------------------------------------------------------------------------------- */

/** The flight clip on each token's mesh: token -> { video, texture, pad, loop }. A redraw makes a new mesh. */
const held = new WeakMap();

/** When this client saw each token's flight state begin: token id -> { at, started (performance.now()) }. */
const runs = new Map();

/**
 * The clip fitted to the token's box as Foundry fits a picture, made the clips' room bigger, and hung by the
 * picture's own anchor carried into the bigger frame: a vista hangs a token by its feet (the portrait's anchor,
 * 0.5 across and 1 down unless flag portrait says otherwise), and the feet of the picture inside a frame pad
 * times its size are (anchor - 0.5) / pad from the frame's middle. Worked out from the document every time,
 * never from what the mesh has (ars-shapes.mjs padMesh, 0.59.1).
 */
function fit(token) {
  const h = held.get(token);
  if ( h ) {
    fitClip(token, h.texture, h.pad);
  }
}

/**
 * The flight clip back on a mesh that has gone back to the token's own picture. After a shape change the
 * token's new picture finishes loading a moment after the take-off has begun, and Foundry then puts that
 * picture on the mesh: the take-off clip was gone and the standing eagle hung by the clip's anchor, below the
 * ground (the Lucian test, 2026-11-15). An action clip (ars-action.mjs) is left alone; when it gives the mesh
 * back the token's picture, the flight clip returns.
 */
function wear(token) {
  const h = held.get(token);
  if ( !h || !token.mesh || token.destroyed || !isFlying(token.document) ) {
    return;
  }
  if ( token.mesh.texture === token.texture ) {
    token.mesh.texture = h.texture;
  }
  fit(token);
}

/** Put a video on a moment of itself and answer when the frame is there (or after half a second). */
function seek(video, seconds) {
  if ( !video.seeking && (Math.abs(video.currentTime - seconds) < 0.001) ) {
    return Promise.resolve();
  }
  return new Promise(resolve => {
    const timer = setTimeout(resolve, 500);
    video.addEventListener("seeked", () => {
      clearTimeout(timer);
      resolve();
    }, { once: true });
    video.currentTime = seconds;
  });
}

/** The token's own picture back on its mesh. */
function release(token) {
  const h = held.get(token);
  if ( !h ) {
    return;
  }
  held.delete(token);
  h.video.pause();
  if ( token.mesh && !token.destroyed && (token.mesh.texture === h.texture) ) {
    token.mesh.texture = token.texture;
    token.renderFlags.set({ refreshMesh: true });
  }
}

/** Show the token in the flight state its document has. */
async function show(token) {
  const doc = token.document;
  const flight = flightOf(doc);
  const fly = flyOf(doc);
  if ( !flight || !fly ) {
    release(token);
    return;
  }
  const once = (flight.state === "takeoff") ? fly.takeoff : ((flight.state === "land") ? fly.land : null);
  const { video, texture } = await clipTexture(once ?? fly.loop, !once);
  // The clip took time to load: the token may have been redrawn or its flight moved on.
  const current = () => token.mesh && !token.destroyed && (flightOf(doc)?.at === flight.at);
  if ( !current() ) {
    return;
  }
  const before = held.get(token);
  if ( before && (before.video !== video) ) {
    before.video.pause();
  }
  let from = 0;
  let play = false;
  if ( once ) {
    // From where the state is now on this client; a state this client never saw begin is shown at its end.
    const run = runs.get(doc.id);
    const length = Number.isFinite(video.duration) ? video.duration : 0;
    const elapsed = (run?.at === flight.at) ? (performance.now() - run.started) / 1000 : length;
    from = Math.clamp(elapsed, 0, length);
    play = from < length;
  }
  video.pause();
  await seek(video, from);
  if ( !current() ) {
    return;
  }
  held.set(token, { video, texture, pad: fly.pad ?? 1, loop: !once });
  token.mesh.texture = texture;
  fit(token);
  // A texture not ready at the swap: size it when it is (fit waits for a valid texture).
  if ( !texture.baseTexture.valid ) {
    texture.once("update", () => fit(token));
  }
  // A picture still loading when the clip went on takes the mesh back when it lands: look again shortly.
  for ( const ms of [120, 400, 900, 1600] ) {
    setTimeout(() => {
      if ( current() ) {
        wear(token);
      }
    }, ms);
  }
  if ( play ) {
    // At its end the clip rests on its last frame: the flying pose, or the standing picture.
    await video.play().catch(() => {});
  }
}

/** Flying clips beating, and the timer that will stop each one. */
const beating = new WeakMap();

/** Beat while the token moves; back to the flying pose IDLE_MS after the last moving frame. */
function beat(video) {
  clearTimeout(beating.get(video));
  beating.set(video, setTimeout(() => {
    beating.delete(video);
    video.pause();
    video.currentTime = 0;
  }, IDLE_MS));
  if ( video.paused ) {
    video.play().catch(() => {});
  }
}

/** The flying clip of a token in the air, once it is on its mesh: ars-walk.mjs paces a move by its length. */
export function flightVideo(token) {
  if ( flightOf(token.document)?.state !== "air" ) {
    return null;
  }
  const h = held.get(token);
  return h?.loop ? h.video : null;
}

Hooks.on("drawToken", token => {
  held.delete(token);
  const fly = flyOf(token.document);
  if ( !fly ) {
    return;
  }
  // Made ready now, so the key does not wait on a download.
  for ( const path of [fly.takeoff, fly.loop, fly.land] ) {
    clipFile(path).catch(error => console.warn(`${MODULE} | flight clip ${path} failed to load`, error));
    clipTexture(path, path === fly.loop);
  }
  if ( isFlying(token.document) ) {
    show(token);
  }
});

Hooks.on("refreshToken", (token, flags) => {
  wear(token);
  if ( !(flags.refreshPosition || flags.refreshElevation) || !token.animationContexts?.size ) {
    return;
  }
  const video = flightVideo(token);
  if ( video ) {
    beat(video);
  }
});

Hooks.on("updateToken", (doc, changes) => {
  if ( !foundry.utils.hasProperty(changes, `flags.${MODULE}.flight`) ) {
    return;
  }
  const flight = flightOf(doc);
  if ( flight ) {
    runs.set(doc.id, { at: flight.at, started: performance.now() });
  } else {
    runs.delete(doc.id);
  }
  const token = doc.object;
  if ( token && !token.destroyed && token.mesh ) {
    show(token);
    // The vista's contact shadow is off in the air (VistaToken#refreshPop).
    token.renderFlags.set({ refreshMesh: true });
  }
});

Hooks.on("deleteToken", doc => {
  runs.delete(doc.id);
});

// A copy of a token in the air is pasted on the ground, a walker.
Hooks.on("preCreateToken", doc => {
  if ( flightOf(doc) ) {
    doc.updateSource({ [`flags.${MODULE}.flight`]: null });
  }
});
