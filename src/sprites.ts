// Golfer sprites: pixel art from art/golfer_parts.px.js, recolored per golfer (see art.ts).
import { Golfer } from './golfers';
import { drawGolferArt, Pose as ArtPose } from './art';

export type Pose = ArtPose;

/**
 * (x, y) = bottom-center of the feet. `s` is the old 9x16 sprite's scale; the new art is
 * about 1.5x bigger, so large scales are reduced to keep layouts the same size.
 * Lefties are mirrored inside drawGolferArt.
 */
export function drawGolfer(
  ctx: CanvasRenderingContext2D, g: Golfer, x: number, y: number, pose: Pose, s: number, portrait = false, putter = false,
): void {
  const scale = s <= 1 ? 1 : Math.max(1, Math.round(s * 0.65));
  drawGolferArt(ctx, g, x, y, pose, scale, !portrait, putter);
}
