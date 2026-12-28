/**
 * Where to move and how far to enlarge a design's diagram so that a set of
 * its parts fills the frame. A wide diagram is too small to read on a phone;
 * a step of the walk-through brings its own parts up to size.
 *
 * Plain numbers in and out, so it is tested without a browser.
 */

/** The smallest box around a list of `[x, y, width, height]` boxes. */
export function boxAround(boxes) {
  const left = Math.min(...boxes.map(([x]) => x));
  const top = Math.min(...boxes.map(([, y]) => y));
  const right = Math.max(...boxes.map(([x, , w]) => x + w));
  const bottom = Math.max(...boxes.map(([, y, , h]) => y + h));
  return { left, top, width: right - left, height: bottom - top };
}

const clamp = (value, low, high) => Math.min(high, Math.max(low, value));

/**
 * @param {Array<[number, number, number, number]>} boxes the parts, in the picture's own units
 * @param {{width: number, height: number}} picture the picture's own size
 * @param {{width: number, height: number}} view the frame on the screen, in pixels
 * @param {number} [maxScale]
 * @returns {{x: number, y: number, scale: number}} what react-zoom-pan-pinch's setTransform takes
 */
export function frameParts(boxes, picture, view, maxScale = 5) {
  const still = { x: 0, y: 0, scale: 1 };
  if (!boxes.length || !view.width || !view.height) return still;
  const box = boxAround(boxes);
  const perUnit = { x: view.width / picture.width, y: view.height / picture.height };
  const scale = clamp(
    Math.min(view.width / (box.width * perUnit.x), view.height / (box.height * perUnit.y)),
    1,
    maxScale
  );
  // Centred on the parts, and never past the picture's own edge.
  const centre = {
    x: (box.left + box.width / 2) * perUnit.x * scale,
    y: (box.top + box.height / 2) * perUnit.y * scale,
  };
  return {
    x: clamp(view.width / 2 - centre.x, view.width * (1 - scale), 0) || 0,
    y: clamp(view.height / 2 - centre.y, view.height * (1 - scale), 0) || 0,
    scale,
  };
}
