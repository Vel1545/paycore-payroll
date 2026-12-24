// The app's theme colours for JS styles (Home screen, tab bar, ...).
// Now the same as useBrand(): the company's theme (or PayCore's default, Midnight Indigo & Coral) with the
// derived colours (onAccent, accentSoft, accentText, onHero, line). Kept so older imports keep working.
import { useBrand, deriveBrand, THEME_PRESETS, type Brand } from "./brandTheme";

export type HomeTheme = Brand;

/** Midnight Indigo & Coral with its derived colours. */
export const INDIGO_CORAL: HomeTheme = deriveBrand(THEME_PRESETS["indigo-coral"].colors);

export function useHomeTheme(): HomeTheme {
  return useBrand();
}
