// Company font.
//
// The company picks it in the same theme JSON as its colours (company_details.theme_config_json):
//   { "preset": "emerald-sand", "font": "inter" }
// Accepted names: "jakarta" / "plus-jakarta-sans" (default) and "inter". Anything else -> the default.
//
// How it reaches the screens: <Text> from src/components/ui/AppText picks the right font file for each
// weight (fontWeight "700" -> PlusJakartaSans_700Bold). Custom fonts have one file per weight, so the weight
// must choose the file; RN's own fontWeight would only fake-bold the regular file.
import { PlusJakartaSans_400Regular } from "@expo-google-fonts/plus-jakarta-sans/400Regular";
import { PlusJakartaSans_500Medium } from "@expo-google-fonts/plus-jakarta-sans/500Medium";
import { PlusJakartaSans_600SemiBold } from "@expo-google-fonts/plus-jakarta-sans/600SemiBold";
import { PlusJakartaSans_700Bold } from "@expo-google-fonts/plus-jakarta-sans/700Bold";
import { PlusJakartaSans_800ExtraBold } from "@expo-google-fonts/plus-jakarta-sans/800ExtraBold";
import { Inter_400Regular } from "@expo-google-fonts/inter/400Regular";
import { Inter_500Medium } from "@expo-google-fonts/inter/500Medium";
import { Inter_600SemiBold } from "@expo-google-fonts/inter/600SemiBold";
import { Inter_700Bold } from "@expo-google-fonts/inter/700Bold";
import { Inter_800ExtraBold } from "@expo-google-fonts/inter/800ExtraBold";

export type FontKey = "jakarta" | "inter";
type Weight = 400 | 500 | 600 | 700 | 800;

export const DEFAULT_FONT: FontKey = "jakarta";

/** Shown in settings / docs. */
export const FONT_NAMES: Record<FontKey, string> = {
  jakarta: "Plus Jakarta Sans",
  inter: "Inter",
};

const FAMILIES: Record<FontKey, Record<Weight, string>> = {
  jakarta: {
    400: "PlusJakartaSans_400Regular",
    500: "PlusJakartaSans_500Medium",
    600: "PlusJakartaSans_600SemiBold",
    700: "PlusJakartaSans_700Bold",
    800: "PlusJakartaSans_800ExtraBold",
  },
  inter: {
    400: "Inter_400Regular",
    500: "Inter_500Medium",
    600: "Inter_600SemiBold",
    700: "Inter_700Bold",
    800: "Inter_800ExtraBold",
  },
};

/** For useFonts() at app start: every file both fonts need (bundled with the app, no download). */
export const FONT_ASSETS = {
  PlusJakartaSans_400Regular,
  PlusJakartaSans_500Medium,
  PlusJakartaSans_600SemiBold,
  PlusJakartaSans_700Bold,
  PlusJakartaSans_800ExtraBold,
  Inter_400Regular,
  Inter_500Medium,
  Inter_600SemiBold,
  Inter_700Bold,
  Inter_800ExtraBold,
};

/** Theme JSON "font" value -> a font we ship. Unknown / missing -> the default (never breaks the screens). */
export function normalizeFont(v: unknown): FontKey {
  const s = typeof v === "string" ? v.trim().toLowerCase().replace(/[\s_]+/g, "-") : "";
  if (s === "inter") return "inter";
  return DEFAULT_FONT; // "jakarta", "plus-jakarta-sans", anything else
}

/** fontWeight ("700", 700, "bold", "normal", undefined) -> the nearest weight we ship. */
function toWeight(w: unknown): Weight {
  const n = w === "bold" ? 700 : w === "normal" || w == null ? 400 : Number(w);
  if (!Number.isFinite(n) || n <= 450) return 400;
  if (n <= 550) return 500;
  if (n <= 650) return 600;
  if (n <= 750) return 700;
  return 800;
}

/** The font file for a weight: fontFamilyFor("inter", "700") -> "Inter_700Bold". */
export function fontFamilyFor(font: FontKey, weight?: unknown): string {
  return (FAMILIES[font] ?? FAMILIES[DEFAULT_FONT])[toWeight(weight)];
}
