// <Text> in the company's font. Use it in place of react-native's Text:
//   import { Text } from "../components/ui/AppText";
// It keeps every Text prop and style; only the font changes (the weight in the style picks the font file).
// A Text that sets its own fontFamily keeps it.
import React, { forwardRef } from "react";
import { Platform, StyleSheet, Text as RNText, type TextProps } from "react-native";
import { cssInterop } from "nativewind";
import { useBrand } from "../../theme/brandTheme";
import { fontFamilyFor } from "../../theme/fonts";

const CLASS_WEIGHT: Record<string, string> = {
  thin: "100", extralight: "200", light: "300", normal: "400", medium: "500",
  semibold: "600", bold: "700", extrabold: "800", black: "900",
};

/**
 * Website only: className="font-bold ..." arrives as a CSS class ({ $$css: true, "font-bold ...": "..." }),
 * not as a fontWeight, so read the weight from the class names (the last font-* class wins, as in CSS order of use).
 */
function weightFromClasses(style: any): string | undefined {
  if (Platform.OS !== "web" || !style) return undefined;
  let found: string | undefined;
  const visit = (s: any) => {
    if (!s) return;
    if (Array.isArray(s)) return s.forEach(visit);
    if (typeof s === "object" && s.$$css) {
      for (const k of Object.keys(s)) {
        if (k === "$$css") continue;
        for (const m of k.matchAll(/(?:^|\s)font-(thin|extralight|light|normal|medium|semibold|bold|extrabold|black)(?=\s|$)/g)) found = CLASS_WEIGHT[m[1]];
      }
    }
  };
  visit(style);
  return found;
}

const AppText = forwardRef<RNText, TextProps>(function AppText({ style, ...rest }, ref) {
  const { font } = useBrand();
  const flat = StyleSheet.flatten(style) || {};
  if (flat.fontFamily) return <RNText ref={ref} style={style} {...rest} />;
  const weight = flat.fontWeight ?? weightFromClasses(style);
  return (
    <RNText
      ref={ref}
      {...rest}
      // weight -> its own font file; fontWeight back to normal so it is not made bold a second time
      style={[style, { fontFamily: fontFamilyFor(font, weight), fontWeight: "normal" }]}
    />
  );
});

// className="font-bold text-sm ..." becomes style before AppText reads the weight
cssInterop(AppText, { className: "style" });

export const Text = AppText;
export default AppText;
