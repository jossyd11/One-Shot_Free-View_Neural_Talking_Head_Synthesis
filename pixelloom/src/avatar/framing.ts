/** Box (in avatar-root units) the camera should keep in view. */
export interface Framing {
  cx: number;
  cy: number;
  cz: number;
  width: number;
  height: number;
}

export interface CameraPose {
  position: [number, number, number];
  target: [number, number, number];
}

/** Framing for the built-in Loomie character (matches the original hand-tuned camera). */
export const LOOMIE_FRAMING: Framing = Object.freeze({ cx: 0, cy: -0.35, cz: 0, width: 3.2, height: 4.5 });

/**
 * Places a perspective camera so the framing box fits both vertically and horizontally.
 * `heightOffset` (-1..1 from the Height slider) pans by up to ~22% of the box height.
 */
export function fitCamera(f: Framing, aspect: number, fovDeg: number, zoom: number, heightOffset: number): CameraPose {
  const vHalf = (fovDeg * Math.PI) / 360;
  const hHalf = Math.atan(Math.tan(vHalf) * aspect);
  const dist =
    Math.max(f.height / 2 / Math.tan(vHalf), f.width / 2 / Math.tan(hHalf)) / Math.max(0.05, zoom);
  const ty = f.cy + (heightOffset * f.height) / 4.5;
  return { position: [f.cx, ty + f.height * 0.1, f.cz + dist], target: [f.cx, ty, f.cz] };
}

/**
 * Generic framing for an arbitrary model from its bounding box: the top ~80% of the body
 * (head to about mid-thigh), which leaves room for arm gestures on stream.
 */
export function framingFromBox(min: readonly number[], max: readonly number[]): Framing {
  const h = Math.max(1e-3, max[1]! - min[1]!);
  const height = h * 0.82;
  const top = max[1]! + h * 0.04;
  return {
    cx: (min[0]! + max[0]!) / 2,
    cy: top - height / 2,
    cz: (min[2]! + max[2]!) / 2,
    width: Math.max(1e-3, Math.min(max[0]! - min[0]!, h * 0.7)),
    height,
  };
}
