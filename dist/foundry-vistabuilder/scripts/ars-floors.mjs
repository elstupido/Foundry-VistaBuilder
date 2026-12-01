/**
 * ars-floors: the floors of a vista and the one a token is over.
 * Our own code. His order 2026-11-28, on the Gigantic Waterfall cutout: "we have an upper band whose bottom is
 * the horizontal line that separates the above from the below, we have a hole in the center that falls down to
 * a band below", "I want flying tokens to work as expected", and of the code: "I WANT ALL VISTAS TO USE THE SAME
 * BAND LOGIC. NO VISTA SPECIFIC LOGIC", "dont patch a patch. make it understandable."
 *
 * The model, the same for every vista:
 *
 *   A band is a floor. A vista has one band, or one for each of its levels (flags levels.<id>.tokens).
 *   A floor may have holes: tokens.holes = [{points: [[x, y], ...]}], each an outline in canvas pixels drawn on
 *   that floor (the mouth of a pit as the painting shows it).
 *   A token is over the first floor under its feet: of all the floors that are not holed where the token would
 *   stand on them, the highest one that is not above its feet.
 *
 * Everything that asks where the ground is asks that one question (ArsVistaManager#groundPosition):
 *   a walker stands on it; when a step leaves it over a hole, the floor under it is lower, and it falls there;
 *   a flyer's height runs from the top of the scene down to it, so a flyer goes down through a hole and not
 *     through a floor, and lands on whichever floor is under it when it lands;
 *   a vista with one band and no holes has one floor, and nothing about it changes.
 *
 * This file is the arithmetic only, so it runs outside Foundry (tools/foundry/test-ars-floors.mjs). The vista
 * manager makes the candidate floors: where the token would stand on each band, at its own column and depth.
 */

/** How far above its feet a floor may be and still be the floor a token stands on, in pixels (rounding). */
const ON_THE_FLOOR = 1;

/** Whether a point lies inside an outline [[x, y], ...] (even-odd rule). */
export function insideOutline(points, x, y) {
  let inside = false;
  for ( let i = 0, j = points.length - 1; i < points.length; j = i++ ) {
    const [xi, yi] = points[i];
    const [xj, yj] = points[j];
    const crosses = ((yi > y) !== (yj > y)) && (x < (((xj - xi) * (y - yi)) / (yj - yi)) + xi);
    if ( crosses ) {
      inside = !inside;
    }
  }
  return inside;
}

/** Whether a floor is holed at the point a token would stand on it. */
export function overHole(holes, x, y) {
  return (holes ?? []).some(hole => insideOutline(hole.points, x, y));
}

/**
 * The first floor under a token's feet.
 * @param {Array<{y: number}>} floors  where the token would stand on each band that is not holed there
 * @param {number} feetY               the row of the token's feet now
 * @returns {object|null}              the highest of the floors at or below the feet; null when there is none
 */
export function firstFloorUnder(floors, feetY) {
  let first = null;
  for ( const floor of floors ) {
    const under = floor.y >= (feetY - ON_THE_FLOOR);
    if ( under && (!first || (floor.y < first.y)) ) {
      first = floor;
    }
  }
  return first;
}
