/**
 * Forms, in the public module: none.
 *
 * In the private module this file's place is taken by a saga's shape-changing (an actor with several forms, a
 * button for each on its sheet). The public module ships without it. Flying and walking ask three things of it,
 * and here each has the answer "this actor has no other form":
 *   formOf(actor)       the form an actor wears now: { name: null }, its own
 *   formWalk(document)  the walk clip of the form a token wears: none
 *   change(actor, name) change form: refused, unless it is asked to be what it already is
 * The clips flying uses are in ars-clips.mjs and are passed on from here, as they are in the private module.
 */
import { clipFile, clipSeconds, clipTexture, fitClip } from "./ars-clips.mjs";

export { clipFile, clipSeconds, clipTexture, fitClip };

export function formOf(actor) {
  return { name: null };
}

export function formWalk(doc) {
  return null;
}

export async function change(actor, name) {
  return (name ?? null) === null;
}
