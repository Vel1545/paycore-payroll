// The "premium finish" from the TL's Home sample: soft two-layer shadows, 7% hairline borders and coloured
// glows under filled buttons. Built from the company's colours, so every theme gets the same finish.
//
//   const f = finish(useBrand());
//   <View style={[{ borderRadius: 24, backgroundColor: t.card }, f.card]} />
//
// boxShadow (several layers) works on iOS, Android (new architecture) and the website alike.
import { alpha, type Brand } from "./brandTheme";

export const RADIUS = { card: 24, inner: 18, tile: 15, pill: 999 } as const;

export function finish(t: Brand) {
  const ink = t.heroDeep;
  const hairline = alpha(t.hero, 0.07);
  return {
    hairline,
    /** cards and list rows */
    card: { borderWidth: 1, borderColor: hairline, boxShadow: `0 1px 2px ${alpha(ink, 0.04)}, 0 10px 30px -12px ${alpha(ink, 0.14)}` },
    /** the one card that floats over the header (attendance) */
    float: { boxShadow: `0 2px 4px ${alpha(ink, 0.05)}, 0 24px 48px -20px ${alpha(ink, 0.28)}` },
    /** small white tiles inside cards */
    raised: { boxShadow: `0 1px 2px ${alpha(ink, 0.08)}` },
    /** glow under an accent-filled button */
    accentGlow: { boxShadow: `0 14px 26px -12px ${alpha(t.accentDeep, 0.8)}` },
    /** glow under a hero / primary-filled button or card */
    heroGlow: { boxShadow: `0 12px 22px -12px ${alpha(t.hero, 0.7)}` },
    /** the selected calendar day and other small primary chips */
    primaryGlow: { boxShadow: `0 8px 14px -8px ${alpha(t.primary, 0.8)}` },
    /** soft tile behind icons (top -> bottom) */
    tileGradient: [mixWhite(t.cardTint), t.cardTint] as const,
    tileEdge: alpha(t.primary, 0.09),
    accentGradient: [t.accentLight, t.accentDeep] as const,
    heroGradient: [t.primaryDark, t.hero, t.heroDeep] as const,
    /** pressed-in navy button (Punch out) */
    deepGradient: [t.primaryDark, t.hero] as const,
  };
}

export type Finish = ReturnType<typeof finish>;

/** cardTint halfway to white: the light top of icon tiles */
function mixWhite(hex: string): string {
  const n = parseInt(hex.slice(1), 16);
  const ch = (v: number) => Math.round(v + (255 - v) * 0.5).toString(16).padStart(2, "0");
  return "#" + ch((n >> 16) & 255) + ch((n >> 8) & 255) + ch(n & 255);
}
