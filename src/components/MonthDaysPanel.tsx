import React, { useCallback, useEffect, useMemo, useState } from "react";
import { View, TouchableOpacity, ActivityIndicator } from "react-native";
import { Text } from "./ui/AppText";
import { alpha, useBrand } from "../theme/brandTheme";
import { BASE_HOST } from "../constants/config";
import SourceBadge from "./SourceBadge";

/**
 * Day-by-day status of one employee's month: absent, week-offs, holidays, leave.
 * <MonthDaysPanel empId="F9003" month="2026-10" adminEmpId={String(UserSession.empId || "")} isDesktop={isDesktop} />
 */
const API = `${BASE_HOST}/api/payroll/month-days`;

interface Day {
  date: string; dayName: string; type: "WORKING" | "FIXED_OFF" | "HOLIDAY"; status: string; label: string;
  detail: string | null; in: string | null; out: string | null; netMinutes: number | null;
  lateMinutes: number | null; penaltyInr: number | null; edited: boolean; credit: number | null;
  /** breaks not ended in time with no automatic penalty: admin decides with Edit day */
  breakAlerts?: string[];
  /** where the punches came from: BIOMETRIC / PHONE (null = no punch); breaks with start / end source */
  inSource?: string | null;
  outSource?: string | null;
  breakSources?: { title: string; startSource: string; endSource: string; minutes?: number | null }[];
}
interface Week { from: string; to: string; requiredDays: number; workedDays: number; lopDays: number; approvedOffs: number; pendingOffs: number }
interface Data {
  empId: string; name: string; month: string; scheduleType: "FIXED" | "FLEXIBLE"; flexOffsPerWeek: number;
  fixedOffDays: string[]; judgedUpTo: string | null; counts: Record<string, number>; weeks: Week[];
  weekLopDays: number; ledger: Record<string, any> | null; days: Day[];
}

type Filter = "ALL" | "ABSENT" | "HALF" | "OFFS" | "HOLIDAY" | "LEAVE";
// Same grouping as the cards above: a half day is a worked day (counted under Present), never under Absent.
const FILTERS: { key: Filter; label: string; match: (s: string) => boolean }[] = [
  { key: "ALL", label: "All", match: () => true },
  { key: "ABSENT", label: "Absent", match: (s) => ["ABSENT", "NO_PUNCH"].includes(s) },
  { key: "HALF", label: "Half day", match: (s) => s === "HALF_DAY" },
  { key: "OFFS", label: "Week offs", match: (s) => ["FIXED_OFF", "FLEX_OFF", "FLEX_PENDING"].includes(s) },
  { key: "HOLIDAY", label: "Holidays", match: (s) => s === "HOLIDAY" },
  { key: "LEAVE", label: "Leave", match: (s) => s === "LEAVE" },
];

const COLOR: Record<string, { bg: string; fg: string }> = {
  PRESENT: { bg: "#E4F6EC", fg: "#1B7A4A" },
  HALF_DAY: { bg: "#FEF2D9", fg: "#9A6200" },
  ABSENT: { bg: "#FDE9E8", fg: "#C2352C" },
  NO_PUNCH: { bg: "#ffedd5", fg: "#9a3412" },
  OPEN_CHECKOUT: { bg: "#ffedd5", fg: "#9a3412" },
  HOLIDAY: { bg: "#e0e7ff", fg: "#3730a3" },
  FIXED_OFF: { bg: "#f1f5f9", fg: "#475569" },
  FLEX_OFF: { bg: "#ccfbf1", fg: "#115e59" },
  FLEX_PENDING: { bg: "#fef3c7", fg: "#92400e" },
  LEAVE: { bg: "#f3e8ff", fg: "#6b21a8" },
  NOT_JOINED: { bg: "#f1f5f9", fg: "#94a3b8" },
  TODAY: { bg: "#dbeafe", fg: "#1e40af" },
  UPCOMING: { bg: "#f8fafc", fg: "#94a3b8" },
};
const colorOf = (s: string) => COLOR[s] || { bg: "#f1f5f9", fg: "#475569" };

const hm = (m: number | null) => (m == null ? "" : `${Math.floor(m / 60)}h ${String(m % 60).padStart(2, "0")}m`);
const short = (iso: string) => iso.slice(8, 10) + "/" + iso.slice(5, 7);

export default function MonthDaysPanel({ empId, month, adminEmpId, isDesktop }: { empId: string; month: string; adminEmpId: string; isDesktop: boolean }) {
  const [data, setData] = useState<Data | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [filter, setFilter] = useState<Filter>("ALL");
  const t = useBrand();
  const line = alpha(t.hero, 0.07);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const url = `${API}?empId=${encodeURIComponent(empId)}&month=${encodeURIComponent(month)}&adminEmpId=${encodeURIComponent(adminEmpId)}`;
      const res = await fetch(url, { cache: "no-store" });
      const j = await res.json().catch(() => null);
      if (!res.ok) throw new Error(j?.message || j?.error || `Request failed (${res.status})`);
      setData(j as Data);
    } catch (e: any) {
      setData(null);
      setError(e.message || "Could not load the day-wise status");
    } finally {
      setLoading(false);
    }
  }, [empId, month, adminEmpId]);

  useEffect(() => { load(); }, [load]);

  const active = FILTERS.find((f) => f.key === filter)!;
  const shown = useMemo(() => (data ? data.days.filter((d) => active.match(d.status)) : []), [data, active]);
  const countFor = (f: (typeof FILTERS)[number]) =>
    data ? data.days.filter((d) => f.match(d.status)).length : 0;

  if (loading) return <View style={{ padding: 24, alignItems: "center" }}><ActivityIndicator color={t.primary} /></View>;
  if (error || !data) {
    return (
      <View style={{ padding: 16 }}>
        <Text style={{ color: "#C2352C", fontWeight: "600", marginBottom: 8 }}>{error || "No data"}</Text>
        <TouchableOpacity onPress={load}><Text style={{ color: t.primary, fontWeight: "700" }}>Try again</Text></TouchableOpacity>
      </View>
    );
  }

  const c = data.counts;
  const chips: { label: string; value: number; status: string }[] = [
    { label: "Present", value: (c.PRESENT || 0) + (c.HALF_DAY || 0), status: "PRESENT" },
    { label: "Absent", value: c.ABSENT || 0, status: "ABSENT" },
    { label: "No punch", value: c.NO_PUNCH || 0, status: "NO_PUNCH" },
    { label: "Week offs", value: (c.FIXED_OFF || 0) + (c.FLEX_OFF || 0), status: "FLEX_OFF" },
    { label: "Holidays", value: c.HOLIDAY || 0, status: "HOLIDAY" },
    { label: "Leave", value: c.LEAVE || 0, status: "LEAVE" },
  ];
  const flexible = data.scheduleType === "FLEXIBLE";

  return (
    <View style={{ padding: isDesktop ? 22 : 16 }}>
      <Text style={{ fontSize: 17, fontWeight: "800", color: t.dark }}>{data.name} · {data.empId}</Text>
      <Text style={{ fontSize: 13, fontWeight: "500", color: t.muted, marginTop: 2, marginBottom: 14 }}>
        {data.month} · {flexible ? `Flexible (${data.flexOffsPerWeek} off/week${data.fixedOffDays.length ? ", fixed " + data.fixedOffDays.join(", ") : ""})` : `Fixed off: ${data.fixedOffDays.join(", ") || "none"}`}
        {data.judgedUpTo ? ` · counted up to ${short(data.judgedUpTo)}` : ""}
      </Text>

      <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8, marginBottom: 14 }}>
        {chips.map((x) => (
          <View key={x.label} style={{ flexGrow: 1, flexBasis: isDesktop ? "14%" : "30%", backgroundColor: colorOf(x.status).bg, borderRadius: 14, paddingVertical: 10, paddingHorizontal: 12 }}>
            <Text style={{ color: colorOf(x.status).fg, fontSize: 20, fontWeight: "800" }}>{x.value}</Text>
            <Text style={{ color: colorOf(x.status).fg, fontSize: 12, fontWeight: "600" }}>{x.label}</Text>
          </View>
        ))}
      </View>

      {data.ledger ? (
        <Text style={{ color: t.muted, fontSize: 12.5, fontWeight: "500", marginBottom: 12, padding: 10, borderRadius: 12, backgroundColor: t.canvas }}>
          Ledger ({String(data.ledger.status)}): worked {String(data.ledger.worked_days)} · absent LOP {String(data.ledger.absent_lop_days)} · LOP {String(data.ledger.lop_days)} · adjusted LOP {String(data.ledger.adj_lop_days)}
        </Text>
      ) : null}

      <View style={{ flexDirection: "row", flexWrap: "wrap", marginBottom: 6 }}>
        {FILTERS.map((f) => {
          const on = f.key === filter;
          return (
            <TouchableOpacity key={f.key} onPress={() => setFilter(f.key)}
              style={{ height: 36, justifyContent: "center", paddingHorizontal: 14, borderRadius: 999, marginRight: 6, marginBottom: 8, borderWidth: 1,
                backgroundColor: on ? t.primary : t.card, borderColor: on ? t.primary : t.border }}>
              <Text style={{ color: on ? "#FFFFFF" : t.muted, fontWeight: "700", fontSize: 13 }}>{f.label} ({countFor(f)})</Text>
            </TouchableOpacity>
          );
        })}
      </View>

      {shown.length === 0 ? <Text style={{ color: t.low, fontWeight: "500", padding: 12 }}>Nothing in this list.</Text> : null}
      {shown.map((d) => {
        const col = colorOf(d.status);
        return (
          <View key={d.date} style={{ flexDirection: "row", alignItems: "center", paddingVertical: 11, borderBottomWidth: 1, borderBottomColor: line }}>
            <View style={{ width: 54, height: 48, borderRadius: 12, alignItems: "center", justifyContent: "center", backgroundColor: t.canvas, marginRight: 12 }}>
              <Text style={{ fontSize: 15, fontWeight: "800", color: t.dark }}>{d.date.slice(8, 10)}</Text>
              <Text style={{ fontSize: 11, fontWeight: "600", color: t.muted }}>{d.dayName}</Text>
            </View>
            <View style={{ backgroundColor: col.bg, borderRadius: 999, paddingVertical: 4, paddingHorizontal: 10, marginRight: 12, maxWidth: isDesktop ? 260 : 140 }}>
              <Text style={{ color: col.fg, fontWeight: "700", fontSize: 12 }}>{d.label}</Text>
            </View>
            <View style={{ flex: 1 }}>
              {d.in ? <Text style={{ fontSize: 13, fontWeight: "600", color: t.dark }}>{d.in} – {d.out || "—"}{d.netMinutes ? ` · ${hm(d.netMinutes)}` : ""}</Text> : null}
              {d.inSource || d.outSource ? (
                <View style={{ flexDirection: "row", alignItems: "center", gap: 4, marginTop: 2, flexWrap: "wrap" }}>
                  <Text style={{ fontSize: 10, color: "#64748b" }}>In</Text>
                  <SourceBadge source={d.inSource} compact />
                  {d.outSource ? (
                    <>
                      <Text style={{ fontSize: 10, color: "#64748b", marginLeft: 4 }}>Out</Text>
                      <SourceBadge source={d.outSource} compact />
                    </>
                  ) : null}
                </View>
              ) : null}
              {(d.breakSources || []).map((b, i) => (
                <View key={`b${i}`} style={{ flexDirection: "row", alignItems: "center", gap: 4, marginTop: 2, flexWrap: "wrap" }}>
                  <Text style={{ fontSize: 10, color: "#64748b" }}>{b.title}{b.minutes ? ` (${b.minutes} min)` : ""}</Text>
                  <SourceBadge source={b.startSource} compact />
                  <Text style={{ fontSize: 9, color: "#A6A2CE" }}>→</Text>
                  <SourceBadge source={b.endSource} compact />
                </View>
              ))}
              {d.lateMinutes ? <Text style={{ fontSize: 11, color: "#b45309" }}>Late {d.lateMinutes} min{d.penaltyInr ? ` · penalty ₹${d.penaltyInr}` : ""}</Text> : null}
              {d.detail ? <Text style={{ fontSize: 11, color: "#64748b" }}>{d.detail}</Text> : null}
              {d.edited ? <Text style={{ fontSize: 11.5, fontWeight: "600", color: t.primary }}>Edited by admin</Text> : null}
              {(d.breakAlerts || []).map((a, i) => (
                <Text key={i} style={{ fontSize: 11, color: "#b91c1c", fontWeight: "600" }}>⚠ {a} · add a penalty with Edit day if needed</Text>
              ))}
            </View>
          </View>
        );
      })}

      {flexible && data.weeks.length > 0 ? (
        <View style={{ marginTop: 18 }}>
          <Text style={{ fontSize: 12, fontWeight: "800", letterSpacing: 0.8, color: t.primary, marginBottom: 8 }}>WEEK BY WEEK (SAME RULE AS PAYROLL)</Text>
          <View style={{ flexDirection: "row", paddingVertical: 9, paddingHorizontal: 8, borderRadius: 10, backgroundColor: t.canvas }}>
            {["Week", "Needed", "Worked", "Offs", "LOP"].map((h, i) => (
              <Text key={h} style={{ flex: i === 0 ? 2 : 1, fontSize: 11, fontWeight: "700", letterSpacing: 0.5, color: t.muted }}>{h.toUpperCase()}</Text>
            ))}
          </View>
          {data.weeks.map((w) => (
            <View key={w.from} style={{ flexDirection: "row", paddingVertical: 9, paddingHorizontal: 8, borderBottomWidth: 1, borderBottomColor: line }}>
              <Text style={{ flex: 2, fontSize: 13, fontWeight: "500", color: t.dark }}>{short(w.from)} – {short(w.to)}</Text>
              <Text style={{ flex: 1, fontSize: 13, fontWeight: "500", color: t.dark }}>{w.requiredDays}</Text>
              <Text style={{ flex: 1, fontSize: 13, fontWeight: "500", color: t.dark }}>{w.workedDays}</Text>
              <Text style={{ flex: 1, fontSize: 13, fontWeight: "500", color: t.dark }}>{w.approvedOffs}{w.pendingOffs ? ` (+${w.pendingOffs} wait)` : ""}</Text>
              <Text style={{ flex: 1, fontSize: 12, fontWeight: "800", color: w.lopDays > 0 ? "#C2352C" : "#1B7A4A" }}>{w.lopDays}</Text>
            </View>
          ))}
          <Text style={{ marginTop: 8, fontSize: 13, fontWeight: "700", color: t.dark }}>Total LOP from weeks: {data.weekLopDays}</Text>
        </View>
      ) : null}
    </View>
  );
}