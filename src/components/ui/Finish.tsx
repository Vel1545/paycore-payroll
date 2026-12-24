// Shared parts of the TL "premium finish": icon tiles and glowing pill buttons, in the company's colours.
import React from "react";
import { ActivityIndicator, TouchableOpacity, View, type StyleProp, type ViewStyle } from "react-native";
import { LinearGradient } from "expo-linear-gradient";
import { ChevronRight } from "lucide-react-native";
import { useBrand } from "../../theme/brandTheme";
import { finish, RADIUS } from "../../theme/finish";
import { Text } from "./AppText";

/** Rounded square behind an icon. soft = tinted (cards), dark = navy (admin rows), glass = on the hero colour. */
export function IconTile({
  Icon, size = 46, variant = "soft", color, style,
}: {
  Icon: any; size?: number; variant?: "soft" | "dark" | "glass" | "white"; color?: string; style?: StyleProp<ViewStyle>;
}) {
  const t = useBrand();
  const f = finish(t);
  const radius = Math.round(size * 0.33);
  const iconSize = Math.round(size * 0.5);
  const box: ViewStyle = { width: size, height: size, borderRadius: radius, alignItems: "center", justifyContent: "center" };

  if (variant === "glass") {
    return (
      <View style={[box, { backgroundColor: "rgba(255,255,255,0.12)", borderWidth: 1, borderColor: "rgba(255,255,255,0.18)" }, style]}>
        <Icon size={iconSize} color={color ?? "#FFFFFF"} />
      </View>
    );
  }
  if (variant === "white") {
    return (
      <View style={[box, { backgroundColor: "#FFFFFF" }, f.raised, style]}>
        <Icon size={iconSize} color={color ?? t.primary} />
      </View>
    );
  }
  const dark = variant === "dark";
  return (
    <View style={[{ borderRadius: radius }, dark ? f.heroGlow : null, style]}>
      <LinearGradient
        colors={dark ? [t.primaryDark, t.heroDeep] : f.tileGradient}
        start={{ x: 0.2, y: 0 }}
        end={{ x: 0.8, y: 1 }}
        style={[box, dark ? null : { borderWidth: 1, borderColor: f.tileEdge }]}
      >
        <Icon size={iconSize} color={color ?? (dark ? "#FFFFFF" : t.primary)} />
      </LinearGradient>
    </View>
  );
}

/**
 * Big pill button with a glow: icon + label on the left, a round arrow on the right.
 * accent = the one main action (Punch in), deep = navy (Punch out), soft = quiet tinted (no glow).
 */
export function PillButton({
  label, sub, Icon, onPress, variant = "accent", height = 60, style, testID, disabled = false, busy = false,
}: {
  label: string; sub?: string; Icon?: any; onPress: () => void; variant?: "accent" | "deep" | "soft";
  height?: number; style?: StyleProp<ViewStyle>; testID?: string;
  disabled?: boolean; busy?: boolean;   // busy: shows a spinner in place of the arrow (and blocks taps)
}) {
  const t = useBrand();
  const f = finish(t);
  const fg = variant === "accent" ? t.onAccent : variant === "deep" ? "#FFFFFF" : t.primaryDark;
  const goBg = variant === "accent" ? "rgba(255,255,255,0.28)" : variant === "deep" ? "rgba(255,255,255,0.16)" : "#FFFFFF";
  const colors =
    variant === "accent" ? f.accentGradient : variant === "deep" ? f.deepGradient : ([t.cardTint, t.cardTint] as const);
  const inner = height - 16;

  return (
    <TouchableOpacity
      testID={testID}
      onPress={onPress}
      disabled={disabled || busy}
      activeOpacity={0.88}
      accessibilityRole="button"
      accessibilityState={{ disabled: disabled || busy, busy }}
      style={[
        { borderRadius: RADIUS.pill, opacity: disabled ? 0.55 : 1 },
        variant === "accent" ? f.accentGlow : variant === "deep" ? f.heroGlow : null,
        style,
      ]}
    >
      <LinearGradient
        colors={colors}
        start={{ x: 0, y: 0 }}
        end={{ x: 0, y: 1 }}
        style={{ height, borderRadius: RADIUS.pill, flexDirection: "row", alignItems: "center", justifyContent: "space-between", paddingLeft: 22, paddingRight: 8 }}
      >
        <View style={{ flexDirection: "row", alignItems: "center", gap: 10, flexShrink: 1 }}>
          {Icon ? <Icon size={22} color={fg} /> : null}
          <View style={{ flexShrink: 1 }}>
            <Text style={{ fontSize: 16, fontWeight: "800", color: fg }} numberOfLines={1}>{label}</Text>
            {sub ? <Text style={{ fontSize: 11.5, fontWeight: "600", color: fg, opacity: 0.75, marginTop: 1 }} numberOfLines={1}>{sub}</Text> : null}
          </View>
        </View>
        <View style={{ width: inner, height: inner, borderRadius: inner / 2, backgroundColor: goBg, alignItems: "center", justifyContent: "center" }}>
          {busy ? <ActivityIndicator size="small" color={fg} /> : <ChevronRight size={20} color={fg} />}
        </View>
      </LinearGradient>
    </TouchableOpacity>
  );
}

/** Small round arrow at the end of a row. */
export function RowChevron({ onHero = false }: { onHero?: boolean }) {
  const t = useBrand();
  return (
    <View style={{ width: 32, height: 32, borderRadius: 16, alignItems: "center", justifyContent: "center", backgroundColor: onHero ? "rgba(255,255,255,0.14)" : t.canvas }}>
      <ChevronRight size={16} color={onHero ? "#FFFFFF" : t.muted} />
    </View>
  );
}

/** "10:38 AM" -> 10:38 with a smaller AM, so times fit narrow boxes in every company font. */
export function TimeText({
  value, size = 16, color, dim = false,
}: { value?: string | null; size?: number; color?: string; dim?: boolean }) {
  const t = useBrand();
  const v = String(value ?? "");
  const m = /^(.*?)\s*([AaPp][Mm])$/.exec(v);
  return (
    <Text style={{ fontSize: size, fontWeight: "800", letterSpacing: -0.2, color: dim ? t.low : color ?? t.dark, fontVariant: ["tabular-nums"] }} numberOfLines={1}>
      {m ? m[1] : v || "--:--"}
      {m ? <Text style={{ fontSize: Math.max(10.5, Math.round(size * 0.55)), fontWeight: "700", letterSpacing: 0, color: t.muted }}> {m[2].toUpperCase()}</Text> : null}
    </Text>
  );
}
