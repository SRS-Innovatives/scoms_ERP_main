/**
 * Colour theme of the Staff and Student dashboards (taken from the report-card design):
 * a calm violet as the main colour, with teal and sky as companions, amber / rose for
 * "needs attention". Charts use these exact colours; the Tailwind classes in KpiTile follow them.
 */
export const PALETTE = {
  purple: '#6b5bd2',
  teal: '#239e8e',
  sky: '#6fa8d0',
  amber: '#e5a13a',
  rose: '#e0607e',
};

/** Colours handed out to bars / series in order. */
export const SERIES = [PALETTE.purple, PALETTE.teal, PALETTE.sky, PALETTE.amber, PALETTE.rose];

/** A percentage → the colour that says how it is going (good / ok / low). */
export const toneForPercent = (p) => (p >= 85 ? PALETTE.teal : p >= 70 ? PALETTE.purple : p >= 50 ? PALETTE.amber : PALETTE.rose);
