// A time box with a clock picker (Android: system clock dialog, iPhone: sheet with Cancel / Done, web: browser time input).
// The value is "HH:mm" (24-hour, e.g. "09:30"); an existing "HH:mm:ss" value is accepted. Shown as "09:30 AM".
import React, { useState } from "react";
import { Modal, Platform, Text, TouchableOpacity, View, StyleProp, ViewStyle } from "react-native";
import DateTimePicker, { DateTimePickerAndroid } from "@react-native-community/datetimepicker";
import { Clock } from "lucide-react-native";

const pad = (n: number) => String(n).padStart(2, "0");

/** "HH:mm" or "HH:mm:ss" -> [h, m], else null */
function parseHm(v: string | null | undefined): [number, number] | null {
  const m = /^(\d{1,2}):(\d{2})/.exec(String(v || "").trim());
  if (!m) return null;
  const h = Number(m[1]);
  const mi = Number(m[2]);
  return h <= 23 && mi <= 59 ? [h, mi] : null;
}

const label12 = ([h, m]: [number, number]) => `${pad(h % 12 === 0 ? 12 : h % 12)}:${pad(m)} ${h < 12 ? "AM" : "PM"}`;

export default function TimeField({
  value,
  onChange,
  placeholder = "Select time",
  title,
  boxClassName = "bg-brand-canvas border border-brand-border rounded-xl p-3",
  textClassName = "text-xs font-bold text-brand-dark",
  style,
}: {
  value: string;
  onChange: (hhmm: string) => void;
  placeholder?: string;
  title?: string;
  boxClassName?: string;
  textClassName?: string;
  style?: StyleProp<ViewStyle>;
}) {
  const hm = parseHm(value);
  const [iosOpen, setIosOpen] = useState(false);
  const [temp, setTemp] = useState<Date>(new Date());

  const asDate = () => {
    const d = new Date();
    d.setHours(hm ? hm[0] : 9, hm ? hm[1] : 0, 0, 0);
    return d;
  };
  const emit = (d: Date) => onChange(`${pad(d.getHours())}:${pad(d.getMinutes())}`);

  if (Platform.OS === "web") {
    return (
      <View className={boxClassName} style={[{ flexDirection: "row", alignItems: "center" }, style]}>
        <input
          type="time"
          value={hm ? `${pad(hm[0])}:${pad(hm[1])}` : ""}
          onChange={(e) => onChange(e.target.value || "")}
          onClick={(e) => {
            try {
              (e.currentTarget as any).showPicker?.();
            } catch {
              /* older browsers */
            }
          }}
          style={{
            flex: 1,
            border: "none",
            outline: "none",
            backgroundColor: "transparent",
            fontSize: "13px",
            fontWeight: 700,
            color: hm ? "#1F1B3D" : "#A6A2CE",
            fontFamily: "inherit",
            cursor: "pointer",
            width: "100%",
            padding: 0,
            minHeight: 18,
          }}
        />
      </View>
    );
  }

  const open = () => {
    if (Platform.OS === "android") {
      DateTimePickerAndroid.open({
        value: asDate(),
        mode: "time",
        is24Hour: false,
        onValueChange: (_e: any, d?: Date) => {
          if (d) emit(d);
        },
        onDismiss: () => {},
      } as any);
    } else {
      setTemp(asDate());
      setIosOpen(true);
    }
  };

  return (
    <>
      <TouchableOpacity
        onPress={open}
        activeOpacity={0.7}
        className={boxClassName}
        style={[{ flexDirection: "row", alignItems: "center" }, style]}
        accessibilityRole="button"
        accessibilityLabel={`${title || "Time"}: ${hm ? label12(hm) : "not set"}`}
      >
        <Text className={textClassName} style={[{ flex: 1 }, hm ? null : { color: value ? "#B45309" : "#A6A2CE" }]}>
          {hm ? label12(hm) : value || placeholder}
        </Text>
        <Clock size={15} color="#5B4FD1" />
      </TouchableOpacity>

      {Platform.OS === "ios" && (
        <Modal visible={iosOpen} transparent animationType="slide" onRequestClose={() => setIosOpen(false)}>
          <View style={{ flex: 1, justifyContent: "flex-end", backgroundColor: "rgba(0,0,0,0.4)" }}>
            <View style={{ backgroundColor: "#FFFFFF", borderTopLeftRadius: 20, borderTopRightRadius: 20, paddingBottom: 28 }}>
              <View
                style={{ flexDirection: "row", justifyContent: "space-between", padding: 16, borderBottomWidth: 1, borderBottomColor: "#E7E4F5" }}
              >
                <TouchableOpacity onPress={() => setIosOpen(false)}>
                  <Text style={{ fontSize: 15, fontWeight: "700", color: "#7A76A6" }}>Cancel</Text>
                </TouchableOpacity>
                <Text style={{ fontSize: 15, fontWeight: "900", color: "#1F1B3D" }}>{title || "Select time"}</Text>
                <TouchableOpacity
                  onPress={() => {
                    setIosOpen(false);
                    emit(temp);
                  }}
                >
                  <Text style={{ fontSize: 15, fontWeight: "900", color: "#5B4FD1" }}>Done</Text>
                </TouchableOpacity>
              </View>
              <DateTimePicker
                value={temp}
                mode="time"
                display="spinner"
                themeVariant="light"
                textColor="#1F1B3D"
                onValueChange={(_e: any, d?: Date) => {
                  if (d) setTemp(d);
                }}
              />
            </View>
          </View>
        </Modal>
      )}
    </>
  );
}
