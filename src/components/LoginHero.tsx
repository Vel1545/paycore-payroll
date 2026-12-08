import React from "react";
import { View, Text } from "react-native";
import { Fingerprint } from "lucide-react-native";
import { useBrand } from "../theme/brandTheme";

type Props = {
  /** fixed height, measured once (never follows the keyboard, so the screen does not jump) */
  height: number;
  /** company remembered from the last login on this device; empty = "PayCore Global" */
  companyName?: string;
  /** extra space at the bottom that the sign-in sheet overlaps */
  overlap?: number;
};

/**
 * Mobile login header: dark brand panel with soft circles, a faint fingerprint watermark,
 * the logo tile, the company name and a one-line tagline. Purely decorative parts take no touches.
 */
export default function LoginHero({ height, companyName, overlap = 32 }: Props) {
  const brand = useBrand();
  const circle = Math.round(height * 0.95);
  const print = Math.round(height * 0.8);

  return (
    <View className="bg-brand-hero overflow-hidden" style={{ height, paddingBottom: overlap }}>
      {/* decorative shapes */}
      <View pointerEvents="none" style={{ position: "absolute", top: 0, left: 0, right: 0, bottom: 0 }}>
        <View
          style={{
            position: "absolute",
            width: circle,
            height: circle,
            borderRadius: circle / 2,
            top: -circle * 0.35,
            right: -circle * 0.35,
            backgroundColor: brand.primary,
            opacity: 0.35,
          }}
        />
        <View
          style={{
            position: "absolute",
            width: circle * 0.55,
            height: circle * 0.55,
            borderRadius: circle,
            top: height * 0.38,
            left: -circle * 0.32,
            backgroundColor: brand.primary,
            opacity: 0.28,
          }}
        />
        <View style={{ position: "absolute", right: -print * 0.18, bottom: overlap - print * 0.25, opacity: 0.09, transform: [{ rotate: "-12deg" }] }}>
          <Fingerprint size={print} color="#FFFFFF" strokeWidth={4} absoluteStrokeWidth />
        </View>
      </View>

      {/* logo + name */}
      <View className="flex-1 justify-center px-7">
        <View className="w-14 h-14 rounded-2xl bg-white items-center justify-center mb-5 shadow-sm">
          <Fingerprint size={28} color={brand.primary} strokeWidth={2} />
        </View>
        {companyName ? (
          <>
            <Text className="text-sm font-semibold text-white/80">PayCore for</Text>
            <Text numberOfLines={2} className="text-3xl font-black text-white tracking-tight">
              {companyName}
            </Text>
          </>
        ) : (
          <Text className="text-3xl font-black text-white tracking-tight">PayCore Global</Text>
        )}
        <Text className="text-sm font-medium text-white/70 mt-2">Attendance, leave and pay in one place.</Text>
      </View>
    </View>
  );
}
