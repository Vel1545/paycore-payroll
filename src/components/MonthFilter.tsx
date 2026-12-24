// Month filter for admin date ranges: ◀ December 2026 ▶ sets From / To to that whole month.
// The page keeps its own From / To pickers for a custom range; this only fills them.
// When the page's range is not exactly one month, the label shows the month of "From" and a tap selects it.
import React from "react";
import { Text, TouchableOpacity, View } from "react-native";
import { Text as AppText } from "./ui/AppText";
import { CalendarDays, ChevronLeft, ChevronRight } from "lucide-react-native";

import { themeColor } from "../theme/brandTheme";
const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];

const toDate = (v: Date | string): Date => {
  if (v instanceof Date) return new Date(v.getFullYear(), v.getMonth(), v.getDate());
  const [y, m, d] = String(v).slice(0, 10).split("-").map(Number);
  return new Date(y, (m || 1) - 1, d || 1);
};
const ymd = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;

export type MonthFilterProps = {
  from: Date | string;
  to: Date | string;
  /** Called with the first and last day of the chosen month (last day = today when capToToday and it is this month). */
  onChange: (from: Date, to: Date) => void;
  /** No future dates (Live Tracking): the current month ends today and later months are not offered. */
  capToToday?: boolean;
  /** Earliest month that may be picked (e.g. a feature start date). */
  minDate?: Date | string;
  /** Drop the bottom margin (when placed inline in a toolbar). */
  noMargin?: boolean;
  /** White-on-glass look, for placing the filter on a dark hero header. */
  glass?: boolean;
  /** Fill the row (phone): the month button takes the free width. */
  stretch?: boolean;
};

export default function MonthFilter({ from, to, onChange, capToToday, minDate, noMargin, glass, stretch }: MonthFilterProps) {
  const f = toDate(from);
  const t = toDate(to);
  const today = new Date();
  const anchor = new Date(f.getFullYear(), f.getMonth(), 1);

  const monthRange = (m: Date): [Date, Date] => {
    const first = new Date(m.getFullYear(), m.getMonth(), 1);
    let last = new Date(m.getFullYear(), m.getMonth() + 1, 0);
    if (capToToday && ymd(last) > ymd(today)) last = new Date(today.getFullYear(), today.getMonth(), today.getDate());
    return [first, last];
  };

  const [aFirst, aLast] = monthRange(anchor);
  const wholeMonth = ymd(f) === ymd(aFirst) && ymd(t) === ymd(aLast);

  const minMonth = minDate ? (() => { const m = toDate(minDate); return new Date(m.getFullYear(), m.getMonth(), 1); })() : null;
  const prev = new Date(anchor.getFullYear(), anchor.getMonth() - 1, 1);
  const next = new Date(anchor.getFullYear(), anchor.getMonth() + 1, 1);
  const prevOff = !!minMonth && prev < minMonth;
  const nextOff = !!capToToday && next > today;

  const pick = (m: Date) => {
    const [a, b] = monthRange(m);
    onChange(a, b);
  };

  if (glass) {
    const box = { height: 50, borderRadius: 14, borderWidth: 1, borderColor: "rgba(255,255,255,0.2)", backgroundColor: "rgba(255,255,255,0.10)", alignItems: "center" as const, justifyContent: "center" as const };
    return (
      <View style={{ flexDirection: "row", alignItems: "center", gap: 6, marginBottom: noMargin ? 0 : 12, flexGrow: stretch ? 1 : 0 }}>
        <TouchableOpacity disabled={prevOff} onPress={() => pick(prev)} accessibilityLabel="Previous month" style={[box, { width: 44, opacity: prevOff ? 0.4 : 1 }]}>
          <ChevronLeft size={18} color="#FFFFFF" />
        </TouchableOpacity>
        <TouchableOpacity
          onPress={() => pick(anchor)}
          accessibilityLabel={`Show ${MONTHS[anchor.getMonth()]} ${anchor.getFullYear()}`}
          style={[box, { flexDirection: "row", gap: 10, paddingHorizontal: 16, flexGrow: stretch ? 1 : 0, flexShrink: 1, minWidth: 0 },
            wholeMonth ? { backgroundColor: "rgba(255,255,255,0.18)", borderColor: "rgba(255,255,255,0.34)" } : null]}
        >
          <CalendarDays size={18} color={themeColor.accentLight} />
          <View>
            <AppText style={{ fontSize: 15, fontWeight: "800", color: "#FFFFFF" }} numberOfLines={1}>
              {MONTHS[anchor.getMonth()]} {anchor.getFullYear()}
            </AppText>
            {!wholeMonth ? <AppText style={{ fontSize: 11, fontWeight: "600", color: "rgba(255,255,255,0.72)" }}>tap for month</AppText> : null}
          </View>
        </TouchableOpacity>
        <TouchableOpacity disabled={nextOff} onPress={() => pick(next)} accessibilityLabel="Next month" style={[box, { width: 44, opacity: nextOff ? 0.4 : 1 }]}>
          <ChevronRight size={18} color="#FFFFFF" />
        </TouchableOpacity>
      </View>
    );
  }

  const arrow = (off: boolean) =>
    `w-9 h-9 rounded-lg border items-center justify-center ${off ? "bg-slate-50 border-slate-100" : "bg-white border-brand-border"}`;

  return (
    <View className={`flex-row items-center ${noMargin ? "" : "mb-3"}`} style={{ gap: 8 }}>
      <TouchableOpacity disabled={prevOff} onPress={() => pick(prev)} className={arrow(prevOff)} accessibilityLabel="Previous month">
        <ChevronLeft size={16} color={prevOff ? "#CBD5E1" : themeColor.primary} />
      </TouchableOpacity>
      <TouchableOpacity
        onPress={() => pick(anchor)}
        accessibilityLabel={`Show ${MONTHS[anchor.getMonth()]} ${anchor.getFullYear()}`}
        className={`flex-row items-center px-3 h-9 rounded-lg border ${wholeMonth ? "bg-brand-primary border-brand-primary" : "bg-brand-canvas border-brand-border"}`}
        style={{ gap: 6, minWidth: 170 }}
      >
        <CalendarDays size={15} color={wholeMonth ? "#FFFFFF" : themeColor.primary} />
        <Text className={`text-[13px] font-black ${wholeMonth ? "text-white" : "text-brand-dark"}`}>
          {MONTHS[anchor.getMonth()]} {anchor.getFullYear()}
        </Text>
        {!wholeMonth ? <Text className="text-[10px] font-bold text-brand-muted">· tap for month</Text> : null}
      </TouchableOpacity>
      <TouchableOpacity disabled={nextOff} onPress={() => pick(next)} className={arrow(nextOff)} accessibilityLabel="Next month">
        <ChevronRight size={16} color={nextOff ? "#CBD5E1" : themeColor.primary} />
      </TouchableOpacity>
    </View>
  );
}
