/** Escape text before it is interpolated into HTML. */
export function escapeHtml(value: unknown): string {
  return String(value ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

/** Allow only hex colors in CSS interpolations. */
export function safeCssColor(value: unknown, fallback: string): string {
  const color = String(value ?? "").trim();
  if (/^#(?:[0-9a-fA-F]{3}|[0-9a-fA-F]{6})$/.test(color)) {
    return color;
  }
  return fallback;
}

/** Allow a short font-family list and reject CSS breakout characters. */
export function safeCssFont(value: unknown, fallback: string): string {
  const font = String(value ?? "").trim();
  if (/^[A-Za-z0-9 ,'-]{1,60}$/.test(font)) {
    return font;
  }
  return fallback;
}

/** Serialize JSON-LD without letting a value close the surrounding script tag. */
export function jsonLdScript(data: unknown): string {
  return JSON.stringify(data).replace(/</g, "\\u003c");
}
