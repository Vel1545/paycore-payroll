// Month filter for admin date ranges: ◀ December 2026 ▶ sets From / To to that whole month.
// The page keeps its own From / To pickers for a custom range; this only fills them.
// When the page's range is not exactly one month, the label shows the month of "From" and a tap selects it.
import React from "react";
import { Text, TouchableOpacity, View } from "react-native";
import { CalendarDays, ChevronLeft, ChevronRight } from "lucide-react-native";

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
};

export default function MonthFilter({ from, to, onChange, capToToday, minDate }: MonthFilterProps) {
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

  const arrow = (off: boolean) =>
    `w-9 h-9 rounded-lg border items-center justify-center ${off ? "bg-slate-50 border-slate-100" : "bg-white border-brand-border"}`;

  return (
    <View className="flex-row items-center mb-3" style={{ gap: 8 }}>
      <TouchableOpacity disabled={prevOff} onPress={() => pick(prev)} className={arrow(prevOff)} accessibilityLabel="Previous month">
        <ChevronLeft size={16} color={prevOff ? "#CBD5E1" : "#5B4FD1"} />
      </TouchableOpacity>
      <TouchableOpacity
        onPress={() => pick(anchor)}
        accessibilityLabel={`Show ${MONTHS[anchor.getMonth()]} ${anchor.getFullYear()}`}
        className={`flex-row items-center px-3 h-9 rounded-lg border ${wholeMonth ? "bg-brand-primary border-brand-primary" : "bg-brand-canvas border-brand-border"}`}
        style={{ gap: 6, minWidth: 170 }}
      >
        <CalendarDays size={15} color={wholeMonth ? "#FFFFFF" : "#5B4FD1"} />
        <Text className={`text-[13px] font-black ${wholeMonth ? "text-white" : "text-brand-dark"}`}>
          {MONTHS[anchor.getMonth()]} {anchor.getFullYear()}
        </Text>
        {!wholeMonth ? <Text className="text-[10px] font-bold text-brand-muted">· tap for month</Text> : null}
      </TouchableOpacity>
      <TouchableOpacity disabled={nextOff} onPress={() => pick(next)} className={arrow(nextOff)} accessibilityLabel="Next month">
        <ChevronRight size={16} color={nextOff ? "#CBD5E1" : "#5B4FD1"} />
      </TouchableOpacity>
    </View>
  );
}
