// Company theme (first level: brand colours).
//
// The server sends the company's theme in the login response (user.theme, from company_details.theme_config_json):
//   { "colors": { "primary": "#0E7C66", "dark": "#10231E", ... } }   - any key left out keeps the PayCore default.
//
// How the colours reach the screens:
//   - className:  bg-brand-primary, text-brand-dark, border-brand-border/40 ...  -> CSS variables (--brand-*),
//                 switched at runtime by <BrandThemeProvider> (tailwind.config.js + global.css hold the defaults).
//   - JS styles:  const brand = useBrand();  ... color={brand.primary}   (re-renders when the theme changes)
//
// The last theme is saved on the phone, so the next start (also offline, and the login screen) opens in it.
import AsyncStorage from "@react-native-async-storage/async-storage";
import { Platform } from "react-native";
import { useSyncExternalStore } from "react";

export type BrandColors = {
  primary: string;       // buttons, links, active tab, highlights
  primaryDark: string;   // pressed / active states
  primaryLight: string;  // gradients, badges
  hero: string;          // hero cards, centre punch button
  canvas: string;        // page background
  card: string;          // card surface
  cardTint: string;      // soft tinted surface (chips, selected rows)
  border: string;        // borders, dividers
  dark: string;          // main text
  muted: string;         // secondary text
  low: string;           // placeholder / faint text
};

/** PayCore's own colours: used for every key a company does not set. Keep equal to global.css. */
export const DEFAULT_BRAND: BrandColors = {
  primary: "#5B4FD1",
  primaryDark: "#4335A0",
  primaryLight: "#8478F5",
  hero: "#150F38",
  canvas: "#F6F5FC",
  card: "#FFFFFF",
  cardTint: "#EEECFA",
  border: "#E7E4F5",
  dark: "#1F1B3D",
  muted: "#7A76A6",
  low: "#A6A2CE",
};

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

/** Server theme JSON ({colors:{...}} or a flat {...}) -> full colour set, defaults filled in. */
export function normalizeTheme(raw: unknown): BrandColors {
  const src: any = raw && typeof raw === "object" ? ((raw as any).colors ?? raw) : {};
  const out = { ...DEFAULT_BRAND };
  for (const k of KEYS) {
    const c = cleanHex(src?.[k]);
    if (c) out[k] = c;
  }
  return out;
}

/** "#5B4FD1" -> "91 79 209" (the format the tailwind colours use: rgb(var(--brand-x) / <alpha-value>)). */
function rgbTriplet(hex: string): string {
  const n = parseInt(hex.slice(1), 16);
  return `${(n >> 16) & 255} ${(n >> 8) & 255} ${n & 255}`;
}

const cssName = (k: string) => "--brand-" + k.replace(/[A-Z]/g, (m) => "-" + m.toLowerCase());

/** CSS variables for NativeWind's vars(): { "--brand-primary": "91 79 209", "--brand-card-tint": ... } */
export function brandCssVars(c: BrandColors): Record<string, string> {
  const out: Record<string, string> = {};
  for (const k of KEYS) out[cssName(k)] = rgbTriplet(c[k]);
  return out;
}

// ----------------------------- live store -----------------------------
let current: BrandColors = DEFAULT_BRAND;
const listeners = new Set<() => void>();

function setCurrent(next: BrandColors) {
  if (KEYS.every((k) => next[k] === current[k])) return;
  current = next;
  applyWebRootVars(next);
  listeners.forEach((l) => l());
}

/** Website: also on <html>, so pop-ups rendered outside the app's root view (portals) get the colours too. */
function applyWebRootVars(c: BrandColors) {
  if (Platform.OS !== "web" || typeof document === "undefined") return;
  const vars = brandCssVars(c);
  for (const name of Object.keys(vars)) document.documentElement.style.setProperty(name, vars[name]);
}

/** The colours now in use (for code outside React; inside components use useBrand()). */
export function currentBrand(): BrandColors {
  return current;
}

export function subscribeBrand(fn: () => void): () => void {
  listeners.add(fn);
  return () => {
    listeners.delete(fn);
  };
}

/** Inside a component: const brand = useBrand(); style={{ color: brand.primary }} */
export function useBrand(): BrandColors {
  return useSyncExternalStore(subscribeBrand, currentBrand, currentBrand);
}

/** After login: apply and remember the company's theme. Missing theme (old server) -> keeps the current one. */
export async function applyCompanyTheme(rawTheme: unknown): Promise<void> {
  if (rawTheme === undefined || rawTheme === null) return;
  const next = normalizeTheme(rawTheme);
  setCurrent(next);
  try {
    await AsyncStorage.setItem(STORAGE_KEY, JSON.stringify(next));
  } catch {
    /* storage problem: the theme still applies for this run */
  }
}

/** App start: the theme saved at the last login. */
export async function loadSavedTheme(): Promise<void> {
  try {
    const raw = await AsyncStorage.getItem(STORAGE_KEY);
    if (raw) setCurrent(normalizeTheme(JSON.parse(raw)));
  } catch {
    /* keep the defaults */
  }
}
