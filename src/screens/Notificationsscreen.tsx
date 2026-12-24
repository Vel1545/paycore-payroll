import React, { useCallback, useEffect, useState } from "react";
import { View, ScrollView, Switch, Platform, Pressable, ActivityIndicator } from "react-native";
import { ChevronLeft, ChevronRight, Megaphone, MessageSquare, CheckCircle2, XCircle, Bell, BellOff, BellRing, Volume2, CheckCheck, CalendarClock, ClipboardCheck, Settings2, Info, X, Wallet } from "lucide-react-native";
import { LinearGradient } from "expo-linear-gradient";
import { SafeAreaView } from "react-native-safe-area-context";
import ScreenContainer from "../components/ScreenContainer";
import { NOTIFY_API, playBeep } from "../constants/Usenotifications";
import { BASE_HOST } from "../constants/config";
import { setAlertSoundPreference,sendBellTest } from "../constants/Notifications";
import { useResponsive } from "../hooks/useResponsive";
import { useTabBarSpace } from "../hooks/useTabBarSpace";
import { Text } from "../components/ui/AppText";
import { alpha, useBrand } from "../theme/brandTheme";
import { finish, RADIUS } from "../theme/finish";

type Filter = "ALL" | "UNREAD" | "NOTICE" | "CHAT" | "WORK";

interface Item {
  id: number;
  type: "ANNOUNCEMENT" | "APPROVAL" | "CHAT" | string;
  title: string;
  body: string;
  data?: string | null;
  isRead: boolean;
  createdAt: string;
}

interface Prefs {
  pushEnabled: boolean;
  soundEnabled: boolean;
  announcements: boolean;
  chat: boolean;
  approvals: boolean;
}

const DEFAULT_PREFS: Prefs = { pushEnabled: true, soundEnabled: true, announcements: true, chat: true, approvals: true };

const timeAgo = (iso: string) => {
  const t = new Date(iso.replace(" ", "T")).getTime();
  if (isNaN(t)) return "";
  const m = Math.floor((Date.now() - t) / 60000);
  if (m < 1) return "Just now";
  if (m < 60) return `${m} min ago`;
  const h = Math.floor(m / 60);
  if (h < 24) return `${h} hr ago`;
  const d = Math.floor(h / 24);
  return d === 1 ? "Yesterday" : `${d} days ago`;
};

const parseData = (s?: string | null): Record<string, string> => {
  try {
    return s ? JSON.parse(s) : {};
  } catch {
    return {};
  }
};

// Approvals page tabs (4 groups). The Approvals screen reads route.params.tab with one of these ids.
const APPROVAL_TABS = [
  { id: "leave", label: "Leave / Permission / Half Day" },
  { id: "otod", label: "OT & OD" },
  { id: "money", label: "Advance & Claim" },
  { id: "checkout", label: "Check-out" },
] as const;

// Which tab each kind of request notification opens (kind comes from the server alert).
const KIND_TAB: Record<string, string> = {
  LEAVE: "leave", PERMISSION: "leave", HALF_DAY: "leave",
  OD: "otod", OVERTIME: "otod",
  ADVANCE: "money", CLAIM: "money",
  CHECKOUT: "checkout", CHECKIN: "checkout",
};

// Employee's "My Requests & Tracker" page (the same Approvals screen shows an employee's own requests). Change if yours has another name.
const USER_REQUESTS_SCREEN = "Approvals";

// Admin onboarding screen (Generate Link / Completed User Forms tabs). It reads route.params.tab and route.params.ref.
export const ONBOARDING_SCREEN = "AdminOnboardingSubmissions";

const openApprovals = (navigation: any, tab?: string, extra: Record<string, any> = {}) =>
  navigation.navigate("Approvals", { ...(tab ? { tab } : {}), ...extra });

export default function NotificationsScreen({ navigation, userSession }: { navigation: any; userSession?: { empId: string; isAdmin: boolean } }) {
  const { isWebDesktop } = useResponsive();
  const bt = useBrand();
  const fin = finish(bt);
  const tabSpace = useTabBarSpace();
  const [filter, setFilter] = useState<Filter>("ALL");
  const empId = (userSession?.empId || "").trim();
  const q = encodeURIComponent(empId);

  const [items, setItems] = useState<Item[]>([]);
  const [prefs, setPrefs] = useState<Prefs>(DEFAULT_PREFS);
  const [loading, setLoading] = useState(true);
  const [showSettings, setShowSettings] = useState(false);
  const [pending, setPending] = useState<Record<string, number> | null>(null);   // admin: pending approvals per tab

  const load = useCallback(async () => {
    if (!empId) return;
    try {
      const [l, p] = await Promise.all([
        fetch(`${NOTIFY_API}?empId=${q}`, { cache: "no-store" }),
        fetch(`${NOTIFY_API}/prefs?empId=${q}`, { cache: "no-store" }),
      ]);
      if (l.ok) setItems(await l.json());
      if (p.ok) {
        const pr = await p.json();
        setPrefs(pr);
        setAlertSoundPreference(pr.soundEnabled !== false);
      }
    } catch {
      // offline: keep what is on screen
    } finally {
      setLoading(false);
    }
  }, [empId, q]);

  useEffect(() => {
    load();
  }, [load]);

  const savePref = async (patch: Partial<Prefs>) => {
    const next = { ...prefs, ...patch };
    setPrefs(next); // switch moves at once
    if ("soundEnabled" in patch) {
      setAlertSoundPreference(!!patch.soundEnabled);
      if (patch.soundEnabled) playBeep();
    }
    try {
      await fetch(`${NOTIFY_API}/prefs`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ empId, ...next }),
      });
    } catch {
      // will be corrected on the next load
    }
  };

  const markRead = async (id?: number) => {
    setItems((prev) => prev.map((i) => (id === undefined || i.id === id ? { ...i, isRead: true } : i)));
    try {
      await fetch(`${NOTIFY_API}/read`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ empId, id }),
      });
    } catch {
      // ignore
    }
  };

  // Admin banner: how many requests are waiting for approval, per tab
  const loadPending = useCallback(async () => {
    if (!userSession?.isAdmin) return;
    try {
      const r = await fetch(`${BASE_HOST}/api/admin/workflow/pending-counts`, { cache: "no-store" });
      if (r.ok) setPending(await r.json());
    } catch {
      /* banner just stays hidden */
    }
  }, [userSession?.isAdmin]);
  useEffect(() => {
    loadPending();
    const t = setInterval(loadPending, 30000);
    return () => clearInterval(t);
  }, [loadPending]);
  const pendingTotal = pending ? APPROVAL_TABS.reduce((n, t) => n + (pending[t.id] || 0), 0) : 0;

  const unreadCount = items.filter((i) => !i.isRead).length;


  // ----------------------------------------------------------------- theme
  const wide = isWebDesktop;
  const card = [{ backgroundColor: bt.card, borderWidth: 1, borderColor: alpha(bt.hero, 0.06), borderRadius: RADIUS.card }, fin.card];
  const glass = { borderWidth: 1, borderColor: "rgba(255,255,255,0.2)", backgroundColor: "rgba(255,255,255,0.10)" };
  const glassHover = (st: any) => (st.hovered ? { backgroundColor: "rgba(255,255,255,0.18)" } : null);
  const AMBER = "#B45309";
  const switchProps = { trackColor: { true: bt.primary, false: alpha(bt.muted, 0.35) }, thumbColor: "#FFFFFF", ...(Platform.OS === "web" ? ({ activeThumbColor: "#FFFFFF" } as any) : {}) };

  const iconFor = (it: Item) => {
    if (it.type === "ANNOUNCEMENT") return { Icon: Megaphone, fg: bt.accent, label: "Notice" };
    if (it.type === "CHAT") return { Icon: MessageSquare, fg: "#0369A1", label: "Chat" };
    if (it.type === "REQUEST") return { Icon: Bell, fg: "#D97706", label: "Request" };
    if (it.type === "PAYSLIP") return { Icon: Wallet, fg: "#15803D", label: "Payslip" };
    if (it.type === "APPROVAL") {
      const rejected = parseData(it.data).status === "REJECTED";
      return rejected ? { Icon: XCircle, fg: "#BE123C", label: "Rejected" } : { Icon: CheckCircle2, fg: "#15803D", label: "Approved" };
    }
    return { Icon: Bell, fg: bt.primary, label: "Update" };
  };

  // ----------------------------------------------------------------- filter + day groups
  const FILTERS: { id: Filter; label: string; match: (i: Item) => boolean }[] = [
    { id: "ALL", label: "All", match: () => true },
    { id: "UNREAD", label: "Unread", match: (i) => !i.isRead },
    { id: "NOTICE", label: "Notices", match: (i) => i.type === "ANNOUNCEMENT" },
    { id: "CHAT", label: "Chats", match: (i) => i.type === "CHAT" },
    { id: "WORK", label: wide ? "Requests & approvals" : "Requests", match: (i) => i.type === "APPROVAL" || i.type === "REQUEST" || i.type === "PAYSLIP" },
  ];
  const activeFilter = FILTERS.find((f) => f.id === filter) || FILTERS[0];
  const shown = items.filter(activeFilter.match);
  const dayKey = (iso: string) => {
    const d = new Date(iso.replace(" ", "T"));
    if (isNaN(d.getTime())) return "Earlier";
    const today = new Date();
    const start = new Date(today.getFullYear(), today.getMonth(), today.getDate()).getTime();
    if (d.getTime() >= start) return "Today";
    if (d.getTime() >= start - 864e5) return "Yesterday";
    if (d.getTime() >= start - 6 * 864e5) return "This week";
    return "Earlier";
  };
  const groups: [string, Item[]][] = [];
  shown.forEach((it) => {
    const k = dayKey(it.createdAt);
    const g = groups.find((x) => x[0] === k);
    if (g) g[1].push(it);
    else groups.push([k, [it]]);
  });
  const todayCount = items.filter((i) => dayKey(i.createdAt) === "Today").length;

  const openItem = (it: Item) => {
    if (!it.isRead) markRead(it.id);
    if (it.type === "ANNOUNCEMENT") {
      // birthday of the day, a wish you received, a new achievement -> Celebrations
      const kind = String(parseData(it.data).kind || "");
      if (kind === "BIRTHDAY" || kind === "CELEBRATION_WISH" || kind === "ACHIEVEMENT") {
        navigation.navigate("Celebrations");
        return;
      }
    }
    if (it.type === "PAYSLIP") {
      // salary paid: open My payslip of that month
      const d = parseData(it.data);
      navigation.navigate("MyHub", { initialTab: "payslip", month: d.month ? String(d.month) : undefined });
      return;
    }
    if (it.type === "APPROVAL") {
      // employee: open "My Requests" on the decided request
      const d = parseData(it.data);
      navigation.navigate(USER_REQUESTS_SCREEN, { requestId: d.requestId, kind: d.kind });
    }
    if (it.type === "REQUEST") {
      const d = parseData(it.data);
      if (d.kind === "CANDIDATE_ONBOARDING") {
        // admin: new onboarding form -> Completed User Forms tab, with that candidate opened
        navigation.navigate(ONBOARDING_SCREEN, { tab: "completed", ref: d.ref });
        return;
      }
      // admin: open the matching approval tab, with the request id so it can be highlighted
      openApprovals(navigation, KIND_TAB[d.kind], { requestId: d.requestId, kind: d.kind });
    }
  };
  const goBack = () => (navigation.canGoBack?.() ? navigation.goBack() : navigation.navigate("Home"));

  // ----------------------------------------------------------------- hero
  const heroBtn = (label: string, icon: React.ReactNode, onPress: () => void, on = false, showLabel = true) => (
    <Pressable onPress={onPress} accessibilityRole="button" accessibilityLabel={label}
      style={(st: any) => [{ height: wide ? 48 : 44, minWidth: wide ? 48 : 44, paddingHorizontal: showLabel ? 15 : 0, borderRadius: 15, flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 7 },
        on ? { backgroundColor: "#FFFFFF" } : [glass, glassHover(st)]]}>
      {icon}
      {showLabel ? <Text style={{ fontSize: 13, fontWeight: "900", color: on ? bt.primary : "#FFFFFF" }}>{label}</Text> : null}
    </Pressable>
  );
  const markAllBtn = unreadCount > 0 ? heroBtn("Mark all read", <CheckCheck size={16} color="#FFFFFF" />, () => markRead(), false, wide) : null;
  const settingsBtn = !wide
    ? heroBtn("Settings", prefs.pushEnabled ? <Bell size={16} color={showSettings ? bt.primary : "#FFFFFF"} /> : <BellOff size={16} color={showSettings ? bt.primary : "#FFFFFF"} />,
        () => setShowSettings((v) => !v), showSettings)
    : null;
  const heroTitle = (
    <View style={{ flex: 1, minWidth: 0 }}>
      <Text style={{ fontSize: wide ? 30 : 26, lineHeight: wide ? 36 : 32, fontWeight: "800", letterSpacing: -0.6, color: "#FFFFFF" }} numberOfLines={1}>Notifications</Text>
      <Text style={{ fontSize: 13.5, fontWeight: "600", color: "rgba(255,255,255,0.78)", marginTop: 2 }} numberOfLines={1}>
        {unreadCount > 0 ? `${unreadCount} unread` : "You're all caught up"}
      </Text>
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
        <View style={{ flexDirection: "row", alignItems: "center", gap: 16 }}>
          {heroBtn("Go back", <ChevronLeft size={20} color="#FFFFFF" />, goBack, false, false)}
          {heroTitle}
          {markAllBtn}
        </View>
      ) : (
        <>
          <View style={{ flexDirection: "row", alignItems: "center", gap: 8, minHeight: 44 }}>
            {heroBtn("Go back", <ChevronLeft size={20} color="#FFFFFF" />, goBack, false, false)}
            <View style={{ flex: 1 }} />
            {markAllBtn}
            {settingsBtn}
          </View>
          <View style={{ marginTop: 16 }}>{heroTitle}</View>
        </>
      )}
    </LinearGradient>
  );

  // ----------------------------------------------------------------- summary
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
    <View style={[card, fin.float, { marginTop: wide ? -64 : -60, padding: wide ? 18 : 16, flexDirection: "row", flexWrap: "wrap", rowGap: 14, columnGap: wide ? 18 : 12 }]}>
      <Stat icon={BellRing} color={bt.primary} value={`${unreadCount} unread`} sub={`${items.length} in total`} />
      <Stat icon={CalendarClock} color={bt.accent} value={`${todayCount} today`} sub={wide ? "Arrived since midnight" : "Since midnight"} />
      {userSession?.isAdmin && pending ? (
        <Stat icon={ClipboardCheck} color="#D97706" value={`${pendingTotal} pending`} sub={wide ? "Requests to approve" : "To approve"} />
      ) : (
        <Stat icon={CheckCircle2} color="#15803D" value={`${items.filter((i) => i.type === "APPROVAL").length} decided`} sub="Request updates" />
      )}
      <Stat icon={prefs.pushEnabled ? Bell : BellOff} color={prefs.pushEnabled ? "#15803D" : bt.muted}
        value={prefs.pushEnabled ? "Alerts on" : "Alerts off"} sub={prefs.soundEnabled ? "With sound" : "Silent"} />
    </View>
  );

  // ----------------------------------------------------------------- admin: pending approvals
  const pendingCard = userSession?.isAdmin && pending ? (
    <View style={[card, { padding: wide ? 20 : 16 }, pendingTotal > 0 ? { borderColor: "#FCD34D", backgroundColor: "#FFFDF5" } : null]}>
      <Pressable onPress={() => openApprovals(navigation)} accessibilityRole="button" accessibilityLabel="Open approvals"
        style={{ flexDirection: "row", alignItems: "center", gap: 12 }}>
        <View style={{ width: 44, height: 44, borderRadius: 14, backgroundColor: alpha("#D97706", 0.12), alignItems: "center", justifyContent: "center" }}>
          <ClipboardCheck size={20} color="#D97706" />
        </View>
        <View style={{ flex: 1, minWidth: 0 }}>
          <Text style={{ fontSize: 15, fontWeight: "900", color: bt.dark }}>
            {pendingTotal > 0 ? `${pendingTotal} approval${pendingTotal === 1 ? "" : "s"} pending` : "No approvals pending"}
          </Text>
          <Text style={{ fontSize: 12, fontWeight: "600", color: bt.muted }}>Tap a group to review</Text>
        </View>
        <View style={{ flexDirection: "row", alignItems: "center", gap: 2 }}>
          <Text style={{ fontSize: 12.5, fontWeight: "900", color: bt.primary }}>Open</Text>
          <ChevronRight size={15} color={bt.primary} />
        </View>
      </Pressable>
      <View style={{ gap: 8, marginTop: 14 }}>
        {APPROVAL_TABS.map((t) => {
          const n = pending[t.id] || 0;
          return (
            <Pressable key={t.id} onPress={() => openApprovals(navigation, t.id)} accessibilityRole="button" accessibilityLabel={`${t.label}: ${n} pending`}
              style={(st: any) => ({ height: 42, paddingHorizontal: 12, borderRadius: 13, flexDirection: "row", alignItems: "center", gap: 10, borderWidth: 1,
                borderColor: n > 0 ? "#FDE68A" : bt.border, backgroundColor: st.hovered ? (n > 0 ? "#FEF3C7" : bt.canvas) : n > 0 ? "#FFFBEB" : bt.card })}>
              <Text style={{ flex: 1, fontSize: 13, fontWeight: "800", color: n > 0 ? AMBER : bt.muted }} numberOfLines={1}>{t.label}</Text>
              <View style={{ minWidth: 26, height: 22, paddingHorizontal: 7, borderRadius: 8, alignItems: "center", justifyContent: "center", backgroundColor: n > 0 ? "#F59E0B" : alpha(bt.muted, 0.2) }}>
                <Text style={{ fontSize: 11.5, fontWeight: "900", color: "#FFFFFF" }}>{n}</Text>
              </View>
              <ChevronRight size={14} color={n > 0 ? AMBER : bt.low} />
            </Pressable>
          );
        })}
      </View>
    </View>
  ) : null;

  // ----------------------------------------------------------------- settings
  const toggleRow = (Icon: any, label: string, hint: string, value: boolean, onChange: (v: boolean) => void, last = false) => (
    <View style={{ flexDirection: "row", alignItems: "center", gap: 12, paddingVertical: 12, borderBottomWidth: last ? 0 : 1, borderBottomColor: bt.line }}>
      <View style={{ width: 34, height: 34, borderRadius: 11, backgroundColor: alpha(value ? bt.primary : bt.muted, 0.1), alignItems: "center", justifyContent: "center" }}>
        <Icon size={16} color={value ? bt.primary : bt.muted} />
      </View>
      <View style={{ flex: 1, minWidth: 0 }}>
        <Text style={{ fontSize: 13.5, fontWeight: "900", color: bt.dark }}>{label}</Text>
        <Text style={{ fontSize: 11.5, fontWeight: "600", color: bt.muted, marginTop: 1, lineHeight: 16 }}>{hint}</Text>
      </View>
      <Switch value={value} onValueChange={onChange} {...switchProps} />
    </View>
  );
  const settingsCard = (
    <View style={[card, { padding: wide ? 20 : 16 }]}>
      <View style={{ flexDirection: "row", alignItems: "center", gap: 10, marginBottom: 2 }}>
        <Settings2 size={18} color={bt.primary} />
        <Text style={{ fontSize: 15, fontWeight: "900", color: bt.dark, flex: 1 }}>Alert settings</Text>
        {!wide && (
          <Pressable onPress={() => setShowSettings(false)} accessibilityRole="button" accessibilityLabel="Close settings"
            style={{ width: 32, height: 32, borderRadius: 10, alignItems: "center", justifyContent: "center", backgroundColor: bt.canvas }}>
            <X size={15} color={bt.muted} />
          </Pressable>
        )}
      </View>
      {toggleRow(prefs.pushEnabled ? Bell : BellOff, "Notifications", "Pop-ups on your phone for new announcements, chats and approvals", prefs.pushEnabled, (v) => savePref({ pushEnabled: v }))}
      {toggleRow(Volume2, "Sound", "Play a sound when a notification arrives", prefs.soundEnabled, (v) => savePref({ soundEnabled: v }))}
      {toggleRow(Megaphone, "Announcements", "Notices posted by admins", prefs.announcements, (v) => savePref({ announcements: v }))}
      {toggleRow(MessageSquare, "Chat messages", "Groups and direct messages", prefs.chat, (v) => savePref({ chat: v }))}
      {toggleRow(CheckCircle2, "Approvals", "When your request is approved or rejected", prefs.approvals, (v) => savePref({ approvals: v }), true)}

      {/* --- BELL TEST BUTTON --- */}
      {Platform.OS !== "web" && (
        <View style={{ paddingTop: 12, marginTop: 2, borderTopWidth: 1, borderTopColor: bt.line }}>
          <Pressable onPress={async () => { await sendBellTest(); }} accessibilityRole="button"
            style={(st: any) => ({ height: 46, borderRadius: 14, flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 8,
              backgroundColor: st.pressed ? alpha(bt.primary, 0.14) : alpha(bt.primary, 0.08) })}>
            <Volume2 size={16} color={bt.primary} />
            <Text style={{ fontSize: 13, fontWeight: "900", color: bt.primary }}>Test shift bell sound (5s timer)</Text>
          </Pressable>
          <Text style={{ fontSize: 11.5, fontWeight: "600", color: bt.muted, textAlign: "center", marginTop: 6 }}>
            Tap, then lock or minimize your phone. Bell rings in 5 seconds.
          </Text>
        </View>
      )}

      {Platform.OS === "web" && (
        <View style={{ flexDirection: "row", gap: 8, marginTop: 10, padding: 11, borderRadius: 13, backgroundColor: bt.canvas }}>
          <Info size={14} color={bt.muted} style={{ marginTop: 1 }} />
          <Text style={{ flex: 1, fontSize: 11.5, fontWeight: "600", color: bt.muted, lineHeight: 16 }}>
            On the web version you get the bell and a chime while this page is open. Phone pop-ups need the Android app.
          </Text>
        </View>
      )}
    </View>
  );

  // ----------------------------------------------------------------- list
  const filterBar = (
    <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ flexGrow: 0 }} contentContainerStyle={{ gap: 8, paddingRight: 4 }}>
      {FILTERS.map((f) => {
        const on = filter === f.id;
        const n = items.filter(f.match).length;
        return (
          <Pressable key={f.id} onPress={() => setFilter(f.id)} accessibilityRole="tab" accessibilityState={{ selected: on }}
            style={(st: any) => ({ height: 36, paddingHorizontal: 14, borderRadius: 12, flexDirection: "row", alignItems: "center", gap: 7, borderWidth: 1,
              borderColor: on ? bt.primary : bt.border, backgroundColor: on ? bt.primary : st.hovered ? bt.canvas : bt.card })}>
            <Text style={{ fontSize: 12.5, fontWeight: "900", color: on ? "#FFFFFF" : bt.dark }}>{f.label}</Text>
            <View style={{ minWidth: 20, height: 18, paddingHorizontal: 5, borderRadius: 6, alignItems: "center", justifyContent: "center", backgroundColor: on ? "rgba(255,255,255,0.22)" : alpha(bt.muted, 0.12) }}>
              <Text style={{ fontSize: 10.5, fontWeight: "900", color: on ? "#FFFFFF" : bt.muted }}>{n}</Text>
            </View>
          </Pressable>
        );
      })}
    </ScrollView>
  );

  const row = (it: Item, last: boolean) => {
    const { Icon, fg, label } = iconFor(it);
    return (
      <Pressable key={it.id} onPress={() => openItem(it)} accessibilityRole="button" accessibilityLabel={it.title}
        style={(st: any) => ({ flexDirection: "row", gap: 12, padding: 12, marginHorizontal: -6, borderRadius: 16,
          backgroundColor: st.hovered || st.pressed ? bt.canvas : !it.isRead ? alpha(bt.primary, 0.04) : "transparent",
          borderBottomWidth: 0 })}>
        <View>
          <View style={{ width: 44, height: 44, borderRadius: 14, backgroundColor: alpha(fg, 0.12), alignItems: "center", justifyContent: "center" }}>
            <Icon size={20} color={fg} />
          </View>
          {!it.isRead && <View style={{ position: "absolute", top: -2, right: -2, width: 12, height: 12, borderRadius: 6, backgroundColor: bt.accent, borderWidth: 2, borderColor: bt.card }} />}
        </View>
        <View style={{ flex: 1, minWidth: 0 }}>
          <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
            <Text style={{ flex: 1, fontSize: 14, fontWeight: it.isRead ? "800" : "900", color: bt.dark }} numberOfLines={2}>{it.title}</Text>
            <Text style={{ fontSize: 11.5, fontWeight: "700", color: bt.low }}>{timeAgo(it.createdAt)}</Text>
          </View>
          {!!it.body && (
            <Text style={{ fontSize: 12.5, fontWeight: "500", color: bt.muted, marginTop: 3, lineHeight: 18 }} numberOfLines={3}>{it.body}</Text>
          )}
          <View style={{ flexDirection: "row", alignItems: "center", gap: 8, marginTop: 8 }}>
            <View style={{ height: 22, paddingHorizontal: 8, borderRadius: 7, justifyContent: "center", backgroundColor: alpha(fg, 0.1) }}>
              <Text style={{ fontSize: 10.5, fontWeight: "900", color: fg }}>{label}</Text>
            </View>
            {it.type === "REQUEST" && <Text style={{ fontSize: 11.5, fontWeight: "800", color: bt.primary }}>Tap to review in Approvals ›</Text>}
          </View>
        </View>
        {!last && <View style={{ position: "absolute", left: 68, right: 12, bottom: 0, height: 1, backgroundColor: bt.line }} />}
      </Pressable>
    );
  };

  const listCard = (
    <View style={[card, { padding: wide ? 20 : 16, gap: 12 }]}>
      {filterBar}
      {loading && items.length === 0 ? (
        <ActivityIndicator size="small" color={bt.primary} style={{ marginVertical: 30 }} />
      ) : shown.length === 0 ? (
        <View style={{ alignItems: "center", paddingVertical: 40, paddingHorizontal: 16 }}>
          <View style={{ width: 64, height: 64, borderRadius: 22, backgroundColor: alpha(bt.primary, 0.08), alignItems: "center", justifyContent: "center" }}>
            <Bell size={26} color={bt.primary} />
          </View>
          <Text style={{ fontSize: 15, fontWeight: "900", color: bt.dark, marginTop: 12 }}>
            {items.length === 0 ? "No notifications yet" : filter === "UNREAD" ? "Nothing unread" : "Nothing here"}
          </Text>
          <Text style={{ fontSize: 12.5, fontWeight: "600", color: bt.muted, marginTop: 4, textAlign: "center" }}>
            {items.length === 0 ? "Announcements and approval updates will show here." : "Try another filter."}
          </Text>
        </View>
      ) : (
        groups.map(([k, list]) => (
          <View key={k}>
            <View style={{ flexDirection: "row", alignItems: "center", gap: 8, marginTop: 4, marginBottom: 2 }}>
              <Text style={{ fontSize: 11, fontWeight: "900", color: bt.muted, letterSpacing: 0.8, textTransform: "uppercase" }}>{k}</Text>
              <View style={{ flex: 1, height: 1, backgroundColor: bt.line }} />
              <Text style={{ fontSize: 11, fontWeight: "800", color: bt.low }}>{list.length}</Text>
            </View>
            {list.map((it, i) => row(it, i === list.length - 1))}
          </View>
        ))
      )}
    </View>
  );

  const content = (
    <View style={{ gap: 18, paddingBottom: 24 }}>
      {summary}
      {wide ? (
        <View style={{ flexDirection: "row", alignItems: "flex-start", gap: 18 }}>
          <View style={{ flex: 1, minWidth: 0 }}>{listCard}</View>
          <View style={{ width: 360, gap: 18 }}>
            {pendingCard}
            {settingsCard}
          </View>
        </View>
      ) : (
        <>
          {showSettings && settingsCard}
          {pendingCard}
          {listCard}
        </>
      )}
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
          <ScrollView showsVerticalScrollIndicator={false}
            contentContainerStyle={{ flexGrow: 1, backgroundColor: bt.canvas, paddingBottom: tabSpace.contentPadding }}>
            {hero}
            <View style={{ paddingHorizontal: 16 }}>{content}</View>
          </ScrollView>
        </SafeAreaView>
      )}
    </View>
  );
}
