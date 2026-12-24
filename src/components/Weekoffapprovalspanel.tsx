import React, { useCallback, useEffect, useState } from "react";
import { View, Pressable, ActivityIndicator, Alert, Platform } from "react-native";
import { AlertTriangle, CalendarOff, Check, Info, RefreshCw, RotateCcw, X } from "lucide-react-native";
import { BASE_HOST } from "../constants/config";
import { Text } from "./ui/AppText";
import { alpha, useBrand } from "../theme/brandTheme";
import { finish, RADIUS } from "../theme/finish";

/**
 * Admin: approve or reject week-off requests.
 * The Admin Hub header holds the Waiting / Approved / Rejected tabs (WeekOffHeroTabs); this panel draws the list,
 * floating over the header. <WeekOffApprovalsPanel adminEmpId=… filter=… reloadKey=… onCount=… isDesktop />
 */
const API = `${BASE_HOST}/api/weekoff`;

export type WeekOffFilter = "PENDING" | "APPROVED" | "REJECTED";

interface Req {
  emp_id: string;
  full_name: string | null;
  department: string | null;
  off_date: string;
  dayName: string;
  status: WeekOffFilter;
  requested_at: string | null;
  allowedPerWeek: number;
  approvedThisWeek: number;
}

const RED = "#C2352C";
const AMBER = "#D69E2E";
const say = (t: string, m: string) => (Platform.OS === "web" ? window.alert(`${t}\n${m}`) : Alert.alert(t, m));
const LABEL: Record<WeekOffFilter, string> = { PENDING: "Waiting", APPROVED: "Approved", REJECTED: "Rejected" };
const MONTHS = ["JAN", "FEB", "MAR", "APR", "MAY", "JUN", "JUL", "AUG", "SEP", "OCT", "NOV", "DEC"];

// "2026-12-23" → { mon: "DEC", day: "23", full: "23 Dec 2026" }
const splitDate = (s: string) => {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(s || "");
  if (!m) return { mon: "", day: s, full: s };
  const mon = MONTHS[Number(m[2]) - 1] ?? "";
  return { mon, day: String(Number(m[3])), full: `${Number(m[3])} ${mon.charAt(0)}${mon.slice(1).toLowerCase()} ${m[1]}` };
};
const initials = (name: string) =>
  name.split(/\s+/).filter(Boolean).slice(0, 2).map((w) => w[0]?.toUpperCase()).join("") || "?";

/** Waiting / Approved / Rejected + Refresh, drawn on the Admin Hub header (white-glass style). */
export function WeekOffHeroTabs({
  filter,
  onFilterChange,
  count,
  loading,
  onRefresh,
  wide,
}: {
  filter: WeekOffFilter;
  onFilterChange: (f: WeekOffFilter) => void;
  count: number | null;
  loading: boolean;
  onRefresh: () => void;
  wide: boolean;
}) {
  const bt = useBrand();
  const glass = { borderWidth: 1, borderColor: "rgba(255,255,255,0.2)", backgroundColor: "rgba(255,255,255,0.10)" };
  return (
    <View style={{ flexDirection: "row", alignItems: "center", gap: 10, marginTop: wide ? 22 : 16 }}>
      <View style={[{ flexDirection: "row", gap: 4, padding: 4, borderRadius: 15, flex: wide ? undefined : 1 }, glass]}>
        {(["PENDING", "APPROVED", "REJECTED"] as const).map((k) => {
          const on = filter === k;
          return (
            <Pressable key={k} onPress={() => onFilterChange(k)} accessibilityRole="tab" accessibilityState={{ selected: on }}
              style={(s: any) => ({ flex: wide ? undefined : 1, height: 40, paddingHorizontal: wide ? 20 : 6, borderRadius: 11, flexDirection: "row",
                alignItems: "center", justifyContent: "center", gap: 6, backgroundColor: on ? "#FFFFFF" : s.hovered ? "rgba(255,255,255,0.12)" : "transparent" })}>
              <Text style={{ fontSize: wide ? 13.5 : 13, fontWeight: on ? "800" : "700", color: on ? bt.hero : "#FFFFFF" }} numberOfLines={1}>{LABEL[k]}</Text>
              {on && count != null ? (
                <View style={{ minWidth: 20, height: 20, paddingHorizontal: 6, borderRadius: 10, backgroundColor: alpha(bt.hero, 0.12), alignItems: "center", justifyContent: "center" }}>
                  <Text style={{ fontSize: 11, fontWeight: "800", color: bt.hero }}>{count}</Text>
                </View>
              ) : null}
            </Pressable>
          );
        })}
      </View>
      {wide ? <View style={{ flex: 1 }} /> : null}
      <Pressable onPress={onRefresh} disabled={loading} accessibilityRole="button" accessibilityLabel="Refresh"
        style={(s: any) => [{ height: 48, width: wide ? undefined : 48, paddingHorizontal: wide ? 16 : 0, borderRadius: 14, flexDirection: "row",
          alignItems: "center", justifyContent: "center", gap: 7 }, glass, s.hovered ? { backgroundColor: "rgba(255,255,255,0.18)" } : null]}>
        {loading ? <ActivityIndicator size="small" color="#FFFFFF" /> : <RefreshCw size={16} color="#FFFFFF" />}
        {wide ? <Text style={{ fontSize: 13.5, fontWeight: "700", color: "#FFFFFF" }}>Refresh</Text> : null}
      </Pressable>
    </View>
  );
}

export default function WeekOffApprovalsPanel({
  adminEmpId,
  isDesktop,
  filter = "PENDING",
  reloadKey = 0,
  onCount,
  onLoading,
  floatTop = 0,
}: {
  adminEmpId: string;
  isDesktop: boolean;
  filter?: WeekOffFilter;
  /** bump to load again (header Refresh) */
  reloadKey?: number;
  onCount?: (n: number | null) => void;
  onLoading?: (b: boolean) => void;
  /** how far the list card reaches up over the header */
  floatTop?: number;
}) {
  const bt = useBrand();
  const f = finish(bt);
  const [rows, setRows] = useState<Req[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [busyKey, setBusyKey] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    onLoading?.(true);
    setError(null);
    try {
      const res = await fetch(`${API}/requests?adminEmpId=${encodeURIComponent(adminEmpId)}&status=${filter}`, { cache: "no-store" });
      const j = await res.json().catch(() => null);
      if (!res.ok) throw new Error(j?.error || `Request failed (${res.status})`);
      const list = Array.isArray(j) ? j : [];
      setRows(list);
      onCount?.(list.length);
    } catch (e: any) {
      setRows([]);
      onCount?.(null);
      setError(e.message || "Could not load the requests");
    } finally {
      setLoading(false);
      onLoading?.(false);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [adminEmpId, filter]);

  useEffect(() => { load(); }, [load, reloadKey]);

  const decide = async (r: Req, action: "APPROVE" | "REJECT" | "REVOKE") => {
    const key = `${r.emp_id}|${r.off_date}`;
    setBusyKey(key);
    try {
      const res = await fetch(`${API}/decide`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ adminEmpId, empId: r.emp_id, date: r.off_date, action }),
      });
      const j = await res.json().catch(() => ({}));
      if (!res.ok) say("Week off", j?.error || "Could not save. Please try again.");
      else await load();
    } catch {
      say("Week off", "No connection. Please try again.");
    } finally {
      setBusyKey(null);
    }
  };

  const ask = (r: Req, action: "APPROVE" | "REJECT" | "REVOKE") => {
    const verb = action === "APPROVE" ? "Approve" : action === "REJECT" ? "Reject" : "Revoke";
    const msg = `${verb} ${r.full_name || r.emp_id}'s week off on ${r.dayName} ${r.off_date}?`;
    if (Platform.OS === "web") { if (window.confirm(msg)) decide(r, action); return; }
    Alert.alert(`${verb} week off`, msg, [{ text: "Cancel", style: "cancel" }, { text: verb, onPress: () => decide(r, action) }]);
  };

  // ---------- small pieces ----------
  const avatar = (r: Req, size: number) => (
    <View style={{ width: size, height: size, borderRadius: size * 0.36, backgroundColor: bt.cardTint, alignItems: "center", justifyContent: "center" }}>
      <Text style={{ fontSize: size * 0.36, fontWeight: "800", color: bt.primary }}>{initials(r.full_name || r.emp_id)}</Text>
    </View>
  );
  const dateTile = (r: Req, size: number) => {
    const d = splitDate(r.off_date);
    return (
      <View style={{ width: size, height: size, borderRadius: 13, backgroundColor: bt.cardTint, borderWidth: 1, borderColor: alpha(bt.primary, 0.18), alignItems: "center", justifyContent: "center" }}>
        <Text style={{ fontSize: 9.5, fontWeight: "800", letterSpacing: 0.6, color: bt.primary }}>{d.mon}</Text>
        <Text style={{ fontSize: size * 0.36, fontWeight: "800", color: bt.dark, marginTop: -1 }}>{d.day}</Text>
      </View>
    );
  };
  const weekBar = (r: Req, short: boolean) => {
    const full = r.approvedThisWeek >= r.allowedPerWeek;
    const share = r.allowedPerWeek > 0 ? Math.min(100, (r.approvedThisWeek / r.allowedPerWeek) * 100) : 100;
    return (
      <View style={{ gap: 5 }}>
        <Text style={{ fontSize: 12.5, fontWeight: "600", color: full ? "#9A6200" : bt.muted }} numberOfLines={1}>
          <Text style={{ fontWeight: "800", color: full ? "#9A6200" : bt.dark }}>{r.approvedThisWeek} of {r.allowedPerWeek}</Text>
          {short ? " this week" : " approved"}
        </Text>
        <View style={{ height: 6, borderRadius: 3, backgroundColor: alpha(bt.hero, 0.08), overflow: "hidden", width: short ? "100%" : 120 }}>
          <View style={{ width: `${share}%`, height: 6, borderRadius: 3, backgroundColor: full ? AMBER : bt.primary }} />
        </View>
      </View>
    );
  };
  const btn = (label: string, kind: "reject" | "approve" | "locked" | "revoke", onPress: () => void, busy: boolean, grow: boolean) => {
    const filled = kind === "approve";
    const locked = kind === "locked";
    const Icon = kind === "approve" ? Check : kind === "reject" ? X : kind === "revoke" ? RotateCcw : null;
    const fg = filled ? "#FFFFFF" : locked ? bt.low : RED;
    return (
      <Pressable onPress={onPress} disabled={busy || locked} accessibilityRole="button" accessibilityLabel={label}
        style={(s: any) => [{
          flex: grow ? 1 : undefined, height: 40, paddingHorizontal: 16, borderRadius: 12, flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 6,
          borderWidth: filled ? 0 : 1,
          borderColor: locked ? f.hairline : alpha(RED, 0.35),
          backgroundColor: filled ? bt.primary : locked ? bt.canvas : s.hovered ? alpha(RED, 0.06) : bt.card,
          opacity: busy ? 0.7 : 1,
        }, filled ? f.primaryGlow : null]}>
        {busy && (filled || kind === "revoke") ? <ActivityIndicator size="small" color={fg} /> : Icon ? <Icon size={15} color={fg} strokeWidth={2.6} /> : null}
        <Text style={{ fontSize: 13, fontWeight: "800", color: fg }}>{label}</Text>
      </Pressable>
    );
  };
  const actions = (r: Req, grow: boolean) => {
    const key = `${r.emp_id}|${r.off_date}`;
    const busy = busyKey === key;
    const limitReached = r.approvedThisWeek >= r.allowedPerWeek;
    if (filter === "PENDING") {
      return (
        <View style={{ flexDirection: "row", gap: 8, justifyContent: "flex-end" }}>
          {btn("Reject", "reject", () => ask(r, "REJECT"), busy, grow)}
          {limitReached ? btn("Limit reached", "locked", () => {}, busy, grow) : btn("Approve", "approve", () => ask(r, "APPROVE"), busy, grow)}
        </View>
      );
    }
    if (filter === "APPROVED") return <View style={{ flexDirection: "row", justifyContent: "flex-end" }}>{btn("Revoke", "revoke", () => ask(r, "REVOKE"), busy, grow)}</View>;
    return (
      <View style={{ alignSelf: grow ? "flex-start" : "flex-end", paddingHorizontal: 10, paddingVertical: 5, borderRadius: 999, backgroundColor: alpha(RED, 0.08) }}>
        <Text style={{ fontSize: 12, fontWeight: "800", color: RED }}>Rejected</Text>
      </View>
    );
  };

  // ---------- states ----------
  const stateBox = (icon: React.ReactNode, title: string, sub: string, action?: React.ReactNode) => (
    <View style={{ alignItems: "center", paddingVertical: 40, paddingHorizontal: 20 }}>
      {icon}
      <Text style={{ fontSize: 15, fontWeight: "800", color: bt.dark, marginTop: 12, textAlign: "center" }}>{title}</Text>
      <Text style={{ fontSize: 12.5, fontWeight: "500", color: bt.muted, marginTop: 3, textAlign: "center" }}>{sub}</Text>
      {action}
    </View>
  );
  const iconCircle = (node: React.ReactNode, bg: string) => (
    <View style={{ width: 56, height: 56, borderRadius: 18, backgroundColor: bg, alignItems: "center", justifyContent: "center" }}>{node}</View>
  );

  let body: React.ReactNode;
  if (loading && rows.length === 0) {
    body = <View style={{ paddingVertical: 44 }}><ActivityIndicator color={bt.primary} /></View>;
  } else if (error) {
    body = stateBox(
      iconCircle(<AlertTriangle size={24} color={RED} />, alpha(RED, 0.08)),
      "Could not load the requests",
      error,
      <Pressable onPress={load} accessibilityRole="button" style={[{ marginTop: 14, height: 40, paddingHorizontal: 20, borderRadius: 12, backgroundColor: bt.primary, alignItems: "center", justifyContent: "center" }, f.primaryGlow]}>
        <Text style={{ fontSize: 13, fontWeight: "800", color: "#FFFFFF" }}>Try again</Text>
      </Pressable>,
    );
  } else if (rows.length === 0) {
    body = stateBox(
      iconCircle(<CalendarOff size={24} color={bt.primary} />, bt.cardTint),
      `No ${LABEL[filter].toLowerCase()} requests`,
      filter === "PENDING" ? "You are all caught up. New week-off requests will show here." : "Nothing to show in this list yet.",
    );
  } else if (isDesktop) {
    const col = { emp: 2.4, day: 2, week: 1.5, asked: 1.4, act: 2.1 };
    const th = (label: string, flex: number, right?: boolean) => (
      <Text style={{ flex, fontSize: 11, fontWeight: "700", letterSpacing: 0.7, color: bt.muted, textAlign: right ? "right" : "left" }}>{label}</Text>
    );
    body = (
      <View>
        <View style={{ flexDirection: "row", alignItems: "center", paddingHorizontal: 22, paddingVertical: 11, backgroundColor: bt.canvas, borderTopWidth: 1, borderBottomWidth: 1, borderColor: f.hairline, gap: 16 }}>
          {th("EMPLOYEE", col.emp)}
          {th("WEEK-OFF DAY", col.day)}
          {th("THIS WEEK", col.week)}
          {th("ASKED", col.asked)}
          {th(filter === "REJECTED" ? "STATUS" : "DECISION", col.act, true)}
        </View>
        {rows.map((r, i) => {
          const d = splitDate(r.off_date);
          return (
            <View key={`${r.emp_id}|${r.off_date}`}
              style={{ flexDirection: "row", alignItems: "center", gap: 16, paddingHorizontal: 22, paddingVertical: 14, borderBottomWidth: i === rows.length - 1 ? 0 : 1, borderColor: f.hairline }}>
              <View style={{ flex: col.emp, flexDirection: "row", alignItems: "center", gap: 12, minWidth: 0 }}>
                {avatar(r, 40)}
                <View style={{ flex: 1, minWidth: 0 }}>
                  <Text style={{ fontSize: 14, fontWeight: "800", color: bt.dark }} numberOfLines={1}>{r.full_name || r.emp_id}</Text>
                  <Text style={{ fontSize: 12, fontWeight: "500", color: bt.muted }} numberOfLines={1}>{r.emp_id}{r.department ? ` · ${r.department}` : ""}</Text>
                </View>
              </View>
              <View style={{ flex: col.day, flexDirection: "row", alignItems: "center", gap: 12, minWidth: 0 }}>
                {dateTile(r, 44)}
                <View style={{ flex: 1, minWidth: 0 }}>
                  <Text style={{ fontSize: 13.5, fontWeight: "800", color: bt.dark }} numberOfLines={1}>{r.dayName}</Text>
                  <Text style={{ fontSize: 12, fontWeight: "500", color: bt.muted }} numberOfLines={1}>{d.full}</Text>
                </View>
              </View>
              <View style={{ flex: col.week }}>{weekBar(r, false)}</View>
              <Text style={{ flex: col.asked, fontSize: 12.5, fontWeight: "500", color: bt.muted }} numberOfLines={2}>{r.requested_at || "—"}</Text>
              <View style={{ flex: col.act }}>{actions(r, false)}</View>
            </View>
          );
        })}
      </View>
    );
  } else {
    body = (
      <View style={{ paddingHorizontal: 12, paddingBottom: 12, gap: 10 }}>
        {rows.map((r) => {
          const d = splitDate(r.off_date);
          return (
            <View key={`${r.emp_id}|${r.off_date}`} style={{ borderRadius: 18, borderWidth: 1, borderColor: f.hairline, backgroundColor: bt.canvas, padding: 14, gap: 12 }}>
              <View style={{ flexDirection: "row", alignItems: "center", gap: 12 }}>
                {avatar(r, 42)}
                <View style={{ flex: 1, minWidth: 0 }}>
                  <Text style={{ fontSize: 14.5, fontWeight: "800", color: bt.dark }} numberOfLines={1}>{r.full_name || r.emp_id}</Text>
                  <Text style={{ fontSize: 12, fontWeight: "500", color: bt.muted }} numberOfLines={1}>{r.emp_id}{r.department ? ` · ${r.department}` : ""}</Text>
                </View>
                {dateTile(r, 46)}
              </View>
              <View style={{ flexDirection: "row", alignItems: "flex-end", gap: 12 }}>
                <View style={{ flex: 1 }}>{weekBar(r, true)}</View>
                <Text style={{ fontSize: 12, fontWeight: "500", color: bt.muted, textAlign: "right", flexShrink: 1 }} numberOfLines={2}>
                  {r.dayName} · {d.full}{r.requested_at ? `\nAsked ${r.requested_at}` : ""}
                </Text>
              </View>
              {actions(r, true)}
            </View>
          );
        })}
      </View>
    );
  }

  const n = rows.length;
  return (
    <View style={[{ marginTop: floatTop, backgroundColor: bt.card, borderRadius: RADIUS.card, overflow: "hidden" }, f.float]}>
      <View style={{ flexDirection: "row", alignItems: "center", gap: 12, paddingHorizontal: isDesktop ? 22 : 16, paddingTop: isDesktop ? 20 : 16, paddingBottom: isDesktop ? 16 : 12 }}>
        <View style={{ width: 42, height: 42, borderRadius: 14, backgroundColor: bt.cardTint, alignItems: "center", justifyContent: "center" }}>
          <CalendarOff size={20} color={bt.primary} />
        </View>
        <View style={{ flex: 1, minWidth: 0 }}>
          <Text style={{ fontSize: isDesktop ? 17 : 16, fontWeight: "800", color: bt.dark }} numberOfLines={1}>
            {filter === "PENDING" ? "Waiting for you" : `${LABEL[filter]} requests`}
            {!loading && !error ? <Text style={{ fontWeight: "600", color: bt.muted }}> · {n} {n === 1 ? "request" : "requests"}</Text> : null}
          </Text>
          <Text style={{ fontSize: 12.5, fontWeight: "500", color: bt.muted }} numberOfLines={1}>Flexible week-offs asked by your team</Text>
        </View>
        {loading && rows.length > 0 ? <ActivityIndicator size="small" color={bt.primary} /> : null}
      </View>
      {filter === "PENDING" && n > 0 ? (
        <View style={{ flexDirection: "row", alignItems: "flex-start", gap: 8, marginHorizontal: isDesktop ? 22 : 12, marginBottom: 14, paddingVertical: 10, paddingHorizontal: 12, borderRadius: 12, backgroundColor: alpha(bt.primary, 0.06) }}>
          <Info size={15} color={bt.primary} />
          <Text style={{ flex: 1, fontSize: 12.5, fontWeight: "500", color: bt.muted, lineHeight: 18 }}>
            Approve is locked when the person already used this week's week-offs.
          </Text>
        </View>
      ) : null}
      {body}
    </View>
  );
}
