import React, { useCallback, useEffect, useMemo, useState } from "react";
import { View, TextInput, ActivityIndicator, Alert, Platform, Pressable, ScrollView } from "react-native";
import { ChevronLeft, ChevronRight, CalendarOff, CalendarCheck, CalendarDays, CalendarClock, History, Trash2, Plus, Megaphone, Info, RefreshCw } from "lucide-react-native";
import { LinearGradient } from "expo-linear-gradient";
import { SafeAreaView } from "react-native-safe-area-context";
import ScreenContainer from "../components/ScreenContainer";
import CrossPlatformDatePicker from "../components/CrossPlatformDatePicker";
import { BASE_HOST } from "../constants/config";
import { useAuth } from "../context/AuthContext";
import { UserSession } from "../services/UserSession";
import { useResponsive } from "../hooks/useResponsive";
import { useTabBarSpace } from "../hooks/useTabBarSpace";
import { Text } from "../components/ui/AppText";
import { alpha, useBrand } from "../theme/brandTheme";
import { finish, RADIUS } from "../theme/finish";
import { fontFamilyFor } from "../theme/fonts";

const API = `${BASE_HOST}/api/holidays`;
const pad = (n: number) => String(n).padStart(2, "0");
const toYmd = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const asDate = (ymd: string) => new Date(ymd + "T00:00:00");
const nice = (ymd: string) =>
  asDate(ymd).toLocaleDateString("en-IN", { weekday: "short", day: "2-digit", month: "short", year: "numeric" });
const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
const MON = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const WEEKDAY = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];

/** Whole days from today to the given date (negative = already passed). */
const daysFrom = (ymd: string) => {
  const t = new Date();
  const today = new Date(t.getFullYear(), t.getMonth(), t.getDate()).getTime();
  return Math.round((asDate(ymd).getTime() - today) / 86400000);
};
const whenText = (n: number) => (n === 0 ? "Today" : n === 1 ? "Tomorrow" : n > 1 ? `In ${n} days` : n === -1 ? "Yesterday" : `${-n} days ago`);

interface Holiday { date: string; title: string }

export default function AdminHolidaysScreen({ navigation }: { navigation?: any }) {
  const { isWebDesktop } = useResponsive();
  const bt = useBrand();
  const fin = finish(bt);
  const tabSpace = useTabBarSpace();
  const { user } = useAuth();
  const myEmpId = String(user?.empId || user?.userId || UserSession.empId || "");
  const [year, setYear] = useState(new Date().getFullYear());
  const [items, setItems] = useState<Holiday[]>([]);
  const [loading, setLoading] = useState(false);
  const [date, setDate] = useState<Date>(new Date());
  const [title, setTitle] = useState("");
  const [saving, setSaving] = useState(false);

  const notify = (t: string, m: string) => (Platform.OS === "web" ? window.alert(`${t}\n${m}`) : Alert.alert(t, m));

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch(`${API}?from=${year}-01-01&to=${year}-12-31`);
      const json = await res.json().catch(() => []);
      if (!res.ok) throw new Error((json as any).message || `HTTP ${res.status}`);
      setItems(json);
    } catch (e: any) {
      notify("Could not load", e?.message || "Try again");
    } finally {
      setLoading(false);
    }
  }, [year]);

  useEffect(() => { load(); }, [load]);

  const doAdd = async () => {
    setSaving(true);
    try {
      const res = await fetch(API, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ date: toYmd(date), title: title.trim(), by: myEmpId }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(json.message || `HTTP ${res.status}`);
      setTitle("");
      if (date.getFullYear() !== year) setYear(date.getFullYear()); else await load();
      notify("Holiday announced", json.recalculating
        ? "All staff are notified. Salary for that month is being recalculated."
        : "All staff are notified.");
    } catch (e: any) {
      notify("Could not save", e?.message || "Try again");
    } finally {
      setSaving(false);
    }
  };

  const add = () => {
    if (!title.trim()) { notify("Title needed", "Write why it is a holiday, e.g. Heavy rain holiday."); return; }
    const msg = `Announce ${nice(toYmd(date))} as a holiday for ALL staff? Everyone is notified${
      date <= new Date() ? " and salary for that month is recalculated" : ""}.`;
    if (Platform.OS === "web") { if (window.confirm(msg)) doAdd(); }
    else Alert.alert("Announce holiday", msg, [{ text: "Cancel", style: "cancel" }, { text: "Announce", onPress: doAdd }]);
  };

  const doRemove = async (h: Holiday) => {
    try {
      const res = await fetch(`${API}?date=${h.date}&by=${encodeURIComponent(myEmpId)}`, { method: "DELETE" });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(json.message || `HTTP ${res.status}`);
      await load();
    } catch (e: any) {
      notify("Could not remove", e?.message || "Try again");
    }
  };

  const remove = (h: Holiday) => {
    const msg = `Cancel the holiday on ${nice(h.date)}? Staff are told it is a working day.`;
    if (Platform.OS === "web") { if (window.confirm(msg)) doRemove(h); }
    else Alert.alert("Cancel holiday", msg, [{ text: "Keep", style: "cancel" }, { text: "Cancel holiday", style: "destructive", onPress: () => doRemove(h) }]);
  };

  const goBack = () => (navigation?.canGoBack?.() ? navigation.goBack() : navigation?.navigate("AdminHub"));

  // ---------------------------------------------------------------- derived
  const sorted = useMemo(() => [...items].sort((a, b) => a.date.localeCompare(b.date)), [items]);
  const upcoming = sorted.filter((h) => daysFrom(h.date) >= 0);
  const passed = sorted.length - upcoming.length;
  const next = upcoming[0];
  const groups = useMemo(() => {
    const m = new Map<number, Holiday[]>();
    sorted.forEach((h) => {
      const k = asDate(h.date).getMonth();
      m.set(k, [...(m.get(k) || []), h]);
    });
    return [...m.entries()];
  }, [sorted]);
  const pickedDays = daysFrom(toYmd(date));

  // ---------------------------------------------------------------- styles
  const wide = isWebDesktop;
  const card = [{ backgroundColor: bt.card, borderWidth: 1, borderColor: alpha(bt.hero, 0.06), borderRadius: RADIUS.card }, fin.card];
  const glass = { borderWidth: 1, borderColor: "rgba(255,255,255,0.2)", backgroundColor: "rgba(255,255,255,0.10)" };
  const hover = (s: any) => (s.hovered ? { backgroundColor: "rgba(255,255,255,0.18)" } : null);
  const label = { fontSize: 11, fontWeight: "800" as const, color: bt.muted, textTransform: "uppercase" as const, letterSpacing: 0.7, marginBottom: 8 };
  const inputFont = { fontFamily: fontFamilyFor(bt.font, "800"), fontWeight: "normal" as const };
  const RED = "#E4453C";
  const GREEN = "#0E9F6E";

  // ---------------------------------------------------------------- hero
  const backBtn = navigation ? (
    <Pressable onPress={goBack} accessibilityRole="button" accessibilityLabel="Go back"
      style={(s: any) => [{ width: wide ? 48 : 44, height: wide ? 48 : 44, borderRadius: 15, alignItems: "center", justifyContent: "center" }, glass, hover(s)]}>
      <ChevronLeft size={20} color="#FFFFFF" />
    </Pressable>
  ) : null;
  const yearBtn = (dir: -1 | 1) => (
    <Pressable onPress={() => setYear((y) => y + dir)} accessibilityRole="button" accessibilityLabel={dir < 0 ? "Previous year" : "Next year"}
      style={(s: any) => [{ width: 36, height: 36, borderRadius: 11, alignItems: "center", justifyContent: "center" }, s.hovered ? { backgroundColor: "rgba(255,255,255,0.16)" } : null]}>
      {dir < 0 ? <ChevronLeft size={18} color="#FFFFFF" /> : <ChevronRight size={18} color="#FFFFFF" />}
    </Pressable>
  );
  const yearStepper = (
    <View style={[{ height: wide ? 48 : 44, borderRadius: 15, flexDirection: "row", alignItems: "center", paddingHorizontal: 4, gap: 2 }, glass]}>
      {yearBtn(-1)}
      <View style={{ minWidth: 64, alignItems: "center", paddingHorizontal: 4 }}>
        <Text style={{ fontSize: 16, fontWeight: "900", color: "#FFFFFF" }}>{year}</Text>
      </View>
      {yearBtn(1)}
    </View>
  );
  const refreshBtn = (
    <Pressable onPress={load} accessibilityRole="button" accessibilityLabel="Refresh"
      style={(s: any) => [{ width: wide ? 48 : 44, height: wide ? 48 : 44, borderRadius: 15, alignItems: "center", justifyContent: "center" }, glass, hover(s)]}>
      {loading ? <ActivityIndicator size="small" color="#FFFFFF" /> : <RefreshCw size={17} color="#FFFFFF" />}
    </Pressable>
  );
  const heroTitle = (
    <View style={{ flex: 1, minWidth: 0 }}>
      <Text style={{ fontSize: wide ? 30 : 26, lineHeight: wide ? 36 : 32, fontWeight: "800", letterSpacing: -0.6, color: "#FFFFFF" }} numberOfLines={1}>Company holidays</Text>
      <Text style={{ fontSize: 13.5, fontWeight: "600", color: "rgba(255,255,255,0.78)", marginTop: 2 }} numberOfLines={2}>
        Applies to all staff · paid, no LOP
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
          {backBtn}
          {heroTitle}
          {yearStepper}
          {refreshBtn}
        </View>
      ) : (
        <>
          <View style={{ flexDirection: "row", alignItems: "center", gap: 8, minHeight: 44 }}>
            {backBtn}
            <View style={{ flex: 1 }} />
            {yearStepper}
            {refreshBtn}
          </View>
          <View style={{ marginTop: 16 }}>{heroTitle}</View>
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
  const nextStat = next ? (
    <Stat icon={CalendarClock} color={bt.accent} value={`${pad(asDate(next.date).getDate())} ${MON[asDate(next.date).getMonth()]}`}
      sub={wide ? `${whenText(daysFrom(next.date))} · ${next.title || "Holiday"}` : `Next · ${whenText(daysFrom(next.date))}`} />
  ) : (
    <Stat icon={CalendarClock} color={bt.muted} value="None ahead" sub={wide ? `No more holidays in ${year}` : "Nothing next"} />
  );
  const summary = (
    <View style={[card, fin.float, { marginTop: wide ? -64 : -60, padding: wide ? 18 : 16, flexDirection: "row", flexWrap: "wrap", rowGap: 14, columnGap: wide ? 18 : 12 }]}>
      <Stat icon={CalendarDays} color={bt.primary} value={`${items.length} holiday${items.length === 1 ? "" : "s"}`} sub={wide ? `Announced for ${year}` : `In ${year}`} />
      {nextStat}
      <Stat icon={CalendarCheck} color={GREEN} value={`${upcoming.length} ahead`} sub="Still to come" />
      <Stat icon={History} color={bt.muted} value={`${passed} passed`} sub="Already gone" />
    </View>
  );

  // ---------------------------------------------------------------- announce card
  const dateFace = (
    <View style={{ height: 56, borderRadius: 16, borderWidth: 1, borderColor: bt.border, backgroundColor: bt.canvas, flexDirection: "row", alignItems: "center", paddingHorizontal: 12, gap: 12 }}>
      <View style={{ width: 38, height: 38, borderRadius: 12, backgroundColor: alpha(bt.primary, 0.1), alignItems: "center", justifyContent: "center" }}>
        <CalendarDays size={18} color={bt.primary} />
      </View>
      <View style={{ flex: 1, minWidth: 0 }}>
        <Text style={{ fontSize: 14.5, fontWeight: "900", color: bt.dark }} numberOfLines={1}>
          {pad(date.getDate())} {MON[date.getMonth()]} {date.getFullYear()}
        </Text>
        <Text style={{ fontSize: 11.5, fontWeight: "700", color: bt.muted }} numberOfLines={1}>{WEEKDAY[date.getDay()]} · {whenText(pickedDays)}</Text>
      </View>
      <Text style={{ fontSize: 12, fontWeight: "800", color: bt.primary }}>Change</Text>
    </View>
  );
  const announceCard = (
    <View style={[card, { padding: wide ? 22 : 18 }]}>
      <View style={{ flexDirection: "row", alignItems: "center", gap: 12, marginBottom: 18 }}>
        <View style={{ width: 44, height: 44, borderRadius: 14, backgroundColor: alpha(bt.accent, 0.12), alignItems: "center", justifyContent: "center" }}>
          <Megaphone size={20} color={bt.accent} />
        </View>
        <View style={{ flex: 1, minWidth: 0 }}>
          <Text style={{ fontSize: 16, fontWeight: "900", color: bt.dark }}>Announce a holiday</Text>
          <Text style={{ fontSize: 12, fontWeight: "600", color: bt.muted }}>Every employee is notified</Text>
        </View>
      </View>

      <Text style={label}>Holiday date</Text>
      <View style={{ height: 56 }}>
        <CrossPlatformDatePicker label="Holiday date" value={date} onChange={(d: Date) => setDate(d)} face={dateFace} />
      </View>

      <Text style={[label, { marginTop: 16 }]}>Title</Text>
      <TextInput
        value={title}
        onChangeText={setTitle}
        maxLength={100}
        placeholder="e.g. Heavy rain holiday"
        placeholderTextColor={bt.low}
        style={[{ height: 48, borderRadius: 14, borderWidth: 1, borderColor: bt.border, backgroundColor: bt.canvas, paddingHorizontal: 14, fontSize: 14, color: bt.dark }, inputFont,
          Platform.OS === "web" ? ({ outlineStyle: "none" } as any) : null]}
      />
      <Text style={{ fontSize: 11, fontWeight: "700", color: bt.low, textAlign: "right", marginTop: 5 }}>{title.length}/100</Text>

      <Pressable onPress={add} disabled={saving} accessibilityRole="button" accessibilityLabel="Announce to all staff"
        style={(s: any) => [{ height: 50, borderRadius: 15, backgroundColor: s.hovered ? bt.primaryDark : bt.primary, flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 8, marginTop: 10, opacity: saving ? 0.6 : 1 }, fin.primaryGlow]}>
        {saving ? <ActivityIndicator size="small" color="#FFFFFF" /> : <Plus size={17} color="#FFFFFF" />}
        <Text style={{ fontSize: 14, fontWeight: "900", color: "#FFFFFF" }}>Announce to all staff</Text>
      </Pressable>

      <View style={{ flexDirection: "row", gap: 9, marginTop: 14, padding: 12, borderRadius: 14, backgroundColor: alpha("#D97706", 0.08) }}>
        <Info size={15} color="#B45309" style={{ marginTop: 1 }} />
        <Text style={{ flex: 1, fontSize: 12, fontWeight: "600", lineHeight: 17, color: "#92400E" }}>
          A past or today's date also recalculates salary for that month (paid months are not touched).
        </Text>
      </View>
    </View>
  );

  // ---------------------------------------------------------------- list
  const row = (h: Holiday, last: boolean) => {
    const d = asDate(h.date);
    const n = daysFrom(h.date);
    const gone = n < 0;
    const tone = gone ? bt.muted : n <= 7 ? bt.accent : bt.primary;
    return (
      <View key={h.date} style={{ flexDirection: "row", alignItems: "center", gap: 12, paddingVertical: 12, borderBottomWidth: last ? 0 : 1, borderBottomColor: bt.line, opacity: gone ? 0.72 : 1 }}>
        <View style={{ width: 52, height: 56, borderRadius: 15, backgroundColor: alpha(tone, 0.1), alignItems: "center", justifyContent: "center" }}>
          <Text style={{ fontSize: 10.5, fontWeight: "900", color: tone, letterSpacing: 0.6 }}>{MON[d.getMonth()].toUpperCase()}</Text>
          <Text style={{ fontSize: 20, lineHeight: 24, fontWeight: "900", color: gone ? bt.muted : bt.dark }}>{d.getDate()}</Text>
        </View>
        <View style={{ flex: 1, minWidth: 0 }}>
          <Text style={{ fontSize: 14.5, fontWeight: "900", color: bt.dark }} numberOfLines={2}>{h.title || "Holiday"}</Text>
          <View style={{ flexDirection: "row", alignItems: "center", flexWrap: "wrap", gap: 8, marginTop: 4 }}>
            <Text style={{ fontSize: 12, fontWeight: "700", color: bt.muted }}>{WEEKDAY[d.getDay()]}</Text>
            <View style={{ height: 22, paddingHorizontal: 9, borderRadius: 7, justifyContent: "center", backgroundColor: gone ? alpha(bt.muted, 0.12) : alpha(tone, 0.12) }}>
              <Text style={{ fontSize: 11, fontWeight: "900", color: gone ? bt.muted : tone }}>{whenText(n)}</Text>
            </View>
          </View>
        </View>
        <Pressable onPress={() => remove(h)} accessibilityRole="button" accessibilityLabel={`Cancel holiday on ${nice(h.date)}`}
          style={(s: any) => ({ width: 40, height: 40, borderRadius: 12, alignItems: "center", justifyContent: "center", backgroundColor: s.hovered ? alpha(RED, 0.16) : alpha(RED, 0.08) })}>
          <Trash2 size={16} color={RED} />
        </Pressable>
      </View>
    );
  };
  const listCard = (
    <View style={[card, { padding: wide ? 22 : 18 }]}>
      <View style={{ flexDirection: "row", alignItems: "center", gap: 12, marginBottom: 6 }}>
        <View style={{ width: 44, height: 44, borderRadius: 14, backgroundColor: alpha(bt.primary, 0.1), alignItems: "center", justifyContent: "center" }}>
          <CalendarDays size={20} color={bt.primary} />
        </View>
        <View style={{ flex: 1, minWidth: 0 }}>
          <Text style={{ fontSize: 16, fontWeight: "900", color: bt.dark }}>Holidays in {year}</Text>
          <Text style={{ fontSize: 12, fontWeight: "600", color: bt.muted }}>{items.length} announced{items.length ? " · tap the bin to cancel one" : ""}</Text>
        </View>
      </View>

      {loading && items.length === 0 ? (
        <ActivityIndicator size="small" color={bt.primary} style={{ marginVertical: 28 }} />
      ) : items.length === 0 ? (
        <View style={{ alignItems: "center", paddingVertical: 36, paddingHorizontal: 16 }}>
          <View style={{ width: 60, height: 60, borderRadius: 20, backgroundColor: alpha(bt.primary, 0.08), alignItems: "center", justifyContent: "center" }}>
            <CalendarOff size={26} color={bt.low} />
          </View>
          <Text style={{ fontSize: 14.5, fontWeight: "900", color: bt.dark, marginTop: 12 }}>No holidays for {year}</Text>
          <Text style={{ fontSize: 12.5, fontWeight: "600", color: bt.muted, marginTop: 4, textAlign: "center" }}>Announce one from the form and it shows up here.</Text>
        </View>
      ) : (
        groups.map(([m, list]) => (
          <View key={m} style={{ marginTop: 12 }}>
            <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
              <Text style={{ fontSize: 11, fontWeight: "900", color: bt.muted, letterSpacing: 0.8, textTransform: "uppercase" }}>{MONTHS[m]}</Text>
              <View style={{ flex: 1, height: 1, backgroundColor: bt.line }} />
              <Text style={{ fontSize: 11, fontWeight: "800", color: bt.low }}>{list.length}</Text>
            </View>
            {list.map((h, i) => row(h, i === list.length - 1))}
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
          <View style={{ width: 380 }}>{announceCard}</View>
          <View style={{ flex: 1, minWidth: 0 }}>{listCard}</View>
        </View>
      ) : (
        <>
          {announceCard}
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
