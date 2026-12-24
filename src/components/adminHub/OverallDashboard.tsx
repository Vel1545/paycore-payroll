// Overall Dashboard (Admin Hub): one day's workforce attendance at a glance, in the company theme.
// The Admin Hub header holds the day controls (DashboardHeroControls); this component draws the rest:
// figures card floating over the header → department / status filters → attendance breakdown → quick links.
import React from "react";
import { ActivityIndicator, Platform, Pressable, ScrollView, View } from "react-native";
import { LinearGradient } from "expo-linear-gradient";
import Svg, { Circle } from "react-native-svg";
import {
  AlertTriangle,
  ArrowRight,
  BarChart3,
  CalendarDays,
  CalendarOff,
  ChevronLeft,
  ChevronRight,
  ClipboardList,
  Navigation,
  RefreshCw,
  Users,
} from "lucide-react-native";
import CrossPlatformDatePicker from "../CrossPlatformDatePicker";
import { Text } from "../ui/AppText";
import { alpha, useBrand } from "../../theme/brandTheme";
import { finish, RADIUS } from "../../theme/finish";

export type DashboardMetrics = {
  total: number;
  present: number;
  presentPercentage: number;
  od: number;
  odPercentage: number;
  absent: number;
  absentPercentage: number;
  permissionCount: number;
  permissionPercentage: number;
};

// status colours stay fixed so they read the same in every company theme
const TONE = {
  present: { fg: "#1B7A4A", bar: "#1B7A4A" },
  od: { fg: "#6D28D9", bar: "#6D28D9" },
  permission: { fg: "#9A6200", bar: "#D69E2E" },
  absent: { fg: "#C2352C", bar: "#C2352C", bg: "#FDF0EF", border: "#F8D7D4", cap: "#B42318" },
};

const startOfDay = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate());
const sameDay = (a: Date, b: Date) => startOfDay(a).getTime() === startOfDay(b).getTime();
const addDays = (d: Date, n: number) => {
  const x = startOfDay(d);
  x.setDate(x.getDate() + n);
  return x;
};
const fmtDay = (d: Date) => d.toLocaleDateString("en-IN", { weekday: "long", day: "numeric", month: "short", year: "numeric" });
const fmtTime12 = (d: Date) => {
  const h = d.getHours();
  return `${h % 12 === 0 ? 12 : h % 12}:${String(d.getMinutes()).padStart(2, "0")} ${h < 12 ? "AM" : "PM"}`;
};
const pct = (v: number) => (Number.isFinite(v) ? Math.max(0, Math.min(100, v)) : 0);

const glass = { borderWidth: 1, borderColor: "rgba(255,255,255,0.2)", backgroundColor: "rgba(255,255,255,0.10)" };
const HeroCap = ({ children }: { children: React.ReactNode }) => (
  <Text style={{ fontSize: 10.5, fontWeight: "700", letterSpacing: 0.7, color: "rgba(255,255,255,0.7)", marginBottom: 6 }}>{children}</Text>
);

/** The day controls inside the Admin Hub header: ‹ day › · Today / Yesterday · updated time · Refresh. */
export function DashboardHeroControls({
  date,
  onDateChange,
  loading,
  updatedAt,
  onRefresh,
  wide,
}: {
  date: Date;
  onDateChange: (d: Date) => void;
  loading: boolean;
  updatedAt: Date | null;
  onRefresh: () => void;
  wide: boolean;
}) {
  const bt = useBrand();
  const today = startOfDay(new Date());
  const isToday = sameDay(date, today);
  const preset = isToday ? "today" : sameDay(date, addDays(today, -1)) ? "yesterday" : "";
  const setDay = (d: Date) => onDateChange(startOfDay(d) > today ? today : startOfDay(d));

  const stepBtn = (label: string, delta: number, off: boolean) => (
    <Pressable onPress={() => setDay(addDays(date, delta))} disabled={off} accessibilityRole="button" accessibilityLabel={label}
      style={(s: any) => ({ width: 40, height: wide ? 42 : 46, borderRadius: 11, alignItems: "center", justifyContent: "center",
        backgroundColor: s.hovered && !off ? "rgba(255,255,255,0.14)" : "transparent", opacity: off ? 0.35 : 1 })}>
      {delta < 0 ? <ChevronLeft size={18} color="#FFFFFF" /> : <ChevronRight size={18} color="#FFFFFF" />}
    </Pressable>
  );

  const stepper = (
    <View style={[{ flexDirection: "row", alignItems: "center", gap: 4, padding: 4, borderRadius: 15 }, glass]}>
      {stepBtn("Previous day", -1, false)}
      <View style={{ flex: wide ? undefined : 1, width: wide ? 220 : undefined }}>
        <CrossPlatformDatePicker
          label="Date"
          value={date}
          maximumDate={today}
          onChange={(d: Date) => setDay(d)}
          face={
            <View style={{ alignItems: "center", paddingVertical: 2 }}>
              <Text style={{ fontSize: 15.5, fontWeight: "800", color: "#FFFFFF" }} numberOfLines={1}>{fmtDay(date)}</Text>
              <Text style={{ fontSize: 11, fontWeight: "600", color: "rgba(255,255,255,0.7)" }}>tap to pick a date</Text>
            </View>
          }
        />
      </View>
      {stepBtn("Next day", 1, isToday)}
    </View>
  );

  const quick = (
    <View style={[{ flexDirection: "row", gap: 4, padding: 4, borderRadius: 15, flex: wide ? undefined : 1 }, glass]}>
      {([["today", "Today"], ["yesterday", "Yesterday"]] as const).map(([k, label]) => {
        const on = preset === k;
        return (
          <Pressable key={k} onPress={() => setDay(k === "today" ? today : addDays(today, -1))} accessibilityRole="button" accessibilityState={{ selected: on }}
            style={(s: any) => ({ flex: wide ? undefined : 1, height: 40, paddingHorizontal: 18, borderRadius: 11, alignItems: "center", justifyContent: "center",
              backgroundColor: on ? "#FFFFFF" : s.hovered ? "rgba(255,255,255,0.12)" : "transparent" })}>
            <Text style={{ fontSize: 13.5, fontWeight: on ? "800" : "700", color: on ? bt.hero : "#FFFFFF" }}>{label}</Text>
          </Pressable>
        );
      })}
    </View>
  );

  const updated = updatedAt ? (
    <View style={{ flexDirection: "row", alignItems: "center", gap: 6 }}>
      <View style={{ width: 8, height: 8, borderRadius: 4, backgroundColor: isToday ? "#34D399" : "rgba(255,255,255,0.5)" }} />
      <Text style={{ fontSize: 12.5, fontWeight: "600", color: "rgba(255,255,255,0.8)" }}>Updated {fmtTime12(updatedAt)}</Text>
    </View>
  ) : null;

  const refresh = (
    <Pressable onPress={onRefresh} disabled={loading} accessibilityRole="button" accessibilityLabel="Refresh"
      style={(s: any) => [{ height: wide ? 48 : undefined, width: wide ? undefined : 48, alignSelf: wide ? undefined : "stretch", paddingHorizontal: wide ? 16 : 0, borderRadius: 14,
        flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 7 }, glass, s.hovered ? { backgroundColor: "rgba(255,255,255,0.18)" } : null]}>
      {loading ? <ActivityIndicator size="small" color="#FFFFFF" /> : <RefreshCw size={16} color="#FFFFFF" />}
      {wide ? <Text style={{ fontSize: 13.5, fontWeight: "700", color: "#FFFFFF" }}>Refresh</Text> : null}
    </Pressable>
  );

  if (wide) {
    return (
      <View style={{ flexDirection: "row", flexWrap: "wrap", alignItems: "flex-end", gap: 14, marginTop: 22 }}>
        <View><HeroCap>DAY</HeroCap>{stepper}</View>
        <View><HeroCap>QUICK SELECT</HeroCap>{quick}</View>
        <View style={{ flex: 1 }} />
        <View style={{ flexDirection: "row", alignItems: "center", gap: 12 }}>
          {updated}
          {refresh}
        </View>
      </View>
    );
  }
  return (
    <View style={{ marginTop: 16, gap: 10 }}>
      {stepper}
      <View style={{ flexDirection: "row", gap: 8 }}>
        {quick}
        {refresh}
      </View>
      {updated ? <View style={{ marginTop: 2 }}>{updated}</View> : null}
    </View>
  );
}

// Ring chart of the attendance rate (white on the coloured tile)
const Ring = ({ value, size }: { value: number; size: number }) => {
  const r = 15;
  const c = 2 * Math.PI * r;
  return (
    <Svg width={size} height={size} viewBox="0 0 36 36">
      <Circle cx={18} cy={18} r={r} fill="none" stroke="rgba(255,255,255,0.2)" strokeWidth={4} />
      <Circle cx={18} cy={18} r={r} fill="none" stroke="#FFFFFF" strokeWidth={4} strokeLinecap="round"
        strokeDasharray={`${(pct(value) / 100) * c} ${c}`} transform="rotate(-90 18 18)" />
    </Svg>
  );
};

export default function OverallDashboard({
  metrics,
  loading,
  department,
  departments,
  onDepartmentChange,
  status,
  statuses,
  onStatusChange,
  navigation,
  isDesktop,
  floatTop = -80,
  floatInset = 0,
}: {
  metrics: DashboardMetrics;
  loading: boolean;
  updatedAt?: Date | null;
  date?: Date;
  onDateChange?: (d: Date) => void;
  department: string;
  departments: { label: string; value: string }[];
  onDepartmentChange: (v: string) => void;
  status: string;
  statuses: { label: string; value: string }[];
  onStatusChange: (v: string) => void;
  onRefresh?: () => void;
  navigation: any;
  isDesktop: boolean;
  /** how far the figures card reaches up over the header */
  floatTop?: number;
  floatInset?: number;
}) {
  const bt = useBrand();
  const f = finish(bt);
  const card = [{ backgroundColor: bt.card, borderRadius: RADIUS.card }, f.card];
  const m = metrics;
  const notMarked = Math.max(0, m.total - m.present - m.od - m.absent);
  const filtered = department !== "All Departments" || status !== "ALL";

  const Cap = ({ children, color }: { children: React.ReactNode; color?: string }) => (
    <Text style={{ fontSize: 11, fontWeight: "700", letterSpacing: 0.7, color: color ?? bt.muted }}>{children}</Text>
  );

  // ---------- figures card (floats over the header) ----------
  const tiles: { label: string; short: string; value: number; hint: string; color: string; dot?: string; bad?: boolean; icon?: boolean }[] = [
    { label: "TOTAL STAFF", short: "TOTAL", value: m.total, hint: department === "All Departments" ? "all departments" : department, color: bt.dark, icon: true },
    { label: "PRESENT", short: "PRESENT", value: m.present, hint: `${m.presentPercentage}% of staff`, color: TONE.present.fg, dot: TONE.present.bar },
    { label: "ON DUTY", short: "ON DUTY", value: m.od, hint: `${m.odPercentage}% of staff`, color: TONE.od.fg, dot: TONE.od.bar },
    { label: "PERMISSION", short: "PERMIS.", value: m.permissionCount, hint: `${m.permissionPercentage}% of staff`, color: TONE.permission.fg, dot: TONE.permission.bar },
    { label: "ABSENT", short: "ABSENT", value: m.absent, hint: `${m.absentPercentage}% of staff`, color: TONE.absent.fg, dot: TONE.absent.bar, bad: true },
  ];
  const tile = (t: (typeof tiles)[number], compact: boolean) => (
    <View key={t.label}
      style={{
        flexGrow: 1, flexBasis: compact ? "22%" : 120, minWidth: compact ? 0 : 120,
        borderRadius: compact ? 13 : 18, paddingVertical: compact ? 9 : 14, paddingHorizontal: compact ? 10 : 16, borderWidth: 1,
        backgroundColor: t.bad ? TONE.absent.bg : bt.canvas, borderColor: t.bad ? TONE.absent.border : f.hairline,
      }}>
      <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 4 }}>
        <Text style={{ fontSize: compact ? 9.5 : 11, fontWeight: "700", letterSpacing: 0.6, color: t.bad ? TONE.absent.cap : bt.muted }} numberOfLines={1}>
          {compact ? t.short : t.label}
        </Text>
        {compact ? null : t.icon ? <Users size={15} color={bt.primary} /> : <View style={{ width: 9, height: 9, borderRadius: 3, backgroundColor: t.dot }} />}
      </View>
      <Text style={{ fontSize: compact ? 19 : 26, fontWeight: "800", color: t.color, marginTop: compact ? 2 : 4, letterSpacing: -0.4 }} numberOfLines={1}>{t.value}</Text>
      <Text style={{ fontSize: compact ? 10.5 : 12, fontWeight: "600", color: bt.muted, marginTop: 1 }} numberOfLines={1}>
        {compact ? t.hint.replace(" of staff", "") : t.hint}
      </Text>
    </View>
  );
  const rateTile = (compact: boolean) => (
    <LinearGradient colors={[bt.primary, bt.primaryDark]} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }}
      style={{ flexGrow: compact ? 0 : 1.35, flexBasis: compact ? "auto" : 220, borderRadius: compact ? 16 : 18, paddingVertical: 14, paddingHorizontal: compact ? 16 : 18,
        flexDirection: "row", alignItems: "center", gap: 14 }}>
      <Ring value={m.presentPercentage} size={compact ? 56 : 62} />
      <View style={{ flex: 1, minWidth: 0 }}>
        <Text style={{ fontSize: compact ? 12 : 11, fontWeight: "700", letterSpacing: compact ? 0 : 0.6, color: "rgba(255,255,255,0.78)" }}>
          {compact ? "Attendance rate" : "ATTENDANCE RATE"}
        </Text>
        <Text style={{ fontSize: compact ? 28 : 30, fontWeight: "800", color: "#FFFFFF", letterSpacing: -0.5 }} numberOfLines={1}>{m.presentPercentage}%</Text>
        {compact ? null : (
          <Text style={{ fontSize: 12, fontWeight: "600", color: "rgba(255,255,255,0.8)" }} numberOfLines={1}>{m.present} of {m.total} staff in</Text>
        )}
      </View>
      {compact ? (
        <View style={{ alignItems: "flex-end" }}>
          <Text style={{ fontSize: 20, fontWeight: "800", color: "#FFFFFF" }}>{m.total}</Text>
          <Text style={{ fontSize: 11, fontWeight: "600", color: "rgba(255,255,255,0.78)" }}>Total staff</Text>
        </View>
      ) : null}
    </LinearGradient>
  );
  const figures = isDesktop ? (
    <View style={[{ marginTop: floatTop, marginHorizontal: floatInset, padding: 10, borderRadius: RADIUS.card, backgroundColor: bt.card, flexDirection: "row", flexWrap: "wrap", gap: 10, opacity: loading ? 0.75 : 1 }, f.float]}>
      {rateTile(false)}
      {tiles.map((t) => tile(t, false))}
    </View>
  ) : (
    <View style={[{ marginTop: floatTop, padding: 8, borderRadius: 22, backgroundColor: bt.card, gap: 6, opacity: loading ? 0.75 : 1 }, f.float]}>
      {rateTile(true)}
      <View style={{ flexDirection: "row", gap: 6 }}>{tiles.filter((t) => !t.icon).map((t) => tile(t, true))}</View>
    </View>
  );

  // ---------- filters ----------
  const Chips = ({ options, value, onChange }: { options: { label: string; value: string }[]; value: string; onChange: (v: string) => void }) => (
    <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 8, paddingRight: 4 }}>
      {options.map((o) => {
        const on = o.value === value;
        return (
          <Pressable key={o.value} onPress={() => onChange(o.value)} accessibilityRole="button" accessibilityState={{ selected: on }}
            style={(s: any) => [{ height: 36, paddingHorizontal: 15, borderRadius: 999, borderWidth: 1, alignItems: "center", justifyContent: "center",
              borderColor: on ? bt.primary : f.hairline, backgroundColor: on ? bt.primary : s.hovered ? bt.canvas : bt.card }, on ? f.primaryGlow : null]}>
            <Text style={{ fontSize: 13, fontWeight: "700", color: on ? "#FFFFFF" : bt.muted }}>{o.label}</Text>
          </Pressable>
        );
      })}
    </ScrollView>
  );
  const resetLink = filtered ? (
    <Pressable onPress={() => { onDepartmentChange("All Departments"); onStatusChange("ALL"); }} accessibilityRole="button">
      <Text style={{ fontSize: 12.5, fontWeight: "700", color: TONE.absent.fg }}>Reset filters</Text>
    </Pressable>
  ) : null;
  const filters = isDesktop ? (
    <View style={[card, { marginTop: 20, paddingVertical: 16, paddingHorizontal: 20, flexDirection: "row", alignItems: "flex-start", gap: 24 }]}>
      <View style={{ flex: 1, minWidth: 0, gap: 8 }}><Cap>DEPARTMENT</Cap><Chips options={departments} value={department} onChange={onDepartmentChange} /></View>
      <View style={{ width: 1, alignSelf: "stretch", backgroundColor: f.hairline }} />
      <View style={{ flex: 1.2, minWidth: 0, gap: 8 }}><Cap>STATUS</Cap><Chips options={statuses} value={status} onChange={onStatusChange} /></View>
      {resetLink ? <View style={{ alignSelf: "center" }}>{resetLink}</View> : null}
    </View>
  ) : (
    <View style={{ marginTop: 20, gap: 8 }}>
      <Cap>DEPARTMENT</Cap>
      <Chips options={departments} value={department} onChange={onDepartmentChange} />
      <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between", marginTop: 8 }}>
        <Cap>STATUS</Cap>
        {resetLink}
      </View>
      <Chips options={statuses} value={status} onChange={onStatusChange} />
    </View>
  );

  // ---------- attendance breakdown ----------
  const IconTile = ({ children, bg }: { children: React.ReactNode; bg: string }) => (
    <View style={{ width: 40, height: 40, borderRadius: 13, backgroundColor: bg, alignItems: "center", justifyContent: "center" }}>{children}</View>
  );
  const row = (label: string, note: string | null, count: number, share: number, tone: { bar: string }) => (
    <View key={label} style={{ paddingVertical: 10 }}>
      <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between", marginBottom: 8, gap: 8 }}>
        <View style={{ flexDirection: "row", alignItems: "center", gap: 8, flexShrink: 1 }}>
          <View style={{ width: 9, height: 9, borderRadius: 3, backgroundColor: tone.bar }} />
          <Text style={{ fontSize: 13.5, fontWeight: "600", color: bt.dark }} numberOfLines={1}>
            {label}
            {note && isDesktop ? <Text style={{ fontWeight: "500", color: bt.low }}> ({note})</Text> : null}
          </Text>
        </View>
        <Text style={{ fontSize: 13.5, fontWeight: "500", color: bt.muted }}>
          <Text style={{ fontWeight: "800", color: bt.dark }}>{count}</Text> · {share}%
        </Text>
      </View>
      <View style={{ height: 9, borderRadius: 5, backgroundColor: alpha(bt.hero, 0.07), overflow: "hidden" }}>
        <View style={{ width: `${pct(share)}%`, height: 9, borderRadius: 5, backgroundColor: tone.bar }} />
      </View>
      {note && !isDesktop ? <Text style={{ fontSize: 12, fontWeight: "500", color: bt.low, marginTop: 4 }}>{note}</Text> : null}
    </View>
  );
  const stacked = m.total > 0 ? (
    <>
      <View style={{ flexDirection: "row", height: isDesktop ? 14 : 12, borderRadius: 7, overflow: "hidden", gap: 2, marginTop: 18, marginBottom: 6 }}>
        {m.present > 0 ? <View style={{ flex: m.present, backgroundColor: TONE.present.bar }} /> : null}
        {m.od > 0 ? <View style={{ flex: m.od, backgroundColor: TONE.od.bar }} /> : null}
        {m.absent > 0 ? <View style={{ flex: m.absent, backgroundColor: TONE.absent.bar }} /> : null}
        {notMarked > 0 ? <View style={{ flex: notMarked, backgroundColor: bt.border }} /> : null}
      </View>
      {isDesktop ? <Text style={{ fontSize: 12, fontWeight: "500", color: bt.low, marginBottom: 6 }}>Present · On duty · Absent · Not marked yet</Text> : null}
    </>
  ) : null;

  const breakdown = (
    <View style={[card, { flex: isDesktop ? 3 : undefined, padding: isDesktop ? 22 : 18 }]}>
      <View style={{ flexDirection: "row", alignItems: "center", gap: 12 }}>
        <IconTile bg={bt.cardTint}><BarChart3 size={19} color={bt.primary} /></IconTile>
        <View style={{ flex: 1 }}>
          <Text style={{ fontSize: 16, fontWeight: "800", color: bt.dark }}>Attendance breakdown</Text>
          <Text style={{ fontSize: 12.5, fontWeight: "500", color: bt.muted }}>Share of {m.total} staff on this day</Text>
        </View>
        {loading ? <ActivityIndicator size="small" color={bt.primary} /> : null}
      </View>
      {m.total === 0 && !loading ? (
        <View style={{ paddingVertical: 32, alignItems: "center" }}>
          <View style={{ width: 52, height: 52, borderRadius: 17, backgroundColor: bt.cardTint, alignItems: "center", justifyContent: "center" }}>
            <CalendarDays size={22} color={bt.primary} />
          </View>
          <Text style={{ fontSize: 14, fontWeight: "800", color: bt.dark, marginTop: 10 }}>No attendance data for this day</Text>
          <Text style={{ fontSize: 12.5, fontWeight: "500", color: bt.muted, marginTop: 2 }}>Pick another date or clear the filters.</Text>
        </View>
      ) : (
        <>
          {stacked}
          {row("Present", null, m.present, m.presentPercentage, TONE.present)}
          {row("On duty (OD)", null, m.od, m.odPercentage, TONE.od)}
          {row("Permission", "can overlap Present", m.permissionCount, m.permissionPercentage, TONE.permission)}
          {row("Absent / unpaid", null, m.absent, m.absentPercentage, TONE.absent)}
          {notMarked > 0 ? (
            <View style={{ flexDirection: "row", alignItems: "flex-start", gap: 10, marginTop: 10, paddingVertical: 12, paddingHorizontal: 14, borderRadius: 14, backgroundColor: "#FEF2D9" }}>
              <AlertTriangle size={16} color="#9A6200" />
              <Text style={{ fontSize: 12.5, fontWeight: "600", color: "#7A4E00", flex: 1, lineHeight: 18 }}>
                <Text style={{ fontWeight: "800" }}>{notMarked} staff</Text> have no check-in, OD or absence recorded yet (absence is counted after 10:30 AM).
              </Text>
            </View>
          ) : null}
        </>
      )}
    </View>
  );

  // ---------- quick links ----------
  const links: { key: string; icon: any; color: string; title: string; short: string; sub: string; subShort: string; go: () => void }[] = [
    { key: "live", icon: Navigation, color: "#0D9488", title: "Live location tracking", short: "Live tracking", sub: "GPS routes of on-shift sales & WFH staff", subShort: "GPS routes of staff", go: () => navigation.navigate("LiveTracking") },
    { key: "daily", icon: ClipboardList, color: bt.primary, title: "Daily attendance", short: "Daily attendance", sub: "Who is in, late, absent or missing a check-out", subShort: "In, late, absent", go: () => navigation.navigate("AttendanceAuditTabs") },
    { key: "monthly", icon: CalendarDays, color: "#0891B2", title: "Monthly attendance", short: "Monthly attendance", sub: "Day-by-day register with monthly totals", subShort: "Register & totals", go: () => navigation.navigate("MonthlyAttendance") },
    { key: "holidays", icon: CalendarOff, color: "#EA580C", title: "Holidays", short: "Holidays", sub: "Announce or review company holidays", subShort: "Announce or review", go: () => navigation.navigate("AdminHolidays") },
  ];
  const goDeeper = (
    <View style={[card, { flex: isDesktop ? 2 : undefined, paddingVertical: isDesktop ? 8 : 16, paddingHorizontal: isDesktop ? 0 : 14 }]}>
      {isDesktop ? (
        <View style={{ flexDirection: "row", alignItems: "center", gap: 12, paddingHorizontal: 20, paddingTop: 14, paddingBottom: 10 }}>
          <IconTile bg={bt.cardTint}><ArrowRight size={19} color={bt.primary} /></IconTile>
          <View>
            <Text style={{ fontSize: 16, fontWeight: "800", color: bt.dark }}>Go deeper</Text>
            <Text style={{ fontSize: 12.5, fontWeight: "500", color: bt.muted }}>Open the detailed pages</Text>
          </View>
        </View>
      ) : (
        <View style={{ paddingHorizontal: 4, paddingBottom: 10 }}>
          <Text style={{ fontSize: 16, fontWeight: "800", color: bt.dark }}>Go deeper</Text>
          <Text style={{ fontSize: 12.5, fontWeight: "500", color: bt.muted }}>Open the detailed pages</Text>
        </View>
      )}
      <View style={isDesktop ? { gap: 8, paddingHorizontal: 14, paddingTop: 6, paddingBottom: 10 } : { flexDirection: "row", flexWrap: "wrap", gap: 8 }}>
        {links.map((l) => {
          const Icon = l.icon;
          return (
            <Pressable key={l.key} onPress={l.go} accessibilityRole="button" accessibilityLabel={l.title}
              style={(s: any) => [
                isDesktop
                  ? { flexDirection: "row" as const, alignItems: "center" as const, gap: 12, padding: 12, borderRadius: 16 }
                  : { flexGrow: 1, flexBasis: "45%", padding: 12, borderRadius: 16 },
                { backgroundColor: s.hovered || s.pressed ? bt.cardTint : bt.canvas },
                Platform.OS === "web" ? ({ transition: "background-color 140ms ease" } as any) : null,
              ]}>
              <View style={{ width: isDesktop ? 40 : 36, height: isDesktop ? 40 : 36, borderRadius: 12, backgroundColor: alpha(l.color, 0.13), alignItems: "center", justifyContent: "center" }}>
                <Icon size={isDesktop ? 18 : 17} color={l.color} />
              </View>
              <View style={{ flex: isDesktop ? 1 : undefined, marginTop: isDesktop ? 0 : 8 }}>
                <Text style={{ fontSize: isDesktop ? 14 : 13.5, fontWeight: "800", color: bt.dark }} numberOfLines={1}>{isDesktop ? l.title : l.short}</Text>
                <Text style={{ fontSize: isDesktop ? 12 : 11.5, fontWeight: "500", color: bt.muted }} numberOfLines={1}>{isDesktop ? l.sub : l.subShort}</Text>
              </View>
              {isDesktop ? (
                <View style={{ width: 30, height: 30, borderRadius: 15, backgroundColor: bt.card, alignItems: "center", justifyContent: "center" }}>
                  <ArrowRight size={14} color={l.color} strokeWidth={2.5} />
                </View>
              ) : null}
            </Pressable>
          );
        })}
      </View>
    </View>
  );

  return (
    <View>
      {figures}
      {filters}
      <View style={{ flexDirection: isDesktop ? "row" : "column", gap: isDesktop ? 20 : 16, alignItems: "stretch", marginTop: isDesktop ? 20 : 18 }}>
        {breakdown}
        {goDeeper}
      </View>
    </View>
  );
}
