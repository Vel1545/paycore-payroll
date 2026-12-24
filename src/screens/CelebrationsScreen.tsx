import React, { useCallback, useEffect, useMemo, useState } from "react";
import { View, ScrollView, TextInput, Platform, ActivityIndicator, RefreshControl, Alert, Pressable } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { LinearGradient } from "expo-linear-gradient";
import { Cake, Sparkles, Award, ChevronLeft, Calendar, Trophy, Plus, Trash2, X, RefreshCw, Send, CheckCircle2, Lock, Search } from "lucide-react-native";
import { BASE_HOST } from "../constants/config";
import { useAuth } from "../context/AuthContext";
import { UserSession } from "../services/UserSession";
import CrossPlatformDatePicker from "../components/CrossPlatformDatePicker";
import Confetti from "../components/Confetti";
import LottieCelebration from "../components/LottieCelebration";
import ScreenContainer from "../components/ScreenContainer";
import { useResponsive } from "../hooks/useResponsive";
import { useTabBarSpace } from "../hooks/useTabBarSpace";
import { Text } from "../components/ui/AppText";
import { alpha, useBrand } from "../theme/brandTheme";
import { finish, RADIUS } from "../theme/finish";
import { fontFamilyFor } from "../theme/fonts";

const API = `${BASE_HOST}/api/celebrations`;
const pad = (n: number) => String(n).padStart(2, "0");
const toYmd = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const shortDate = (ymd: string) => {
  const [, m, d] = String(ymd).slice(0, 10).split("-");
  return `${MONTHS[Number(m) - 1] ?? ""} ${d}`;
};
const dayOf = (ymd: string) => String(ymd).slice(8, 10);
const monOf = (ymd: string) => (MONTHS[Number(String(ymd).slice(5, 7)) - 1] ?? "").toUpperCase();
const monthName = (ymd: string) => {
  const d = new Date(String(ymd).slice(0, 10) + "T00:00:00");
  return `${d.toLocaleString("en-IN", { month: "long" })} ${d.getFullYear()}`;
};
const CATEGORIES = ["Sales", "Clients", "Personal", "Other"];
const notify = (t: string, m: string) => (Platform.OS === "web" ? window.alert(`${t}\n${m}`) : Alert.alert(t, m));
const initial = (n?: string) => (n || "?").trim().charAt(0).toUpperCase();

const PINK = "#DB2777";
const GOLD = "#D08A0C";
const GREEN = "#15803D";
const RED = "#E4453C";

interface Person { empId: string; name: string; department?: string }

const QUICK_EMOJI = ["🎉", "🎂", "🎈", "👏", "🌟", "💐"];

const ago = (iso: string) => {
  const t = new Date(String(iso).replace(" ", "T")).getTime();
  if (isNaN(t)) return "";
  const m = Math.floor((Date.now() - t) / 60000);
  if (m < 1) return "just now";
  if (m < 60) return `${m} min ago`;
  const h = Math.floor(m / 60);
  if (h < 24) return `${h} hr ago`;
  return `${Math.floor(h / 24)} d ago`;
};

/** Wishes on one card: everyone sees the list; the box to write one is on only when the server says wishOpen. */
function WishBox({ item, today, myEmpId, isAdmin, onChanged, plain }: { item: any; today: string; myEmpId: string; isAdmin: boolean; onChanged: () => void; plain?: boolean }) {
  const bt = useBrand();
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const wishes: any[] = item.wishes ?? [];
  const isMe = item.empId === myEmpId;
  const iWished = wishes.some((w) => w.from === myEmpId);
  const MAX = 140;

  const send = async () => {
    if (!text.trim()) { notify("Write a wish", "Add a short message, or tap an emoji."); return; }
    setBusy(true);
    try {
      const res = await fetch(`${API}/wishes`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ from: myEmpId, targetEmpId: item.empId, eventType: item.eventType, eventRef: item.eventRef, message: text.trim() }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(json.message || `HTTP ${res.status}`);
      setText("");
      onChanged();
    } catch (e: any) {
      notify("Not sent", e?.message || "Try again");
    } finally {
      setBusy(false);
    }
  };

  const remove = async (w: any) => {
    try {
      const url = w.from === myEmpId ? `${API}/wishes/${w.id}?by=${encodeURIComponent(myEmpId)}` : `${API}/wishes/${w.id}/admin`;
      const res = await fetch(url, { method: "DELETE" });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      onChanged();
    } catch (e: any) {
      notify("Could not remove", e?.message || "Try again");
    }
  };

  const closedNote = () => {
    if (item.wishOpen) return null;
    if (item.eventType === "ACHIEVEMENT") return "Wishes for this achievement are closed.";
    return String(item.date) > today ? `Wishes open on ${shortDate(item.date)}` : "Wishes are closed.";
  };
  const note = (Icon: any, color: string, text: string) => (
    <View style={{ flexDirection: "row", alignItems: "center", gap: 6 }}>
      <Icon size={13} color={color} />
      <Text style={{ fontSize: 12, fontWeight: "800", color }}>{text}</Text>
    </View>
  );

  return (
    <View style={plain ? { marginTop: 12, gap: 10 } : { marginTop: 14, paddingTop: 14, borderTopWidth: 1, borderTopColor: bt.line, gap: 10 }}>
      {wishes.length > 0 && (
        <View style={{ gap: 6 }}>
          <Text style={{ fontSize: 11, fontWeight: "900", color: bt.muted, textTransform: "uppercase", letterSpacing: 0.7 }}>Wishes ({wishes.length})</Text>
          {wishes.map((w) => (
            <View key={w.id} style={{ flexDirection: "row", alignItems: "flex-start", gap: 8 }}>
              <View style={{ width: 30, height: 30, borderRadius: 10, backgroundColor: alpha(bt.primary, 0.1), alignItems: "center", justifyContent: "center" }}>
                <Text style={{ fontSize: 12, fontWeight: "900", color: bt.primary }}>{initial(w.fromName)}</Text>
              </View>
              <View style={{ flex: 1, minWidth: 0, backgroundColor: bt.canvas, borderRadius: 14, borderTopLeftRadius: 4, paddingHorizontal: 12, paddingVertical: 8 }}>
                <Text style={{ fontSize: 12, fontWeight: "900", color: bt.dark }}>
                  {w.fromName} <Text style={{ fontSize: 11, fontWeight: "700", color: bt.low }}>· {ago(w.createdAt)}</Text>
                </Text>
                <Text style={{ fontSize: 13, fontWeight: "500", color: bt.dark, marginTop: 2, lineHeight: 18 }}>{w.message}</Text>
              </View>
              {(w.from === myEmpId || isAdmin) && (
                <Pressable onPress={() => remove(w)} accessibilityRole="button" accessibilityLabel={`Remove wish from ${w.fromName}`}
                  style={(st: any) => ({ width: 30, height: 30, borderRadius: 10, alignItems: "center", justifyContent: "center", backgroundColor: alpha(RED, st.hovered ? 0.14 : 0.07) })}>
                  <Trash2 size={13} color={RED} />
                </Pressable>
              )}
            </View>
          ))}
        </View>
      )}

      {item.wishOpen && !isMe && !iWished && (
        <View style={{ gap: 8 }}>
          <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 6 }}>
            {QUICK_EMOJI.map((e) => (
              <Pressable key={e} onPress={() => setText((t) => (t + e).slice(0, 300))} accessibilityRole="button" accessibilityLabel={`Add ${e}`}
                style={(st: any) => ({ width: 38, height: 38, borderRadius: 12, alignItems: "center", justifyContent: "center", backgroundColor: st.hovered ? alpha(bt.primary, 0.14) : alpha(bt.primary, 0.07) })}>
                <Text style={{ fontSize: 18 }}>{e}</Text>
              </Pressable>
            ))}
          </View>
          <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
            <TextInput
              value={text}
              onChangeText={setText}
              maxLength={MAX}
              placeholder="Write a short wish..."
              placeholderTextColor={bt.low}
              onSubmitEditing={send}
              style={[{ flex: 1, height: 44, borderRadius: 14, borderWidth: 1, borderColor: bt.border, backgroundColor: bt.canvas, paddingHorizontal: 14, fontSize: 13.5, color: bt.dark,
                fontFamily: fontFamilyFor(bt.font, "600"), fontWeight: "normal" }, Platform.OS === "web" ? ({ outlineStyle: "none" } as any) : null]}
            />
            <Pressable onPress={send} disabled={busy} accessibilityRole="button" accessibilityLabel="Send wish"
              style={(st: any) => ({ height: 44, paddingHorizontal: 16, borderRadius: 14, flexDirection: "row", alignItems: "center", gap: 6,
                backgroundColor: st.hovered ? bt.primaryDark : bt.primary, opacity: busy ? 0.6 : 1 })}>
              {busy ? <ActivityIndicator size="small" color="#fff" /> : <Send size={15} color="#FFFFFF" />}
              <Text style={{ fontSize: 13, fontWeight: "900", color: "#FFFFFF" }}>Send</Text>
            </Pressable>
          </View>
          <Text style={{ fontSize: 11, fontWeight: "700", color: bt.low }}>{text.length}/{MAX} · wishes disappear after 3 days</Text>
        </View>
      )}
      {item.wishOpen && !isMe && iWished && note(CheckCircle2, "#1FAE5C", "Your wish is posted")}
      {item.wishOpen && isMe && wishes.length === 0 && note(Sparkles, bt.muted, "Your colleagues' wishes will appear here.")}
      {!item.wishOpen && closedNote() && note(Lock, bt.low, closedNote()!)}
    </View>
  );
}

export default function CelebrationsScreen({ navigation }: any) {
  const { isWebDesktop } = useResponsive();
  const bt = useBrand();
  const fin = finish(bt);
  const tabSpace = useTabBarSpace();
  const { user } = useAuth();
  const isAdmin = !!(user?.isAdmin || String(user?.role || "").toUpperCase() === "ADMIN");
  const myEmpId = String(user?.empId || user?.userId || UserSession.empId || "");

  const [data, setData] = useState<any>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // admin: tag an achievement
  const [formOpen, setFormOpen] = useState(false);
  const [people, setPeople] = useState<Person[]>([]);
  const [pick, setPick] = useState<Person | null>(null);
  const [search, setSearch] = useState("");
  const [title, setTitle] = useState("");
  const [desc, setDesc] = useState("");
  const [category, setCategory] = useState("Sales");
  const [achDate, setAchDate] = useState<Date>(new Date());
  const [saving, setSaving] = useState(false);

  const load = useCallback(async () => {
    try {
      const res = await fetch(API, { cache: "no-store" as any });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(json.message || `HTTP ${res.status}`);
      setData(json);
      setError(null);
    } catch (e: any) {
      setError(e?.message || "Could not load celebrations");
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, []);

  useEffect(() => { load(); }, [load]);

  const openForm = async () => {
    setFormOpen(true);
    if (people.length === 0) {
      try {
        const res = await fetch(`${API}/people`);
        if (res.ok) setPeople(await res.json());
      } catch { /* the form still opens; the list stays empty */ }
    }
  };

  const suggestions = useMemo(() => {
    const t = search.trim().toLowerCase();
    if (!t || pick) return [];
    return people.filter((p) => p.name.toLowerCase().includes(t) || p.empId.toLowerCase().includes(t)).slice(0, 5);
  }, [search, people, pick]);

  const saveAchievement = async () => {
    if (!pick) { notify("Choose a person", "Search and tap the employee."); return; }
    if (!title.trim()) { notify("Title needed", "e.g. Highest sales this month"); return; }
    setSaving(true);
    try {
      const res = await fetch(`${API}/achievements`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ empId: pick.empId, title: title.trim(), description: desc.trim(), category, date: toYmd(achDate), by: myEmpId }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(json.message || `HTTP ${res.status}`);
      setFormOpen(false);
      setPick(null); setSearch(""); setTitle(""); setDesc("");
      await load();
      notify("Achievement added", `${pick.name} is on the board and the team is notified.`);
    } catch (e: any) {
      notify("Could not save", e?.message || "Try again");
    } finally {
      setSaving(false);
    }
  };

  const removeAchievement = (id: number) => {
    const go = async () => {
      try {
        const res = await fetch(`${API}/achievements/${id}`, { method: "DELETE" });
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        await load();
      } catch (e: any) {
        notify("Could not remove", e?.message || "Try again");
      }
    };
    if (Platform.OS === "web") { if (window.confirm("Remove this achievement?")) go(); }
    else Alert.alert("Remove achievement", "Remove this achievement from the board?", [{ text: "Keep", style: "cancel" }, { text: "Remove", style: "destructive", onPress: go }]);
  };

  const birthdaysToday: any[] = data?.birthdaysToday ?? [];
  const upcoming: any[] = data?.upcomingBirthdays ?? [];
  const recent: any[] = data?.recentBirthdays ?? [];
  const anniversaries: any[] = data?.anniversaries ?? [];
  const today: string = data?.today ?? toYmd(new Date());
  const achievements: any[] = data?.achievements ?? [];

  // The person whose birthday / work anniversary is TODAY gets the full-page show (only on the day)
  const myBirthdayToday = birthdaysToday.some((p) => p.empId === myEmpId);
  const myAnniversaryToday = anniversaries.some((p) => p.today && p.empId === myEmpId);
  const celebrateMe = !loading && (myBirthdayToday || myAnniversaryToday);

  const yearTone = (y: number) => (y >= 5 ? GOLD : bt.primary);
  const goBack = () => (navigation?.canGoBack?.() ? navigation.goBack() : navigation?.navigate("Home"));

  // ----------------------------------------------------------------- theme
  const wide = isWebDesktop;
  const card = [{ backgroundColor: bt.card, borderWidth: 1, borderColor: alpha(bt.hero, 0.06), borderRadius: RADIUS.card }, fin.card];
  const glass = { borderWidth: 1, borderColor: "rgba(255,255,255,0.2)", backgroundColor: "rgba(255,255,255,0.10)" };
  const glassHover = (st: any) => (st.hovered ? { backgroundColor: "rgba(255,255,255,0.18)" } : null);
  const inputStyle = [{ height: 48, borderRadius: 14, borderWidth: 1, borderColor: bt.border, backgroundColor: bt.canvas, paddingHorizontal: 14, fontSize: 14, color: bt.dark,
    fontFamily: fontFamilyFor(bt.font, "600"), fontWeight: "normal" as const }, Platform.OS === "web" ? ({ outlineStyle: "none" } as any) : null];
  const label = { fontSize: 11, fontWeight: "800" as const, color: bt.muted, textTransform: "uppercase" as const, letterSpacing: 0.7, marginBottom: 8, marginTop: 14 };

  // ----------------------------------------------------------------- hero
  const iconBtn = (lbl: string, icon: React.ReactNode, onPress: () => void) => (
    <Pressable onPress={onPress} accessibilityRole="button" accessibilityLabel={lbl}
      style={(st: any) => [{ width: wide ? 48 : 44, height: wide ? 48 : 44, borderRadius: 15, alignItems: "center", justifyContent: "center" }, glass, glassHover(st)]}>
      {icon}
    </Pressable>
  );
  const tagBtn = isAdmin ? (
    <Pressable onPress={openForm} accessibilityRole="button" accessibilityLabel="Tag achievement"
      style={(st: any) => ({ height: wide ? 48 : 44, paddingHorizontal: 16, borderRadius: 15, flexDirection: "row", alignItems: "center", gap: 7, backgroundColor: st.hovered ? alpha(bt.accent, 0.9) : bt.accent })}>
      <Trophy size={16} color="#FFFFFF" />
      <Text style={{ fontSize: 13, fontWeight: "900", color: "#FFFFFF" }}>Tag achievement</Text>
    </Pressable>
  ) : null;
  const heroTitle = (
    <View style={{ flex: 1, minWidth: 0 }}>
      <Text style={{ fontSize: wide ? 30 : 26, lineHeight: wide ? 36 : 32, fontWeight: "800", letterSpacing: -0.6, color: "#FFFFFF" }} numberOfLines={1}>Team celebrations 🎉</Text>
      <Text style={{ fontSize: 13.5, fontWeight: "600", color: "rgba(255,255,255,0.78)", marginTop: 2 }} numberOfLines={2}>
        Birthdays, achievements & work anniversaries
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
      {/* soft party shapes */}
      <View pointerEvents="none" style={{ position: "absolute", top: -14, right: wide ? 240 : -18, width: 84, height: 84, borderRadius: 26, borderWidth: 2, borderColor: "rgba(255,255,255,0.14)", transform: [{ rotate: "20deg" }] }} />
      <View pointerEvents="none" style={{ position: "absolute", bottom: 30, left: wide ? 420 : -22, width: 60, height: 60, borderRadius: 18, borderWidth: 2, borderColor: "rgba(255,255,255,0.09)", transform: [{ rotate: "-15deg" }] }} />
      {wide ? (
        <View style={{ flexDirection: "row", alignItems: "center", gap: 16 }}>
          {iconBtn("Go back", <ChevronLeft size={20} color="#FFFFFF" />, goBack)}
          {heroTitle}
          {tagBtn}
          {iconBtn("Refresh", refreshing ? <ActivityIndicator size="small" color="#FFFFFF" /> : <RefreshCw size={17} color="#FFFFFF" />, () => { setRefreshing(true); load(); })}
        </View>
      ) : (
        <>
          <View style={{ flexDirection: "row", alignItems: "center", gap: 8, minHeight: 44 }}>
            {iconBtn("Go back", <ChevronLeft size={20} color="#FFFFFF" />, goBack)}
            <View style={{ flex: 1 }} />
            {tagBtn}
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
      <Stat icon={Cake} color={PINK} value={`${birthdaysToday.length} today`} sub={wide ? "Birthdays today" : "Birthdays"} />
      <Stat icon={Calendar} color={bt.primary} value={`${upcoming.length} coming`} sub={wide ? "Birthdays in 14 days" : "Next 14 days"} />
      <Stat icon={Trophy} color={GOLD} value={`${achievements.length}`} sub="Achievements" />
      <Stat icon={Award} color={bt.accent} value={`${anniversaries.length}`} sub={wide ? `Anniversaries in ${monthName(today).split(" ")[0]}` : "Anniversaries"} />
    </View>
  );

  // ----------------------------------------------------------------- pieces
  const sectionHead = (Icon: any, color: string, title: string, sub?: string, right?: React.ReactNode) => (
    <View style={{ flexDirection: "row", alignItems: "center", gap: 12, marginBottom: 12 }}>
      <View style={{ width: 40, height: 40, borderRadius: 13, backgroundColor: alpha(color, 0.12), alignItems: "center", justifyContent: "center" }}>
        <Icon size={18} color={color} />
      </View>
      <View style={{ flex: 1, minWidth: 0 }}>
        <Text style={{ fontSize: 16, fontWeight: "900", color: bt.dark }}>{title}</Text>
        {!!sub && <Text style={{ fontSize: 12, fontWeight: "600", color: bt.muted }} numberOfLines={1}>{sub}</Text>}
      </View>
      {right}
    </View>
  );
  const emptyNote = (text: string) => (
    <View style={{ paddingVertical: 18, paddingHorizontal: 14, borderRadius: 16, backgroundColor: bt.canvas, alignItems: "center" }}>
      <Text style={{ fontSize: 12.5, fontWeight: "600", color: bt.muted, textAlign: "center" }}>{text}</Text>
    </View>
  );
  const avatar = (name: string, color: string, size = 46) => (
    <View style={{ width: size, height: size, borderRadius: size * 0.33, backgroundColor: alpha(color, 0.12), alignItems: "center", justifyContent: "center" }}>
      <Text style={{ fontSize: size * 0.4, fontWeight: "900", color }}>{initial(name)}</Text>
    </View>
  );
  const pill = (text: string, color: string, self: "flex-start" | "center" = "flex-start") => (
    <View style={{ height: 22, paddingHorizontal: 8, borderRadius: 7, justifyContent: "center", backgroundColor: alpha(color, 0.1), alignSelf: self }}>
      <Text style={{ fontSize: 10.5, fontWeight: "900", color, textTransform: "uppercase", letterSpacing: 0.4 }}>{text}</Text>
    </View>
  );

  // Today's birthdays
  const birthdayCard = (p: any) => {
    const mine = p.empId === myEmpId;
    return (
      <View key={p.empId} style={[card, { padding: wide ? 22 : 18, overflow: "hidden" }, mine ? { borderColor: "#F9A8C4", backgroundColor: "#FFF5F8" } : null]}>
        <Confetti kind="BIRTHDAY" height={mine ? 230 : 150} count={mine ? 34 : 18} />
        {mine ? (
          <View style={{ alignItems: "center", paddingVertical: 8 }}>
            <Text style={{ fontSize: 48 }}>🎂</Text>
            <Text style={{ fontSize: 22, fontWeight: "900", color: "#BE185D", marginTop: 4, textAlign: "center" }}>Happy Birthday, {p.name}!</Text>
            <Text style={{ fontSize: 13, fontWeight: "700", color: "#9D4B6B", marginTop: 4, textAlign: "center" }}>Wishing you a wonderful year ahead 🎉</Text>
          </View>
        ) : (
          <View style={{ flexDirection: "row", alignItems: "center", gap: 14 }}>
            <LinearGradient colors={[alpha(PINK, 0.18), alpha(bt.accent, 0.14)]} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }}
              style={{ width: 58, height: 58, borderRadius: 19, alignItems: "center", justifyContent: "center" }}>
              <Cake size={28} color={PINK} />
            </LinearGradient>
            <View style={{ flex: 1, minWidth: 0, gap: 3 }}>
              {pill("Birthday today 🎂", PINK)}
              <Text style={{ fontSize: 17, fontWeight: "900", color: bt.dark }} numberOfLines={1}>{p.name}</Text>
              {!!p.department && <Text style={{ fontSize: 12.5, fontWeight: "600", color: bt.muted }} numberOfLines={1}>{p.department}</Text>}
            </View>
          </View>
        )}
        <WishBox item={p} today={today} myEmpId={myEmpId} isAdmin={isAdmin} onChanged={load} />
      </View>
    );
  };

  const recentCard = recent.length > 0 ? (
    <View style={[card, { padding: wide ? 20 : 16 }]}>
      {sectionHead(Cake, PINK, "Recent birthdays", "Wishes stay visible for 3 days")}
      {recent.map((p, i) => (
        <View key={p.empId} style={{ paddingTop: i ? 14 : 0, marginTop: i ? 14 : 0, borderTopWidth: i ? 1 : 0, borderTopColor: bt.line }}>
          <View style={{ flexDirection: "row", alignItems: "center", gap: 12 }}>
            {avatar(p.name, PINK, 40)}
            <View style={{ flex: 1, minWidth: 0 }}>
              <Text style={{ fontSize: 14.5, fontWeight: "900", color: bt.dark }} numberOfLines={1}>{p.name}</Text>
              <Text style={{ fontSize: 12, fontWeight: "600", color: bt.muted }}>{shortDate(p.date)}{p.department ? ` · ${p.department}` : ""}</Text>
            </View>
          </View>
          <WishBox item={p} today={today} myEmpId={myEmpId} isAdmin={isAdmin} onChanged={load} plain />
        </View>
      ))}
    </View>
  ) : null;

  const achievementsCard = (
    <View style={[card, { padding: wide ? 20 : 16 }]}>
      {sectionHead(Trophy, GOLD, "Achievements", `${achievements.length} on the board`)}
      {!loading && achievements.length === 0 ? (
        emptyNote(isAdmin ? "No achievements yet. Tap Tag achievement to add one." : "No achievements yet.")
      ) : (
        <View style={{ gap: 12 }}>
          {achievements.map((a) => (
            <View key={a.id} style={{ borderRadius: 18, borderWidth: 1, borderColor: alpha(GOLD, 0.25), backgroundColor: "#FFFCF3", padding: 14, overflow: "hidden" }}>
              {a.wishOpen && <Confetti kind="ACHIEVEMENT" height={120} count={14} rounds={2} />}
              <View style={{ flexDirection: "row", alignItems: "flex-start", gap: 12 }}>
                <LinearGradient colors={["#FDE68A", "#F59E0B"]} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }}
                  style={{ width: 46, height: 46, borderRadius: 15, alignItems: "center", justifyContent: "center" }}>
                  <Trophy size={21} color="#FFFFFF" />
                </LinearGradient>
                <View style={{ flex: 1, minWidth: 0 }}>
                  <Text style={{ fontSize: 15, fontWeight: "900", color: bt.dark }}>{a.title}</Text>
                  <Text style={{ fontSize: 13, fontWeight: "800", color: bt.primary, marginTop: 2 }}>{a.name}</Text>
                  {!!a.description && <Text style={{ fontSize: 12.5, fontWeight: "500", color: bt.muted, marginTop: 4, lineHeight: 18 }}>{a.description}</Text>}
                  <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 6, marginTop: 8 }}>
                    {pill(shortDate(a.date), bt.primary)}
                    {!!a.category && pill(a.category, GOLD)}
                    {!!a.department && pill(a.department, bt.muted)}
                  </View>
                </View>
                {isAdmin && (
                  <Pressable onPress={() => removeAchievement(a.id)} accessibilityRole="button" accessibilityLabel={`Remove achievement ${a.title}`}
                    style={(st: any) => ({ width: 34, height: 34, borderRadius: 11, alignItems: "center", justifyContent: "center", backgroundColor: alpha(RED, st.hovered ? 0.14 : 0.08) })}>
                    <Trash2 size={14} color={RED} />
                  </Pressable>
                )}
              </View>
              <WishBox item={a} today={today} myEmpId={myEmpId} isAdmin={isAdmin} onChanged={load} />
            </View>
          ))}
        </View>
      )}
    </View>
  );

  const anniversariesCard = (
    <View style={[card, { padding: wide ? 20 : 16 }]}>
      {sectionHead(Award, bt.accent, "Work anniversaries", monthName(today))}
      {!loading && anniversaries.length === 0 ? (
        emptyNote("No work anniversaries this month.")
      ) : (
        anniversaries.map((p, i) => {
          const tone = yearTone(p.years);
          return (
            <View key={p.empId} style={{ paddingTop: i ? 14 : 0, marginTop: i ? 14 : 0, borderTopWidth: i ? 1 : 0, borderTopColor: bt.line, overflow: "hidden" }}>
              {p.today && <Confetti kind="ANNIVERSARY" height={p.empId === myEmpId ? 200 : 130} count={p.empId === myEmpId ? 30 : 16} />}
              {p.today && p.empId === myEmpId && (
                <View style={{ alignItems: "center", paddingBottom: 12 }}>
                  <Text style={{ fontSize: 38 }}>🎉</Text>
                  <Text style={{ fontSize: 16, fontWeight: "900", color: "#B45309", textAlign: "center" }}>Happy {p.years}-year work anniversary, {p.name}!</Text>
                </View>
              )}
              <View style={{ flexDirection: "row", alignItems: "center", gap: 12 }}>
                <View style={{ width: 46, height: 46, borderRadius: 15, alignItems: "center", justifyContent: "center", backgroundColor: alpha(tone, 0.12), borderWidth: 1, borderColor: alpha(tone, 0.25) }}>
                  <Text style={{ fontSize: 15, fontWeight: "900", color: tone }}>{p.years}Y</Text>
                </View>
                <View style={{ flex: 1, minWidth: 0 }}>
                  <Text style={{ fontSize: 14.5, fontWeight: "900", color: bt.dark }} numberOfLines={1}>{p.name}</Text>
                  <Text style={{ fontSize: 12, fontWeight: "600", color: bt.muted }} numberOfLines={1}>
                    {p.department ? `${p.department} · ` : ""}{shortDate(p.date)}
                  </Text>
                </View>
                {p.today ? pill("Today 🎉", GREEN, "center") : null}
              </View>
              <WishBox item={p} today={today} myEmpId={myEmpId} isAdmin={isAdmin} onChanged={load} plain />
            </View>
          );
        })
      )}
    </View>
  );

  const upcomingCard = (
    <View style={[card, { padding: wide ? 20 : 16 }]}>
      {sectionHead(Calendar, bt.primary, "Upcoming birthdays", "Next 14 days · wishes open on the day")}
      {!loading && upcoming.length === 0 ? (
        emptyNote("No birthdays in the next 14 days.")
      ) : (
        upcoming.map((p, i) => (
          <View key={p.empId} style={{ flexDirection: "row", alignItems: "center", gap: 12, paddingVertical: 10, borderTopWidth: i ? 1 : 0, borderTopColor: bt.line }}>
            <View style={{ width: 50, height: 52, borderRadius: 15, backgroundColor: alpha(bt.primary, 0.08), alignItems: "center", justifyContent: "center" }}>
              <Text style={{ fontSize: 10, fontWeight: "900", color: bt.primary, letterSpacing: 0.6 }}>{monOf(p.date)}</Text>
              <Text style={{ fontSize: 18, lineHeight: 22, fontWeight: "900", color: bt.dark }}>{Number(dayOf(p.date))}</Text>
            </View>
            <View style={{ flex: 1, minWidth: 0 }}>
              <Text style={{ fontSize: 14, fontWeight: "900", color: bt.dark }} numberOfLines={1}>{p.name}</Text>
              {!!p.department && <Text style={{ fontSize: 12, fontWeight: "600", color: bt.muted }} numberOfLines={1}>{p.department}</Text>}
            </View>
            <View style={{ height: 24, paddingHorizontal: 9, borderRadius: 8, justifyContent: "center", backgroundColor: p.inDays === 1 ? alpha(PINK, 0.1) : alpha(bt.muted, 0.1) }}>
              <Text style={{ fontSize: 11.5, fontWeight: "900", color: p.inDays === 1 ? PINK : bt.muted }}>{p.inDays === 1 ? "Tomorrow" : `In ${p.inDays} days`}</Text>
            </View>
          </View>
        ))
      )}
    </View>
  );

  const topNotes = (
    <>
      {loading && <ActivityIndicator size="small" color={bt.primary} style={{ marginVertical: 18 }} />}
      {error && (
        <View style={{ padding: 14, borderRadius: 16, backgroundColor: alpha(RED, 0.08), borderWidth: 1, borderColor: alpha(RED, 0.25) }}>
          <Text style={{ fontSize: 13, fontWeight: "800", color: RED }}>{error}</Text>
        </View>
      )}
    </>
  );

  const content = (
    <View style={{ gap: 18, paddingBottom: 24 }}>
      {summary}
      {topNotes}
      {wide ? (
        <View style={{ flexDirection: "row", alignItems: "flex-start", gap: 18 }}>
          <View style={{ flex: 1, minWidth: 0, gap: 18 }}>
            {!loading && birthdaysToday.map(birthdayCard)}
            {recentCard}
            {achievementsCard}
          </View>
          <View style={{ width: 380, gap: 18 }}>
            {upcomingCard}
            {anniversariesCard}
          </View>
        </View>
      ) : (
        <>
          {!loading && birthdaysToday.map(birthdayCard)}
          {recentCard}
          {achievementsCard}
          {anniversariesCard}
          {upcomingCard}
        </>
      )}
    </View>
  );

  // ----------------------------------------------------------------- admin: tag an achievement
  const form = formOpen ? (
    <View nativeID="paycore-themed" style={{ position: "absolute", top: 0, left: 0, right: 0, bottom: 0 }}>
      <Pressable style={{ position: "absolute", top: 0, left: 0, right: 0, bottom: 0, backgroundColor: alpha(bt.heroDeep, 0.5) }} onPress={() => setFormOpen(false)} accessibilityLabel="Close" />
      <ScrollView contentContainerStyle={{ padding: 16, paddingTop: wide ? 60 : 50, paddingBottom: wide ? 40 : tabSpace.contentPadding + 24 }} keyboardShouldPersistTaps="handled">
        <View style={[{ width: "100%", maxWidth: 520, alignSelf: "center", backgroundColor: bt.card, borderRadius: 24, borderWidth: 1, borderColor: alpha(bt.hero, 0.08), padding: 22 }, fin.float]}>
          <View style={{ flexDirection: "row", alignItems: "center", gap: 12 }}>
            <LinearGradient colors={["#FDE68A", "#F59E0B"]} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }}
              style={{ width: 44, height: 44, borderRadius: 14, alignItems: "center", justifyContent: "center" }}>
              <Trophy size={20} color="#FFFFFF" />
            </LinearGradient>
            <View style={{ flex: 1, minWidth: 0 }}>
              <Text style={{ fontSize: 17, fontWeight: "900", color: bt.dark }}>Tag an achievement</Text>
              <Text style={{ fontSize: 12, fontWeight: "600", color: bt.muted }}>The whole team is notified</Text>
            </View>
            <Pressable onPress={() => setFormOpen(false)} accessibilityRole="button" accessibilityLabel="Close"
              style={(st: any) => ({ width: 34, height: 34, borderRadius: 11, alignItems: "center", justifyContent: "center", backgroundColor: st.hovered ? bt.border : bt.canvas })}>
              <X size={17} color={bt.muted} />
            </Pressable>
          </View>

          <Text style={label}>Employee</Text>
          {pick ? (
            <View style={{ height: 52, borderRadius: 14, borderWidth: 1, borderColor: alpha(bt.primary, 0.35), backgroundColor: alpha(bt.primary, 0.06), paddingHorizontal: 8, flexDirection: "row", alignItems: "center", gap: 10 }}>
              {avatar(pick.name, bt.primary, 36)}
              <Text style={{ flex: 1, fontSize: 14, fontWeight: "900", color: bt.dark }} numberOfLines={1}>{pick.name} · {pick.empId}</Text>
              <Pressable onPress={() => { setPick(null); setSearch(""); }} accessibilityRole="button" accessibilityLabel="Change employee"
                style={{ width: 30, height: 30, borderRadius: 10, alignItems: "center", justifyContent: "center", backgroundColor: bt.card }}>
                <X size={14} color={bt.primary} />
              </Pressable>
            </View>
          ) : (
            <>
              <View style={{ justifyContent: "center" }}>
                <TextInput value={search} onChangeText={setSearch} placeholder="Search name or employee ID" placeholderTextColor={bt.low}
                  style={[inputStyle, { paddingLeft: 40 }]} />
                <View pointerEvents="none" style={{ position: "absolute", left: 14 }}><Search size={16} color={bt.muted} /></View>
              </View>
              {suggestions.length > 0 && (
                <View style={{ marginTop: 6, borderRadius: 14, borderWidth: 1, borderColor: bt.border, padding: 4 }}>
                  {suggestions.map((p) => (
                    <Pressable key={p.empId} onPress={() => { setPick(p); setSearch(p.name); }} accessibilityRole="button"
                      style={(st: any) => ({ flexDirection: "row", alignItems: "center", gap: 10, padding: 8, borderRadius: 11, backgroundColor: st.hovered || st.pressed ? bt.canvas : "transparent" })}>
                      {avatar(p.name, bt.primary, 32)}
                      <View style={{ flex: 1, minWidth: 0 }}>
                        <Text style={{ fontSize: 13.5, fontWeight: "900", color: bt.dark }} numberOfLines={1}>{p.name}</Text>
                        <Text style={{ fontSize: 11.5, fontWeight: "600", color: bt.muted }} numberOfLines={1}>{p.empId}{p.department ? ` · ${p.department}` : ""}</Text>
                      </View>
                    </Pressable>
                  ))}
                </View>
              )}
            </>
          )}

          <Text style={label}>Achievement</Text>
          <TextInput value={title} onChangeText={setTitle} maxLength={120} placeholder="e.g. Highest sales this month" placeholderTextColor={bt.low} style={inputStyle} />
          <Text style={label}>Details (optional)</Text>
          <TextInput value={desc} onChangeText={setDesc} maxLength={500} multiline placeholder="e.g. Closed 12 new clients in October" placeholderTextColor={bt.low}
            style={[inputStyle, { height: undefined, minHeight: 80, paddingTop: 12, paddingBottom: 12, textAlignVertical: "top" }]} />

          <Text style={label}>Type</Text>
          <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8 }}>
            {CATEGORIES.map((c) => {
              const on = category === c;
              return (
                <Pressable key={c} onPress={() => setCategory(c)} accessibilityRole="radio" accessibilityState={{ checked: on }}
                  style={(st: any) => ({ height: 36, paddingHorizontal: 14, borderRadius: 12, justifyContent: "center", borderWidth: 1,
                    borderColor: on ? bt.primary : bt.border, backgroundColor: on ? bt.primary : st.hovered ? bt.canvas : bt.card })}>
                  <Text style={{ fontSize: 13, fontWeight: "900", color: on ? "#FFFFFF" : bt.dark }}>{c}</Text>
                </Pressable>
              );
            })}
          </View>

          <View style={{ marginTop: 14 }}>
            <CrossPlatformDatePicker label="Achieved on" value={achDate} onChange={(d: Date) => setAchDate(d)} />
          </View>

          <View style={{ flexDirection: "row", gap: 10, marginTop: 18 }}>
            <Pressable onPress={() => setFormOpen(false)} accessibilityRole="button"
              style={(st: any) => ({ flex: 1, height: 48, borderRadius: 14, alignItems: "center", justifyContent: "center", borderWidth: 1, borderColor: bt.border, backgroundColor: st.hovered ? bt.canvas : bt.card })}>
              <Text style={{ fontSize: 13.5, fontWeight: "900", color: bt.dark }}>Cancel</Text>
            </Pressable>
            <Pressable onPress={saveAchievement} disabled={saving} accessibilityRole="button" accessibilityLabel="Add and notify team"
              style={(st: any) => [{ flex: 1.4, height: 48, borderRadius: 14, flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 7,
                backgroundColor: st.hovered ? bt.primaryDark : bt.primary, opacity: saving ? 0.6 : 1 }, fin.primaryGlow]}>
              {saving ? <ActivityIndicator size="small" color="#fff" /> : <Plus size={16} color="#fff" />}
              <Text style={{ fontSize: 13.5, fontWeight: "900", color: "#FFFFFF" }}>Add & notify team</Text>
            </Pressable>
          </View>
        </View>
      </ScrollView>
    </View>
  ) : null;

  const refresher = <RefreshControl refreshing={refreshing} onRefresh={() => { setRefreshing(true); load(); }} tintColor={bt.primary} />;

  return (
    <View nativeID="paycore-themed" style={{ flex: 1, backgroundColor: bt.canvas }}>
      {wide ? (
        <ScreenContainer webMaxWidth={1100} refreshControl={refresher}>
          {hero}
          {content}
        </ScreenContainer>
      ) : (
        <SafeAreaView edges={["top"]} style={{ flex: 1, backgroundColor: bt.primaryDark }}>
          <ScrollView showsVerticalScrollIndicator={false} keyboardShouldPersistTaps="handled" refreshControl={refresher}
            contentContainerStyle={{ flexGrow: 1, backgroundColor: bt.canvas, paddingBottom: tabSpace.contentPadding }}>
            {hero}
            <View style={{ paddingHorizontal: 16 }}>{content}</View>
          </ScrollView>
        </SafeAreaView>
      )}

      {celebrateMe && <LottieCelebration kind={myBirthdayToday ? "BIRTHDAY" : "ANNIVERSARY"} />}
      {form}
    </View>
  );
}
