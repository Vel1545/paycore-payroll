import React, { useMemo } from "react";
import { View } from "react-native";
import { vars } from "nativewind";
import { brandCssVars, useBrand } from "./brandTheme";

/**
 * Puts the company's colours (CSS variables --brand-*) on everything inside it, so classNames such as
 * bg-brand-primary / text-brand-dark switch colour when the company theme changes. Wrap the whole app once.
 */
export default function BrandThemeProvider({ children }: { children: React.ReactNode }) {
  const brand = useBrand();
  const themeVars = useMemo(() => vars(brandCssVars(brand)), [brand]);
  return <View style={[{ flex: 1 }, themeVars]}>{children}</View>;
}
