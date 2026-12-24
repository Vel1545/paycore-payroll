import React, { useState, useEffect, useCallback } from "react";
import { View, Image, ScrollView, Alert, ActivityIndicator, Pressable } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { useAuth } from "../context/AuthContext";
import { Platform } from "react-native";
import { 
  ChevronLeft, Mail, Calendar, Briefcase,
  ShieldCheck, Building, Download, FileText, MapPin, BadgeCheck,
  ChevronRight, UserCheck, CreditCard, Camera
} from "lucide-react-native";
import { LinearGradient } from "expo-linear-gradient";
import * as ImagePicker from "expo-image-picker";
import { BASE_HOST } from "../constants/config";
import { useResponsive } from "../hooks/useResponsive";
import { UserSession } from "../services/UserSession";
import { downloadPayslipPdf } from "../services/Payslipdownload";
import PayslipView, { MonthStepper, monthKey, monthLabel } from "../components/Payslipview";
import MyAllowancesCard from "../components/MyAllowancesCard";
import { ImageManipulator, SaveFormat } from "expo-image-manipulator";
import ScreenContainer from "../components/ScreenContainer";
import { useTabBarSpace } from "../hooks/useTabBarSpace";
import { Text } from "../components/ui/AppText";
import { alpha, useBrand } from "../theme/brandTheme";
import { finish, RADIUS } from "../theme/finish";
import { nativeFilePart } from "../utils/uploadPart";

const RED = "#E4453C";
const GREEN = "#059669";
const AMBER = "#D97706";
const TEAL = "#0D9488";
const PURPLE = "#7E22CE";
const SKY = "#0284C7";

interface MyHubScreenProps {
  navigation: {
    goBack: () => void;
    navigate: (screen: string, params?: any) => void;
  };
  route?: {
    params?: {
      initialTab?: "profile" | "payslip" | "requests";
      /** YYYY-MM: open the payslip of this month (e.g. from the "Payslip ready" notification) */
      month?: string;
    };
  };
}

export default function MyHubScreen({ navigation, route }: MyHubScreenProps) {
  const { isWebDesktop } = useResponsive();
  const bt = useBrand();
  const fin = finish(bt);
  const tabSpace = useTabBarSpace();
  const [activeTab, setActiveTab] = useState<"profile" | "payslip">(
    route?.params?.initialTab === "payslip" ? "payslip" : "profile"
  );

  const { user } = useAuth();
  const currentUserId = user?.empId || user?.userId || UserSession.empId;
  const isAdmin = !!(user?.isAdmin || String(user?.role || "").toUpperCase() === "ADMIN");
  // last month first: the current month is usually not finalized yet
  const [payMonth, setPayMonth] = useState(() =>
    /^\d{4}-\d{2}$/.test(String(route?.params?.month || ""))
      ? String(route?.params?.month)
      : monthKey(new Date(new Date().getFullYear(), new Date().getMonth() - 1, 1))
  );
  // the screen stays mounted (tab): follow a later navigate("MyHub", { initialTab, month })
  useEffect(() => {
    if (route?.params?.initialTab === "payslip") setActiveTab("payslip");
    const m = String(route?.params?.month || "");
    if (/^\d{4}-\d{2}$/.test(m)) setPayMonth(m);
  }, [route?.params?.initialTab, route?.params?.month]);

  // ---- real records from the server (users / user_configs) ----
  type Profile = {
    name?: string; empId?: string; designation?: string; department?: string; officialEmail?: string;
    dob?: string; doj?: string; tenure?: string; workLocation?: string; employmentType?: string;
    reportingManager?: string; bloodGroup?: string; status?: string; photoUrl?: string | null;
  };
  const [profile, setProfile] = useState<Profile | null>(null);
  const [profileLoading, setProfileLoading] = useState(true);
  const [profileError, setProfileError] = useState("");
  const [photoBusy, setPhotoBusy] = useState(false);
  const [photoFailed, setPhotoFailed] = useState(false);
  const [photoV, setPhotoV] = useState((UserSession as any).photoVersion || 0);

  const loadProfile = useCallback(async () => {
    if (!currentUserId) return;
    setProfileLoading(true);
    setProfileError("");
    try {
      const res = await fetch(`${BASE_HOST}/api/profile/${encodeURIComponent(currentUserId)}`);
      if (!res.ok) throw new Error((await res.json().catch(() => ({})))?.message || "Could not load your profile");
      setProfile(await res.json());
    } catch (e: any) {
      setProfileError(e?.message || "Could not load your profile");
    } finally {
      setProfileLoading(false);
    }
  }, [currentUserId]);

  useEffect(() => { loadProfile(); }, [loadProfile]);

  const say = (title: string, msg: string) =>
    Platform.OS === "web" ? window.alert(`${title}\n${msg}`) : Alert.alert(title, msg);

  // the person picks a new photo of their own and it is uploaded
const changePhoto = async () => {
  if (!currentUserId || photoBusy) return;
  try {
    const picked = await ImagePicker.launchImageLibraryAsync({
      mediaTypes: ["images"],
      allowsEditing: true, aspect: [1, 1], quality: 0.8,
    });
    if (picked.canceled || !picked.assets?.length) return;

    setPhotoBusy(true);

    // Always send a small JPEG (512 px, any input format becomes JPEG)
    const ctx = ImageManipulator.manipulate(picked.assets[0].uri).resize({ width: 512 });
    const img = await ctx.renderAsync();
    const small = await img.saveAsync({ compress: 0.7, format: SaveFormat.JPEG });

    const form = new FormData();
    if (Platform.OS === "web") {
      const blob = await (await fetch(small.uri)).blob();
      form.append("file", blob, "photo.jpg");
    } else {
      form.append("file", nativeFilePart(small.uri, "photo.jpg", "image/jpeg"));
    }

    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), 20000);
    let res: Response;
    try {
      res = await fetch(`${BASE_HOST}/api/profile/${encodeURIComponent(currentUserId)}/photo`,
        { method: "POST", body: form, signal: ctrl.signal });
    } finally { clearTimeout(timer); }

    const body = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(body?.message || "Could not save the photo");
    const v = Date.now();
    (UserSession as any).photoVersion = v;
    setPhotoV(v);
    setPhotoFailed(false);
  } catch (e: any) {
    say("Photo not changed", e?.name === "AbortError" ? "Upload took too long, try again" : (e?.message || "Try again"));
  } finally {
    setPhotoBusy(false);
  }
};

  // the photo saved on the server for this employee (404 -> initials)
  const photoUri = `${BASE_HOST}/api/profile/${encodeURIComponent(currentUserId || "")}/photo?v=${photoV}`;
  const dash = (v?: string | null) => (v && String(v).trim() ? String(v) : "—");
  const initials = String(profile?.name || user?.name || "").split(/\s+/).filter(Boolean).slice(0, 2).map((w) => w[0]).join("").toUpperCase() || "?";
  const userProfile = {
    name: profile?.name || user?.name || "—",
    empId: profile?.empId || currentUserId || "—",
    designation: dash(profile?.designation),
    department: dash(profile?.department),
    officialEmail: dash(profile?.officialEmail),
    dob: dash(profile?.dob),
    doj: dash(profile?.doj),
    tenure: profile?.tenure || "",
    workLocation: dash(profile?.workLocation),
    employmentType: dash(profile?.employmentType),
    reportingManager: dash(profile?.reportingManager),
    bloodGroup: dash(profile?.bloodGroup),
  };

  const [pdfBusy, setPdfBusy] = useState(false);
  const handleDownloadPdf = async (empId: string, month: string) => {
    if (!empId) return;
    setPdfBusy(true);
    try {
      await downloadPayslipPdf(empId, month);   // month is YYYY-MM
    } catch (e: any) {
      const msg = e?.message || "Try again";
      if (Platform.OS === "web") window.alert(`Payslip not available\n${msg}`);
      else Alert.alert("Payslip not available", msg);
    } finally {
      setPdfBusy(false);
    }
  };

  // ----------------------------------------------------------------- theme
  const wide = isWebDesktop;
  const card = [{ backgroundColor: bt.card, borderWidth: 1, borderColor: alpha(bt.hero, 0.06), borderRadius: RADIUS.card }, fin.card];
  const glass = { borderWidth: 1, borderColor: "rgba(255,255,255,0.2)", backgroundColor: "rgba(255,255,255,0.10)" };
  const goBack = () => ((navigation as any).canGoBack?.() ? navigation.goBack() : navigation.navigate("Home"));
  const status = String(profile?.status || "Active");

  // ----------------------------------------------------------------- hero
  const backBtn = (
    <Pressable onPress={goBack} accessibilityRole="button" accessibilityLabel="Go back"
      style={(st: any) => [{ width: wide ? 48 : 44, height: wide ? 48 : 44, borderRadius: 15, alignItems: "center", justifyContent: "center" }, glass,
        st.hovered ? { backgroundColor: "rgba(255,255,255,0.18)" } : null]}>
      <ChevronLeft size={20} color="#FFFFFF" />
    </Pressable>
  );
  const statusChip = (
    <View style={{ height: 32, paddingHorizontal: 12, borderRadius: 11, flexDirection: "row", alignItems: "center", gap: 6,
      backgroundColor: "rgba(52,211,153,0.18)", borderWidth: 1, borderColor: "rgba(52,211,153,0.35)" }}>
      <ShieldCheck size={14} color="#6EE7B7" />
      <Text style={{ fontSize: 11.5, fontWeight: "900", color: "#D1FAE5", textTransform: "uppercase", letterSpacing: 0.6 }}>{status}</Text>
    </View>
  );
  const tabs = (
    <View accessibilityRole="tablist" style={[{ flexDirection: "row", padding: 4, borderRadius: 16, gap: 4 }, glass, wide ? { width: 400 } : { alignSelf: "stretch" }]}>
      {([["profile", "Profile info", UserCheck], ["payslip", "Payslip", CreditCard]] as const).map(([key, lbl, Icon]) => {
        const on = activeTab === key;
        return (
          <Pressable key={key} onPress={() => setActiveTab(key)} accessibilityRole="tab" accessibilityState={{ selected: on }}
            style={(st: any) => ({ flex: 1, height: 42, borderRadius: 12, flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 8,
              backgroundColor: on ? "#FFFFFF" : st.hovered ? "rgba(255,255,255,0.12)" : "transparent" })}>
            <Icon size={16} color={on ? bt.primary : "#FFFFFF"} />
            <Text style={{ fontSize: 13, fontWeight: "900", color: on ? bt.primary : "#FFFFFF" }} numberOfLines={1}>{lbl}</Text>
          </Pressable>
        );
      })}
    </View>
  );
  const heroTitle = (
    <View style={{ flex: 1, minWidth: 0 }}>
      <Text style={{ fontSize: wide ? 30 : 26, lineHeight: wide ? 36 : 32, fontWeight: "800", letterSpacing: -0.6, color: "#FFFFFF" }} numberOfLines={1}>My Hub</Text>
      <Text style={{ fontSize: 13.5, fontWeight: "600", color: "rgba(255,255,255,0.78)", marginTop: 2 }} numberOfLines={2}>
        Profile records & monthly compensation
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
          {statusChip}
          {tabs}
        </View>
      ) : (
        <>
          <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between", minHeight: 44 }}>
            {backBtn}
            {statusChip}
          </View>
          <View style={{ marginTop: 16 }}>{heroTitle}</View>
          <View style={{ marginTop: 16 }}>{tabs}</View>
        </>
      )}
    </LinearGradient>
  );

  // ----------------------------------------------------------------- profile
  const photo = (
    <Pressable onPress={changePhoto} disabled={photoBusy} accessibilityRole="button" accessibilityLabel="Change photo" style={{ width: 104, height: 104 }}>
      <View style={{ width: 104, height: 104, borderRadius: 52, padding: 4, backgroundColor: bt.card, borderWidth: 1, borderColor: alpha(bt.primary, 0.15) }}>
        <View style={{ flex: 1, borderRadius: 48, overflow: "hidden", backgroundColor: alpha(bt.primary, 0.1), alignItems: "center", justifyContent: "center" }}>
          {!photoFailed ? (
            <Image source={{ uri: photoUri }} onError={() => setPhotoFailed(true)} style={{ width: "100%", height: "100%" }} resizeMode="cover" />
          ) : (
            <Text style={{ fontSize: 30, fontWeight: "900", color: bt.primary }}>{initials}</Text>
          )}
          {photoBusy && (
            <View style={{ position: "absolute", top: 0, left: 0, right: 0, bottom: 0, backgroundColor: "rgba(0,0,0,0.4)", alignItems: "center", justifyContent: "center" }}>
              <ActivityIndicator color="#FFFFFF" />
            </View>
          )}
        </View>
      </View>
      <View style={{ position: "absolute", right: 2, bottom: 2, width: 32, height: 32, borderRadius: 16, backgroundColor: bt.accent, borderWidth: 3, borderColor: bt.card, alignItems: "center", justifyContent: "center" }}>
        <Camera size={14} color="#FFFFFF" />
      </View>
    </Pressable>
  );
  const tag = (text: string, color: string) => (
    <View style={{ height: 26, paddingHorizontal: 10, borderRadius: 9, justifyContent: "center", backgroundColor: alpha(color, 0.1) }}>
      <Text style={{ fontSize: 11, fontWeight: "900", color, textTransform: "uppercase", letterSpacing: 0.5 }} numberOfLines={1}>{text}</Text>
    </View>
  );
  const QuickFact = ({ icon: Icon, color, label, value }: { icon: any; color: string; label: string; value: string }) => (
    <View style={{ flexDirection: "row", alignItems: "center", gap: 11, minWidth: 0 }}>
      <View style={{ width: 40, height: 40, borderRadius: 13, backgroundColor: alpha(color, 0.12), alignItems: "center", justifyContent: "center" }}>
        <Icon size={18} color={color} />
      </View>
      <View style={{ flex: 1, minWidth: 0 }}>
        <Text style={{ fontSize: 11.5, fontWeight: "700", color: bt.muted }} numberOfLines={1}>{label}</Text>
        <Text style={{ fontSize: 14, fontWeight: "900", color: bt.dark }} numberOfLines={1}>{value}</Text>
      </View>
    </View>
  );
  const profileCard = (
    <View style={[card, fin.float, { marginTop: wide ? -64 : -60, padding: wide ? 24 : 20 }]}>
      <View style={{ flexDirection: wide ? "row" : "column", alignItems: "center", gap: wide ? 22 : 12 }}>
        {photo}
        <View style={{ flex: wide ? 1 : undefined, minWidth: 0, alignItems: wide ? "flex-start" : "center" }}>
          <Text style={{ fontSize: 22, fontWeight: "900", color: bt.dark, letterSpacing: -0.3, textAlign: wide ? "left" : "center" }} numberOfLines={1}>{userProfile.name}</Text>
          <Text style={{ fontSize: 13.5, fontWeight: "700", color: bt.muted, marginTop: 2, textAlign: wide ? "left" : "center" }} numberOfLines={1}>{userProfile.designation}</Text>
          <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 6, marginTop: 10, justifyContent: wide ? "flex-start" : "center" }}>
            {tag(String(userProfile.empId), bt.primary)}
            {tag(userProfile.department, GREEN)}
          </View>
          <Text style={{ fontSize: 11.5, fontWeight: "700", color: bt.accent, marginTop: 10 }}>Tap the photo to change it</Text>
        </View>
        {wide && (
          <View style={{ width: 300, gap: 14, paddingLeft: 22, borderLeftWidth: 1, borderLeftColor: bt.line }}>
            <QuickFact icon={Briefcase} color={AMBER} label="Joined" value={`${userProfile.doj}${userProfile.tenure ? ` · ${userProfile.tenure}` : ""}`} />
            <QuickFact icon={Mail} color={TEAL} label="Official email" value={userProfile.officialEmail} />
          </View>
        )}
      </View>
    </View>
  );

  const sectionTitle = (Icon: any, color: string, title: string) => (
    <View style={{ flexDirection: "row", alignItems: "center", gap: 12, marginBottom: 8 }}>
      <View style={{ width: 38, height: 38, borderRadius: 12, backgroundColor: alpha(color, 0.12), alignItems: "center", justifyContent: "center" }}>
        <Icon size={17} color={color} />
      </View>
      <Text style={{ fontSize: 16, fontWeight: "900", color: bt.dark }}>{title}</Text>
    </View>
  );
  const recordRow = (Icon: any, color: string, label: string, value: string, i: number, right?: React.ReactNode) => (
    <View key={label} style={{ flexDirection: "row", alignItems: "center", gap: 12, paddingVertical: 12, borderTopWidth: i ? 1 : 0, borderTopColor: bt.line }}>
      <View style={{ width: 38, height: 38, borderRadius: 12, backgroundColor: alpha(color, 0.1), alignItems: "center", justifyContent: "center" }}>
        <Icon size={17} color={color} />
      </View>
      <View style={{ flex: 1, minWidth: 0 }}>
        <Text style={{ fontSize: 11, fontWeight: "800", color: bt.muted, textTransform: "uppercase", letterSpacing: 0.5 }}>{label}</Text>
        <Text style={{ fontSize: 14, fontWeight: "900", color: bt.dark, marginTop: 1 }} numberOfLines={1}>{value}</Text>
      </View>
      {right}
    </View>
  );
  const pairRow = (label: string, value: string, i: number, color?: string) => (
    <View key={label} style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 12, paddingVertical: 14, borderTopWidth: i ? 1 : 0, borderTopColor: bt.line }}>
      <Text style={{ fontSize: 13, fontWeight: "700", color: bt.muted }}>{label}</Text>
      <Text style={{ flexShrink: 1, fontSize: 14, fontWeight: "900", color: color || bt.dark, textAlign: "right" }} numberOfLines={1}>{value}</Text>
    </View>
  );
  const officialCard = (
    <View style={[card, { flex: wide ? 1 : undefined, minWidth: 0, padding: wide ? 20 : 16 }]}>
      {sectionTitle(BadgeCheck, bt.primary, "Official records")}
      {recordRow(Mail, TEAL, "Official email", userProfile.officialEmail, 0)}
      {recordRow(Briefcase, AMBER, "Date of joining (DOJ)", userProfile.doj, 1,
        userProfile.tenure ? <View style={{ height: 24, paddingHorizontal: 9, borderRadius: 8, justifyContent: "center", backgroundColor: alpha(AMBER, 0.12) }}>
          <Text style={{ fontSize: 11, fontWeight: "900", color: "#92400E", textTransform: "uppercase", letterSpacing: 0.4 }}>{userProfile.tenure}</Text>
        </View> : null)}
      {recordRow(Calendar, PURPLE, "Date of birth (DOB)", userProfile.dob, 2)}
      {recordRow(Building, SKY, "Designation", userProfile.designation, 3)}
    </View>
  );
  const orgCard = (
    <View style={[card, { flex: wide ? 1 : undefined, minWidth: 0, padding: wide ? 20 : 16 }]}>
      {sectionTitle(MapPin, bt.accent, "Organization & location")}
      {pairRow("Employment type", userProfile.employmentType, 0)}
      {pairRow("Reporting manager", userProfile.reportingManager, 1)}
      {pairRow("Work base", userProfile.workLocation, 2)}
      {pairRow("Blood group", userProfile.bloodGroup, 3, "#E11D48")}
    </View>
  );
  const profileView = (
    <View style={{ gap: 18 }}>
      {profileCard}
      {profileLoading && !profile && <ActivityIndicator color={bt.primary} style={{ marginTop: 4 }} />}
      {!!profileError && (
        <Pressable onPress={loadProfile} accessibilityRole="button"
          style={{ padding: 14, borderRadius: 16, backgroundColor: alpha(RED, 0.07), borderWidth: 1, borderColor: alpha(RED, 0.25) }}>
          <Text style={{ fontSize: 13, fontWeight: "800", color: RED }}>{profileError} — tap to retry</Text>
        </Pressable>
      )}
      {wide ? (
        <View style={{ flexDirection: "row", alignItems: "flex-start", gap: 18 }}>{officialCard}{orgCard}</View>
      ) : (
        <>{officialCard}{orgCard}</>
      )}
    </View>
  );

  // ----------------------------------------------------------------- payslip (the slip itself is on hold: PayslipView / MonthStepper / MyAllowancesCard unchanged)
  const statementCard = (
    <View style={[card, fin.float, { marginTop: wide ? -64 : -60, padding: wide ? 18 : 16, flexDirection: "row", alignItems: "center", gap: 12 }]}>
      <View style={{ width: 44, height: 44, borderRadius: 14, backgroundColor: alpha(bt.primary, 0.12), alignItems: "center", justifyContent: "center" }}>
        <FileText size={20} color={bt.primary} />
      </View>
      <View style={{ flex: 1, minWidth: 0 }}>
        <Text style={{ fontSize: 15.5, fontWeight: "900", color: bt.dark }}>Salary statement</Text>
        <Text style={{ fontSize: 12.5, fontWeight: "700", color: bt.muted, marginTop: 1 }}>{monthLabel(payMonth)}</Text>
      </View>
      {isAdmin && wide && (
        <Pressable onPress={() => navigation.navigate("SalaryView")} accessibilityRole="button"
          style={(st: any) => ({ height: 44, paddingHorizontal: 14, borderRadius: 14, flexDirection: "row", alignItems: "center", gap: 6,
            borderWidth: 1, borderColor: alpha(bt.primary, 0.25), backgroundColor: st.hovered ? alpha(bt.primary, 0.08) : "transparent" })}>
          <Text style={{ fontSize: 13, fontWeight: "900", color: bt.primary }}>All employees' salary</Text>
          <ChevronRight size={15} color={bt.primary} />
        </Pressable>
      )}
      <Pressable onPress={() => handleDownloadPdf(String(currentUserId), payMonth)} disabled={pdfBusy} accessibilityRole="button" accessibilityLabel="Download PDF"
        style={(st: any) => [{ height: 44, paddingHorizontal: 16, borderRadius: 14, flexDirection: "row", alignItems: "center", gap: 7,
          backgroundColor: st.hovered ? bt.primaryDark : bt.primary, opacity: pdfBusy ? 0.6 : 1 }, fin.primaryGlow]}>
        {pdfBusy ? <ActivityIndicator size="small" color="#FFFFFF" /> : <Download size={15} color="#FFFFFF" />}
        <Text style={{ fontSize: 13, fontWeight: "900", color: "#FFFFFF" }}>PDF</Text>
      </Pressable>
    </View>
  );
  const payslipView = (
    <View>
      {statementCard}
      <View style={{ height: 18 }} />
      {isAdmin && !wide && (
        <Pressable onPress={() => navigation.navigate("SalaryView")} accessibilityRole="button"
          style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between", padding: 14, borderRadius: 16, marginBottom: 16,
            backgroundColor: alpha(bt.primary, 0.07), borderWidth: 1, borderColor: alpha(bt.primary, 0.18) }}>
          <Text style={{ fontSize: 13, fontWeight: "900", color: bt.primary }}>View all employees' salary</Text>
          <ChevronRight size={16} color={bt.primary} />
        </Pressable>
      )}
      <MonthStepper month={payMonth} onChange={setPayMonth} />
      <PayslipView empId={String(currentUserId)} month={payMonth} mode="my" />
      {/* sales staff: daily allowance, paid separately from the salary */}
      <MyAllowancesCard empId={String(currentUserId)} />
    </View>
  );

  const content = (
    <View style={{ paddingBottom: 24 }}>
      {activeTab === "profile" ? profileView : payslipView}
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
