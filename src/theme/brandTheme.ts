// Company theme (brand colours).
//
// The server sends the company's theme in the login response (user.theme, from company_details.theme_config_json).
// Any of these work:
//   { "preset": "emerald-sand" }                                   - one of THEME_PRESETS below
//   { "preset": "ocean-teal", "colors": { "accent": "#FF8800" } }  - a preset with a few colours changed
//   { "colors": { "primary": "#0E7C66", "dark": "#10231E", ... } } - own colours; keys left out use the default
// No theme -> PayCore's default, Midnight Indigo & Coral.
// The same JSON can also pick the font: { "preset": "ocean-teal", "font": "inter" }  (see fonts.ts)
//
// How the colours reach the screens:
//   - className:  bg-brand-primary, text-brand-dark, bg-brand-accent, border-brand-border/40 ...  -> CSS variables
//                 (--brand-*), switched at runtime by <BrandThemeProvider> (tailwind.config.js + global.css hold the
//                 defaults).
//   - JS styles:  const brand = useBrand();  ... color={brand.primary}   (re-renders when the theme changes)
//
// The last theme is saved on the phone, so the next start (also offline, and the login screen) opens in it.
import AsyncStorage from "@react-native-async-storage/async-storage";
import { Platform } from "react-native";
import { useSyncExternalStore } from "react";
import { DEFAULT_FONT, normalizeFont, type FontKey } from "./fonts";

/** The colours a company can set (the palette strip of the theme designs). */
export type BrandColors = {
  primary: string;       // buttons, links, active tab, highlights
  primaryDark: string;   // pressed / active states
  primaryLight: string;  // gradients, badges, progress bars
  hero: string;          // hero headers and cards, sidebar, bottom tab bar
  canvas: string;        // page background
  card: string;          // card surface
  cardTint: string;      // soft tinted surface (chips, selected rows, icon tiles)
  border: string;        // borders, dividers
  dark: string;          // main text
  muted: string;         // secondary text
  low: string;           // placeholder / faint text
  accent: string;        // the one main action per screen (Punch in), active tab pill, "to approve" counts
};

/** Worked out from the colours above (never set by a company). */
export type BrandDerived = {
  onAccent: string;      // text / icons on the accent (dark on light accents, white on strong ones)
  accentSoft: string;    // accent tint behind small icons and chips
  accentText: string;    // accent-coloured text on white (readable)
  onHero: string;        // secondary text on the hero colour
  line: string;          // hairline borders inside cards
  heroDeep: string;      // darker end of hero gradients
  accentLight: string;   // light end of accent gradients; accent text on the hero colour
  accentDeep: string;    // dark end of accent gradients and the accent glow
};

export type Brand = BrandColors & BrandDerived & { font: FontKey };

/** The theme designs. "indigo-coral" is PayCore's default. */
export const THEME_PRESETS: Record<string, { name: string; colors: BrandColors }> = {
  "indigo-coral": {
    name: "Midnight Indigo & Coral",
    colors: {
      primary: "#3949AB", primaryDark: "#283593", primaryLight: "#7986CB", hero: "#1E2A6B",
      canvas: "#F5F6FB", card: "#FFFFFF", cardTint: "#E8EAF6", border: "#DDE0F0",
      dark: "#151A33", muted: "#586180", low: "#9AA0BC", accent: "#F28B6E",
    },
  },
  "emerald-sand": {
    name: "Emerald & Sand",
    colors: {
      primary: "#0F7A5F", primaryDark: "#0B5C48", primaryLight: "#4FB394", hero: "#0E4D3D",
      canvas: "#F4F8F6", card: "#FFFFFF", cardTint: "#E3F1EC", border: "#D5E7E0",
      dark: "#10241E", muted: "#55706A", low: "#93ABA4", accent: "#E9C46A",
    },
  },
  "ocean-teal": {
    name: "Ocean Teal & Amber",
    colors: {
      primary: "#0E7490", primaryDark: "#0B5A70", primaryLight: "#38A3C0", hero: "#0B4357",
      canvas: "#F3F8FA", card: "#FFFFFF", cardTint: "#E0F0F5", border: "#D3E6EC",
      dark: "#0E2129", muted: "#4F6B76", low: "#8FA8B1", accent: "#F5A524",
    },
  },
  "plum-rose": {
    name: "Plum Wine & Rose Gold",
    colors: {
      primary: "#8A2D5C", primaryDark: "#6A2146", primaryLight: "#C06A95", hero: "#5A1C3C",
      canvas: "#FAF5F7", card: "#FFFFFF", cardTint: "#F5E6ED", border: "#EDDCE4",
      dark: "#2A1220", muted: "#755868", low: "#B096A4", accent: "#E7A98B",
    },
  },
  "slate-blue": {
    name: "Slate & Electric Blue",
    colors: {
      primary: "#2563EB", primaryDark: "#1D4ED8", primaryLight: "#60A5FA", hero: "#1E293B",
      canvas: "#F5F7FA", card: "#FFFFFF", cardTint: "#E8EFFD", border: "#E2E8F0",
      dark: "#0F172A", muted: "#526077", low: "#94A3B8", accent: "#38BDF8",
    },
  },
};

export const DEFAULT_PRESET = "indigo-coral";

/** PayCore's own colours: used for every key a company does not set. Keep equal to global.css. */
export const DEFAULT_BRAND: BrandColors = THEME_PRESETS[DEFAULT_PRESET].colors;

const KEYS = Object.keys(DEFAULT_BRAND) as (keyof BrandColors)[];
const STORAGE_KEY = "@company_theme";

/** "#ABC" / "#AABBCC" -> "#AABBCC"; anything else -> null (a bad value never breaks the screens). */
function cleanHex(v: unknown): string | null {
  if (typeof v !== "string") return null;
  const s = v.trim();
  if (/^#[0-9a-fA-F]{6}$/.test(s)) return s.toUpperCase();
  if (/^#[0-9a-fA-F]{3}$/.test(s)) return ("#" + s[1] + s[1] + s[2] + s[2] + s[3] + s[3]).toUpperCase();
  return null;
}

/** Server theme JSON ({preset, colors:{...}} or a flat {...}) -> full colour set, defaults filled in. */
export function normalizeTheme(raw: unknown): BrandColors {
  const obj: any = raw && typeof raw === "object" ? raw : {};
  const presetKey = typeof obj.preset === "string" ? obj.preset.trim().toLowerCase() : "";
  const base = THEME_PRESETS[presetKey]?.colors ?? DEFAULT_BRAND;
  const src: any = obj.colors ?? obj;
  const out = { ...base };
  for (const k of KEYS) {
    const c = cleanHex(src?.[k]);
    if (c) out[k] = c;
  }
  return out;
}

// ----------------------------- colour maths -----------------------------
function toRgb(hex: string): [number, number, number] {
  const n = parseInt(hex.slice(1), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}
function toHex([r, g, b]: number[]): string {
  return "#" + [r, g, b].map((x) => Math.round(Math.max(0, Math.min(255, x))).toString(16).padStart(2, "0")).join("").toUpperCase();
}
/** a mixed with b: amount 0 = a, 1 = b */
function mix(a: string, b: string, amount: number): string {
  const x = toRgb(a), y = toRgb(b);
  return toHex(x.map((v, i) => v + (y[i] - v) * amount));
}
/** same hue, saturation and lightness moved by ds / dl (each 0..1, clamped) */
function shiftHsl(hex: string, ds: number, dl: number): string {
  const [r, g, b] = toRgb(hex).map((v) => v / 255);
  const max = Math.max(r, g, b), min = Math.min(r, g, b);
  let h = 0, sat = 0;
  const l = (max + min) / 2;
  if (max !== min) {
    const d = max - min;
    sat = l > 0.5 ? d / (2 - max - min) : d / (max + min);
    h = max === r ? (g - b) / d + (g < b ? 6 : 0) : max === g ? (b - r) / d + 2 : (r - g) / d + 4;
    h /= 6;
  }
  const s2 = Math.max(0, Math.min(1, sat + ds));
  const l2 = Math.max(0, Math.min(1, l + dl));
  const q = l2 < 0.5 ? l2 * (1 + s2) : l2 + s2 - l2 * s2;
  const p = 2 * l2 - q;
  const ch = (t: number) => {
    if (t < 0) t += 1;
    if (t > 1) t -= 1;
    if (t < 1 / 6) return p + (q - p) * 6 * t;
    if (t < 1 / 2) return q;
    if (t < 2 / 3) return p + (q - p) * (2 / 3 - t) * 6;
    return p;
  };
  return toHex([ch(h + 1 / 3), ch(h), ch(h - 1 / 3)].map((v) => v * 255));
}

/** "#AABBCC", 0.5 -> "rgba(170,187,204,0.5)" (shadows, hairlines, see-through layers) */
export function alpha(hex: string, a: number): string {
  const [r, g, b] = toRgb(hex);
  return `rgba(${r},${g},${b},${a})`;
}

/** relative luminance 0..1 */
function luminance(hex: string): number {
  const lin = toRgb(hex).map((v) => {
    const s = v / 255;
    return s <= 0.03928 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
  });
  return 0.2126 * lin[0] + 0.7152 * lin[1] + 0.0722 * lin[2];
}

/** The derived colours (text on accent, soft tints...) for a colour set. */
export function deriveBrand(c: BrandColors, font: FontKey = DEFAULT_FONT): Brand {
  return {
    ...c,
    font,
    onAccent: luminance(c.accent) > 0.32 ? c.dark : "#FFFFFF",
    accentSoft: mix(c.accent, "#FFFFFF", 0.84),
    accentText: mix(c.accent, "#000000", 0.42),
    onHero: mix(c.hero, "#FFFFFF", 0.78),
    line: mix(c.border, "#FFFFFF", 0.45),
    heroDeep: mix(c.hero, "#000000", 0.33),
    accentLight: mix(c.accent, "#FFFFFF", 0.22),
    accentDeep: shiftHsl(c.accent, 0.08, -0.07),
  };
}

/** "#5B4FD1" -> "91 79 209" (the format the tailwind colours use: rgb(var(--brand-x) / <alpha-value>)). */
function rgbTriplet(hex: string): string {
  return toRgb(hex).join(" ");
}

const cssName = (k: string) => "--brand-" + k.replace(/[A-Z]/g, (m) => "-" + m.toLowerCase());
const CSS_KEYS: (keyof Brand)[] = [...KEYS, "onAccent", "accentSoft", "accentText", "onHero", "line"];

/** CSS variables for NativeWind's vars(): { "--brand-primary": "57 73 171", "--brand-card-tint": ... } */
export function brandCssVars(c: Brand): Record<string, string> {
  const out: Record<string, string> = {};
  for (const k of CSS_KEYS) out[cssName(k)] = rgbTriplet(c[k]);
  return out;
}

// ----------------------------- live store -----------------------------
let current: Brand = deriveBrand(DEFAULT_BRAND);
const listeners = new Set<() => void>();

function setCurrent(next: BrandColors, font: FontKey) {
  if (font === current.font && KEYS.every((k) => next[k] === current[k])) return;
  current = deriveBrand(next, font);
  applyWebRootVars(current);
  listeners.forEach((l) => l());
}

/** Website: also on <html>, so pop-ups rendered outside the app's root view (portals) get the colours too. */
function applyWebRootVars(c: Brand) {
  if (Platform.OS !== "web" || typeof document === "undefined") return;
  const vars = brandCssVars(c);
  for (const name of Object.keys(vars)) document.documentElement.style.setProperty(name, vars[name]);
}

/** The colours now in use (for code outside React; inside components use useBrand()). */
export function currentBrand(): Brand {
  return current;
}

export function subscribeBrand(fn: () => void): () => void {
  listeners.add(fn);
  return () => {
    listeners.delete(fn);
  };
}

/**
 * The active theme's colours, read when used: color={themeColor.primary}.
 * For icon colours and styles inside screens (screens open after login, when the company's theme is already on).
 * Do NOT copy a value into a module-level constant: that would keep the colours from before login.
 */
export const themeColor: Readonly<Brand> = new Proxy({} as Brand, {
  get: (_t, key: string) => (current as any)[key],
});

/** Inside a component: const brand = useBrand(); style={{ color: brand.primary }} */
export function useBrand(): Brand {
  return useSyncExternalStore(subscribeBrand, currentBrand, currentBrand);
}

/**
 * Apply and remember the company's theme.
 * Missing theme: keeps the current colours, or with resetWhenMissing (a fresh login, maybe another company)
 * goes back to the PayCore default so one company's colours never stay on for the next.
 */
export async function applyCompanyTheme(rawTheme: unknown, opts?: { resetWhenMissing?: boolean }): Promise<void> {
  const missing = rawTheme === undefined || rawTheme === null;
  if (missing && !opts?.resetWhenMissing) return;
  const next = missing ? DEFAULT_BRAND : normalizeTheme(rawTheme);
  const font = missing ? DEFAULT_FONT : normalizeFont((rawTheme as any)?.font);
  setCurrent(next, font);
  try {
    if (missing) await AsyncStorage.removeItem(STORAGE_KEY);
    else await AsyncStorage.setItem(STORAGE_KEY, JSON.stringify({ ...next, font }));
  } catch {
    /* storage problem: the theme still applies for this run */
  }
}

/** App start: the theme saved at the last login. */
export async function loadSavedTheme(): Promise<void> {
  try {
    const raw = await AsyncStorage.getItem(STORAGE_KEY);
    if (raw) {
      const saved = JSON.parse(raw);
      setCurrent(normalizeTheme(saved), normalizeFont(saved?.font));
    }
  } catch {
    /* keep the defaults */
  }
}
