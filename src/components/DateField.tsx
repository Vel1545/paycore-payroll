// A form date box with a calendar: tap it to pick a date (Android: system dialog, iPhone: sheet with
// Cancel / Done, web: the browser's date picker). The value is always a "YYYY-MM-DD" string ("" = empty),
// so pages and the server keep the same format as the old typed boxes.
// Unlike CrossPlatformDatePicker, an empty value stays empty (shows the placeholder) instead of today's date.
import React, { useState } from "react";
import { Modal, Platform, Text, TouchableOpacity, View, StyleProp, ViewStyle } from "react-native";
import DateTimePicker, { DateTimePickerAndroid } from "@react-native-community/datetimepicker";
import { Calendar, X } from "lucide-react-native";

const pad = (n: number) => String(n).padStart(2, "0");
const toYmd = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

/** "YYYY-MM-DD" -> local Date, else null */
function parseYmd(v: string | null | undefined): Date | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(v || "").trim());
  if (!m) return null;
  const d = new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
  return isNaN(d.getTime()) ? null : d;
}

/** Today minus some years, e.g. where a date-of-birth calendar should open */
export const yearsAgo = (years: number) => {
  const d = new Date();
  d.setFullYear(d.getFullYear() - years);
  return d;
};

export default function DateField({
  value,
  onChange,
  placeholder = "Select date",
  minimumDate,
  maximumDate,
  openAt,
  clearable = false,
  title,
  boxClassName = "bg-brand-canvas border border-brand-border rounded-xl p-3",
  textClassName = "text-xs font-bold text-brand-dark",
  style,
}: {
  value: string;
  onChange: (ymd: string) => void;
  placeholder?: string;
  minimumDate?: Date;
  maximumDate?: Date;
  /** where the calendar opens when the box is empty (default: today, kept inside min / max) */
  openAt?: Date;
  /** show a small x to empty the box */
  clearable?: boolean;
  /** heading of the iPhone sheet */
  title?: string;
  boxClassName?: string;
  textClassName?: string;
  style?: StyleProp<ViewStyle>;
}) {
  const selected = parseYmd(value);
  const raw = String(value || "").trim();
  const [iosOpen, setIosOpen] = useState(false);
  const [temp, setTemp] = useState<Date>(new Date());

  const startDate = () => {
    let d = selected || openAt || new Date();
    if (maximumDate && d > maximumDate) d = maximumDate;
    if (minimumDate && d < minimumDate) d = minimumDate;
    return d;
  };

  const label = selected
    ? `${pad(selected.getDate())} ${MONTHS[selected.getMonth()]} ${selected.getFullYear()}`
    : raw || placeholder; // an old typed value that is not YYYY-MM-DD is shown as it is, so it can be corrected

  const open = () => {
    if (Platform.OS === "android") {
      DateTimePickerAndroid.open({
        value: startDate(),
        mode: "date",
        minimumDate,
        maximumDate,
        onValueChange: (_e: any, d?: Date) => {
          if (d) onChange(toYmd(d));
        },
        onDismiss: () => {},
      } as any);
    } else {
      setTemp(startDate());
      setIosOpen(true);
    }
  };

  const clearBtn =
    clearable && raw ? (
      <TouchableOpacity onPress={() => onChange("")} hitSlop={8} accessibilityLabel="Clear date" style={{ marginLeft: 8 }}>
        <X size={14} color="#A6A2CE" />
      </TouchableOpacity>
    ) : null;

  if (Platform.OS === "web") {
    return (
      <View className={boxClassName} style={[{ flexDirection: "row", alignItems: "center" }, style]}>
        <input
          type="date"
          value={selected ? toYmd(selected) : ""}
          min={minimumDate ? toYmd(minimumDate) : undefined}
          max={maximumDate ? toYmd(maximumDate) : undefined}
          onChange={(e) => onChange(e.target.value || "")}
          onClick={(e) => {
            // open the calendar on a click anywhere in the box (Chrome / Edge)
            try {
              (e.currentTarget as any).showPicker?.();
            } catch {
              /* older browsers: the calendar icon still works */
            }
          }}
          style={{
            flex: 1,
            border: "none",
            outline: "none",
            backgroundColor: "transparent",
            fontSize: "13px",
            fontWeight: 700,
            color: selected ? "#1F1B3D" : "#A6A2CE",
            fontFamily: "inherit",
            cursor: "pointer",
            width: "100%",
            padding: 0,
            minHeight: 18,
          }}
        />
        {clearBtn}
      </View>
    );
  }

  return (
    <>
      <TouchableOpacity
        onPress={open}
        activeOpacity={0.7}
        className={boxClassName}
        style={[{ flexDirection: "row", alignItems: "center" }, style]}
        accessibilityRole="button"
        accessibilityLabel={title ? `${title}: ${label}` : label}
      >
        <Text className={textClassName} style={[{ flex: 1 }, selected ? null : { color: raw ? "#B45309" : "#A6A2CE" }]}>
          {label}
        </Text>
        {clearBtn}
        <View style={{ marginLeft: 8 }}>
          <Calendar size={15} color="#5B4FD1" />
        </View>
      </TouchableOpacity>

      {Platform.OS === "ios" && (
        <Modal visible={iosOpen} transparent animationType="slide" onRequestClose={() => setIosOpen(false)}>
          <View style={{ flex: 1, justifyContent: "flex-end", backgroundColor: "rgba(0,0,0,0.4)" }}>
            <View style={{ backgroundColor: "#FFFFFF", borderTopLeftRadius: 20, borderTopRightRadius: 20, paddingBottom: 28 }}>
              <View
                style={{
                  flexDirection: "row",
                  justifyContent: "space-between",
                  padding: 16,
                  borderBottomWidth: 1,
                  borderBottomColor: "#E7E4F5",
                }}
              >
                <TouchableOpacity onPress={() => setIosOpen(false)}>
                  <Text style={{ fontSize: 15, fontWeight: "700", color: "#7A76A6" }}>Cancel</Text>
                </TouchableOpacity>
                <Text style={{ fontSize: 15, fontWeight: "900", color: "#1F1B3D" }}>{title || "Select date"}</Text>
                <TouchableOpacity
                  onPress={() => {
                    setIosOpen(false);
                    onChange(toYmd(temp));
                  }}
                >
                  <Text style={{ fontSize: 15, fontWeight: "900", color: "#5B4FD1" }}>Done</Text>
                </TouchableOpacity>
              </View>
              <DateTimePicker
                value={temp}
                mode="date"
                display="spinner"
                themeVariant="light"
                textColor="#1F1B3D"
                minimumDate={minimumDate}
                maximumDate={maximumDate}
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
