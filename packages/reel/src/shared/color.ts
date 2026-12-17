// Colors both sides read without the renderer: whether a composition's background is transparent.

/**
 * Whether a background lets what is behind it show: `#rrggbbaa` or `0xRRGGBBAA` with alpha below
 * ff, or a string the renderer does not read as a color (such as `"transparent"`), which it draws
 * transparent. No background is opaque black.
 */
export function isTransparent(background: string | number | undefined): boolean {
  if (background === undefined) return false;
  if (typeof background === "number") return (background & 0xff) < 0xff;
  const hex = background.startsWith("#") ? background.slice(1) : background;
  if (hex.length === 6 && /^[0-9a-f]{6}$/i.test(hex)) return false;
  if (hex.length === 8 && /^[0-9a-f]{8}$/i.test(hex)) return (parseInt(hex, 16) & 0xff) < 0xff;
  return true;
}
