import React from "react";
import { View, useWindowDimensions } from "react-native";
import { Fingerprint } from "lucide-react-native";
import { useBrand } from "../theme/brandTheme";

type Props = {
  /** "light" = on the pale canvas (brand colour), "dark" = on the dark hero panel (white) */
  tone?: "light" | "dark";
  /** 0..1, keep it faint: it is a texture, not a logo */
  opacity?: number;
};

/**
 * Decorative fingerprint watermark behind the login form.
 * One large print cut off at the bottom-right, a smaller one at the top-left.
 * Never takes touches (pointerEvents="none") and is hidden from screen readers.
 */
export default function BiometricWatermark({ tone = "light", opacity }: Props) {
  const brand = useBrand();
  const { width, height } = useWindowDimensions();
  const short = Math.min(width, height);

  const color = tone === "dark" ? "#FFFFFF" : brand.primary;
  const alpha = opacity ?? (tone === "dark" ? 0.1 : 0.08); // thin lines, so a little stronger
  const big = Math.max(260, Math.round(short * 0.85));
  const small = Math.round(big * 0.45);

  return (
    <View
      pointerEvents="none"
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
      style={{ position: "absolute", top: 0, left: 0, right: 0, bottom: 0, overflow: "hidden" }}
    >
      <View
        style={{
          position: "absolute",
          right: -big * 0.28,
          bottom: -big * 0.22,
          opacity: alpha,
          transform: [{ rotate: "-12deg" }],
        }}
      >
        <Fingerprint size={big} color={color} strokeWidth={7} absoluteStrokeWidth />
      </View>
      <View
        style={{
          position: "absolute",
          left: -small * 0.3,
          top: -small * 0.25,
          opacity: alpha * 0.7,
          transform: [{ rotate: "18deg" }],
        }}
      >
        <Fingerprint size={small} color={color} strokeWidth={5} absoluteStrokeWidth />
      </View>
    </View>
  );
}
