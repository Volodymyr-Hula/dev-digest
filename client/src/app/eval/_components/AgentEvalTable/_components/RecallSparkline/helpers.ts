import { HEIGHT, PAD, WIDTH } from "./constants";

/** Plot positions of a recall series on a fixed 0..1 scale; one point sits in the middle. */
export function toPoints(series: number[]): { x: number; y: number }[] {
  return series.map((v, i) => {
    const clamped = Math.max(0, Math.min(1, v));
    return {
      x: series.length === 1 ? WIDTH / 2 : (i / (series.length - 1)) * WIDTH,
      y: HEIGHT - PAD - clamped * (HEIGHT - 2 * PAD),
    };
  });
}
