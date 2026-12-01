// Small "Biometric" / "Phone" / "Auto" tag showing where a punch came from (punch_events_json "source").
import React from "react";
import { Text, View } from "react-native";
import { Fingerprint, Smartphone, Bot } from "lucide-react-native";

export type PunchSource = "BIOMETRIC" | "PHONE" | "AUTO" | string | null | undefined;

/** BIOMETRIC / PHONE / AUTO from any saved spelling; old punches without a source were made with the app. */
export const normalizeSource = (s: PunchSource): "BIOMETRIC" | "PHONE" | "AUTO" => {
  const v = String(s || "").trim().toUpperCase();
  if (v === "BIOMETRIC") return "BIOMETRIC";
  if (!v || v === "PHONE") return "PHONE";
  return "AUTO";
};

export const sourceLabel = (s: PunchSource) => {
  const n = normalizeSource(s);
  return n === "BIOMETRIC" ? "Biometric" : n === "PHONE" ? "Phone" : "Auto";
};

export default function SourceBadge({ source, compact = false }: { source: PunchSource; compact?: boolean }) {
  if (source === null || source === undefined) return null;
  const n = normalizeSource(source);
  const tone =
    n === "BIOMETRIC"
      ? { bg: "#ECFDF5", border: "#A7F3D0", fg: "#047857" }
      : n === "PHONE"
      ? { bg: "#EEF2FF", border: "#C7D2FE", fg: "#4338CA" }
      : { bg: "#F1F5F9", border: "#CBD5E1", fg: "#475569" };
  const Icon = n === "BIOMETRIC" ? Fingerprint : n === "PHONE" ? Smartphone : Bot;
  const size = compact ? 9 : 11;
  return (
    <View
      style={{
        flexDirection: "row",
        alignItems: "center",
        alignSelf: "flex-start",
        gap: 3,
        paddingHorizontal: compact ? 4 : 6,
        paddingVertical: compact ? 1 : 2,
        borderRadius: 999,
        backgroundColor: tone.bg,
        borderWidth: 1,
        borderColor: tone.border,
      }}
      accessibilityLabel={`via ${sourceLabel(n)}`}
    >
      <Icon size={size} color={tone.fg} />
      <Text style={{ fontSize: compact ? 9 : 10, fontWeight: "800", color: tone.fg }}>{sourceLabel(n)}</Text>
    </View>
  );
}
