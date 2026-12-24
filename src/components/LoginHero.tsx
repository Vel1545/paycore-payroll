import React from "react";
import { View } from "react-native";
import { LinearGradient } from "expo-linear-gradient";
import { Clock, Fingerprint, MapPin, ShieldCheck } from "lucide-react-native";
import { Text } from "./ui/AppText";
import { alpha, useBrand } from "../theme/brandTheme";
import { finish } from "../theme/finish";

type Props = {
  /** fixed height, measured once (never follows the keyboard, so the screen does not jump) */
  height: number;
  /** company remembered from the last login on this device; empty = "PayCore Global" */
  companyName?: string;
  /** extra space at the bottom that the sign-in sheet overlaps */
  overlap?: number;
};

const FILL = { position: "absolute", top: 0, left: 0, right: 0, bottom: 0 } as const;

/**
 * Mobile login header in the company theme: the header gradient with a soft coral glow, a faint fingerprint
 * watermark, the white logo tile, the company name, a one-line tagline and (when there is room) three small chips.
 * Purely decorative parts take no touches.
 */
export default function LoginHero({ height, companyName, overlap = 32 }: Props) {
  const bt = useBrand();
  const f = finish(bt);
  const print = Math.round(height * 0.8);
  const roomForChips = height >= 280;

  return (
    <LinearGradient
      colors={f.heroGradient}
      locations={[0, 0.55, 1]}
      start={{ x: 0.15, y: 0 }}
      end={{ x: 0.85, y: 1 }}
      style={{ height, paddingBottom: overlap, overflow: "hidden" }}
    >
      {/* decorative layers */}
      <View pointerEvents="none" style={FILL}>
        <LinearGradient colors={[alpha(bt.accent, 0.3), alpha(bt.accent, 0)]} start={{ x: 1, y: 0 }} end={{ x: 0.4, y: 0.6 }} style={FILL} />
        <LinearGradient colors={[alpha(bt.primaryLight, 0), alpha(bt.primaryLight, 0.22)]} start={{ x: 0.6, y: 0.3 }} end={{ x: 0, y: 1 }} style={FILL} />
        <View style={{ position: "absolute", right: -print * 0.18, bottom: overlap - print * 0.25, opacity: 0.08, transform: [{ rotate: "-12deg" }] }}>
          <Fingerprint size={print} color="#FFFFFF" strokeWidth={4} absoluteStrokeWidth />
        </View>
      </View>

      {/* logo + name */}
      <View style={{ flex: 1, justifyContent: "center", paddingHorizontal: 28 }}>
        <View
          style={{
            width: 58, height: 58, borderRadius: 19, backgroundColor: "#FFFFFF", alignItems: "center", justifyContent: "center",
            marginBottom: 18, boxShadow: "0 16px 30px -12px rgba(0,0,0,0.45)",
          }}
        >
          <Fingerprint size={28} color={bt.primary} strokeWidth={2} />
        </View>
        {companyName ? (
          <>
            <Text style={{ fontSize: 13.5, fontWeight: "600", color: "rgba(255,255,255,0.75)" }}>PayCore for</Text>
            <Text numberOfLines={2} style={{ fontSize: 30, lineHeight: 36, fontWeight: "800", letterSpacing: -0.6, color: "#FFFFFF" }}>
              {companyName}
            </Text>
          </>
        ) : (
          <Text style={{ fontSize: 30, lineHeight: 36, fontWeight: "800", letterSpacing: -0.6, color: "#FFFFFF" }}>PayCore Global</Text>
        )}
        <Text style={{ fontSize: 13.5, fontWeight: "500", color: "rgba(255,255,255,0.72)", marginTop: 6 }}>
          Attendance, leave and pay in one place.
        </Text>
        {roomForChips && <HeroChips />}
      </View>
    </LinearGradient>
  );
}

/** Three small decorative chips (no touches): also used on the website's brand panel. */
export function HeroChips({ large }: { large?: boolean }) {
  const chips = [
    { label: "Attendance", Icon: Clock },
    { label: "GPS punch", Icon: MapPin },
    { label: "Secure", Icon: ShieldCheck },
  ];
  return (
    <View pointerEvents="none" style={{ flexDirection: "row", flexWrap: "wrap", gap: 8, marginTop: large ? 18 : 14 }}>
      {chips.map(({ label, Icon }) => (
        <View
          key={label}
          style={{
            flexDirection: "row", alignItems: "center", gap: 6, paddingHorizontal: large ? 12 : 10, paddingVertical: large ? 8 : 6,
            borderRadius: 999, backgroundColor: "rgba(255,255,255,0.10)", borderWidth: 1, borderColor: "rgba(255,255,255,0.14)",
          }}
        >
          <Icon size={large ? 14 : 13} color="#FFFFFF" />
          <Text style={{ fontSize: large ? 12.5 : 11.5, fontWeight: "700", color: "#FFFFFF" }}>{label}</Text>
        </View>
      ))}
    </View>
  );
}
