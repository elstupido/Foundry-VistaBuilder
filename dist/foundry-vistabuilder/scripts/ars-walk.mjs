/**
 * ars-walk: a token's walk cycle plays only while it moves.
 * Our own code. His ask, 2026-10-01: "I want the token to animate only when its moving"
 * (Yappan's scuttle loop).
 *
 * Two ways a token takes part:
 *
 * 1. A walk clip apart from the picture (0.57.0): flag foundry-vistabuilder.walk = "<clip path>" on the
 *    token or its actor. The token's picture (texture.src) is its full-resolution still; the
 *    clip, a VP9-alpha webm framed exactly like the still, goes on the token's mesh only while
 *    Foundry animates its position or elevation, and the still comes back IDLE_MS after the last
 *    moving frame. His words 2026-11-04: "ANIMATION IS NOT TOKEN IMAGE": the fairy city NPCs wore
 *    their 512 px H3 clips, scaled up four times, as their pictures, and stood blurred on frame 1.
 *    ars-action.mjs gives the mesh back token.texture after an action, so actions end on the
 *    still too. TokenLightShader reads mesh.texture every frame, so the lighting follows.
 *
 * 2. The older way: flag foundry-vistabuilder.walkCycle true and the token's picture is the walk video.
 *    Foundry gives every placed video token its own <video> (Token#_draw clones the texture) and
 *    starts it at a random offset; this file holds it on frame 1, plays it while the token moves
 *    and puts it back on frame 1 IDLE_MS after the last moving frame.
 *
 * It runs on every scene, vista or not, since it hooks core events rather than the vista token class.
 */

import { flightVideo, isFlying } from "./ars-fly.mjs";
import { formWalk } from "./ars-shapes.mjs";

const MODULE = "foundry-vistabuilder";

/** How long after the last moving frame the cycle stops, in milliseconds. */
const IDLE_MS = 180;

/**
 * The loop a dragged token with no walk is timed by, in milliseconds: the length of every walk
 * loop made so far (assets/cast/walks, 28 clips, each 2.292 s). His players, 2026-11-28: dragged
 * tokens "seem to teleport". On a vista a move that changes depth is given the time of one key
 * press however far it goes (ars-vistas.mjs #preMoveToken), and nearly every drag changes depth;
 * a walker was spared by its whole loop. His words: "make it so long drags take at least as long
 * as they would have if they had a walk animation".
 */
const DRAG_CYCLE_MS = 2292;

/** Videos currently walking, and the timer that will stop each one. */
const walking = new WeakMap();

/** A token's walk clip made ready on this client: token -> { path, ready, clip }. */
const clips = new WeakMap();

/**
 * The path of a token's walk clip apart from its picture: the token's flag first, then the walk of the shape
 * it wears (ars-shapes.mjs forms.<name>.walk), else its actor's.
 */
function walkPath(token) {
  const doc = token.document;
  return doc.getFlag(MODULE, "walk") ?? formWalk(doc) ?? doc.actor?.getFlag(MODULE, "walk") ?? null;
}

/** A looping, paused video of the clip at this path, as a texture. */
async function makeClip(path) {
  const video = document.createElement("video");
  video.muted = true;
  video.loop = true;
  video.playsInline = true;
  video.preload = "auto";
  video.src = path;
  const resource = new PIXI.VideoResource(video, { autoPlay: false });
  resource.internal = true;
  await resource.load();
  const alphaMode = await PIXI.utils.detectVideoAlphaMode();
  return { video, texture: new PIXI.Texture(new PIXI.BaseTexture(resource, { alphaMode })) };
}

/** The token's walk clip, made ready once per token and path; null when it has none. */
function clipFor(token) {
  const path = walkPath(token);
  if ( !path ) {
    return null;
  }
  let entry = clips.get(token);
  if ( !entry || (entry.path !== path) ) {
    const made = { path, ready: makeClip(path), clip: null };
    clips.set(token, made);
    made.ready.then(clip => {
      made.clip = clip;
    }, error => {
      clips.delete(token);
      console.warn(`${MODULE} | walk clip ${path} failed to load`, error);
    });
    entry = made;
  }
  return entry;
}

/** The token's own video when its picture is a walk cycle (the older way), else null. */
function walkVideo(token) {
  const doc = token.document;
  const on = doc.getFlag(MODULE, "walkCycle") ?? doc.actor?.getFlag(MODULE, "walkCycle");
  if ( !on || !token.texture ) {
    return null;
  }
  return game.video.getVideoSource(token.texture) ?? null;
}

/** The video a token moves with, once it is loaded: in the air its flying clip (ars-fly.mjs), else its walk either way. */
function cycleVideo(token) {
  return flightVideo(token) ?? clipFor(token)?.clip?.video ?? walkVideo(token);
}

/**
 * One loop of the animation a token moves with, in milliseconds: its walk, in the air its flying clip, and for
 * a token with neither the length every walk loop has (DRAG_CYCLE_MS).
 */
export function loopMs(token) {
  const cycle = (cycleVideo(token)?.duration ?? NaN) * 1000;
  return (cycle > 0) ? cycle : DRAG_CYCLE_MS;
}

/**
 * A fall is a move like any other and lasts one loop. His words 2026-11-28, of the fall through the Gigantic
 * Waterfall's mouth: "the fall, its instant it should use the same movement rules as the rest of token movement
 * - i.e. it should take as long as one animation loop". It is its own movement action, "fall", so Foundry gives
 * it this time on every client: a move's time is otherwise worked out from its distance, and a vista counts a
 * walker's change of row as none (ars-vistas.mjs _getAnimationDuration), which is what made the fall instant.
 */
export const FALL_ACTION = "fall";

/** Stand still on the first frame. */
function rest(video) {
  video.pause();
  video.currentTime = 0;
}

/** Stop a walk IDLE_MS after its last moving frame, then call done. */
function stopLater(video, done) {
  clearTimeout(walking.get(video));
  walking.set(video, setTimeout(() => {
    walking.delete(video);
    rest(video);
    done?.();
  }, IDLE_MS));
  if ( video.paused ) {
    video.play().catch(() => {});
  }
}

/**
 * A walker moves at the pace of its cycle: every slide lasts a whole number of loops, at
 * least one, so a single keypress plays the cycle through and stops on frame 1 (0.46.12).
 * The 0.46.x speeds made a W/S press 250-370 ms and an A/D square about 170 ms, a few
 * frames of a 1.33 s loop. His words 2026-10-19: "now tokens move so fast that they do
 * not have a chance to animate"; his pick, walkers at cycle pace, every other token at the
 * speed it had. Wraps the core Token class, which a vista's token class reaches through super.
 */
Hooks.once("init", () => {
  CONFIG.Token.movement.actions[FALL_ACTION] = {
    label: "Fall",
    icon: "fa-solid fa-person-falling",
    order: 9,
    measure: false,
    walls: null,
    visualize: false,
    canSelect: false,
    terrainAction: null,
    costMultiplier: 0,
    getAnimationOptions: document => ({duration: loopMs(document.object)})
  };
  const proto = foundry.canvas.placeables.Token.prototype;
  const coreDuration = proto._getAnimationDuration;
  proto._getAnimationDuration = function(from, to, options) {
    const ms = coreDuration.call(this, from, to, options);
    if ( !(ms > 0) || !foundry.documents.TokenDocument._isMovementUpdate(to, from) ) {
      return ms;
    }
    let cycle = (cycleVideo(this)?.duration ?? NaN) * 1000;
    // A token with no walk, dragged: the slide lasts as long as a walker's would (0.60.5).
    if ( !(cycle > 0) && (this.document.movement?.method === "dragging") ) {
      cycle = DRAG_CYCLE_MS;
    }
    if ( !(cycle > 0) ) {
      return ms;
    }
    return Math.max(1, Math.ceil((ms / cycle) - 0.05)) * cycle;
  };
});

Hooks.on("drawToken", token => {
  // A walk clip apart from the picture: made ready now, so the first step does not wait.
  if ( clipFor(token) ) {
    return;
  }
  const video = walkVideo(token);
  if ( !video ) {
    return;
  }
  rest(video);
  // Core's play() resolves after the video can play, which may land after this hook:
  // any play that is not a walk is stopped at once.
  if ( !video._arsWalkGuard ) {
    video._arsWalkGuard = true;
    video.addEventListener("playing", () => {
      if ( !walking.has(video) ) {
        rest(video);
      }
    });
  }
});

Hooks.on("refreshToken", (token, flags) => {
  if ( !(flags.refreshPosition || flags.refreshElevation) || !token.animationContexts?.size ) {
    return;
  }
  // In flight the token wears its flight clips (ars-fly.mjs): no walk.
  if ( isFlying(token.document) ) {
    return;
  }
  const entry = clipFor(token);
  if ( entry ) {
    const clip = entry.clip;
    if ( !clip || !token.mesh || token.destroyed ) {
      return;
    }
    // An action clip on the mesh (ars-action.mjs) is left showing; the walk plays on unseen.
    if ( token.mesh.texture === token.texture ) {
      token.mesh.texture = clip.texture;
    }
    stopLater(clip.video, () => {
      if ( token.mesh && !token.destroyed && (token.mesh.texture === clip.texture) ) {
        token.mesh.texture = token.texture;
      }
    });
    return;
  }
  const video = walkVideo(token);
  if ( video ) {
    stopLater(video);
  }
});
