import type { EvalMetricName } from "@devdigest/shared";

/** Drawing space of the SVG (viewBox units); the SVG scales to the width of its container. */
export const VIEW_WIDTH = 760;
export const PLOT_LEFT = 44;
export const PLOT_RIGHT = VIEW_WIDTH - 40;
export const PLOT_HEIGHT = 200;
/** Space below the plot for the time labels. */
export const BOTTOM_PAD = 34;
/** Space above the plot before the first row of case-set labels. */
export const TOP_PAD = 14;
export const LABEL_ROW_HEIGHT = 16;
export const LABEL_CHAR_WIDTH = 6.4;
export const LABEL_GAP = 10;
export const EDGE_MARGIN = 6;
export const MAX_TIME_LABELS = 6;

/** The y axis is exactly 0..1. */
export const Y_TICKS = [0, 0.2, 0.4, 0.6, 0.8, 1] as const;

/** Colour and dash pattern per series: the dash tells the lines apart without colour. */
export const SERIES: Record<EvalMetricName, { color: string; dash: string | undefined }> = {
  recall: { color: "var(--accent)", dash: undefined },
  precision: { color: "var(--ok)", dash: "8 4" },
  citation_accuracy: { color: "var(--warn)", dash: "2 4" },
};

export const MARKER_RADIUS = 4.5;
