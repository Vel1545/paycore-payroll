import React, { useCallback, useEffect, useMemo, useState } from "react";
import { View, TextInput, ActivityIndicator, Alert, Platform, Pressable, ScrollView } from "react-native";
import { ChevronLeft, ShieldCheck, ShieldAlert, Mail, RefreshCw, Search, Users, X, Info, CalendarDays, LogIn, Lock, FileCheck2, PenLine, Send } from "lucide-react-native";
import { LinearGradient } from "expo-linear-gradient";
import { SafeAreaView } from "react-native-safe-area-context";
import ScreenContainer from "../components/ScreenContainer";
import { BASE_HOST } from "../constants/config";
import { useAuth } from "../context/AuthContext";
import { UserSession } from "../services/UserSession";
import { useResponsive } from "../hooks/useResponsive";
import { useTabBarSpace } from "../hooks/useTabBarSpace";
import { Text } from "../components/ui/AppText";
import { alpha, useBrand } from "../theme/brandTheme";
import { finish, RADIUS } from "../theme/finish";
import { fontFamilyFor } from "../theme/fonts";

type Row = {
  empId: string;
  name?: string;
  email?: string;
  designation?: string;
  department?: string;
  doj?: string;
  loginEnabled: boolean;
  exempt: boolean;
  acceptedCount: number;
  requiredCount: number;
  policyStatus: "ACCEPTED" | "PARTLY" | "PENDING" | "EXEMPT";
  acceptedAt?: string;
  signatureName?: string;
  deviceId?: string;
  mailStatus?: "SENT" | "FAILED" | "NO_EMAIL" | null;
  mailSentAt?: string;
  mailError?: string;
};

type Filter = "ALL" | "PENDING" | "ACCEPTED";

const fmt = (s?: string) => {
  if (!s) return "-";
  const d = new Date(s.replace(" ", "T"));
  if (isNaN(d.getTime())) return s;
  return d.toLocaleString("en-IN", { day: "2-digit", month: "short", year: "numeric", hour: "numeric", minute: "2-digit" });
};
const fmtDay = (s?: string) => {
  if (!s) return "-";
  const d = new Date(s.substring(0, 10) + "T00:00:00");
  return isNaN(d.getTime()) ? s : d.toLocaleDateString("en-IN", { day: "2-digit", month: "short", year: "numeric" });
};

// Admin: new joiners (date of joining on / after the policy start date) - login on/off, welcome mail and
// policy acceptance with the e-signature. Resend the welcome mail from here.
export default function PolicyAcceptanceReportScreen({ navigation }: { navigation?: any }) {
  const { isWebDesktop } = useResponsive();
  const bt = useBrand();
  const fin = finish(bt);
  const tabSpace = useTabBarSpace();
  const { user } = useAuth();
  const myEmpId = String(user?.empId || user?.userId || UserSession.empId || "");
  const [rows, setRows] = useState<Row[]>([]);
  const [dojFrom, setDojFrom] = useState<string | null>(null);
  const [mode, setMode] = useState<string>("");
  const [loading, setLoading] = useState(false);
  const [filter, setFilter] = useState<Filter>("ALL");
  const [q, setQ] = useState("");
  const [sending, setSending] = useState<string | null>(null);

  const notify = (t: string, m: string) => (Platform.OS === "web" ? window.alert(`${t}\n${m}`) : Alert.alert(t, m));
  const goBack = () => (navigation?.canGoBack?.() ? navigation.goBack() : navigation?.navigate("AdminHub"));

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch(`${BASE_HOST}/api/admin/policies/acceptances`, { cache: "no-store" });
      const j = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(j?.message || `HTTP ${res.status}`);
      setRows(j?.rows || []);
      setDojFrom(j?.dojFrom || null);
      setMode(j?.checkinMode || "");
    } catch (e: any) {
      notify("Could not load", e?.message || "Try again");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  const doResend = async (r: Row) => {
    setSending(r.empId);
    try {
      const res = await fetch(
        `${BASE_HOST}/api/admin/policies/welcome-mail/${encodeURIComponent(r.empId)}?adminEmpId=${encodeURIComponent(myEmpId)}`,
        { method: "POST" }
      );
      const j = await res.json().catch(() => ({}));
      notify(res.ok ? "Welcome mail sent" : "Mail not sent", j?.message || (res.ok ? "Sent." : `HTTP ${res.status}`));
      await load();
    } catch (e: any) {
      notify("Mail not sent", e?.message || "Try again");
    } finally {
      setSending(null);
    }
  };

  const resend = (r: Row) => {
    const msg = `Send the welcome mail (Employee ID + app link + login steps) to ${r.name || r.empId} at ${r.email || "-"}?`;
    if (Platform.OS === "web") {
      if (window.confirm(msg)) doResend(r);
    } else {
      Alert.alert("Welcome mail", msg, [{ text: "Cancel", style: "cancel" }, { text: "Send", onPress: () => doResend(r) }]);
    }
  };

  const shown = useMemo(() => {
    const text = q.trim().toLowerCase();
    return rows.filter((r) => {
      if (filter === "ACCEPTED" && r.policyStatus !== "ACCEPTED") return false;
      if (filter === "PENDING" && (r.policyStatus === "ACCEPTED" || r.policyStatus === "EXEMPT")) return false;
      if (!text) return true;
      return `${r.empId} ${r.name || ""} ${r.department || ""}`.toLowerCase().includes(text);
    });
  }, [rows, filter, q]);

  const pendingCount = rows.filter((r) => r.policyStatus === "PENDING" || r.policyStatus === "PARTLY").length;
  const acceptedCount = rows.filter((r) => r.policyStatus === "ACCEPTED").length;
  const subtitle = dojFrom ? `New joiners from ${fmtDay(dojFrom)}` : "Policy screen is off (no start date)";

  // ---------------------------------------------------------------- styles
  const wide = isWebDesktop;
  const card = [{ backgroundColor: bt.card, borderWidth: 1, borderColor: alpha(bt.hero, 0.06), borderRadius: RADIUS.card }, fin.card];
  const glass = { borderWidth: 1, borderColor: "rgba(255,255,255,0.2)", backgroundColor: "rgba(255,255,255,0.10)" };
  const hover = (st: any) => (st.hovered ? { backgroundColor: "rgba(255,255,255,0.18)" } : null);
  const RED = "#E4453C";
  const GREEN = "#059669";
  const AMBER = "#D97706";
  const TONE: Record<string, { color: string; text: string }> = {
    ACCEPTED: { color: GREEN, text: "Accepted" },
    PARTLY: { color: AMBER, text: "Partly accepted" },
    PENDING: { color: RED, text: "Not accepted" },
    EXEMPT: { color: bt.muted, text: "Exempt" },
  };
  const mailSent = rows.filter((r) => r.mailStatus === "SENT").length;
  const mailBad = rows.filter((r) => r.mailStatus === "FAILED" || r.mailStatus === "NO_EMAIL").length;
  const needAccept = rows.filter((r) => r.policyStatus !== "EXEMPT").length;
  const pct = needAccept ? Math.round((acceptedCount / needAccept) * 100) : 0;
  const modeText = mode.toUpperCase() === "ENFORCE" ? "blocked" : mode.toUpperCase() === "LOG" ? "allowed (logged only)" : "allowed";

  // ---------------------------------------------------------------- hero
  const backBtn = navigation ? (
    <Pressable onPress={goBack} accessibilityRole="button" accessibilityLabel="Go back"
      style={(st: any) => [{ width: wide ? 48 : 44, height: wide ? 48 : 44, borderRadius: 15, alignItems: "center", justifyContent: "center" }, glass, hover(st)]}>
      <ChevronLeft size={20} color="#FFFFFF" />
    </Pressable>
  ) : null;
  const refreshBtn = (
    <Pressable onPress={load} accessibilityRole="button" accessibilityLabel="Refresh"
      style={(st: any) => [{ height: wide ? 48 : 44, paddingHorizontal: wide ? 16 : 0, width: wide ? undefined : 44, borderRadius: 15, flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 7 }, glass, hover(st)]}>
      {loading ? <ActivityIndicator size="small" color="#FFFFFF" /> : <RefreshCw size={16} color="#FFFFFF" />}
      {wide ? <Text style={{ fontSize: 13, fontWeight: "800", color: "#FFFFFF" }}>Refresh</Text> : null}
    </Pressable>
  );
  const tabs = (
    <View style={[{ flexDirection: "row", padding: 4, borderRadius: 16, gap: 4, alignSelf: wide ? "flex-start" : "stretch" }, glass]}>
      {([
        ["ALL", "All", rows.length],
        ["PENDING", wide ? "Not accepted" : "Pending", pendingCount],
        ["ACCEPTED", "Accepted", acceptedCount],
      ] as [Filter, string, number][]).map(([k, l, n]) => {
        const on = filter === k;
        return (
          <Pressable key={k} onPress={() => setFilter(k)} accessibilityRole="tab" accessibilityState={{ selected: on }}
            style={(st: any) => ({ flexGrow: wide ? 0 : 1, flexBasis: wide ? "auto" : 0, height: 40, paddingHorizontal: wide ? 16 : 8, borderRadius: 12, flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 7,
              backgroundColor: on ? "#FFFFFF" : st.hovered ? "rgba(255,255,255,0.12)" : "transparent" })}>
            <Text style={{ fontSize: 13, fontWeight: "900", color: on ? bt.primary : "rgba(255,255,255,0.9)" }} numberOfLines={1}>{l}</Text>
            <View style={{ minWidth: 22, height: 20, paddingHorizontal: 6, borderRadius: 7, alignItems: "center", justifyContent: "center", backgroundColor: on ? alpha(bt.primary, 0.12) : "rgba(255,255,255,0.16)" }}>
              <Text style={{ fontSize: 11, fontWeight: "900", color: on ? bt.primary : "#FFFFFF" }}>{n}</Text>
            </View>
          </Pressable>
        );
      })}
    </View>
  );
  const heroTitle = (
    <View style={{ flex: 1, minWidth: 0 }}>
      <Text style={{ fontSize: wide ? 30 : 26, lineHeight: wide ? 36 : 32, fontWeight: "800", letterSpacing: -0.6, color: "#FFFFFF" }} numberOfLines={1}>Policy acceptance</Text>
      <Text style={{ fontSize: 13.5, fontWeight: "600", color: "rgba(255,255,255,0.78)", marginTop: 2 }} numberOfLines={2}>{subtitle}</Text>
    </View>
  );
  const hero = (
    <LinearGradient colors={fin.heroGradient} locations={[0, 0.55, 1]} start={{ x: 0.15, y: 0 }} end={{ x: 0.85, y: 1 }}
      style={wide
        ? { borderRadius: 28, paddingTop: 26, paddingBottom: 92, paddingHorizontal: 26, overflow: "hidden" }
        : { paddingTop: 14, paddingBottom: 84, paddingHorizontal: 18, borderBottomLeftRadius: 30, borderBottomRightRadius: 30, overflow: "hidden" }}>
      <LinearGradient pointerEvents="none" colors={[alpha(bt.accent, 0.24), alpha(bt.accent, 0)]} start={{ x: 1, y: 0 }} end={{ x: 0.5, y: 0.8 }}
        style={{ position: "absolute", top: 0, left: 0, right: 0, bottom: 0 }} />
      {wide ? (
        <>
          <View style={{ flexDirection: "row", alignItems: "center", gap: 16 }}>
            {backBtn}
            {heroTitle}
            {refreshBtn}
          </View>
          <View style={{ marginTop: 20 }}>{tabs}</View>
        </>
      ) : (
        <>
          <View style={{ flexDirection: "row", alignItems: "center", gap: 8, minHeight: 44 }}>
            {backBtn}
            <View style={{ flex: 1 }} />
            {refreshBtn}
          </View>
          <View style={{ marginTop: 16 }}>{heroTitle}</View>
          <View style={{ marginTop: 16 }}>{tabs}</View>
        </>
      )}
    </LinearGradient>
  );

  // ---------------------------------------------------------------- summary
  const Stat = ({ icon: Icon, color, value, sub }: { icon: any; color: string; value: string; sub: string }) => (
    <View style={{ flexGrow: 1, flexBasis: wide ? 0 : "40%", minWidth: 0, flexDirection: "row", alignItems: "center", gap: 11 }}>
      <View style={{ width: wide ? 44 : 38, height: wide ? 44 : 38, borderRadius: 13, backgroundColor: alpha(color, 0.12), alignItems: "center", justifyContent: "center" }}>
        <Icon size={wide ? 19 : 17} color={color} />
      </View>
      <View style={{ flex: 1, minWidth: 0 }}>
        <Text style={{ fontSize: wide ? 17 : 15, fontWeight: "900", color: bt.dark }} numberOfLines={1}>{value}</Text>
        <Text style={{ fontSize: 11.5, fontWeight: "700", color: bt.muted }} numberOfLines={1}>{sub}</Text>
      </View>
    </View>
  );
  const summary = (
    <View style={[card, fin.float, { marginTop: wide ? -64 : -60, padding: wide ? 18 : 16 }]}>
      <View style={{ flexDirection: "row", flexWrap: "wrap", rowGap: 14, columnGap: wide ? 18 : 12 }}>
        <Stat icon={Users} color={bt.primary} value={`${rows.length} joiner${rows.length === 1 ? "" : "s"}`} sub={wide ? "New joiners in this report" : "In this report"} />
        <Stat icon={ShieldCheck} color={GREEN} value={`${acceptedCount} accepted`} sub={`${pct}% done`} />
        <Stat icon={ShieldAlert} color={RED} value={`${pendingCount} pending`} sub={wide ? "Not or partly accepted" : "Not accepted yet"} />
        <Stat icon={Mail} color={mailBad ? AMBER : bt.accent} value={`${mailSent} mailed`} sub={mailBad ? `${mailBad} not delivered` : "Welcome mail sent"} />
      </View>
      <View style={{ height: 6, borderRadius: 3, backgroundColor: alpha(GREEN, 0.12), marginTop: 16, overflow: "hidden" }}>
        <View style={{ width: `${pct}%`, height: 6, borderRadius: 3, backgroundColor: GREEN }} />
      </View>
    </View>
  );

  // ---------------------------------------------------------------- toolbar
  const toolbar = (
    <View style={[card, { padding: wide ? 16 : 14, gap: 12 }]}>
      <View style={{ height: 46, borderRadius: 14, borderWidth: 1, borderColor: bt.border, backgroundColor: bt.canvas, flexDirection: "row", alignItems: "center", paddingHorizontal: 14, gap: 10 }}>
        <Search size={16} color={bt.muted} />
        <TextInput value={q} onChangeText={setQ} placeholder="Search name, ID or department" placeholderTextColor={bt.low}
          style={[{ flex: 1, height: 44, fontSize: 14, color: bt.dark, fontFamily: fontFamilyFor(bt.font, "600"), fontWeight: "normal" }, Platform.OS === "web" ? ({ outlineStyle: "none" } as any) : null]} />
        {!!q && (
          <Pressable onPress={() => setQ("")} accessibilityRole="button" accessibilityLabel="Clear search" style={{ width: 26, height: 26, borderRadius: 8, alignItems: "center", justifyContent: "center", backgroundColor: bt.border }}>
            <X size={13} color={bt.muted} />
          </Pressable>
        )}
      </View>
      {!!mode && (
        <View style={{ flexDirection: "row", gap: 9, alignItems: "flex-start" }}>
          <Info size={15} color={bt.primary} style={{ marginTop: 1 }} />
          <Text style={{ flex: 1, fontSize: 12, fontWeight: "600", lineHeight: 17, color: bt.muted }}>
            Check-in before accepting: <Text style={{ fontWeight: "900", color: bt.dark }}>{modeText}</Text>. Employees who joined before the start date are not asked.
          </Text>
        </View>
      )}
    </View>
  );

  // ---------------------------------------------------------------- one employee
  const fact = (Icon: any, labelText: string, value: React.ReactNode, color: string = bt.muted) => (
    <View style={{ flexGrow: 1, flexBasis: "45%", minWidth: 0, flexDirection: "row", alignItems: "center", gap: 9 }}>
      <View style={{ width: 30, height: 30, borderRadius: 10, backgroundColor: alpha(color, 0.1), alignItems: "center", justifyContent: "center" }}>
        <Icon size={14} color={color} />
      </View>
      <View style={{ flex: 1, minWidth: 0 }}>
        <Text style={{ fontSize: 10.5, fontWeight: "800", color: bt.low, textTransform: "uppercase", letterSpacing: 0.5 }}>{labelText}</Text>
        {typeof value === "string" ? <Text style={{ fontSize: 13, fontWeight: "800", color: bt.dark }} numberOfLines={1}>{value}</Text> : value}
      </View>
    </View>
  );
  const empCard = (r: Row) => {
    const tone = TONE[r.policyStatus] || TONE.PENDING;
    const done = Math.min(r.acceptedCount, r.requiredCount);
    const mailBadRow = r.mailStatus === "FAILED" || r.mailStatus === "NO_EMAIL";
    const mailColor = r.mailStatus === "SENT" ? GREEN : mailBadRow ? RED : bt.muted;
    const mailText =
      r.mailStatus === "SENT" ? `Sent ${fmt(r.mailSentAt)}`
        : r.mailStatus === "FAILED" ? `Failed: ${r.mailError || "mail server error"}`
        : r.mailStatus === "NO_EMAIL" ? "No e-mail address"
        : r.loginEnabled ? "Not sent" : "Sent when the login is switched on";
    const initial = (r.name || r.empId || "?").trim().charAt(0).toUpperCase();
    return (
      <View key={r.empId} style={[card, { padding: wide ? 18 : 16, flex: wide ? 1 : undefined, minWidth: 0 }]}>
        <View style={{ flexDirection: "row", alignItems: "flex-start", gap: 12 }}>
          <View style={{ width: 44, height: 44, borderRadius: 14, backgroundColor: alpha(bt.primary, 0.1), alignItems: "center", justifyContent: "center" }}>
            <Text style={{ fontSize: 17, fontWeight: "900", color: bt.primary }}>{initial}</Text>
          </View>
          <View style={{ flex: 1, minWidth: 0 }}>
            <Text style={{ fontSize: 15, fontWeight: "900", color: bt.dark }} numberOfLines={1}>{r.name || "-"}</Text>
            <Text style={{ fontSize: 12, fontWeight: "700", color: bt.muted, marginTop: 1 }} numberOfLines={wide ? 1 : 2}>
              <Text style={{ fontWeight: "900", color: bt.primary }}>{r.empId}</Text>
              {[r.designation, r.department].filter(Boolean).length ? ` · ${[r.designation, r.department].filter(Boolean).join(" · ")}` : ""}
            </Text>
          </View>
          <View style={{ height: 26, paddingHorizontal: 10, borderRadius: 9, justifyContent: "center", backgroundColor: alpha(tone.color, 0.1) }}>
            <Text style={{ fontSize: 11.5, fontWeight: "900", color: tone.color }}>{tone.text}</Text>
          </View>
        </View>

        <View style={{ flexDirection: "row", flexWrap: "wrap", rowGap: 12, columnGap: 12, marginTop: 14, paddingTop: 14, borderTopWidth: 1, borderTopColor: bt.line }}>
          {fact(CalendarDays, "Joined", fmtDay(r.doj), bt.primary)}
          {fact(r.loginEnabled ? LogIn : Lock, "Login", <Text style={{ fontSize: 13, fontWeight: "900", color: r.loginEnabled ? GREEN : bt.muted }}>{r.loginEnabled ? "On" : "Off"}</Text>, r.loginEnabled ? GREEN : bt.muted)}
          {fact(FileCheck2, "Policies", r.exempt ? "Exempt" : (
            <View>
              <Text style={{ fontSize: 13, fontWeight: "800", color: bt.dark }}>{done} of {r.requiredCount} accepted</Text>
              <View style={{ height: 4, borderRadius: 2, backgroundColor: alpha(tone.color, 0.14), marginTop: 4, overflow: "hidden" }}>
                <View style={{ width: `${r.requiredCount ? Math.round((done / r.requiredCount) * 100) : 0}%`, height: 4, backgroundColor: tone.color }} />
              </View>
            </View>
          ), tone.color)}
          {fact(PenLine, "E-signature", r.signatureName ? (
            <Text style={{ fontSize: 13, fontWeight: "800", fontStyle: "italic", color: bt.dark }} numberOfLines={1}>{r.signatureName}</Text>
          ) : "-", r.signatureName ? "#7C3AED" : bt.muted)}
        </View>
        {(!!r.acceptedAt || !!r.deviceId) && (
          <Text style={{ fontSize: 11.5, fontWeight: "600", color: bt.low, marginTop: 10 }} numberOfLines={1}>
            {r.acceptedAt ? `Accepted ${fmt(r.acceptedAt)}` : ""}{r.acceptedAt && r.deviceId ? " · " : ""}{r.deviceId ? `Device ${r.deviceId}` : ""}
          </Text>
        )}

        <View style={{ flexDirection: wide ? "row" : "column", alignItems: wide ? "center" : "stretch", gap: 10, marginTop: 14, padding: 12, borderRadius: 14, backgroundColor: alpha(mailColor, 0.06) }}>
          <View style={{ flex: wide ? 1 : undefined, minWidth: 0, flexDirection: "row", alignItems: "flex-start", gap: 9 }}>
            <Mail size={15} color={mailColor} style={{ marginTop: 2 }} />
            <View style={{ flex: 1, minWidth: 0 }}>
              <Text style={{ fontSize: 12.5, fontWeight: "800", color: mailBadRow ? RED : bt.dark }} numberOfLines={2}>Welcome mail: {mailText}</Text>
              {!!r.email && <Text style={{ fontSize: 11.5, fontWeight: "600", color: bt.muted }} numberOfLines={1}>{r.email}</Text>}
            </View>
          </View>
          {r.loginEnabled && (
            <Pressable onPress={() => resend(r)} disabled={sending === r.empId} accessibilityRole="button"
              accessibilityLabel={`${r.mailStatus === "SENT" ? "Resend" : "Send"} welcome mail to ${r.name || r.empId}`}
              style={(st: any) => ({ height: 38, paddingHorizontal: 14, borderRadius: 12, flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 7,
                borderWidth: 1, borderColor: alpha(bt.primary, 0.35), backgroundColor: st.hovered ? alpha(bt.primary, 0.08) : bt.card })}>
              {sending === r.empId ? <ActivityIndicator size="small" color={bt.primary} /> : <Send size={14} color={bt.primary} />}
              <Text style={{ fontSize: 12.5, fontWeight: "900", color: bt.primary }}>{r.mailStatus === "SENT" ? "Resend" : "Send"} mail</Text>
            </Pressable>
          )}
        </View>
      </View>
    );
  };

  const list = loading && rows.length === 0 ? (
    <ActivityIndicator size="small" color={bt.primary} style={{ marginVertical: 30 }} />
  ) : shown.length === 0 ? (
    <View style={[card, { alignItems: "center", paddingVertical: 40, paddingHorizontal: 16 }]}>
      <View style={{ width: 60, height: 60, borderRadius: 20, backgroundColor: alpha(bt.primary, 0.08), alignItems: "center", justifyContent: "center" }}>
        <ShieldCheck size={26} color={bt.low} />
      </View>
      <Text style={{ fontSize: 14.5, fontWeight: "900", color: bt.dark, marginTop: 12 }}>No new joiners here</Text>
      <Text style={{ fontSize: 12.5, fontWeight: "600", color: bt.muted, marginTop: 4, textAlign: "center" }}>
        {q || filter !== "ALL" ? "Try another search or filter." : "New joiners show up here once they are added."}
      </Text>
    </View>
  ) : (
    wide ? (
    <View style={{ gap: 18 }}>
      {Array.from({ length: Math.ceil(shown.length / 2) }, (_, i) => (
        <View key={i} style={{ flexDirection: "row", gap: 18, alignItems: "stretch" }}>
          {empCard(shown[i * 2])}
          {shown[i * 2 + 1] ? empCard(shown[i * 2 + 1]) : <View style={{ flex: 1, minWidth: 0, padding: 18, borderWidth: 1, borderColor: "transparent" }} />}
        </View>
      ))}
    </View>
  ) : (
    <View style={{ gap: 14 }}>{shown.map(empCard)}</View>
  )
  );

  const content = (
    <View style={{ gap: 18, paddingBottom: 24 }}>
      {summary}
      {toolbar}
      {list}
    </View>
  );

  return (
    <View nativeID="paycore-themed" style={{ flex: 1, backgroundColor: bt.canvas }}>
      {wide ? (
        <ScreenContainer webMaxWidth={1100}>
          {hero}
          {content}
        </ScreenContainer>
      ) : (
        <SafeAreaView edges={["top"]} style={{ flex: 1, backgroundColor: bt.primaryDark }}>
          <ScrollView showsVerticalScrollIndicator={false} keyboardShouldPersistTaps="handled"
            contentContainerStyle={{ flexGrow: 1, backgroundColor: bt.canvas, paddingBottom: tabSpace.contentPadding }}>
            {hero}
            <View style={{ paddingHorizontal: 16 }}>{content}</View>
          </ScrollView>
        </SafeAreaView>
      )}
    </View>
  );
}
