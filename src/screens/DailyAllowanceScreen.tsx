import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { View, Pressable, TextInput, ActivityIndicator, Alert, Platform, ScrollView, Modal, KeyboardAvoidingView } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { LinearGradient } from "expo-linear-gradient";
import { Text } from "../components/ui/AppText";
import { alpha, useBrand } from "../theme/brandTheme";
import { finish, RADIUS } from "../theme/finish";
import { fontFamilyFor } from "../theme/fonts";
import { TAB_BAR_HEIGHT, useTabBarSpace } from "../hooks/useTabBarSpace";
import * as FileSystem from "expo-file-system/legacy";
import * as Sharing from "expo-sharing";
import {
  ChevronLeft, ChevronRight, Plus, RotateCw, Download, CheckCircle2, Trash2, Pencil, X, Search, History, Lock, Wallet,
  Layers, Receipt, Users, AlertTriangle, Info, Check, CalendarRange, UserX,
} from "lucide-react-native";
import ScreenContainer from "../components/ScreenContainer";
import CrossPlatformDatePicker from "../components/CrossPlatformDatePicker";
import { BASE_HOST } from "../constants/config";
import { authHeaders } from "../services/apiAuth";
import { UserSession } from "../services/UserSession";
import { useResponsive } from "../hooks/useResponsive";
import { C as BASE_C, to12h } from "../components/dailyAttendance/shared";

/** One row of /edit-log (who changed which day, from what to what). */
type HistRow = {
  id: number; empId: string; name?: string; date: string; action: "EDITED" | "REMOVED" | "RESET" | string;
  oldAmount?: number | string | null; newAmount?: number | string | null; reason?: string; by?: string; byName?: string; at: string;
};
const ACTION_LABEL: Record<string, string> = { EDITED: "Edited", REMOVED: "Removed", RESET: "Back to automatic" };

const API = `${BASE_HOST}/api/admin/allowances`;
const CUTOVER = "2026-11-01"; // the server checks the real date (allowance.cutover-date)

type Tab = "rules" | "report" | "statements";
type Staff = { empId: string; name: string; designation: string };
type Desig = { designation: string; count: number };
type Rule = {
  id: number; scope: "GROUP" | "INDIVIDUAL"; designation?: string; empId?: string; name?: string;
  fromDate: string; toDate: string; amountPerDay: number; note?: string; paidDays: number;
};
type ReportRow = {
  empId: string; name: string; designation: string; fullDays: number; halfDays: number; odDays: number;
  rate: string; total: number; unpaid: number; paid: number;
};
type Entry = {
  date: string; rate: number; pct: number; amount: number; reason: string; paid: boolean;
  edited?: boolean; editReason?: string | null; editedBy?: string | null; editedAt?: string | null;
  dayType?: string | null; noRule?: boolean;
};
/** /review: an off day the person punched in, with no allowance yet. */
type ReviewRow = { empId: string; name: string; designation: string; date: string; dayType: string; checkIn?: string | null; checkOut?: string | null };

// ---------------------------------------------------------------- helpers
const pad = (n: number) => String(n).padStart(2, "0");
const ymd = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const atLeastCutover = (s: string) => (s < CUTOVER ? CUTOVER : s);
const monthRange = (y: number, m: number): [string, string] => [atLeastCutover(ymd(new Date(y, m, 1))), ymd(new Date(y, m + 1, 0))];
const thisMonth = () => { const d = new Date(); return monthRange(d.getFullYear(), d.getMonth()); };
const inr = (v: any) => `₹${Number(v || 0).toLocaleString("en-IN", { minimumFractionDigits: 0, maximumFractionDigits: 2 })}`;
const rateText = (v: any) => {
  const s = String(v ?? "").trim();
  if (!s) return "—";
  if (!isNaN(Number(s))) return inr(s);
  const parts = s.split(/\s*-\s*/).map(Number);
  return parts.every((n) => !isNaN(n)) ? parts.map(inr).join(" – ") : s;
};
const toDate = (s: string) => new Date(s.slice(0, 10) + "T00:00:00");
const nice = (s?: string) => {
  if (!s) return "-";
  const d = toDate(s);
  return isNaN(d.getTime()) ? s : d.toLocaleDateString("en-IN", { day: "2-digit", month: "short", year: "numeric" });
};
const niceDay = (s: string) => {
  const d = toDate(s);
  return isNaN(d.getTime()) ? s : d.toLocaleDateString("en-IN", { weekday: "short", day: "2-digit", month: "short" });
};
const monthTitle = (s: string) => toDate(s).toLocaleDateString("en-IN", { month: "long", year: "numeric" });
/** "1 – 31 Dec 2026" for one month, else "01 Nov 2026 – 31 Dec 2026". */
const rangeLabel = (a: string, b: string) => {
  const x = toDate(a), y = toDate(b);
  if (isNaN(x.getTime()) || isNaN(y.getTime())) return `${a} – ${b}`;
  if (x.getFullYear() === y.getFullYear() && x.getMonth() === y.getMonth()) {
    return `${x.getDate()} – ${y.getDate()} ${y.toLocaleDateString("en-IN", { month: "short", year: "numeric" })}`;
  }
  return `${nice(a)} – ${nice(b)}`;
};
/** "2026-12-06 09:12:00" / "09:12:00" -> "09:12 AM" */
const timeOf = (v?: string | null) => {
  const m = String(v || "").match(/(\d{2}):(\d{2})/);
  return m ? to12h(`${m[1]}:${m[2]}`) : "";
};
const notify = (t: string, m: string) => (Platform.OS === "web" ? window.alert(`${t}\n\n${m}`) : Alert.alert(t, m));
const ask = (t: string, m: string, yes: string, onYes: () => void) => {
  if (Platform.OS === "web") { if (window.confirm(`${t}\n\n${m}`)) onYes(); }
  else Alert.alert(t, m, [{ text: "Cancel", style: "cancel" }, { text: yes, onPress: onYes }]);
};

async function call(url: string, init?: RequestInit) {
  const res = await fetch(url, { ...init, headers: { "Content-Type": "application/json", ...(init?.headers || {}) } });
  const j = await res.json().catch(() => ({}));
  if (!res.ok || j?.success === false) throw new Error(j?.message || `Request failed (${res.status})`);
  return j;
}

// ---------------------------------------------------------------- colours
// Status colours stay fixed (amber = to pay, green = paid ...); everything else follows the company theme.
const T = {
  amber: { fg: "#9A6200", bg: "#FEF2D9" },
  green: { fg: "#1B7A4A", bg: "#E4F6EC" },
  indigo: { fg: "#4F46E5", bg: "#EEF2FF" },
  orange: { fg: "#C2410C", bg: "#FFF1E6" },
  info: { fg: BASE_C.info, bg: BASE_C.infoSoft },
  slate: { fg: "#5B5F85", bg: "#EEF0F6" },
};
/** The page palette in the company theme (same keys as the old fixed palette). */
function useC() {
  const bt = useBrand();
  return useMemo(() => ({
    ...BASE_C,
    warn: T.amber.fg,
    primary: bt.primary,
    primaryDark: bt.primaryDark,
    primarySoft: bt.cardTint,
    ink: bt.dark,
    text: alpha(bt.dark, 0.82),
    muted: bt.muted,
    faint: bt.low,
    border: alpha(bt.hero, 0.08),
    borderStrong: bt.border,
    canvas: bt.canvas,
    row: alpha(bt.cardTint, 0.45),
    surface: bt.card,
  }), [bt]);
}
const AVATARS = [T.green, { fg: "#7C3AED", bg: "#F5F3FF" }, T.info, T.orange, T.indigo, { fg: "#BE185D", bg: "#FDF2F8" }];
const avatarTone = (id: string) => AVATARS[[...String(id || "")].reduce((a, c) => a + c.charCodeAt(0), 0) % AVATARS.length];
const initials = (n?: string) =>
  (n || "?").trim().split(/\s+/).slice(0, 2).map((w) => (w[0] || "").toUpperCase()).join("") || "?";

const rowStatus = (r: ReportRow) => {
  const paid = Number(r.paid) || 0, unpaid = Number(r.unpaid) || 0;
  if (unpaid > 0 && paid > 0) return { label: "Partly paid", ...T.amber };
  if (unpaid > 0) return { label: "To pay", ...T.amber };
  if (paid > 0) return { label: "✓ Paid", ...T.green };
  return { label: "Nothing yet", ...T.slate };
};
type RuleState = "ACTIVE" | "UPCOMING" | "ENDED";
const RULE_META: Record<RuleState, { label: string; fg: string; bg: string }> = {
  ACTIVE: { label: "Active", ...T.green },
  UPCOMING: { label: "Upcoming", ...T.info },
  ENDED: { label: "Ended", ...T.slate },
};

const webNoOutline: any = Platform.OS === "web" ? { outlineStyle: "none" } : null;

// ---------------------------------------------------------------- small pieces
// (outside the screen, so text boxes keep their focus while typing). All follow the company theme.
const Chip = ({ label, count, on, onPress, icon }: { label: string; count?: number; on: boolean; onPress: () => void; icon?: boolean }) => {
  const C = useC();
  const f = finish(useBrand());
  return (
    <Pressable onPress={onPress} accessibilityRole="button" accessibilityState={{ selected: on }}
      style={(s: any) => [{
        height: 34, paddingHorizontal: 14, borderRadius: 999, borderWidth: 1, flexDirection: "row", alignItems: "center", gap: 6,
        borderColor: on ? C.primary : s.hovered ? C.borderStrong : f.hairline, backgroundColor: on ? C.primary : s.hovered ? C.canvas : C.surface,
      }, on ? f.primaryGlow : null]}>
      {icon && on ? <Check size={12} color="#fff" strokeWidth={3} /> : null}
      <Text style={{ fontSize: 12.5, fontWeight: "700", color: on ? "#fff" : C.muted }}>{label}</Text>
      {count !== undefined ? (
        <View style={{ minWidth: 18, paddingHorizontal: 5, borderRadius: 999, backgroundColor: on ? "rgba(255,255,255,0.22)" : C.canvas, alignItems: "center" }}>
          <Text style={{ fontSize: 10.5, fontWeight: "800", color: on ? "#fff" : C.faint }}>{count}</Text>
        </View>
      ) : null}
    </Pressable>
  );
};

const IconBtn = ({ onPress, disabled, children, label, size = 38, tone }: {
  onPress: () => void; disabled?: boolean; children: React.ReactNode; label: string; size?: number; tone?: "danger";
}) => {
  const C = useC();
  return (
    <Pressable onPress={onPress} disabled={disabled} accessibilityLabel={label} accessibilityRole="button"
      style={(s: any) => ({
        width: size, height: size, borderRadius: Math.round(size * 0.32), borderWidth: 1, alignItems: "center", justifyContent: "center",
        borderColor: tone === "danger" ? "#FBD5D2" : C.borderStrong,
        backgroundColor: tone === "danger" ? "#FDF0EF" : s.hovered ? C.canvas : C.surface,
        opacity: disabled ? 0.4 : 1,
      })}>
      {children}
    </Pressable>
  );
};

const SmallBtn = ({ label, onPress, icon, tone = "primary", filled, busy }: {
  label: string; onPress: () => void; icon?: React.ReactNode; tone?: "primary" | "plain"; filled?: boolean; busy?: boolean;
}) => {
  const C = useC();
  const f = finish(useBrand());
  return (
    <Pressable onPress={onPress} disabled={busy} accessibilityRole="button"
      style={(s: any) => [{
        height: 32, paddingHorizontal: 12, borderRadius: 10, borderWidth: 1, flexDirection: "row", alignItems: "center", gap: 5,
        borderColor: filled ? C.primary : tone === "primary" ? alpha(C.primary, 0.22) : C.borderStrong,
        backgroundColor: filled ? (s.hovered ? C.primaryDark : C.primary) : tone === "primary" ? (s.hovered ? C.primarySoft : alpha(C.primarySoft, 0.5)) : s.hovered ? C.canvas : C.surface,
      }, filled ? f.primaryGlow : null]}>
      {busy ? <ActivityIndicator size="small" color={filled ? "#fff" : C.primary} /> : icon}
      <Text style={{ fontSize: 12, fontWeight: "700", color: filled ? "#fff" : tone === "primary" ? C.primary : C.ink }}>{label}</Text>
    </Pressable>
  );
};

const LinkBtn = ({ label, onPress, icon, onHero }: { label: string; onPress: () => void; icon?: React.ReactNode; onHero?: boolean }) => {
  const C = useC();
  return (
    <Pressable onPress={onPress} accessibilityRole="button" style={{ flexDirection: "row", alignItems: "center", gap: 4, paddingVertical: 4 }}>
      {icon}
      <Text style={{ fontSize: 12.5, fontWeight: "700", color: onHero ? "#FFFFFF" : C.primary, textDecorationLine: onHero ? "underline" : "none" }}>{label}</Text>
    </Pressable>
  );
};

const Avatar = ({ id, name, icon, size = 34 }: { id: string; name?: string; icon?: React.ReactNode; size?: number }) => {
  const t = avatarTone(id);
  return (
    <View style={{ width: size, height: size, borderRadius: Math.round(size * 0.34), backgroundColor: t.bg, alignItems: "center", justifyContent: "center" }}>
      {icon ?? <Text style={{ fontSize: size > 40 ? 15 : 11.5, fontWeight: "800", color: t.fg }}>{initials(name)}</Text>}
    </View>
  );
};

const Cap = ({ children, color }: { children: React.ReactNode; color?: string }) => {
  const C = useC();
  return <Text style={{ fontSize: 10.5, fontWeight: "700", color: color ?? C.muted, textTransform: "uppercase", letterSpacing: 0.6 }}>{children}</Text>;
};

/** Header cell / body cell of the flex tables. */
const Th = ({ w, children, right, center }: { w: number; children?: React.ReactNode; right?: boolean; center?: boolean }) => {
  const C = useC();
  return (
    <Text style={{ flex: w, fontSize: 10.5, fontWeight: "800", color: C.muted, textTransform: "uppercase", letterSpacing: 0.6, textAlign: right ? "right" : center ? "center" : "left" }} numberOfLines={1}>
      {children}
    </Text>
  );
};
const Td = ({ w, children, right, center, bold, color }: { w: number; children?: React.ReactNode; right?: boolean; center?: boolean; bold?: boolean; color?: string }) => {
  const C = useC();
  return (
    <Text style={{ flex: w, fontSize: 13, fontWeight: bold ? "800" : "500", color: color ?? (bold ? C.ink : C.text), textAlign: right ? "right" : center ? "center" : "left", fontVariant: ["tabular-nums"] }} numberOfLines={1}>
      {children}
    </Text>
  );
};

/** Small figure tile (canvas fill, label on top). */
const Stat = ({ label, value, color, compact }: { label: string; value: string | number; color?: string; compact?: boolean }) => {
  const C = useC();
  const f = finish(useBrand());
  return (
    <View style={{ flexGrow: 1, flexBasis: compact ? "22%" : 90, minWidth: compact ? 0 : 90, borderRadius: compact ? 13 : 15, paddingVertical: compact ? 8 : 10, paddingHorizontal: compact ? 10 : 14, borderWidth: 1, borderColor: f.hairline, backgroundColor: C.canvas }}>
      <Cap>{label}</Cap>
      <Text style={{ fontSize: compact ? 14 : 17, fontWeight: "800", color: color ?? C.ink, marginTop: 2, fontVariant: ["tabular-nums"] }} numberOfLines={1}>{value}</Text>
    </View>
  );
};

const Empty = ({ icon, title, text, action }: { icon: React.ReactNode; title: string; text: string; action?: React.ReactNode }) => {
  const C = useC();
  return (
    <View style={{ alignItems: "center", paddingVertical: 36, paddingHorizontal: 20 }}>
      <View style={{ width: 56, height: 56, borderRadius: 18, backgroundColor: C.primarySoft, alignItems: "center", justifyContent: "center", marginBottom: 12 }}>{icon}</View>
      <Text style={{ fontSize: 15.5, fontWeight: "800", color: C.ink, marginBottom: 4 }}>{title}</Text>
      <Text style={{ fontSize: 12.5, fontWeight: "500", color: C.muted, textAlign: "center", maxWidth: 420, marginBottom: action ? 14 : 0 }}>{text}</Text>
      {action}
    </View>
  );
};

const CardHead = ({ icon, title, right, sub }: { icon: React.ReactNode; title: string; right?: React.ReactNode; sub?: string }) => {
  const C = useC();
  return (
    <View style={{ flexDirection: "row", alignItems: "center", flexWrap: "wrap", gap: 12, paddingHorizontal: 18, paddingVertical: 16 }}>
      <View style={{ width: 40, height: 40, borderRadius: 13, backgroundColor: C.primarySoft, alignItems: "center", justifyContent: "center" }}>{icon}</View>
      <View style={{ flexShrink: 1 }}>
        <Text style={{ fontSize: 16, fontWeight: "800", color: C.ink }}>{title}</Text>
        {sub ? <Text style={{ fontSize: 12, fontWeight: "500", color: C.muted }}>{sub}</Text> : null}
      </View>
      <View style={{ flex: 1 }} />
      {right}
    </View>
  );
};

// ---- dialog building blocks (same props as the Daily Attendance ones, in the company theme)
const FieldLabel = ({ children }: { children: React.ReactNode }) => {
  const C = useC();
  return <Text style={{ fontSize: 11, fontWeight: "700", color: C.muted, textTransform: "uppercase", letterSpacing: 0.6, marginBottom: 6 }}>{children}</Text>;
};

const Pill = ({ label, fg, bg }: { label: string; fg: string; bg: string }) => (
  <View style={{ alignSelf: "flex-start", paddingHorizontal: 10, paddingVertical: 3, borderRadius: 999, backgroundColor: bg }}>
    <Text style={{ fontSize: 11.5, fontWeight: "700", color: fg }} numberOfLines={1}>{label}</Text>
  </View>
);

const Notice = ({ tone = "info", children }: { tone?: "info" | "warn" | "danger" | "success"; children: React.ReactNode }) => {
  const C = useC();
  const t = {
    info: [C.primarySoft, C.primary],
    warn: [T.amber.bg, T.amber.fg],
    danger: [C.dangerSoft, C.danger],
    success: [T.green.bg, T.green.fg],
  }[tone];
  return (
    <View style={{ backgroundColor: t[0], borderRadius: 14, paddingHorizontal: 14, paddingVertical: 11, marginBottom: 14 }}>
      <Text style={{ fontSize: 12, fontWeight: "600", color: t[1], lineHeight: 17 }}>{children}</Text>
    </View>
  );
};

const Button = ({ label, onPress, variant = "primary", disabled, busy, icon }: {
  label: string; onPress: () => void; variant?: "primary" | "secondary" | "danger" | "success"; disabled?: boolean; busy?: boolean; icon?: React.ReactNode;
}) => {
  const C = useC();
  const f = finish(useBrand());
  const off = disabled || busy;
  const bg = variant === "primary" ? C.primary : variant === "danger" ? C.danger : variant === "success" ? "#1F7A4D" : C.surface;
  const fg = variant === "secondary" ? C.ink : "#FFFFFF";
  return (
    <Pressable onPress={onPress} disabled={off} accessibilityRole="button"
      style={(s: any) => [{
        height: 42, paddingHorizontal: 16, borderRadius: 13, flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 7,
        backgroundColor: variant === "secondary" && s.hovered ? C.canvas : bg, borderWidth: 1, borderColor: variant === "secondary" ? C.borderStrong : bg,
        opacity: off ? 0.55 : s.pressed ? 0.85 : 1,
      }, variant === "primary" && !off ? f.primaryGlow : null]}>
      {busy ? <ActivityIndicator size="small" color={fg} /> : icon}
      <Text style={{ fontSize: 13.5, fontWeight: "700", color: fg }}>{label}</Text>
    </Pressable>
  );
};

const Segmented = ({ options, value, onChange, small }: {
  options: { key: string; label: string; count?: number }[]; value: string; onChange: (key: string) => void; small?: boolean;
}) => {
  const C = useC();
  const f = finish(useBrand());
  return (
    <View style={{ flexDirection: "row", backgroundColor: C.canvas, borderWidth: 1, borderColor: f.hairline, borderRadius: 13, padding: 3 }}>
      {options.map((o) => {
        const on = o.key === value;
        return (
          <Pressable key={o.key} onPress={() => onChange(o.key)} accessibilityRole="button" accessibilityState={{ selected: on }}
            style={[{ paddingHorizontal: small ? 11 : 14, height: small ? 30 : 36, borderRadius: 10, alignItems: "center", justifyContent: "center", flexDirection: "row", gap: 6,
              backgroundColor: on ? C.surface : "transparent" }, on ? f.raised : null]}>
            <Text style={{ fontSize: small ? 12 : 13, fontWeight: "700", color: on ? C.ink : C.muted }}>{o.label}</Text>
            {o.count !== undefined ? (
              <Text style={{ fontSize: 10.5, fontWeight: "800", color: on ? C.primary : C.faint }}>{o.count}</Text>
            ) : null}
          </Pressable>
        );
      })}
    </View>
  );
};

/** Centered dialog: title bar, scrolling body, footer. */
const Dialog = ({ visible, title, subtitle, onClose, footer, width = 560, children }: {
  visible: boolean; title: string; subtitle?: string; onClose: () => void; footer?: React.ReactNode; width?: number; children: React.ReactNode;
}) => {
  const C = useC();
  const bt = useBrand();
  const f = finish(bt);
  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={onClose}>
      <KeyboardAvoidingView behavior={Platform.OS === "ios" ? "padding" : undefined}
        style={{ flex: 1, backgroundColor: alpha(bt.heroDeep, 0.5), alignItems: "center", justifyContent: "center", padding: 16 }}>
        <View nativeID="paycore-themed" style={[{ width: "100%", maxWidth: width, maxHeight: "92%", backgroundColor: C.surface, borderRadius: RADIUS.card, overflow: "hidden" }, f.float]}>
          <View style={{ flexDirection: "row", alignItems: "flex-start", justifyContent: "space-between", paddingHorizontal: 22, paddingTop: 20, paddingBottom: 14, borderBottomWidth: 1, borderBottomColor: C.border }}>
            <View style={{ flexShrink: 1, paddingRight: 12 }}>
              <Text style={{ fontSize: 18, fontWeight: "800", color: C.ink, letterSpacing: -0.2 }}>{title}</Text>
              {subtitle ? <Text style={{ fontSize: 12.5, fontWeight: "500", color: C.muted, marginTop: 2 }}>{subtitle}</Text> : null}
            </View>
            <Pressable onPress={onClose} accessibilityLabel="Close"
              style={(s: any) => ({ width: 36, height: 36, borderRadius: 12, backgroundColor: s.hovered ? C.primarySoft : C.canvas, alignItems: "center", justifyContent: "center" })}>
              <X size={17} color={C.ink} />
            </Pressable>
          </View>
          <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={{ padding: 22 }}>{children}</ScrollView>
          {footer ? (
            <View style={{ flexDirection: "row", flexWrap: "wrap", justifyContent: "flex-end", gap: 8, paddingHorizontal: 22, paddingVertical: 14, borderTopWidth: 1, borderTopColor: C.border, backgroundColor: C.canvas }}>
              {footer}
            </View>
          ) : null}
        </View>
      </KeyboardAvoidingView>
    </Modal>
  );
};


// Admin: daily allowance for sales staff (rules by designation / person and date range, report, mark as paid).
// Separate from salary and payslip. Present / OD = 100 %, half day = 50 %, permission <= 1 hr = present.
export default function DailyAllowanceScreen({ navigation }: { navigation?: any }) {
  const { isWebDesktop, width } = useResponsive();
  const wide = isWebDesktop || width >= 1000; // tables instead of cards
  const bt = useBrand();
  const f = finish(bt);
  const C = useC();
  const tabSpace = useTabBarSpace();
  const card = [{ backgroundColor: bt.card, borderRadius: RADIUS.card }, f.card] as any;
  const inputBox = {
    height: 44, borderWidth: 1, borderColor: bt.border, borderRadius: 13, backgroundColor: bt.card,
    flexDirection: "row", alignItems: "center", paddingHorizontal: 13, gap: 8,
  } as const;
  const inputText = { flex: 1, height: 42, fontSize: 13.5, fontWeight: "600", color: bt.dark, fontFamily: fontFamilyFor(bt.font, "600"), ...webNoOutline } as const;
  // white-on-glass controls inside the gradient header
  const glass = { borderWidth: 1, borderColor: "rgba(255,255,255,0.2)", backgroundColor: "rgba(255,255,255,0.10)" };
  const glassBtn = (s: any) => [
    { height: 44, borderRadius: 14, paddingHorizontal: 14, flexDirection: "row" as const, alignItems: "center" as const, justifyContent: "center" as const, gap: 7 },
    glass,
    s?.hovered ? { backgroundColor: "rgba(255,255,255,0.18)" } : null,
  ];
  const onHeroText = { fontSize: 13.5, fontWeight: "700" as const, color: "#FFFFFF" };
  const adminEmpId = String(UserSession.empId || "");
  const q = `adminEmpId=${encodeURIComponent(adminEmpId)}`;
  const goBack = () => (navigation?.canGoBack?.() ? navigation.goBack() : navigation?.navigate("SalaryView"));
  const [tab, setTab] = useState<Tab>("report");
  const today = ymd(new Date());

  // ---- small "done" message at the bottom (errors still use an alert)
  const [toast, setToast] = useState<string | null>(null);
  const toastTimer = useRef<any>(null);
  const done = (m: string) => {
    setToast(m);
    clearTimeout(toastTimer.current);
    toastTimer.current = setTimeout(() => setToast(null), 3500);
  };
  useEffect(() => () => clearTimeout(toastTimer.current), []);

  const [staff, setStaff] = useState<Staff[]>([]);
  const [desigs, setDesigs] = useState<Desig[]>([]);

  // ---- rules
  const [rules, setRules] = useState<Rule[]>([]);
  const [rulesLoading, setRulesLoading] = useState(false);
  const [ruleFilter, setRuleFilter] = useState<"ALL" | RuleState>("ALL");
  const [ruleSearch, setRuleSearch] = useState("");
  const [ruleOpen, setRuleOpen] = useState(false); // new rule dialog
  const [scope, setScope] = useState<"GROUP" | "INDIVIDUAL">("GROUP");
  const [rFrom, setRFrom] = useState(thisMonth()[0]);
  const [rTo, setRTo] = useState(thisMonth()[1]);
  const [pickedDesigs, setPickedDesigs] = useState<string[]>([]);
  const [pickedEmp, setPickedEmp] = useState<Staff | null>(null);
  const [empSearch, setEmpSearch] = useState("");
  const [empGroup, setEmpGroup] = useState("ALL");
  const [amount, setAmount] = useState("");
  const [note, setNote] = useState("");
  const [saving, setSaving] = useState(false);
  const [edit, setEdit] = useState<Rule | null>(null);
  const [editFrom, setEditFrom] = useState("");
  const [editTo, setEditTo] = useState("");
  const [editAmount, setEditAmount] = useState("");
  const [editNote, setEditNote] = useState("");

  // ---- report: one month at a time (a custom range when needed)
  const [from, setFrom] = useState(thisMonth()[0]);
  const [to, setTo] = useState(thisMonth()[1]);
  const [custom, setCustom] = useState(false);
  const [fDesig, setFDesig] = useState("ALL");
  const [paidFilter, setPaidFilter] = useState<"ALL" | "UNPAID" | "PAID">("ALL");
  const [search, setSearch] = useState("");
  const [appliedQ, setAppliedQ] = useState("");
  const [editedOnly, setEditedOnly] = useState(false);
  useEffect(() => {
    const t = setTimeout(() => setAppliedQ(search.trim()), 400);
    return () => clearTimeout(t);
  }, [search]);
  const stepMonth = (delta: number) => {
    const base = toDate(from);
    const [a, b] = monthRange(base.getFullYear(), base.getMonth() + delta);
    setCustom(false); setFrom(a); setTo(b);
  };
  const canPrev = from.slice(0, 7) > CUTOVER.slice(0, 7);
  const canNext = from.slice(0, 7) < today.slice(0, 7);
  const filtersActive = fDesig !== "ALL" || paidFilter !== "ALL" || !!search.trim() || editedOnly;
  const clearFilters = () => { setFDesig("ALL"); setPaidFilter("ALL"); setSearch(""); setAppliedQ(""); setEditedOnly(false); };
  const filterQs = () =>
    `from=${from}&to=${to}&paid=${paidFilter}` +
    (fDesig !== "ALL" ? `&designation=${encodeURIComponent(fDesig)}` : "") +
    (appliedQ ? `&q=${encodeURIComponent(appliedQ)}` : "") +
    (editedOnly ? "&edited=true" : "");
  const [report, setReport] = useState<{ total: number; unpaid: number; rows: ReportRow[]; lastCalculatedDay?: string } | null>(null);
  const [repLoading, setRepLoading] = useState(false);
  const [calc, setCalc] = useState<"idle" | "running" | "done" | "failed">("idle");
  const [review, setReview] = useState<ReviewRow[]>([]);
  const [reviewAll, setReviewAll] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);
  const [statements, setStatements] = useState<any[]>([]);

  // ---- employee panel (day by day + edit)
  const [person, setPerson] = useState<ReportRow | null>(null);
  const [days, setDays] = useState<Entry[]>([]);
  const [daysLoading, setDaysLoading] = useState(false);
  const [dayFilter, setDayFilter] = useState<"ALL" | "WITH" | "ZERO" | "EDITED">("ALL");
  const [editing, setEditing] = useState<string | null>(null); // date being edited
  const [edAmount, setEdAmount] = useState("");
  const [edReason, setEdReason] = useState("");

  // ---- pay
  const [payOpen, setPayOpen] = useState(false);
  const [payDesig, setPayDesig] = useState("ALL");
  const [payData, setPayData] = useState<{ unpaid: number; rows: ReportRow[] } | null>(null);
  const [payLoading, setPayLoading] = useState(false);

  // ---- edit history
  const [hist, setHist] = useState<{ title: string; rows: HistRow[] } | null>(null);
  const [histLoading, setHistLoading] = useState(false);
  const openHistory = async (empId?: string, name?: string) => {
    setHist({ title: empId ? `${name || empId} (${empId})` : "All sales staff", rows: [] });
    setHistLoading(true);
    try {
      const qs = `from=${from}&to=${to}` + (empId ? `&empId=${encodeURIComponent(empId)}` : appliedQ ? `&q=${encodeURIComponent(appliedQ)}` : "");
      const r = await call(`${API}/edit-log?${qs}`);
      setHist((h) => (h ? { ...h, rows: Array.isArray(r?.rows) ? r.rows : [] } : h));
    } catch (e: any) {
      notify("Could not load the edit history", e.message);
      setHist(null);
    } finally {
      setHistLoading(false);
    }
  };

  // ---------------------------------------------------------------- loading
  const loadBase = useCallback(async () => {
    try {
      const [s, d] = await Promise.all([call(`${API}/sales-staff`), call(`${API}/designations`)]);
      setStaff(Array.isArray(s) ? s : []);
      setDesigs(Array.isArray(d) ? d : []);
    } catch (e: any) {
      notify("Could not load the sales staff", e.message);
    }
  }, []);

  const loadRules = useCallback(async () => {
    setRulesLoading(true);
    try {
      const r = await call(`${API}/rules`);
      setRules(Array.isArray(r) ? r : []);
    } catch (e: any) {
      notify("Could not load the rules", e.message);
    } finally {
      setRulesLoading(false);
    }
  }, []);

  // latest request ids: when the month / person changes quickly, a slower older answer is dropped
  const reportSeq = useRef(0);
  const reviewSeq = useRef(0);
  const daysSeq = useRef(0);

  const loadReport = useCallback(async () => {
    const my = ++reportSeq.current;
    setRepLoading(true);
    try {
      const r = await call(`${API}/report?${filterQs()}`);
      if (my === reportSeq.current) setReport(r);
    } catch (e: any) {
      if (my === reportSeq.current) notify("Could not load the report", e.message);
    } finally {
      if (my === reportSeq.current) setRepLoading(false);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [from, to, paidFilter, fDesig, appliedQ, editedOnly]);

  // an older server has no /review: the box simply stays empty
  const loadReview = useCallback(async () => {
    const my = ++reviewSeq.current;
    try {
      const r = await call(`${API}/review?from=${from}&to=${to}`);
      if (my === reviewSeq.current) setReview(Array.isArray(r) ? r : []);
    } catch {
      if (my === reviewSeq.current) setReview([]);
    }
  }, [from, to]);

  const loadStatements = useCallback(async () => {
    try {
      const s = await call(`${API}/statements`);
      setStatements(Array.isArray(s) ? s : []);
    } catch (e: any) {
      notify("Could not load the statements", e.message);
    }
  }, []);

  /** Brings the unpaid days of the range up to date (paid days and admin edits are kept by the server). */
  const recalcNow = useCallback(async (silent: boolean) => {
    setCalc("running");
    try {
      const j = await call(`${API}/recalculate`, { method: "POST", body: JSON.stringify({ fromDate: from, toDate: to }) });
      setCalc("done");
      if (!silent) done(j.message || "Figures updated.");
    } catch (e: any) {
      setCalc("failed");
      if (!silent) notify("Could not recalculate", e.message);
    }
  }, [from, to]);

  useEffect(() => { loadBase(); loadRules(); loadStatements(); }, [loadBase, loadRules, loadStatements]);

  // a new month: recalculate it once in the background, then show it; a filter change only reloads the list
  const calcKey = useRef("");
  useEffect(() => {
    if (tab !== "report") return;
    const key = `${from}|${to}`;
    if (calcKey.current === key) { loadReport(); return; }
    calcKey.current = key;
    setReviewAll(false);
    (async () => {
      await recalcNow(true);
      loadReport();
      loadReview();
    })();
  }, [tab, from, to, loadReport, loadReview, recalcNow]);
  useEffect(() => { if (tab === "statements") loadStatements(); }, [tab, loadStatements]);

  const refreshAll = async () => {
    await recalcNow(false);
    loadReport();
    loadReview();
    if (person) loadDays(person.empId);
  };

  // ---------------------------------------------------------------- rules
  const ruleState = (r: Rule): RuleState => (r.toDate < today ? "ENDED" : r.fromDate > today ? "UPCOMING" : "ACTIVE");
  const desigCount = (d?: string) => desigs.find((x) => x.designation === d)?.count;
  const sameText = (a?: string, b?: string) => (a || "").trim().toUpperCase() === (b || "").trim().toUpperCase();

  /** The rate a rule gives this person on this day (own rule first, then the designation). */
  const rateFor = (empId: string, desig: string, date: string) => {
    const live = rules.filter((r) => r.fromDate <= date && r.toDate >= date);
    const own = live.find((r) => r.scope === "INDIVIDUAL" && sameText(r.empId, empId));
    const grp = live.find((r) => r.scope === "GROUP" && sameText(r.designation, desig));
    return Number((own || grp)?.amountPerDay) || 0;
  };

  // current rate of each designation (today), plus the next one when it changes
  const rateCards = useMemo(() => desigs.map((d) => {
    const mine = rules.filter((r) => r.scope === "GROUP" && sameText(r.designation, d.designation));
    const now = mine.find((r) => ruleState(r) === "ACTIVE");
    const next = mine.filter((r) => ruleState(r) === "UPCOMING").sort((a, b) => a.fromDate.localeCompare(b.fromDate))[0];
    return { ...d, now, next };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }), [desigs, rules, today]);
  const personalRules = useMemo(() => rules.filter((r) => r.scope === "INDIVIDUAL" && ruleState(r) !== "ENDED"),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [rules, today]);

  const ruleCounts = useMemo(() => {
    const c = { ALL: rules.length, ACTIVE: 0, UPCOMING: 0, ENDED: 0 };
    rules.forEach((r) => { c[ruleState(r)]++; });
    return c;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [rules, today]);
  const rulesShown = useMemo(() => {
    const t = ruleSearch.trim().toLowerCase();
    const order: Record<RuleState, number> = { ACTIVE: 0, UPCOMING: 1, ENDED: 2 };
    return rules
      .filter((r) => ruleFilter === "ALL" || ruleState(r) === ruleFilter)
      .filter((r) => !t || `${r.designation || ""} ${r.name || ""} ${r.empId || ""} ${r.note || ""}`.toLowerCase().includes(t))
      .sort((a, b) => order[ruleState(a)] - order[ruleState(b)] || b.fromDate.localeCompare(a.fromDate));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [rules, ruleFilter, ruleSearch, today]);

  // sales staff with no rule for today (they get ₹0 until a rule covers them)
  const uncovered = useMemo(() => {
    if (today < CUTOVER || staff.length === 0) return [];
    return staff.filter((s) => rateFor(s.empId, s.designation, today) === 0);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [rules, staff, today]);

  const openNewRule = (pre?: { designations?: string[]; emp?: Staff; amount?: number }) => {
    setScope(pre?.emp ? "INDIVIDUAL" : "GROUP");
    setPickedDesigs(pre?.designations || []);
    setPickedEmp(pre?.emp || null);
    setEmpSearch(""); setEmpGroup("ALL");
    setAmount(pre?.amount ? String(pre.amount) : "");
    setNote("");
    const [, end] = thisMonth();
    setRFrom(atLeastCutover(pre ? today : thisMonth()[0]));
    setRTo(end);
    setRuleOpen(true);
  };
  const fixUncovered = () => {
    if (uncovered.length === 1) openNewRule({ emp: uncovered[0] });
    else openNewRule({ designations: [...new Set(uncovered.map((s) => (s.designation || "").trim()).filter(Boolean))] });
  };

  const toggleDesig = (d: string) => setPickedDesigs((p) => (p.includes(d) ? p.filter((x) => x !== d) : [...p, d]));

  const saveRule = async () => {
    if (!amount.trim() || !(Number(amount) > 0)) return notify("Amount needed", "Enter the allowance per day.");
    if (scope === "GROUP" && pickedDesigs.length === 0) return notify("Designation needed", "Choose at least one designation.");
    if (scope === "INDIVIDUAL" && !pickedEmp) return notify("Employee needed", "Choose the sales employee.");
    setSaving(true);
    try {
      const j = await call(`${API}/rules?${q}`, {
        method: "POST",
        body: JSON.stringify({
          scope, fromDate: rFrom, toDate: rTo, amountPerDay: amount.trim(), note: note.trim() || null,
          designations: scope === "GROUP" ? pickedDesigs : undefined,
          empId: scope === "INDIVIDUAL" ? pickedEmp?.empId : undefined,
        }),
      });
      setRuleOpen(false);
      done(j.message || "Rule saved.");
      loadRules();
      calcKey.current = ""; // the server recalculated: show the new figures next time
    } catch (e: any) {
      notify("Could not save", e.message);
    } finally {
      setSaving(false);
    }
  };

  const openEdit = (r: Rule) => {
    setEdit(r);
    setEditFrom(r.fromDate); setEditTo(r.toDate); setEditAmount(String(r.amountPerDay)); setEditNote(r.note || "");
  };

  const saveEdit = async () => {
    if (!edit) return;
    setBusy("edit");
    try {
      const j = await call(`${API}/rules/${edit.id}?${q}`, {
        method: "PUT",
        body: JSON.stringify({ fromDate: editFrom, toDate: editTo, amountPerDay: editAmount, note: editNote }),
      });
      setEdit(null);
      done(j.message || "Rule updated.");
      loadRules();
      calcKey.current = "";
    } catch (e: any) {
      notify("Could not update", e.message);
    } finally {
      setBusy(null);
    }
  };

  const deleteRule = (r: Rule) =>
    ask("Delete rule", `Delete the ${r.scope === "GROUP" ? r.designation : r.name || r.empId} rule (${nice(r.fromDate)} - ${nice(r.toDate)})?`,
      "Delete", async () => {
        try {
          const j = await call(`${API}/rules/${r.id}?${q}`, { method: "DELETE" });
          done(j.message || "Rule deleted.");
          loadRules();
          calcKey.current = "";
        } catch (e: any) {
          notify("Could not delete", e.message);
        }
      });

  // Individual picker: designation chips + people grouped under their designation
  const desigOf = (s: Staff) => (s.designation || "").trim() || "(no designation)";
  const staffGroups = useMemo(() => {
    const counts = new Map<string, number>();
    staff.forEach((s) => counts.set(desigOf(s), (counts.get(desigOf(s)) || 0) + 1));
    return [...counts.entries()].sort((a, b) => a[0].localeCompare(b[0]));
  }, [staff]);
  const staffShown = useMemo(() => {
    const t = empSearch.trim().toLowerCase();
    const list = staff
      .filter((s) => empGroup === "ALL" || desigOf(s) === empGroup)
      .filter((s) => !t || `${s.name} ${s.empId} ${s.designation}`.toLowerCase().includes(t));
    const byGroup = new Map<string, Staff[]>();
    list.forEach((s) => {
      const g = desigOf(s);
      if (!byGroup.has(g)) byGroup.set(g, []);
      byGroup.get(g)!.push(s);
    });
    return [...byGroup.entries()]
      .sort((a, b) => a[0].localeCompare(b[0]))
      .map(([g, people]) => ({ group: g, people: people.sort((a, b) => (a.name || "").localeCompare(b.name || "")) }));
  }, [staff, empSearch, empGroup]);
  const previewStaff = scope === "GROUP" ? pickedDesigs.reduce((n, d) => n + (desigCount(d) || 0), 0) : pickedEmp ? 1 : 0;

  // ---------------------------------------------------------------- employee panel
  const loadDays = async (empId: string) => {
    const my = ++daysSeq.current;
    setDaysLoading(true);
    try {
      const d = await call(`${API}/entries?empId=${encodeURIComponent(empId)}&from=${from}&to=${to}&allDays=true`);
      if (my === daysSeq.current) setDays(Array.isArray(d) ? d : []); // never person A's days in person B's panel
    } catch (e: any) {
      if (my === daysSeq.current) notify("Could not load the days", e.message);
    } finally {
      if (my === daysSeq.current) setDaysLoading(false);
    }
  };

  const openPerson = (r: ReportRow, editDate?: string) => {
    setPerson(r);
    setDays([]);
    setDayFilter("ALL");
    setEditing(null);
    loadDays(r.empId).then(() => { if (editDate) setEditing(editDate); });
  };
  // the panel's summary follows the report after an edit
  const personRow = person ? (report?.rows.find((r) => r.empId === person.empId) ?? person) : null;

  const startEdit = (d: Entry) => {
    if (!person) return;
    const rate = Number(d.rate) > 0 ? Number(d.rate) : rateFor(person.empId, person.designation, d.date) ||
      Math.max(0, ...days.filter((x) => Number(x.rate) > 0).map((x) => Number(x.rate)));
    setEditing(d.date);
    setEdAmount(d.dayType && !(Number(d.amount) > 0) && rate > 0 ? String(rate) : String(Number(d.amount) || 0));
    setEdReason(d.editReason || (d.dayType ? `Worked ${String(d.dayType).toLowerCase()} – ` : ""));
  };
  const editRate = (d: Entry) => (person ? (Number(d.rate) > 0 ? Number(d.rate) : rateFor(person.empId, person.designation, d.date) ||
    Math.max(0, ...days.filter((x) => Number(x.rate) > 0).map((x) => Number(x.rate)))) : 0);

  const afterDayChange = (empId: string) => {
    loadDays(empId);
    loadReport();
    loadReview();
  };

  const saveDay = async (empId: string, date: string, amt: string, reason: string) => {
    const a = amt.replace(/[,\s₹]/g, "");
    if (a === "" || isNaN(Number(a)) || Number(a) < 0) { notify("Amount needed", "Enter the amount for the day (0 removes it)."); return false; }
    if (reason.trim().replace(/[–-]\s*$/, "").trim().length < 3) { notify("Reason needed", "Enter why you are changing this day (e.g. Worked Sunday – client visit)."); return false; }
    setBusy(`day:${empId}:${date}`);
    try {
      const j = await call(`${API}/day-edit?${q}`, { method: "POST", body: JSON.stringify({ empId, date, amount: a, reason: reason.trim().replace(/\s*[–-]\s*$/, "") }) });
      done(j.message || "Day updated.");
      afterDayChange(empId);
      return true;
    } catch (e: any) {
      notify("Could not save", e.message);
      return false;
    } finally {
      setBusy(null);
    }
  };

  const saveEditing = async () => {
    if (!person || !editing) return;
    if (await saveDay(person.empId, editing, edAmount, edReason)) setEditing(null);
  };

  const resetDay = (d: Entry) => {
    if (!person) return;
    const empId = person.empId;
    ask("Back to automatic", `Remove your change for ${nice(d.date)}? The amount is calculated from attendance again.`, "Yes, remove", async () => {
      setBusy(`day:${empId}:${d.date}`);
      try {
        const j = await call(`${API}/day-reset?${q}`, { method: "POST", body: JSON.stringify({ empId, date: d.date }) });
        setEditing(null);
        done(j.message || "Back to automatic.");
        afterDayChange(empId);
      } catch (e: any) {
        notify("Could not reset", e.message);
      } finally {
        setBusy(null);
      }
    });
  };

  const recalcPerson = async () => {
    if (!person) return;
    setBusy("recalcPerson");
    try {
      const j = await call(`${API}/recalculate`, { method: "POST", body: JSON.stringify({ fromDate: from, toDate: to, empId: person.empId }) });
      done(j.message || "Recalculated.");
      afterDayChange(person.empId);
    } catch (e: any) {
      notify("Could not recalculate", e.message);
    } finally {
      setBusy(null);
    }
  };

  // one tap from the review box: add a full day at the person's rate
  const addWorkedDay = (r: ReviewRow) => {
    const rate = rateFor(r.empId, r.designation, r.date);
    if (!(rate > 0)) {
      openPerson({ empId: r.empId, name: r.name, designation: r.designation, fullDays: 0, halfDays: 0, odDays: 0, rate: "0", total: 0, unpaid: 0, paid: 0 }, r.date);
      return;
    }
    const times = [timeOf(r.checkIn), timeOf(r.checkOut)].filter(Boolean).join(" – ");
    saveDay(r.empId, r.date, String(rate), `Worked ${r.dayType.toLowerCase()}${times ? ` (${times})` : ""}`);
  };
  const reviewPerson = (r: ReviewRow) =>
    openPerson(report?.rows.find((x) => x.empId === r.empId) ??
      { empId: r.empId, name: r.name, designation: r.designation, fullDays: 0, halfDays: 0, odDays: 0, rate: "0", total: 0, unpaid: 0, paid: 0 }, r.date);

  // ---------------------------------------------------------------- pay
  const loadPay = useCallback(async (desig: string) => {
    setPayLoading(true);
    try {
      const j = await call(`${API}/report?from=${from}&to=${to}&paid=UNPAID${desig !== "ALL" ? `&designation=${encodeURIComponent(desig)}` : ""}`);
      setPayData({ unpaid: Number(j?.unpaid) || 0, rows: (Array.isArray(j?.rows) ? j.rows : []).filter((r: ReportRow) => Number(r.unpaid) > 0) });
    } catch (e: any) {
      notify("Could not load the unpaid allowance", e.message);
    } finally {
      setPayLoading(false);
    }
  }, [from, to]);
  const openPay = () => {
    const d = fDesig;
    setPayDesig(d);
    setPayData(null);
    setPayOpen(true);
    loadPay(d);
  };
  const doMarkPaid = async () => {
    if (!payData || !(payData.unpaid > 0)) return;
    setBusy("paid");
    try {
      const j = await call(`${API}/mark-paid?${q}`, {
        method: "POST",
        body: JSON.stringify({ fromDate: from, toDate: to, designation: payDesig !== "ALL" ? payDesig : null }),
      });
      setPayOpen(false);
      done(j.message || "Marked as paid.");
      loadReport();
      loadReview();
      loadStatements();
    } catch (e: any) {
      notify("Could not mark as paid", e.message);
    } finally {
      setBusy(null);
    }
  };

  const exportExcel = async () => {
    setBusy("export");
    const url = `${API}/export?${filterQs()}`;
    const fileName = `Allowance_${from}_${to}.xlsx`;
    try {
      if (Platform.OS === "web") {
        const res = await fetch(url);
        if (!res.ok) throw new Error((await res.json().catch(() => ({})))?.message || `HTTP ${res.status}`);
        const blob = await res.blob();
        const href = window.URL.createObjectURL(blob);
        const a = document.createElement("a");
        a.href = href; a.setAttribute("download", fileName);
        document.body.appendChild(a); a.click(); a.remove();
        setTimeout(() => window.URL.revokeObjectURL(href), 10000);
        return;
      }
      const out = await FileSystem.downloadAsync(url, `${FileSystem.documentDirectory}${fileName}`, { headers: authHeaders() });
      if (out.status !== 200) throw new Error(`HTTP ${out.status}`);
      if (await Sharing.isAvailableAsync()) {
        await Sharing.shareAsync(out.uri, { mimeType: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", dialogTitle: "Allowance report" });
      }
    } catch (e: any) {
      notify("Could not export", e.message);
    } finally {
      setBusy(null);
    }
  };

  // ---------------------------------------------------------------- figures
  const rows = report?.rows || [];
  const sums = useMemo(() => rows.reduce((a, r) => ({
    full: a.full + (Number(r.fullDays) || 0), half: a.half + (Number(r.halfDays) || 0), od: a.od + (Number(r.odDays) || 0),
    paid: a.paid + (Number(r.paid) || 0), unpaidStaff: a.unpaidStaff + (Number(r.unpaid) > 0 ? 1 : 0),
  }), { full: 0, half: 0, od: 0, paid: 0, unpaidStaff: 0 }), [rows]);
  const unpaidNow = Number(report?.unpaid || 0);
  const lastDay = report?.lastCalculatedDay;

  // ================================================================ pieces
  const tabs: { key: Tab; label: string; short: string; icon: any; count?: number }[] = [
    { key: "report", label: "Allowance & pay", short: "Allowance", icon: Wallet },
    { key: "rules", label: "Rates", short: "Rates", icon: Layers, count: rules.length },
    { key: "statements", label: "Paid statements", short: "Paid", icon: Receipt, count: statements.length },
  ];
  // tabs: white-on-glass, inside the gradient header
  const TabBar = (
    <View accessibilityRole="tablist" style={[{ flexDirection: "row", gap: 4, padding: 4, borderRadius: 15, alignSelf: wide ? "flex-start" : "stretch" }, glass]}>
      {tabs.map((t) => {
        const on = tab === t.key;
        const Icon = t.icon;
        return (
          <Pressable key={t.key} onPress={() => setTab(t.key)} accessibilityRole="tab" accessibilityState={{ selected: on }}
            style={(s: any) => ({
              flex: wide ? undefined : 1, height: 40, paddingHorizontal: wide ? 16 : 8, borderRadius: 11, flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 7,
              backgroundColor: on ? "#FFFFFF" : s.hovered ? "rgba(255,255,255,0.12)" : "transparent",
            })}>
            {wide ? <Icon size={15} color={on ? bt.hero : "rgba(255,255,255,0.85)"} /> : null}
            <Text style={{ fontSize: 13.5, fontWeight: on ? "800" : "700", color: on ? bt.hero : "#FFFFFF" }} numberOfLines={1}>{wide ? t.label : t.short}</Text>
            {t.count !== undefined ? (
              <View style={{ paddingHorizontal: 6, paddingVertical: 1, borderRadius: 99, backgroundColor: on ? bt.cardTint : "rgba(255,255,255,0.18)" }}>
                <Text style={{ fontSize: 10.5, fontWeight: "800", color: on ? bt.primary : "#FFFFFF" }}>{t.count}</Text>
              </View>
            ) : null}
          </Pressable>
        );
      })}
    </View>
  );

  const searchBox = (value: string, set: (t: string) => void, placeholder: string, w?: number) => (
    <View style={[inputBox, w ? { width: w } : { flex: 1 }]}>
      <Search size={15} color={C.faint} />
      <TextInput value={value} onChangeText={set} placeholder={placeholder} placeholderTextColor={C.faint} autoCapitalize="none" style={inputText} />
      {!!value && <Pressable onPress={() => set("")} accessibilityLabel="Clear search"><X size={14} color={C.muted} /></Pressable>}
    </View>
  );

  // ---- header pieces
  const backBtn = navigation ? (
    <Pressable onPress={goBack} accessibilityRole="button" accessibilityLabel="Go back"
      style={(s: any) => [...glassBtn(s), { width: wide ? 48 : 44, height: wide ? 48 : 44, paddingHorizontal: 0 }]}>
      <ChevronLeft size={20} color="#FFFFFF" />
    </Pressable>
  ) : null;
  const heroTitle = (
    <View style={{ flex: 1, minWidth: 0 }}>
      <Text style={{ fontSize: wide ? 28 : 22, lineHeight: wide ? 34 : 28, fontWeight: "800", letterSpacing: -0.5, color: "#FFFFFF" }} numberOfLines={1}>Daily Allowance</Text>
      <Text style={{ fontSize: 13, fontWeight: "500", color: "rgba(255,255,255,0.74)", marginTop: 2 }} numberOfLines={1}>Sales staff · paid separately from salary</Text>
    </View>
  );
  const historyBtn = (
    <Pressable onPress={() => openHistory()} accessibilityRole="button" accessibilityLabel="Edit history"
      style={(s: any) => [...glassBtn(s), !wide ? { width: 44, paddingHorizontal: 0 } : null]}>
      <History size={16} color="#FFFFFF" />
      {wide ? <Text style={onHeroText}>Edit history</Text> : null}
    </Pressable>
  );
  const excelBtn = (
    <Pressable onPress={exportExcel} disabled={busy === "export"} accessibilityRole="button" accessibilityLabel="Download Excel"
      style={(s: any) => [...glassBtn(s), { opacity: busy === "export" ? 0.6 : 1 }, !wide ? { width: 44, paddingHorizontal: 0 } : null]}>
      {busy === "export" ? <ActivityIndicator size="small" color="#FFFFFF" /> : <Download size={16} color="#FFFFFF" />}
      {wide ? <Text style={onHeroText}>Excel</Text> : null}
    </Pressable>
  );
  // gradient header: full-bleed on the phone, a rounded card on the website
  const hero = (bottom: number, children: React.ReactNode) => (
    <LinearGradient
      colors={f.heroGradient}
      locations={[0, 0.55, 1]}
      start={{ x: 0.15, y: 0 }}
      end={{ x: 0.85, y: 1 }}
      style={
        isWebDesktop
          ? { borderRadius: 28, paddingTop: 24, paddingBottom: bottom, paddingHorizontal: 26, overflow: "hidden" }
          : { paddingTop: 14, paddingBottom: bottom, paddingHorizontal: 18, borderBottomLeftRadius: 30, borderBottomRightRadius: 30, overflow: "hidden" }
      }
    >
      <LinearGradient pointerEvents="none" colors={[alpha(bt.accent, 0.24), alpha(bt.accent, 0)]} start={{ x: 1, y: 0 }} end={{ x: 0.5, y: 0.8 }}
        style={{ position: "absolute", top: 0, left: 0, right: 0, bottom: 0 }} />
      {children}
    </LinearGradient>
  );

  // ---- 1. month + status (on the header)
  const calcLine = calc === "running"
    ? <View style={{ flexDirection: "row", alignItems: "center", gap: 6 }}><ActivityIndicator size="small" color="#FFFFFF" /><Text style={{ fontSize: 12, fontWeight: "600", color: "rgba(255,255,255,0.8)" }}>Updating figures…</Text></View>
    : (
      <View style={{ flexDirection: "row", alignItems: "center", gap: 6, flexWrap: "wrap" }}>
        {calc === "failed" ? <AlertTriangle size={13} color="#FCD34D" /> : <CheckCircle2 size={13} color="#6EE7B7" />}
        <Text style={{ fontSize: 12, fontWeight: "600", color: calc === "failed" ? "#FDE68A" : "rgba(255,255,255,0.8)" }}>
          {calc === "failed" ? "Could not update the figures" : `Up to date${lastDay ? ` · counted till ${niceDay(lastDay)}` : ""}`}
        </Text>
        <LinkBtn onHero label="Recalculate" icon={<RotateCw size={12} color="#FFFFFF" />} onPress={refreshAll} />
      </View>
    );

  const stepBtn = (label: string, delta: number, off: boolean) => (
    <Pressable onPress={() => stepMonth(delta)} disabled={off} accessibilityRole="button" accessibilityLabel={label}
      style={(s: any) => ({ width: 40, height: 40, borderRadius: 11, alignItems: "center", justifyContent: "center", backgroundColor: s.hovered && !off ? "rgba(255,255,255,0.14)" : "transparent", opacity: off ? 0.35 : 1 })}>
      {delta < 0 ? <ChevronLeft size={18} color="#FFFFFF" /> : <ChevronRight size={18} color="#FFFFFF" />}
    </Pressable>
  );
  const monthStepper = (
    <View style={[{ flexDirection: "row", alignItems: "center", gap: 4, padding: 4, borderRadius: 15, alignSelf: wide ? "flex-start" : "stretch" }, glass]}>
      {stepBtn("Previous month", -1, !canPrev && !custom)}
      <View style={{ alignItems: "center", minWidth: wide ? 180 : undefined, flex: wide ? undefined : 1, paddingHorizontal: 6 }}>
        <Text style={{ fontSize: 15.5, fontWeight: "800", color: "#FFFFFF" }} numberOfLines={1}>{custom ? "Custom range" : monthTitle(from)}</Text>
        <Text style={{ fontSize: 11, fontWeight: "600", color: "rgba(255,255,255,0.7)" }} numberOfLines={1}>
          {rangeLabel(from, to)}{!custom && from.slice(0, 7) === today.slice(0, 7) ? " · this month" : ""}
        </Text>
      </View>
      {stepBtn("Next month", 1, !canNext && !custom)}
    </View>
  );
  const customBtn = (
    <Pressable accessibilityRole="button"
      onPress={() => { if (custom) { const [a, b] = thisMonth(); setFrom(a); setTo(b); } setCustom(!custom); }}
      style={(s: any) => [...glassBtn(s), { height: 50 }, !wide ? { paddingHorizontal: 12, gap: 6 } : null]}>
      <CalendarRange size={15} color="#FFFFFF" />
      <Text style={onHeroText}>{wide ? (custom ? "Back to months" : "Custom range") : custom ? "Months" : "Range"}</Text>
    </Pressable>
  );
  const customPickers = custom ? (
    <View style={{ flexDirection: "row", gap: 10, marginTop: 14, maxWidth: wide ? 380 : undefined }}>
      <View style={{ flex: 1 }}><CrossPlatformDatePicker glass label="From date" value={from} onChange={(v: string) => { const a = atLeastCutover(v); setFrom(a); if (a > to) setTo(a); }} /></View>
      <View style={{ flex: 1 }}><CrossPlatformDatePicker glass label="To date" value={to} onChange={(v: string) => { setTo(v); if (v < from) setFrom(atLeastCutover(v)); }} /></View>
    </View>
  ) : null;

  // ---- 2. pay summary (floats over the header)
  const paySummary = report && (
    <View style={[{ backgroundColor: bt.card, borderRadius: RADIUS.card, padding: wide ? 10 : 8, marginBottom: 14, flexDirection: wide ? "row" : "column", flexWrap: wide ? "wrap" : "nowrap", gap: wide ? 10 : 8 }, f.float]}>
      <LinearGradient colors={unpaidNow > 0 ? [bt.primary, bt.primaryDark] : ["#23895A", "#1B6B46"]} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }}
        style={{ flexGrow: wide ? 1 : 0, flexBasis: wide ? 280 : "auto", borderRadius: 18, paddingVertical: 14, paddingHorizontal: 18, flexDirection: "row", alignItems: "center", gap: 14 }}>
        <View style={{ width: 44, height: 44, borderRadius: 14, backgroundColor: "rgba(255,255,255,0.16)", alignItems: "center", justifyContent: "center" }}>
          {unpaidNow > 0 ? <Wallet size={21} color="#FFFFFF" /> : <CheckCircle2 size={21} color="#FFFFFF" />}
        </View>
        <View style={{ flex: 1, minWidth: 0 }}>
          <Text style={{ fontSize: 11.5, fontWeight: "700", letterSpacing: 0.5, color: "rgba(255,255,255,0.78)" }}>{unpaidNow > 0 ? "TO PAY" : "NOTHING TO PAY"}</Text>
          <Text style={{ fontSize: 26, fontWeight: "800", color: "#FFFFFF", fontVariant: ["tabular-nums"] }} numberOfLines={1}>{inr(unpaidNow)}</Text>
          <Text style={{ fontSize: 12, fontWeight: "600", color: "rgba(255,255,255,0.78)" }} numberOfLines={1}>
            {unpaidNow > 0 ? `${sums.unpaidStaff} staff waiting` : rows.length ? "Everyone is paid for this period" : "No allowance in this period yet"}
          </Text>
        </View>
      </LinearGradient>
      <View style={{ flexDirection: "row", flexWrap: "wrap", gap: wide ? 10 : 6, flexGrow: wide ? 3 : 0, flexBasis: wide ? 440 : "auto" }}>
        <Stat compact={!wide} label="Total" value={inr(report.total)} />
        <Stat compact={!wide} label="Paid" value={inr(Math.max(0, Number(report.total) - unpaidNow))} color={T.green.fg} />
        <Stat compact={!wide} label="Days" value={sums.full + sums.half} />
        <Stat compact={!wide} label="Staff" value={rows.length} />
      </View>
      <View style={{ justifyContent: "center", paddingHorizontal: wide ? 8 : 0 }}>
        <Button label={unpaidNow > 0 ? "Review & pay" : "Nothing to pay"} variant="primary" disabled={!(unpaidNow > 0) || !!busy}
          icon={<CheckCircle2 size={15} color="#fff" />} onPress={openPay} />
      </View>
    </View>
  );


  // ---- 3. needs your attention
  const reviewShown = reviewAll ? review : review.slice(0, 4);
  const attention = (review.length > 0 || uncovered.length > 0) && (
    <View style={[card, { marginBottom: 12, overflow: "hidden", borderColor: `${C.warn}40` }]}>
      <View style={{ flexDirection: "row", alignItems: "center", gap: 10, paddingHorizontal: 16, paddingVertical: 12, backgroundColor: T.amber.bg }}>
        <AlertTriangle size={16} color={C.warn} />
        <Text style={{ flex: 1, fontSize: 13.5, fontWeight: "800", color: C.ink }}>
          Check before paying <Text style={{ color: C.warn }}>· {review.length + (uncovered.length ? 1 : 0)}</Text>
        </Text>
      </View>
      {uncovered.length > 0 && (
        <View style={{ flexDirection: "row", alignItems: "center", flexWrap: "wrap", gap: 10, paddingHorizontal: 16, paddingVertical: 11, borderTopWidth: 1, borderTopColor: C.border }}>
          <UserX size={16} color={C.danger} />
          <Text style={{ flex: 1, minWidth: 200, fontSize: 12.5, fontWeight: "600", color: C.text }}>
            <Text style={{ fontWeight: "800", color: C.ink }}>{uncovered.length} {uncovered.length === 1 ? "person has" : "people have"} no rate today</Text>
            {" "}and get ₹0: {uncovered.slice(0, 3).map((s) => s.name).join(", ")}{uncovered.length > 3 ? ` +${uncovered.length - 3}` : ""}
          </Text>
          <SmallBtn label="Set rate" icon={<Plus size={12} color={C.primary} />} onPress={fixUncovered} />
        </View>
      )}
      {reviewShown.map((r) => {
        const rate = rateFor(r.empId, r.designation, r.date);
        const times = [timeOf(r.checkIn), timeOf(r.checkOut)].filter(Boolean).join(" – ");
        const k = `day:${r.empId}:${r.date}`;
        return (
          <View key={`${r.empId}|${r.date}`} style={{ flexDirection: "row", alignItems: "center", flexWrap: "wrap", gap: 10, paddingHorizontal: 16, paddingVertical: 10, borderTopWidth: 1, borderTopColor: C.border }}>
            <Avatar id={r.empId} name={r.name} size={30} />
            <View style={{ flex: 1, minWidth: 180 }}>
              <Text style={{ fontSize: 13, fontWeight: "700", color: C.ink }} numberOfLines={1}>
                {r.name} <Text style={{ color: C.faint, fontWeight: "600" }}>· {r.empId}</Text>
              </Text>
              <Text style={{ fontSize: 12, fontWeight: "600", color: T.orange.fg }} numberOfLines={1}>
                Worked on {r.dayType.toLowerCase()}, {niceDay(r.date)}{times ? <Text style={{ color: C.muted }}> · {times}</Text> : null}
              </Text>
            </View>
            <SmallBtn label="View" tone="plain" onPress={() => reviewPerson(r)} />
            <SmallBtn label={rate > 0 ? `Add ${inr(rate)}` : "Add…"} filled busy={busy === k} icon={<Plus size={12} color="#fff" />} onPress={() => addWorkedDay(r)} />
          </View>
        );
      })}
      {review.length > 4 && (
        <Pressable onPress={() => setReviewAll(!reviewAll)} style={{ paddingVertical: 10, alignItems: "center", borderTopWidth: 1, borderTopColor: C.border }}>
          <Text style={{ fontSize: 12.5, fontWeight: "700", color: C.primary }}>{reviewAll ? "Show less" : `Show all ${review.length}`}</Text>
        </Pressable>
      )}
    </View>
  );

  // ---- 4. staff list
  const statusOptions = [{ key: "ALL", label: "All" }, { key: "UNPAID", label: "To pay" }, { key: "PAID", label: "Paid" }];
  const listFilters = (
    <View style={{ gap: 10, paddingHorizontal: wide ? 16 : 0, paddingBottom: 12 }}>
      <View style={{ flexDirection: "row", alignItems: "center", flexWrap: "wrap", gap: 8 }}>
        {searchBox(search, setSearch, "Search name or employee ID", wide ? 280 : undefined)}
        {wide && <Segmented small options={statusOptions} value={paidFilter} onChange={(k) => setPaidFilter(k as any)} />}
        {wide && <Chip label="Edited days" icon on={editedOnly} onPress={() => setEditedOnly(!editedOnly)} />}
        {wide && filtersActive && <LinkBtn label="Clear filters" icon={<X size={12} color={C.primary} />} onPress={clearFilters} />}
      </View>
      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 6, alignItems: "center" }}>
        {!wide && statusOptions.map((o) => <Chip key={o.key} label={o.label} on={paidFilter === o.key} onPress={() => setPaidFilter(o.key as any)} />)}
        {!wide && <View style={{ width: 1, height: 20, backgroundColor: C.border, marginHorizontal: 4 }} />}
        <Chip label="All designations" on={fDesig === "ALL"} onPress={() => setFDesig("ALL")} />
        {desigs.map((d) => <Chip key={d.designation} label={d.designation} count={d.count} on={fDesig === d.designation} onPress={() => setFDesig(d.designation)} />)}
        {!wide && <Chip label="Edited days" icon on={editedOnly} onPress={() => setEditedOnly(!editedOnly)} />}
        {!wide && filtersActive && <Chip label="Clear" on={false} onPress={clearFilters} />}
      </ScrollView>
    </View>
  );

  const emptyReport = (
    <Empty icon={<Wallet size={22} color={C.primary} />} title={filtersActive ? "No one matches" : "No allowance in this period"}
      text={filtersActive ? "Clear the search or filters to see everyone." : staff.length === 0 ? "No sales staff found (work mode SALES)." : "Set a daily rate for each designation on the Rates tab. Figures appear here automatically."}
      action={filtersActive
        ? <Button label="Clear filters" variant="secondary" onPress={clearFilters} />
        : <Button label="Go to Rates" icon={<Layers size={15} color="#fff" />} onPress={() => setTab("rules")} />} />
  );

  const COL = { emp: 2.6, des: 1.4, days: 1.5, rate: 0.9, amt: 1, status: 1.2, act: 0.8 };
  const staffList = (
    <View style={[card, { overflow: "hidden" }]}>
      <CardHead icon={<Users size={17} color={C.primary} />} title="Staff" sub={wide ? "Click a person to see every day and change it" : "Tap a person to see and change days"}
        right={repLoading ? <ActivityIndicator size="small" color={C.primary} /> : <Pill label={`${rows.length} people`} fg={C.text} bg={C.canvas} />} />
      {listFilters}
      {wide && rows.length > 0 && (
        <View style={{ flexDirection: "row", alignItems: "center", gap: 12, paddingHorizontal: 16, paddingVertical: 10, backgroundColor: C.row, borderTopWidth: 1, borderBottomWidth: 1, borderColor: C.border }}>
          <Th w={COL.emp}>Employee</Th><Th w={COL.des}>Designation</Th><Th w={COL.days}>Days</Th>
          <Th w={COL.rate} right>Rate / day</Th><Th w={COL.amt} right>Total</Th><Th w={COL.amt} right>To pay</Th>
          <View style={{ flex: COL.status, paddingLeft: 12 }}><Th w={1}>Status</Th></View><Th w={COL.act} />
        </View>
      )}
      {rows.map((r) => {
        const st = rowStatus(r);
        const daysText = `${r.fullDays} full${r.halfDays ? ` · ${r.halfDays} half` : ""}${r.odDays ? ` · ${r.odDays} OD` : ""}`;
        return wide ? (
          <Pressable key={r.empId} onPress={() => openPerson(r)} accessibilityRole="button"
            style={(s: any) => ({ flexDirection: "row", alignItems: "center", gap: 12, paddingHorizontal: 16, paddingVertical: 11, borderBottomWidth: 1, borderBottomColor: C.border, backgroundColor: s.hovered ? C.primarySoft : C.surface })}>
            <View style={{ flex: COL.emp, flexDirection: "row", alignItems: "center", gap: 10 }}>
              <Avatar id={r.empId} name={r.name} />
              <View style={{ flexShrink: 1 }}>
                <Text style={{ fontSize: 13, fontWeight: "700", color: C.ink }} numberOfLines={1}>{r.name}</Text>
                <Text style={{ fontSize: 11.5, fontWeight: "600", color: C.faint }}>{r.empId}</Text>
              </View>
            </View>
            <View style={{ flex: COL.des }}>{r.designation ? <Pill label={r.designation} fg={avatarTone(r.designation).fg} bg={avatarTone(r.designation).bg} /> : null}</View>
            <Td w={COL.days}>{daysText}</Td>
            <Td w={COL.rate} right>{rateText(r.rate)}</Td>
            <Td w={COL.amt} right bold>{inr(r.total)}</Td>
            <Td w={COL.amt} right bold color={Number(r.unpaid) > 0 ? T.amber.fg : C.faint}>{inr(r.unpaid)}</Td>
            <View style={{ flex: COL.status, paddingLeft: 12 }}><Pill label={st.label} fg={st.fg} bg={st.bg} /></View>
            <View style={{ flex: COL.act, flexDirection: "row", justifyContent: "flex-end", alignItems: "center", gap: 2 }}>
              <Text style={{ fontSize: 12, fontWeight: "700", color: C.primary }}>Open</Text>
              <ChevronRight size={15} color={C.primary} />
            </View>
          </Pressable>
        ) : (
          <Pressable key={r.empId} onPress={() => openPerson(r)} accessibilityRole="button"
            style={{ flexDirection: "row", alignItems: "center", gap: 10, paddingHorizontal: 14, paddingVertical: 12, borderTopWidth: 1, borderTopColor: C.border }}>
            <Avatar id={r.empId} name={r.name} />
            <View style={{ flex: 1 }}>
              <Text style={{ fontSize: 13.5, fontWeight: "700", color: C.ink }} numberOfLines={1}>{r.name}</Text>
              <Text style={{ fontSize: 11.5, fontWeight: "600", color: C.faint }} numberOfLines={1}>{r.designation} · {daysText}</Text>
            </View>
            <View style={{ alignItems: "flex-end", gap: 3 }}>
              <Text style={{ fontSize: 14.5, fontWeight: "800", color: C.ink }}>{inr(r.total)}</Text>
              <Pill label={Number(r.unpaid) > 0 && Number(r.paid) > 0 ? `${inr(r.unpaid)} to pay` : st.label} fg={st.fg} bg={st.bg} />
            </View>
            <ChevronRight size={16} color={C.faint} />
          </Pressable>
        );
      })}
      {rows.length === 0 && !repLoading && emptyReport}
    </View>
  );

  // ---- employee panel: every day of the period, change any unpaid day in place
  const reasonChips = (d: Entry) => (d.dayType
    ? [`Worked ${String(d.dayType).toLowerCase()} – client visit`, `Worked ${String(d.dayType).toLowerCase()} – field work`]
    : ["Field visit", "Attendance correction", "Not on field – no allowance"]);
  const shownDays = days.filter((d) =>
    dayFilter === "ALL" ? true : dayFilter === "WITH" ? Number(d.amount) > 0 : dayFilter === "ZERO" ? !(Number(d.amount) > 0) : !!d.edited);

  const dayItem = (d: Entry) => {
    const off = !!d.dayType;
    const open = editing === d.date;
    const rate = open ? editRate(d) : 0;
    const k = person ? `day:${person.empId}:${d.date}` : "";
    const tone = d.edited ? T.indigo : off ? T.orange : null;
    return (
      <View key={d.date} style={{ borderTopWidth: 1, borderTopColor: C.border, backgroundColor: open ? C.primarySoft : tone ? tone.bg : C.surface }}>
        <Pressable onPress={() => (d.paid ? null : open ? setEditing(null) : startEdit(d))} disabled={d.paid}
          style={(s: any) => ({ flexDirection: "row", alignItems: "center", gap: 10, paddingHorizontal: 16, paddingVertical: 10, opacity: s.pressed ? 0.8 : 1 })}>
          <View style={{ width: 34, alignItems: "center" }}>
            <Text style={{ fontSize: 15, fontWeight: "800", color: off ? T.orange.fg : C.ink }}>{toDate(d.date).getDate()}</Text>
            <Text style={{ fontSize: 10, fontWeight: "700", color: off ? T.orange.fg : C.faint, textTransform: "uppercase" }}>
              {toDate(d.date).toLocaleDateString("en-IN", { weekday: "short" })}
            </Text>
          </View>
          <View style={{ flex: 1 }}>
            <Text style={{ fontSize: 13, fontWeight: "700", color: d.edited ? T.indigo.fg : off && !(Number(d.amount) > 0) ? T.orange.fg : d.noRule ? C.faint : C.ink }} numberOfLines={1}>
              {d.edited ? "Changed by admin" : off ? d.dayType : d.noRule ? "No rate on this day" : d.reason}
              {!d.edited && !d.noRule && !off && d.pct > 0 && d.pct < 100 ? ` · ${d.pct}%` : ""}
            </Text>
            {d.edited ? (
              <Text style={{ fontSize: 11.5, fontWeight: "500", color: T.indigo.fg }} numberOfLines={2}>{d.editReason}{d.editedBy ? ` · by ${d.editedBy}` : ""}</Text>
            ) : off ? (
              <Text style={{ fontSize: 11.5, fontWeight: "500", color: C.muted }}>No automatic allowance · tap to add</Text>
            ) : null}
          </View>
          <Text style={{ fontSize: 13.5, fontWeight: "800", color: Number(d.amount) > 0 ? C.ink : C.faint, fontVariant: ["tabular-nums"] }}>{inr(d.amount)}</Text>
          <View style={{ width: 62, alignItems: "flex-end" }}>
            {d.paid ? (
              <View style={{ flexDirection: "row", alignItems: "center", gap: 3, paddingHorizontal: 7, paddingVertical: 3, borderRadius: 99, backgroundColor: T.green.bg }}>
                <Lock size={10} color={T.green.fg} /><Text style={{ fontSize: 10.5, fontWeight: "700", color: T.green.fg }}>Paid</Text>
              </View>
            ) : open ? <X size={16} color={C.muted} /> : <Pencil size={14} color={C.primary} />}
          </View>
        </Pressable>
        {open && (
          <View style={{ paddingHorizontal: 16, paddingBottom: 14 }}>
            <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 6, marginBottom: 10 }}>
              {rate > 0 && <Chip label={`Full ${inr(rate)}`} on={Number(edAmount) === rate} onPress={() => setEdAmount(String(rate))} />}
              {rate > 0 && <Chip label={`Half ${inr(rate / 2)}`} on={Number(edAmount) === rate / 2} onPress={() => setEdAmount(String(rate / 2))} />}
              <Chip label="None ₹0" on={edAmount.trim() !== "" && Number(edAmount) === 0} onPress={() => setEdAmount("0")} />
              <View style={[inputBox, { height: 30, width: 110, paddingHorizontal: 8 }]}>
                <Text style={{ fontSize: 13, fontWeight: "800", color: C.faint }}>₹</Text>
                <TextInput value={edAmount} onChangeText={setEdAmount} keyboardType="decimal-pad" placeholder="Other" placeholderTextColor={C.faint}
                  style={[inputText, { height: 28, fontWeight: "800" }]} />
              </View>
            </View>
            <View style={[inputBox, { marginBottom: 8 }]}>
              <TextInput value={edReason} onChangeText={setEdReason} placeholder="Reason (required) – e.g. Worked Sunday – client visit" placeholderTextColor={C.faint} style={inputText} />
            </View>
            <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 6, marginBottom: 12 }}>
              {reasonChips(d).map((t) => (
                <Pressable key={t} onPress={() => setEdReason(t)} style={{ paddingHorizontal: 9, paddingVertical: 4, borderRadius: 99, borderWidth: 1, borderColor: C.border, backgroundColor: C.surface }}>
                  <Text style={{ fontSize: 11, fontWeight: "600", color: C.muted }}>{t}</Text>
                </Pressable>
              ))}
            </View>
            <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
              {d.edited && <LinkBtn label="Back to automatic" icon={<RotateCw size={12} color={C.primary} />} onPress={() => resetDay(d)} />}
              <View style={{ flex: 1 }} />
              <Button label="Cancel" variant="secondary" onPress={() => setEditing(null)} />
              <Button label="Save" busy={busy === k} icon={<Check size={15} color="#fff" />} onPress={saveEditing} />
            </View>
          </View>
        )}
      </View>
    );
  };

  const panelBody = personRow && (
    <>
      <LinearGradient colors={f.heroGradient} locations={[0, 0.55, 1]} start={{ x: 0.15, y: 0 }} end={{ x: 0.85, y: 1 }}
        style={{ paddingHorizontal: 18, paddingTop: 18, paddingBottom: 16, borderBottomLeftRadius: wide ? 0 : 24, borderBottomRightRadius: wide ? 0 : 24, overflow: "hidden" }}>
        <LinearGradient pointerEvents="none" colors={[alpha(bt.accent, 0.24), alpha(bt.accent, 0)]} start={{ x: 1, y: 0 }} end={{ x: 0.5, y: 0.8 }}
          style={{ position: "absolute", top: 0, left: 0, right: 0, bottom: 0 }} />
        <View style={{ flexDirection: "row", alignItems: "center", gap: 12 }}>
          <View style={{ width: 46, height: 46, borderRadius: 15, backgroundColor: "rgba(255,255,255,0.16)", alignItems: "center", justifyContent: "center" }}>
            <Text style={{ fontSize: 15, fontWeight: "800", color: "#FFFFFF" }}>{initials(personRow.name)}</Text>
          </View>
          <View style={{ flex: 1, minWidth: 0 }}>
            <Text style={{ fontSize: 18, fontWeight: "800", color: "#FFFFFF", letterSpacing: -0.2 }} numberOfLines={1}>{personRow.name}</Text>
            <Text style={{ fontSize: 12, fontWeight: "500", color: "rgba(255,255,255,0.74)" }} numberOfLines={1}>{personRow.empId} · {personRow.designation} · {rangeLabel(from, to)}</Text>
          </View>
          <Pressable onPress={() => setPerson(null)} accessibilityRole="button" accessibilityLabel="Close"
            style={(s: any) => [...glassBtn(s), { width: 40, height: 40, paddingHorizontal: 0, borderRadius: 12 }]}>
            <X size={17} color="#FFFFFF" />
          </Pressable>
        </View>
        <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8, marginTop: 14 }}>
          {([
            ["Total", inr(personRow.total), "#FFFFFF"],
            ["Paid", inr(personRow.paid), "#86EFAC"],
            ["To pay", inr(personRow.unpaid), Number(personRow.unpaid) > 0 ? "#FCD34D" : "rgba(255,255,255,0.6)"],
            ["Days", `${personRow.fullDays} full${personRow.halfDays ? ` · ${personRow.halfDays} half` : ""}`, "#FFFFFF"],
          ] as const).map(([l, v, c]) => (
            <View key={l} style={[{ flexGrow: 1, flexBasis: wide ? "22%" : "40%", minWidth: 0, borderRadius: 13, paddingVertical: 8, paddingHorizontal: 11 }, glass]}>
              <Text style={{ fontSize: 10, fontWeight: "700", letterSpacing: 0.5, color: "rgba(255,255,255,0.7)" }} numberOfLines={1}>{l.toUpperCase()}</Text>
              <Text style={{ fontSize: 14.5, fontWeight: "800", color: c, marginTop: 1, fontVariant: ["tabular-nums"] }} numberOfLines={1}>{v}</Text>
            </View>
          ))}
        </View>
      </LinearGradient>
      <View style={{ flexDirection: "row", alignItems: "center", flexWrap: "wrap", gap: 8, paddingHorizontal: 16, paddingVertical: 12 }}>
        <Segmented small value={dayFilter} onChange={(k) => setDayFilter(k as any)} options={[
          { key: "ALL", label: "All", count: days.length },
          { key: "WITH", label: "Paid days", count: days.filter((d) => Number(d.amount) > 0).length },
          { key: "ZERO", label: "₹0 days", count: days.filter((d) => !(Number(d.amount) > 0)).length },
          { key: "EDITED", label: "Changed", count: days.filter((d) => d.edited).length },
        ]} />
        <View style={{ flex: 1 }} />
        <SmallBtn label="Recalculate" tone="plain" busy={busy === "recalcPerson"} icon={<RotateCw size={12} color={C.ink} />} onPress={recalcPerson} />
        <SmallBtn label="History" tone="plain" icon={<History size={12} color={C.ink} />} onPress={() => openHistory(personRow.empId, personRow.name)} />
      </View>
    </>
  );

  const panelDays = (
    <>
      {daysLoading && days.length === 0 && <ActivityIndicator size="small" color={C.primary} style={{ marginVertical: 20 }} />}
      {!daysLoading && days.length === 0 && (
        <Text style={{ fontSize: 12.5, fontWeight: "500", color: C.faint, padding: 16 }}>No finished day in this period yet. Today is counted tomorrow.</Text>
      )}
      {!daysLoading && days.length > 0 && shownDays.length === 0 && (
        <Text style={{ fontSize: 12.5, fontWeight: "500", color: C.faint, padding: 16 }}>No day in this view.</Text>
      )}
      {shownDays.map(dayItem)}
      {days.length > 0 && (
        <Text style={{ fontSize: 11.5, fontWeight: "500", color: C.faint, padding: 16 }}>
          Present / OD = full rate · half day = half · paid days are locked · Sundays and holidays are ₹0 unless you add them.
        </Text>
      )}
    </>
  );

  const toastView = (bottom: number) => toast ? (
    <View pointerEvents="none" style={{ position: "absolute", left: 0, right: 0, bottom, alignItems: "center", paddingHorizontal: 16 }}>
      <View style={{ flexDirection: "row", alignItems: "center", gap: 8, backgroundColor: C.ink, borderRadius: 14, paddingHorizontal: 16, paddingVertical: 11, maxWidth: 520 }}>
        <CheckCircle2 size={16} color="#4ADE80" />
        <Text style={{ fontSize: 13, fontWeight: "600", color: "#fff", flexShrink: 1 }}>{toast}</Text>
      </View>
    </View>
  ) : null;

  const panel = (
    <Modal visible={!!person} transparent animationType={wide ? "fade" : "slide"} onRequestClose={() => setPerson(null)}>
      {wide ? (
        <View nativeID="paycore-themed" style={{ flex: 1, flexDirection: "row", backgroundColor: alpha(bt.heroDeep, 0.4) }}>
          <Pressable style={{ flex: 1 }} onPress={() => setPerson(null)} accessibilityLabel="Close" />
          <View style={[{ width: Math.min(620, width), height: "100%", backgroundColor: C.surface, borderTopLeftRadius: 26, borderBottomLeftRadius: 26, overflow: "hidden" }, f.float]}>
            {panelBody}
            <ScrollView keyboardShouldPersistTaps="handled">{panelDays}</ScrollView>
            {toastView(24)}
          </View>
        </View>
      ) : (
        <SafeAreaView nativeID="paycore-themed" style={{ flex: 1, backgroundColor: bt.primaryDark }} edges={["top"]}>
          <SafeAreaView style={{ flex: 1, backgroundColor: C.surface }} edges={["bottom"]}>
            {panelBody}
            <ScrollView keyboardShouldPersistTaps="handled">{panelDays}</ScrollView>
            {toastView(24)}
          </SafeAreaView>
        </SafeAreaView>
      )}
    </Modal>
  );

  // ---------------------------------------------------------------- rates tab
  const rateTile = (d: typeof rateCards[number]) => {
    const has = !!d.now;
    return (
      <View key={d.designation} style={{ flexGrow: 1, flexBasis: wide ? 220 : "100%", borderWidth: 1, borderColor: has ? C.border : `${C.warn}55`, backgroundColor: has ? C.surface : T.amber.bg, borderRadius: 18, padding: 16 }}>
        <View style={{ flexDirection: "row", alignItems: "center", gap: 10 }}>
          <Avatar id={d.designation} icon={<Users size={15} color={avatarTone(d.designation).fg} />} />
          <View style={{ flex: 1 }}>
            <Text style={{ fontSize: 13.5, fontWeight: "800", color: C.ink }} numberOfLines={1}>{d.designation}</Text>
            <Text style={{ fontSize: 11.5, fontWeight: "600", color: C.faint }}>{d.count} staff</Text>
          </View>
        </View>
        <Text style={{ fontSize: 24, fontWeight: "800", color: has ? C.ink : C.warn, marginTop: 10 }}>
          {has ? inr(d.now!.amountPerDay) : "No rate"}{has ? <Text style={{ fontSize: 12, color: C.faint }}> / day</Text> : null}
        </Text>
        <Text style={{ fontSize: 11.5, fontWeight: "600", color: C.muted, marginTop: 2 }} numberOfLines={2}>
          {has ? `Till ${nice(d.now!.toDate)}` : "These staff get ₹0 today"}
          {d.next ? ` · ${inr(d.next.amountPerDay)} from ${nice(d.next.fromDate)}` : ""}
        </Text>
        <View style={{ flexDirection: "row", gap: 6, marginTop: 12 }}>
          {has && <SmallBtn label="Edit" icon={<Pencil size={11} color={C.primary} />} onPress={() => openEdit(d.now!)} />}
          <SmallBtn label={has ? "New rate from a date" : "Set rate"} filled={!has} icon={<Plus size={12} color={has ? C.primary : "#fff"} />}
            onPress={() => openNewRule({ designations: [d.designation], amount: has ? Number(d.now!.amountPerDay) : undefined })} />
        </View>
      </View>
    );
  };

  const ruleActions = (r: Rule) => (
    <View style={{ flexDirection: "row", gap: 6, justifyContent: "flex-end" }}>
      <SmallBtn label="Edit" icon={<Pencil size={11} color={C.primary} />} onPress={() => openEdit(r)} />
      {r.paidDays === 0 ? (
        <IconBtn size={30} tone="danger" label="Delete rule" onPress={() => deleteRule(r)}><Trash2 size={13} color="#BE123C" /></IconBtn>
      ) : (
        <IconBtn size={30} disabled label="Paid days: cannot delete" onPress={() => {}}><Lock size={13} color={C.muted} /></IconBtn>
      )}
    </View>
  );
  const ruleWho = (r: Rule) => (
    <View style={{ flexDirection: "row", alignItems: "center", gap: 10, flexShrink: 1 }}>
      {r.scope === "GROUP"
        ? <Avatar id={r.designation || ""} icon={<Users size={15} color={avatarTone(r.designation || "").fg} />} />
        : <Avatar id={r.empId || ""} name={r.name} />}
      <View style={{ flexShrink: 1 }}>
        <Text style={{ fontSize: 13, fontWeight: "700", color: C.ink }} numberOfLines={1}>{r.scope === "GROUP" ? r.designation : r.name || r.empId}</Text>
        <Text style={{ fontSize: 11.5, fontWeight: "600", color: C.faint }} numberOfLines={1}>
          {r.scope === "GROUP" ? `Designation${desigCount(r.designation) !== undefined ? ` · ${desigCount(r.designation)} staff` : ""}` : `Own rate · ${r.empId}`}
        </Text>
      </View>
    </View>
  );

  const RC = { who: 2.4, period: 1.9, amt: 0.8, st: 1, paid: 0.8, note: 1.4, act: 1.1 };
  const rulesList = (
    <View style={[card, { overflow: "hidden" }]}>
      <CardHead icon={<Layers size={17} color={C.primary} />} title="All rules" sub="Every rate with its dates, including past ones"
        right={rulesLoading ? <ActivityIndicator size="small" color={C.primary} /> : null} />
      <View style={{ flexDirection: "row", alignItems: "center", flexWrap: "wrap", gap: 8, paddingHorizontal: 16, paddingBottom: 12 }}>
        <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ flexGrow: 0 }}>
          <Segmented small options={[
            { key: "ALL", label: "All", count: ruleCounts.ALL }, { key: "ACTIVE", label: "Active", count: ruleCounts.ACTIVE },
            { key: "UPCOMING", label: "Upcoming", count: ruleCounts.UPCOMING }, { key: "ENDED", label: "Ended", count: ruleCounts.ENDED },
          ]} value={ruleFilter} onChange={(k) => setRuleFilter(k as any)} />
        </ScrollView>
        {wide ? searchBox(ruleSearch, setRuleSearch, "Search group or person", 240) : <View style={{ flexDirection: "row", width: "100%" }}>{searchBox(ruleSearch, setRuleSearch, "Search group or person")}</View>}
      </View>
      {wide && rulesShown.length > 0 && (
        <View style={{ flexDirection: "row", alignItems: "center", gap: 12, paddingHorizontal: 16, paddingVertical: 10, backgroundColor: C.row, borderTopWidth: 1, borderBottomWidth: 1, borderColor: C.border }}>
          <Th w={RC.who}>Applies to</Th><Th w={RC.period}>Period</Th><Th w={RC.amt} right>Per day</Th>
          <View style={{ flex: RC.st, paddingLeft: 8 }}><Th w={1}>Status</Th></View>
          <Th w={RC.paid} right>Paid days</Th><View style={{ flex: RC.note, paddingLeft: 8 }}><Th w={1}>Note</Th></View><Th w={RC.act} right>Actions</Th>
        </View>
      )}
      {rulesShown.map((r) => {
        const st = RULE_META[ruleState(r)];
        const ended = ruleState(r) === "ENDED";
        return wide ? (
          <View key={r.id} style={{ flexDirection: "row", alignItems: "center", gap: 12, paddingHorizontal: 16, paddingVertical: 11, borderBottomWidth: 1, borderBottomColor: C.border, opacity: ended ? 0.7 : 1 }}>
            <View style={{ flex: RC.who }}>{ruleWho(r)}</View>
            <Td w={RC.period}>{nice(r.fromDate)} – {nice(r.toDate)}</Td>
            <Td w={RC.amt} right bold>{inr(r.amountPerDay)}</Td>
            <View style={{ flex: RC.st, paddingLeft: 8 }}><Pill label={st.label} fg={st.fg} bg={st.bg} /></View>
            <Td w={RC.paid} right>{r.paidDays}</Td>
            <View style={{ flex: RC.note, paddingLeft: 8 }}><Text style={{ fontSize: 12.5, color: C.muted }} numberOfLines={2}>{r.note || "—"}</Text></View>
            <View style={{ flex: RC.act }}>{ruleActions(r)}</View>
          </View>
        ) : (
          <View key={r.id} style={{ paddingHorizontal: 14, paddingVertical: 12, borderTopWidth: 1, borderTopColor: C.border, opacity: ended ? 0.7 : 1 }}>
            <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
              <View style={{ flex: 1 }}>{ruleWho(r)}</View>
              <Text style={{ fontSize: 15, fontWeight: "800", color: C.ink }}>{inr(r.amountPerDay)}<Text style={{ fontSize: 11, color: C.faint }}>/day</Text></Text>
            </View>
            <View style={{ flexDirection: "row", alignItems: "center", gap: 8, marginTop: 8 }}>
              <Pill label={st.label} fg={st.fg} bg={st.bg} />
              <Text style={{ flex: 1, fontSize: 11.5, fontWeight: "600", color: C.muted }} numberOfLines={2}>
                {nice(r.fromDate)} – {nice(r.toDate)}{r.paidDays > 0 ? ` · ${r.paidDays} paid` : ""}{r.note ? ` · ${r.note}` : ""}
              </Text>
              {ruleActions(r)}
            </View>
          </View>
        );
      })}
      {rulesShown.length === 0 && !rulesLoading && (
        <Empty icon={<Layers size={22} color={C.primary} />} title={rules.length ? "No rule matches" : "No rules yet"}
          text={rules.length ? "Try another status or search." : "Set a rate for a designation above to start."} />
      )}
    </View>
  );

  const ratesTab = (
    <>
      <View style={[card, { marginBottom: 12 }]}>
        <CardHead icon={<Wallet size={17} color={C.primary} />} title="Today's rates" sub="Amount per working day by designation"
          right={<Button label="New rule" icon={<Plus size={15} color="#fff" />} onPress={() => openNewRule()} />} />
        <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 10, paddingHorizontal: 16, paddingBottom: 16 }}>
          {rateCards.length === 0 && <Text style={{ fontSize: 12.5, fontWeight: "500", color: C.faint }}>No sales staff found (work mode SALES).</Text>}
          {rateCards.map(rateTile)}
        </View>
        {(personalRules.length > 0 || uncovered.length > 0) && (
          <View style={{ borderTopWidth: 1, borderTopColor: C.border, paddingHorizontal: 16, paddingVertical: 12, gap: 8 }}>
            {personalRules.length > 0 && (
              <Text style={{ fontSize: 12.5, fontWeight: "600", color: C.text }}>
                <Text style={{ fontWeight: "800", color: C.ink }}>Own rates: </Text>
                {personalRules.map((r) => `${r.name || r.empId} ${inr(r.amountPerDay)}${ruleState(r) === "UPCOMING" ? ` from ${nice(r.fromDate)}` : ""}`).join(" · ")}
              </Text>
            )}
            {uncovered.length > 0 && (
              <View style={{ flexDirection: "row", alignItems: "center", flexWrap: "wrap", gap: 8 }}>
                <AlertTriangle size={14} color={C.warn} />
                <Text style={{ flex: 1, minWidth: 200, fontSize: 12.5, fontWeight: "600", color: C.text }}>
                  {uncovered.length} {uncovered.length === 1 ? "person has" : "people have"} no rate today: {uncovered.slice(0, 4).map((s) => `${s.name} (${s.empId})`).join(", ")}{uncovered.length > 4 ? ` +${uncovered.length - 4}` : ""}
                </Text>
                <SmallBtn label="Set rate" icon={<Plus size={12} color={C.primary} />} onPress={fixUncovered} />
              </View>
            )}
          </View>
        )}
      </View>
      {rulesList}
    </>
  );

  // ---------------------------------------------------------------- statements
  const SC = { period: 1.8, filter: 1.6, emp: 0.8, days: 0.7, by: 1.3, on: 1, total: 1 };
  const statementsView = (
    <View style={[card, { overflow: "hidden" }]}>
      <CardHead icon={<Receipt size={17} color={C.primary} />} title="Paid statements" sub="Each time allowance was marked as paid"
        right={statements.length > 0 ? <Text style={{ fontSize: 12.5, fontWeight: "700", color: T.green.fg }}>{inr(statements.reduce((a, s) => a + (Number(s.total) || 0), 0))} paid in all</Text> : null} />
      {wide && statements.length > 0 && (
        <View style={{ flexDirection: "row", gap: 12, paddingHorizontal: 16, paddingVertical: 10, backgroundColor: C.row, borderTopWidth: 1, borderBottomWidth: 1, borderColor: C.border }}>
          <Th w={SC.period}>Period</Th><Th w={SC.filter}>Covers</Th><Th w={SC.emp} right>Staff</Th><Th w={SC.days} right>Days</Th>
          <Th w={SC.by}>Paid by</Th><Th w={SC.on}>Paid on</Th><Th w={SC.total} right>Amount</Th>
        </View>
      )}
      {statements.map((s) => wide ? (
        <View key={s.id} style={{ flexDirection: "row", alignItems: "center", gap: 12, paddingHorizontal: 16, paddingVertical: 12, borderBottomWidth: 1, borderBottomColor: C.border }}>
          <Td w={SC.period} bold>{nice(s.fromDate)} – {nice(s.toDate)}</Td>
          <Td w={SC.filter} color={C.muted}>{s.filter || "All"}</Td>
          <Td w={SC.emp} right>{s.employees}</Td>
          <Td w={SC.days} right>{s.days}</Td>
          <Td w={SC.by}>{s.paidBy || "-"}</Td>
          <Td w={SC.on}>{nice(s.paidAt)}</Td>
          <Td w={SC.total} right bold color={T.green.fg}>{inr(s.total)}</Td>
        </View>
      ) : (
        <View key={s.id} style={{ paddingHorizontal: 14, paddingVertical: 12, borderTopWidth: 1, borderTopColor: C.border }}>
          <View style={{ flexDirection: "row", justifyContent: "space-between", gap: 8 }}>
            <Text style={{ fontSize: 13, fontWeight: "800", color: C.ink }}>{nice(s.fromDate)} – {nice(s.toDate)}</Text>
            <Text style={{ fontSize: 13.5, fontWeight: "800", color: T.green.fg }}>{inr(s.total)}</Text>
          </View>
          <Text style={{ fontSize: 11.5, fontWeight: "600", color: C.muted, marginTop: 3 }}>
            {s.filter || "All"} · {s.employees} staff · {s.days} day(s) · paid by {s.paidBy || "-"} on {nice(s.paidAt)}
          </Text>
        </View>
      ))}
      {statements.length === 0 && (
        <Empty icon={<Receipt size={22} color={C.primary} />} title="Nothing marked as paid yet"
          text="When you pay allowance on the first tab, a statement appears here." />
      )}
    </View>
  );

  // ================================================================ page
  const heroBody = (
    <>
      <View style={{ flexDirection: "row", flexWrap: wide ? "wrap" : "nowrap", alignItems: "center", gap: wide ? 16 : 10 }}>
        <View style={{ flexDirection: "row", alignItems: "center", gap: wide ? 16 : 12, flex: 1, minWidth: wide ? 300 : 0 }}>
          {backBtn}
          {heroTitle}
        </View>
        {tab === "report" ? <View style={{ flexDirection: "row", gap: wide ? 10 : 8 }}>{historyBtn}{excelBtn}</View> : null}
      </View>
      <View style={{ flexDirection: wide ? "row" : "column", flexWrap: wide ? "wrap" : "nowrap", alignItems: wide ? "center" : "stretch", gap: wide ? 14 : 10, marginTop: wide ? 20 : 16 }}>
        {TabBar}
        {tab === "report" ? (
          wide ? <>{monthStepper}{customBtn}</> : (
            <View style={{ flexDirection: "row", gap: 8 }}>
              <View style={{ flex: 1 }}>{monthStepper}</View>
              {customBtn}
            </View>
          )
        ) : null}
      </View>
      {tab === "report" ? customPickers : null}
      {tab === "report" ? <View style={{ marginTop: 12 }}>{calcLine}</View> : null}
    </>
  );

  // the first card floats over the bottom of the header
  const tabContent = (
    <View style={{ marginTop: isWebDesktop ? -64 : -56 }}>
      {tab === "report" && (
        <>
          {paySummary}
          {attention}
          {staffList}
        </>
      )}
      {tab === "rules" && ratesTab}
      {tab === "statements" && statementsView}
    </View>
  );

  const webPage = (
    <ScreenContainer>
      <View style={{ paddingBottom: 24 }}>
        {hero(88, heroBody)}
        {tabContent}
      </View>
    </ScreenContainer>
  );

  const phonePage = (
    <SafeAreaView style={{ flex: 1, backgroundColor: bt.primaryDark }} edges={["top"]}>
      <ScrollView style={{ flex: 1 }} showsVerticalScrollIndicator={false} keyboardShouldPersistTaps="handled"
        contentContainerStyle={{ flexGrow: 1, backgroundColor: bt.canvas, paddingBottom: tabSpace.contentPadding }}>
        {hero(76, heroBody)}
        <View style={{ paddingHorizontal: 16 }}>{tabContent}</View>
      </ScrollView>
    </SafeAreaView>
  );

  return (
    // nativeID: the website's shared stylesheet leaves this page in the company font (see webDesktopStyles.web.ts)
    <View nativeID="paycore-themed" style={{ flex: 1, backgroundColor: bt.canvas }}>
        {isWebDesktop ? webPage : phonePage}

        {panel}

        {/* pay */}
        <Dialog visible={payOpen} title="Review & pay" subtitle={`${rangeLabel(from, to)} · paid days are locked after this`} onClose={() => setPayOpen(false)} width={560}
          footer={<>
            <Button label="Cancel" variant="secondary" onPress={() => setPayOpen(false)} />
            <Button label={payData && payData.unpaid > 0 ? `Mark ${inr(payData.unpaid)} as paid` : "Nothing to pay"} variant="success"
              disabled={!payData || !(payData.unpaid > 0) || payLoading} busy={busy === "paid"} icon={<CheckCircle2 size={15} color="#fff" />} onPress={doMarkPaid} />
          </>}>
          <FieldLabel>Who to pay</FieldLabel>
          <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 6, marginBottom: 14 }}>
            <Chip label="Everyone" on={payDesig === "ALL"} onPress={() => { setPayDesig("ALL"); loadPay("ALL"); }} />
            {desigs.map((d) => <Chip key={d.designation} label={d.designation} on={payDesig === d.designation} onPress={() => { setPayDesig(d.designation); loadPay(d.designation); }} />)}
          </View>
          {review.length > 0 && (
            <Notice tone="warn">{review.length} worked Sunday / holiday day(s) are still at ₹0. Close this and use "Check before paying" if they should be paid.</Notice>
          )}
          {payLoading && <ActivityIndicator size="small" color={C.primary} style={{ marginVertical: 16 }} />}
          {!payLoading && payData && (
            <>
              <View style={{ borderWidth: 1, borderColor: C.border, borderRadius: 14, overflow: "hidden", marginBottom: 12 }}>
                {payData.rows.length === 0 && <Text style={{ fontSize: 12.5, color: C.faint, padding: 14 }}>No unpaid allowance for this choice.</Text>}
                {payData.rows.map((r, i) => (
                  <View key={r.empId} style={{ flexDirection: "row", alignItems: "center", gap: 10, paddingHorizontal: 12, paddingVertical: 9, borderTopWidth: i ? 1 : 0, borderTopColor: C.border }}>
                    <Avatar id={r.empId} name={r.name} size={28} />
                    <View style={{ flex: 1 }}>
                      <Text style={{ fontSize: 12.5, fontWeight: "700", color: C.ink }} numberOfLines={1}>{r.name}</Text>
                      <Text style={{ fontSize: 11, fontWeight: "600", color: C.faint }}>{r.empId} · {r.designation}</Text>
                    </View>
                    <Text style={{ fontSize: 13, fontWeight: "800", color: C.ink }}>{inr(r.unpaid)}</Text>
                  </View>
                ))}
              </View>
              <View style={{ flexDirection: "row", justifyContent: "space-between", alignItems: "center" }}>
                <Text style={{ fontSize: 13, fontWeight: "700", color: C.muted }}>{payData.rows.length} staff</Text>
                <Text style={{ fontSize: 18, fontWeight: "800", color: C.ink }}>{inr(payData.unpaid)}</Text>
              </View>
            </>
          )}
        </Dialog>

        {/* new rule */}
        <Dialog visible={ruleOpen} title="New rule" subtitle="Amount per working day for a designation or one person" onClose={() => setRuleOpen(false)} width={540}
          footer={<>
            <Button label="Cancel" variant="secondary" onPress={() => setRuleOpen(false)} />
            <Button label="Save rule" busy={saving} icon={<Check size={15} color="#fff" />} onPress={saveRule} />
          </>}>
          <FieldLabel>Applies to</FieldLabel>
          <View style={{ flexDirection: "row", gap: 8, marginBottom: 14 }}>
            {([["GROUP", "Designation", "Everyone in a group"], ["INDIVIDUAL", "One employee", "Their own rate"]] as const).map(([k, t, s]) => {
              const on = scope === k;
              return (
                <Pressable key={k} onPress={() => setScope(k)} accessibilityRole="radio" accessibilityState={{ checked: on }}
                  style={{ flex: 1, borderWidth: on ? 2 : 1, borderColor: on ? C.primary : C.border, backgroundColor: on ? C.primarySoft : C.surface, borderRadius: 14, paddingHorizontal: on ? 11 : 12, paddingVertical: on ? 9 : 10 }}>
                  <Text style={{ fontSize: 13, fontWeight: "800", color: C.ink }}>{t}</Text>
                  <Text style={{ fontSize: 11.5, fontWeight: "500", color: C.muted }}>{s}</Text>
                </Pressable>
              );
            })}
          </View>

          {scope === "GROUP" ? (
            <View style={{ marginBottom: 14 }}>
              <FieldLabel>Designations</FieldLabel>
              <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 6 }}>
                {desigs.length === 0 && <Text style={{ fontSize: 12, fontWeight: "500", color: C.faint }}>No sales staff found (work mode SALES).</Text>}
                {desigs.map((d) => (
                  <Chip key={d.designation} icon label={d.designation} count={d.count} on={pickedDesigs.includes(d.designation)} onPress={() => toggleDesig(d.designation)} />
                ))}
              </View>
            </View>
          ) : (
            <View style={{ marginBottom: 14 }}>
              <FieldLabel>Sales employee</FieldLabel>
              {pickedEmp ? (
                <View style={{ flexDirection: "row", alignItems: "center", gap: 10, borderWidth: 1, borderColor: C.primary, backgroundColor: C.primarySoft, borderRadius: 14, padding: 10 }}>
                  <Avatar id={pickedEmp.empId} name={pickedEmp.name} />
                  <View style={{ flex: 1 }}>
                    <Text style={{ fontSize: 13, fontWeight: "700", color: C.ink }}>{pickedEmp.name}</Text>
                    <Text style={{ fontSize: 11.5, fontWeight: "600", color: C.muted }}>{pickedEmp.empId} · {pickedEmp.designation}</Text>
                  </View>
                  <Pressable onPress={() => setPickedEmp(null)} accessibilityLabel="Change employee"><X size={16} color={C.muted} /></Pressable>
                </View>
              ) : (
                <>
                  <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 6, marginBottom: 8 }}>
                    <Chip label="All" count={staff.length} on={empGroup === "ALL"} onPress={() => setEmpGroup("ALL")} />
                    {staffGroups.map(([g, n]) => <Chip key={g} label={g} count={n} on={empGroup === g} onPress={() => setEmpGroup(g)} />)}
                  </View>
                  <View style={{ flexDirection: "row", marginBottom: 8 }}>{searchBox(empSearch, setEmpSearch, empGroup === "ALL" ? "Search name or ID" : `Search in ${empGroup}`)}</View>
                  <View style={{ borderWidth: 1, borderColor: C.border, borderRadius: 14, maxHeight: 240, overflow: "hidden" }}>
                    <ScrollView nestedScrollEnabled>
                      {staffShown.length === 0 && <Text style={{ fontSize: 12, fontWeight: "500", color: C.faint, padding: 12 }}>No sales employee matches.</Text>}
                      {staffShown.map(({ group, people }) => (
                        <View key={group}>
                          <View style={{ paddingHorizontal: 12, paddingVertical: 6, backgroundColor: C.row, borderBottomWidth: 1, borderBottomColor: C.border }}>
                            <Text style={{ fontSize: 10.5, fontWeight: "800", color: C.primary, textTransform: "uppercase", letterSpacing: 0.5 }}>{group} · {people.length}</Text>
                          </View>
                          {people.map((s) => (
                            <Pressable key={s.empId} onPress={() => setPickedEmp(s)}
                              style={(st: any) => ({ flexDirection: "row", alignItems: "center", gap: 8, paddingHorizontal: 12, paddingVertical: 9, borderBottomWidth: 1, borderBottomColor: C.canvas, backgroundColor: st.hovered ? C.primarySoft : C.surface })}>
                              <Text style={{ flex: 1, fontSize: 12.5, fontWeight: "700", color: C.ink }}>{s.name}</Text>
                              <Text style={{ fontSize: 11.5, fontWeight: "600", color: C.faint }}>{s.empId}</Text>
                            </Pressable>
                          ))}
                        </View>
                      ))}
                    </ScrollView>
                  </View>
                </>
              )}
            </View>
          )}

          <View style={{ flexDirection: "row", gap: 8, marginBottom: 14 }}>
            <View style={{ flex: 1 }}><CrossPlatformDatePicker label="From" value={rFrom} onChange={(v: string) => { setRFrom(v); if (v > rTo) setRTo(v); }} /></View>
            <View style={{ flex: 1 }}><CrossPlatformDatePicker label="To" value={rTo} onChange={(v: string) => { setRTo(v); if (v < rFrom) setRFrom(v); }} /></View>
          </View>
          <View style={{ flexDirection: "row", gap: 8, marginBottom: 14 }}>
            <View style={{ width: 140 }}>
              <FieldLabel>Amount / day</FieldLabel>
              <View style={inputBox}>
                <Text style={{ fontSize: 15, fontWeight: "800", color: C.faint }}>₹</Text>
                <TextInput value={amount} onChangeText={setAmount} keyboardType="decimal-pad" placeholder="250" placeholderTextColor={C.faint} style={[inputText, { fontSize: 15, fontWeight: "800" }]} />
              </View>
            </View>
            <View style={{ flex: 1 }}>
              <FieldLabel>Note (optional)</FieldLabel>
              <View style={inputBox}>
                <TextInput value={note} onChangeText={setNote} placeholder="e.g. Erode – Salem route" placeholderTextColor={C.faint} style={inputText} />
              </View>
            </View>
          </View>
          {previewStaff > 0 && Number(amount) > 0 && (
            <View style={{ borderRadius: 14, backgroundColor: C.row, borderWidth: 1, borderStyle: "dashed", borderColor: C.borderStrong, padding: 12, marginBottom: 12 }}>
              <Text style={{ fontSize: 12, fontWeight: "500", color: C.text, lineHeight: 18 }}>
                <Text style={{ fontWeight: "800", color: C.ink }}>Preview</Text> · {previewStaff} staff · {inr(amount)} per working day · {rangeLabel(rFrom, rTo)}
              </Text>
            </View>
          )}
          <View style={{ flexDirection: "row", gap: 8, borderRadius: 14, backgroundColor: C.infoSoft, paddingHorizontal: 12, paddingVertical: 10 }}>
            <Info size={15} color={C.info} />
            <Text style={{ flex: 1, fontSize: 11.5, fontWeight: "600", color: C.info, lineHeight: 16 }}>
              Present / OD = full rate · half day = half · half day with a permission of 1 hour or less = full. A person's own rate beats the designation rate. Two rules for the same group or person cannot overlap. Figures update as soon as you save.
            </Text>
          </View>
        </Dialog>

        {/* edit rule */}
        <Dialog visible={!!edit} title="Change rule" onClose={() => setEdit(null)} width={480}
          subtitle={edit ? `${edit.scope === "GROUP" ? edit.designation : `${edit.name || ""} · ${edit.empId}`}` : undefined}
          footer={<>
            <Button label="Cancel" variant="secondary" onPress={() => setEdit(null)} />
            <Button label="Save changes" busy={busy === "edit"} icon={<Check size={15} color="#fff" />} onPress={saveEdit} />
          </>}>
          {edit && edit.paidDays > 0 && <Notice tone="warn">{edit.paidDays} day(s) already paid: only the end date and note can change. For a new amount, use "New rate from a date".</Notice>}
          <View style={{ flexDirection: "row", gap: 8, marginBottom: 14 }}>
            <View style={{ flex: 1 }}><CrossPlatformDatePicker label="From date" value={editFrom} onChange={(v: string) => setEditFrom(v)} /></View>
            <View style={{ flex: 1 }}><CrossPlatformDatePicker label="To date" value={editTo} onChange={(v: string) => setEditTo(v)} /></View>
          </View>
          <FieldLabel>Amount per day</FieldLabel>
          <View style={[inputBox, { marginBottom: 14 }]}>
            <Text style={{ fontSize: 15, fontWeight: "800", color: C.faint }}>₹</Text>
            <TextInput value={editAmount} onChangeText={setEditAmount} keyboardType="decimal-pad" style={[inputText, { fontSize: 15, fontWeight: "800" }]} />
          </View>
          <FieldLabel>Note</FieldLabel>
          <View style={inputBox}>
            <TextInput value={editNote} onChangeText={setEditNote} placeholder="Optional" placeholderTextColor={C.faint} style={inputText} />
          </View>
        </Dialog>

        {/* edit history */}
        <Dialog visible={!!hist} title="Edit history" subtitle={`${hist?.title || ""} · ${nice(from)} – ${nice(to)}`} onClose={() => setHist(null)} width={560}>
          {histLoading && <ActivityIndicator size="small" color={C.primary} style={{ marginVertical: 16 }} />}
          {!histLoading && hist && hist.rows.length === 0 && (
            <Empty icon={<History size={22} color={C.primary} />} title="No changes" text="No day was changed in this period." />
          )}
          {(hist?.rows || []).map((h) => {
            const tone = h.action === "REMOVED" ? { fg: C.danger, bg: C.dangerSoft } : h.action === "RESET" ? T.slate : T.indigo;
            return (
              <View key={h.id} style={{ borderWidth: 1, borderColor: C.border, borderRadius: 14, padding: 12, marginBottom: 8 }}>
                <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 8 }}>
                  <Text style={{ fontSize: 13, fontWeight: "800", color: C.ink, flexShrink: 1 }}>
                    {nice(h.date)}{hist?.title === "All sales staff" ? ` · ${h.name || h.empId}` : ""}
                  </Text>
                  <Pill label={ACTION_LABEL[h.action] || h.action} fg={tone.fg} bg={tone.bg} />
                </View>
                <Text style={{ fontSize: 13, fontWeight: "700", color: C.ink, marginTop: 6 }}>
                  <Text style={{ color: C.muted, textDecorationLine: "line-through" }}>{inr(h.oldAmount)}</Text>  →  {inr(h.newAmount)}
                </Text>
                {!!h.reason && <Text style={{ fontSize: 12, fontWeight: "500", color: C.text, marginTop: 3 }}>Reason: {h.reason}</Text>}
                <Text style={{ fontSize: 11, fontWeight: "500", color: C.faint, marginTop: 4 }}>
                  By {h.byName || h.by || "-"}{h.by && h.byName ? ` (${h.by})` : ""} · {nice(h.at)} {String(h.at).slice(11, 16)}
                </Text>
              </View>
            );
          })}
        </Dialog>

      {!person && toastView(isWebDesktop ? 28 : tabSpace.bottomOffset + TAB_BAR_HEIGHT + 14)}
    </View>
  );
}
