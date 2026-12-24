// Company-themed building blocks for the laptop/PC website pages that have the new finish
// (gradient header, floating cards). Same names and props as ./webUi, so a page can switch by changing its import.
// Colours and font follow the signed-in company's theme (useBrand); ./webUi keeps its fixed colours for older pages.
import React, { useState } from "react";
import { ActivityIndicator, Platform, Pressable, TextInput, View } from "react-native";
import type { StyleProp, TextInputProps, TextStyle, ViewStyle } from "react-native";
import { LinearGradient } from "expo-linear-gradient";
import { Text } from "../ui/AppText";
import { alpha, useBrand } from "../../theme/brandTheme";
import { finish, RADIUS } from "../../theme/finish";
import { fontFamilyFor } from "../../theme/fonts";

export const DANGER = "#C2352C";
export const SUCCESS = "#1B7A4A";

export function Txt({
  variant = "body",
  style,
  numberOfLines,
  children,
}: {
  variant?: "title" | "heading" | "section" | "body" | "strong" | "label" | "caption" | string;
  style?: StyleProp<TextStyle>;
  numberOfLines?: number;
  children: React.ReactNode;
}) {
  const bt = useBrand();
  const v: Record<string, TextStyle> = {
    title: { fontSize: 22, lineHeight: 28, fontWeight: "800", color: bt.dark, letterSpacing: -0.3 },
    heading: { fontSize: 20, lineHeight: 26, fontWeight: "800", color: bt.dark, letterSpacing: -0.2 },
    section: { fontSize: 16, lineHeight: 22, fontWeight: "800", color: bt.dark },
    body: { fontSize: 14, lineHeight: 20, fontWeight: "500", color: bt.dark },
    strong: { fontSize: 14, lineHeight: 20, fontWeight: "700", color: bt.dark },
    label: { fontSize: 12.5, lineHeight: 18, fontWeight: "600", color: bt.muted },
    caption: { fontSize: 12, lineHeight: 16, fontWeight: "500", color: bt.muted },
  };
  return (
    <Text numberOfLines={numberOfLines} style={[v[variant] ?? v.body, style]}>
      {children}
    </Text>
  );
}

export function Btn({
  label,
  onPress,
  variant = "primary",
  icon,
  disabled,
  busy,
}: {
  label: string;
  onPress: () => void;
  /** white: the bright button on a gradient header */
  variant?: "primary" | "secondary" | "white" | "danger";
  icon?: React.ReactNode;
  disabled?: boolean;
  busy?: boolean;
}) {
  const bt = useBrand();
  const f = finish(bt);
  const off = disabled || busy;
  const fg = variant === "primary" ? "#FFFFFF" : variant === "white" ? bt.hero : variant === "danger" ? DANGER : bt.dark;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      onPress={onPress}
      disabled={off}
      style={(s: any) => [
        {
          height: 42,
          paddingHorizontal: 18,
          borderRadius: 13,
          flexDirection: "row",
          alignItems: "center",
          justifyContent: "center",
          gap: 8,
          opacity: off ? 0.6 : 1,
          borderWidth: variant === "secondary" || variant === "danger" ? 1 : 0,
          borderColor: variant === "danger" ? alpha(DANGER, 0.35) : bt.border,
          backgroundColor:
            variant === "primary" ? (s.hovered ? bt.primaryDark : bt.primary)
            : variant === "white" ? (s.hovered ? alpha("#FFFFFF", 0.9) : "#FFFFFF")
            : variant === "danger" ? (s.hovered ? alpha(DANGER, 0.06) : bt.card)
            : s.hovered ? bt.canvas : bt.card,
        },
        variant === "primary" ? f.primaryGlow : null,
        Platform.OS === "web" ? ({ transition: "background-color 140ms ease" } as any) : null,
      ]}
    >
      {busy ? <ActivityIndicator size="small" color={fg} /> : icon}
      <Text style={{ fontSize: 13.5, fontWeight: "800", color: fg }}>{label}</Text>
    </Pressable>
  );
}

export function IconBtn({ label, onPress, children }: { label: string; onPress: () => void; children: React.ReactNode }) {
  const bt = useBrand();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      onPress={onPress}
      style={(s: any) => ({ width: 34, height: 34, borderRadius: 11, alignItems: "center", justifyContent: "center", backgroundColor: s.hovered ? bt.canvas : "transparent" })}
    >
      {children}
    </Pressable>
  );
}

export function Card({ children, style, float }: { children: React.ReactNode; style?: StyleProp<ViewStyle>; float?: boolean }) {
  const bt = useBrand();
  const f = finish(bt);
  return <View style={[{ backgroundColor: bt.card, borderRadius: RADIUS.card }, float ? f.float : f.card, style]}>{children}</View>;
}

/** Card title row: tinted icon tile, title + note, actions on the right */
export function CardHead({ icon, title, sub, right }: { icon?: React.ReactNode; title: string; sub?: string; right?: React.ReactNode }) {
  const bt = useBrand();
  return (
    <View style={{ flexDirection: "row", alignItems: "center", gap: 12 }}>
      {icon ? (
        <View style={{ width: 42, height: 42, borderRadius: 14, backgroundColor: bt.cardTint, alignItems: "center", justifyContent: "center" }}>{icon}</View>
      ) : null}
      <View style={{ flex: 1, minWidth: 0 }}>
        <Txt variant="section" numberOfLines={1}>{title}</Txt>
        {sub ? <Txt variant="caption" numberOfLines={1} style={{ fontSize: 12.5 }}>{sub}</Txt> : null}
      </View>
      {right}
    </View>
  );
}

export function Pill({ label, tone = "neutral" }: { label: string; tone?: "neutral" | "primary" | "success" | "danger" }) {
  const bt = useBrand();
  const [bg, fg] = {
    neutral: [bt.canvas, bt.muted],
    primary: [bt.cardTint, bt.primary],
    success: ["#E4F6EC", SUCCESS],
    danger: [alpha(DANGER, 0.09), DANGER],
  }[tone];
  return (
    <View style={{ backgroundColor: bg, borderRadius: 999, paddingHorizontal: 10, paddingVertical: 3 }}>
      <Text style={{ fontSize: 12, lineHeight: 17, fontWeight: "700", color: fg }}>{label}</Text>
    </View>
  );
}

const initials = (name?: string) =>
  String(name || "").trim().split(/\s+/).filter(Boolean).slice(0, 2).map((w) => w[0]?.toUpperCase()).join("") || "U";

/** Initials on a tile; gradient = the big one on a profile header */
export function Avatar({ name, size = 36, gradient }: { name?: string; size?: number; gradient?: boolean }) {
  const bt = useBrand();
  const f = finish(bt);
  const radius = size * 0.34;
  const label = <Text style={{ fontSize: Math.round(size * 0.36), fontWeight: "800", color: gradient ? "#FFFFFF" : bt.primary }}>{initials(name)}</Text>;
  if (gradient) {
    return (
      <LinearGradient colors={[bt.primary, bt.primaryDark]} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }}
        style={[{ width: size, height: size, borderRadius: radius, alignItems: "center", justifyContent: "center" }, f.primaryGlow]}>
        {label}
      </LinearGradient>
    );
  }
  return <View style={{ width: size, height: size, borderRadius: radius, backgroundColor: bt.cardTint, alignItems: "center", justifyContent: "center" }}>{label}</View>;
}

/** Pill-style segmented tabs */
export function Tabs({ items, active, onChange }: { items: { key: string; label: string; icon?: any }[]; active: string; onChange: (key: string) => void }) {
  const bt = useBrand();
  const f = finish(bt);
  return (
    <View style={[{ flexDirection: "row", alignSelf: "flex-start", gap: 4, padding: 4, borderRadius: 15, backgroundColor: bt.card }, f.card]}>
      {items.map((t) => {
        const on = t.key === active;
        const Icon = t.icon;
        return (
          <Pressable key={t.key} accessibilityRole="tab" accessibilityState={{ selected: on }} onPress={() => onChange(t.key)}
            style={(s: any) => [{ height: 38, paddingHorizontal: 18, borderRadius: 11, flexDirection: "row", alignItems: "center", gap: 7,
              backgroundColor: on ? bt.primary : s.hovered ? bt.canvas : "transparent" }, on ? f.primaryGlow : null]}>
            {Icon ? <Icon size={15} color={on ? "#FFFFFF" : bt.muted} /> : null}
            <Text style={{ fontSize: 13.5, fontWeight: on ? "800" : "700", color: on ? "#FFFFFF" : bt.muted }}>{t.label}</Text>
          </Pressable>
        );
      })}
    </View>
  );
}

/** A value for reading only, on a soft tile */
export function Detail({ label, value, style, icon }: { label: string; value?: React.ReactNode; style?: StyleProp<ViewStyle>; icon?: React.ReactNode }) {
  const bt = useBrand();
  const empty = value === null || value === undefined || value === "";
  return (
    <View style={[{ flexDirection: "row", alignItems: "center", gap: 12, paddingVertical: 12, paddingHorizontal: 14, borderRadius: 16, backgroundColor: bt.canvas }, style]}>
      {icon ? (
        <View style={{ width: 36, height: 36, borderRadius: 12, backgroundColor: bt.card, alignItems: "center", justifyContent: "center" }}>{icon}</View>
      ) : null}
      <View style={{ flex: 1, minWidth: 0 }}>
        <Text style={{ fontSize: 11, fontWeight: "700", letterSpacing: 0.5, color: bt.muted, textTransform: "uppercase" }} numberOfLines={1}>{label}</Text>
        {typeof value === "string" || typeof value === "number" || empty ? (
          <Text style={{ fontSize: 14, fontWeight: empty ? "500" : "700", color: empty ? bt.low : bt.dark, marginTop: 2 }} numberOfLines={3}>
            {empty ? "Not provided" : value}
          </Text>
        ) : (
          value
        )}
      </View>
    </View>
  );
}

/** Text box with a soft focus ring. label for a form field, leading for an icon inside the box. */
export function Input({
  label,
  leading,
  trailing,
  style,
  ...rest
}: TextInputProps & { label?: string; leading?: React.ReactNode; trailing?: React.ReactNode; style?: StyleProp<ViewStyle> }) {
  const bt = useBrand();
  const [focused, setFocused] = useState(false);
  const disabled = rest.editable === false;
  return (
    <View style={style}>
      {label ? <Text style={{ fontSize: 12.5, fontWeight: "700", color: bt.muted, marginBottom: 7 }}>{label}</Text> : null}
      <View
        style={{
          minHeight: 46,
          paddingHorizontal: 14,
          flexDirection: "row",
          alignItems: rest.multiline ? "flex-start" : "center",
          gap: 9,
          borderWidth: 1,
          borderRadius: 13,
          borderColor: focused ? bt.primary : bt.border,
          backgroundColor: disabled ? alpha(bt.hero, 0.05) : focused ? bt.card : bt.canvas,
          ...(focused ? ({ boxShadow: `0 0 0 4px ${alpha(bt.primary, 0.14)}` } as any) : null),
        }}
      >
        {leading}
        <TextInput
          {...rest}
          placeholderTextColor={bt.low}
          onFocus={(e) => { setFocused(true); rest.onFocus?.(e); }}
          onBlur={(e) => { setFocused(false); rest.onBlur?.(e); }}
          style={{
            flex: 1,
            minWidth: 0,
            paddingVertical: 11,
            fontFamily: fontFamilyFor(bt.font, "600"),
            fontWeight: "normal",
            fontSize: 14,
            color: disabled ? bt.muted : bt.dark,
            outlineStyle: "none",
          } as any}
        />
        {trailing}
      </View>
    </View>
  );
}

// Two equal columns on a card or form
export const twoColumn: any = { width: "calc(50% - 8px)" };

// Slim scrollbar for panels that scroll on their own
export const thinScrollbar: any = { scrollbarWidth: "thin", scrollbarColor: "rgba(120,120,150,0.35) transparent" };
