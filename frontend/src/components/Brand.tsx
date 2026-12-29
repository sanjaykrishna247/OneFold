/**
 * The OneFold mark: one sheet folded once. Redrawn as vector shapes from the original logo
 * (public/brand/onefold-logo.png) so it stays sharp and can follow the colour palette.
 */
const DARK = "0,135 135,0 292,0 292,108 150,108 150,248 0,358";
const LIGHT = "292,108 404,108 404,233 279,358 0,358 150,248 292,248";
const CORNER = "292,0 404,108 292,108";

export const BRAND = { dark: "#2B2926", light: "#C9BFB2", corner: "#A83C12" };

/** `brand` uses the logo's own colours; `inherit` follows the text colour, for coloured bars. */
export function Mark({ size = 28, tone = "brand" }: { size?: number; tone?: "brand" | "inherit" }) {
  const colors = tone === "brand" ? BRAND : { dark: "currentColor", light: "color-mix(in srgb, currentColor 42%, transparent)", corner: "var(--stamp)" };
  return (
    <svg aria-hidden="true" width={size} height={(size * 358) / 404} viewBox="0 0 404 358" className="shrink-0">
      <polygon points={DARK} fill={colors.dark} />
      <polygon points={LIGHT} fill={colors.light} />
      <polygon points={CORNER} fill={colors.corner} />
    </svg>
  );
}

/** Mark and name together. The name is real text, so screen readers and search read it. */
export function Logo({ size = 28, tone = "brand", className = "" }: { size?: number; tone?: "brand" | "inherit"; className?: string }) {
  return (
    <span className={`inline-flex items-center font-bold tracking-tight ${className}`} style={{ gap: size * 0.38, fontSize: size * 0.86, lineHeight: 1 }}>
      <Mark size={size} tone={tone} />
      <span>OneFold</span>
    </span>
  );
}
