import React, { useState, useEffect } from "react";
import { View, Image, ScrollView, Platform, Alert, Modal, Pressable, TextInput, ActivityIndicator } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { LinearGradient } from "expo-linear-gradient";
import { User, Landmark, FileText, Bell, Lock, HelpCircle, LogOut, ChevronRight, ChevronLeft, X, Building, Mail, Phone, BadgeCheck, Pencil, Info, Cake, ShieldCheck, ScrollText, Trash2, ExternalLink } from "lucide-react-native";
import * as WebBrowser from "expo-web-browser";
import { clearActiveSessionOnly } from "../utils/authStorage";
import { UserSession } from "../services/UserSession";
import { BASE_HOST, PRIVACY_POLICY_URL, TERMS_URL, DELETE_ACCOUNT_URL } from "../constants/config";
import { useResponsive } from "../hooks/useResponsive";
import { useTabBarSpace } from "../hooks/useTabBarSpace";
import ChangePasswordForm from "../components/ChangePasswordForm";
import DateField from "../components/DateField";
import ScreenContainer from "../components/ScreenContainer";
import { Text } from "../components/ui/AppText";
import { alpha, useBrand } from "../theme/brandTheme";
import { finish, RADIUS } from "../theme/finish";
import { fontFamilyFor } from "../theme/fonts";

interface ProfileScreenProps {
  navigation: {
    goBack?: () => void;
    navigate: (screen: string) => void;
    replace?: (screen: string) => void;
    reset?: (config: any) => void;
  };
 onLogout?: () => Promise<void> | void;
}

const RED = "#E4453C";
const GREEN = "#059669";
const BLUE = "#2563EB";
const AMBER = "#D97706";

// Input of the "Edit my details" form. Top level (not inside the screen) so typing keeps the focus.
function EditField({ label, icon: Icon, value, onChange, keyboard, autoCapitalize, maxLength, placeholder }: {
  label: string; icon: any; value: string; onChange: (t: string) => void; keyboard?: "default" | "email-address" | "phone-pad";
  autoCapitalize?: "none" | "words"; maxLength?: number; placeholder?: string;
}) {
  const bt = useBrand();
  const [focus, setFocus] = useState(false);
  return (
    <View style={{ gap: 6 }}>
      <Text style={{ fontSize: 11, fontWeight: "800", color: bt.muted, textTransform: "uppercase", letterSpacing: 0.4 }}>{label}</Text>
      <View style={{ flexDirection: "row", alignItems: "center", gap: 10, height: 46, paddingHorizontal: 12, borderRadius: 13, borderWidth: 1,
        borderColor: focus ? bt.primary : bt.border, backgroundColor: focus ? bt.card : alpha(bt.primary, 0.03) }}>
        <Icon size={16} color={focus ? bt.primary : bt.muted} />
        <TextInput
          value={value}
          onChangeText={onChange}
          placeholder={placeholder}
          placeholderTextColor={alpha(bt.muted, 0.55)}
          keyboardType={keyboard || "default"}
          autoCapitalize={autoCapitalize || "words"}
          autoCorrect={false}
          maxLength={maxLength}
          onFocus={() => setFocus(true)}
          onBlur={() => setFocus(false)}
          style={[{ flex: 1, minWidth: 0, height: "100%", fontSize: 14, color: bt.dark, fontFamily: fontFamilyFor(bt.font, "600") },
            Platform.OS === "web" ? ({ outlineStyle: "none" } as any) : null]}
        />
      </View>
    </View>
  );
}

export default function ProfileScreen({ navigation, onLogout }: ProfileScreenProps) {
  const { isWebDesktop } = useResponsive();
  const bt = useBrand();
  const fin = finish(bt);
  const tabSpace = useTabBarSpace();
  const wide = isWebDesktop;
  const [activeModal, setActiveModal] = useState<string | null>(null);

  const [photoFailed, setPhotoFailed] = useState(false);
  const [info, setInfo] = useState<any>(null);
  // "Edit my details": only name, official e-mail and mobile number (bank and the rest stay with HR)
  const [editing, setEditing] = useState(false);
  const [edit, setEdit] = useState({ name: "", officialEmail: "", phone: "", dob: "" });
  const [saving, setSaving] = useState(false);
  const [editError, setEditError] = useState("");
  // account deletion request (Google Play): sent to the company's admins, HR does the deletion
  const [delReason, setDelReason] = useState("");
  const [delBusy, setDelBusy] = useState(false);
  const [delError, setDelError] = useState("");

  // real records from the server
  useEffect(() => {
    if (!UserSession.empId) return;
    fetch(`${BASE_HOST}/api/profile/${encodeURIComponent(UserSession.empId)}`)
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => setInfo(d))
      .catch(() => {});
  }, []);
  const startEdit = () => {
    setEdit({
      name: String(info?.name || UserSession.name || ""),
      officialEmail: String(info?.officialEmail || UserSession.email || ""),
      phone: String(info?.phone || "").replace(/\D/g, "").slice(-10),
      dob: String(info?.dobIso || ""),
    });
    setEditError("");
    setEditing(true);
  };
  // typing clears the last error
  const change = (fn: (p: typeof edit) => typeof edit) => {
    setEdit(fn);
    setEditError("");
  };
  const closeModal = () => {
    setActiveModal(null);
    setEditing(false);
    setEditError("");
    setDelError("");
  };
  const saveEdit = async () => {
    const name = edit.name.trim().replace(/\s+/g, " ");
    const officialEmail = edit.officialEmail.trim().toLowerCase();
    const phone = edit.phone.trim();
    const dob = edit.dob.trim();
    if (name.length < 2) return setEditError("Please enter your name.");
    if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(officialEmail)) return setEditError("Please enter a valid official e-mail.");
    if (!/^[6-9]\d{9}$/.test(phone)) return setEditError("Please enter a valid 10-digit mobile number.");
    if (!/^\d{4}-\d{2}-\d{2}$/.test(dob)) return setEditError("Please choose your date of birth.");
    setSaving(true);
    setEditError("");
    try {
      const res = await fetch(`${BASE_HOST}/api/profile/${encodeURIComponent(UserSession.empId)}`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name, officialEmail, phone, dob }),
      });
      const d = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(d?.message || d?.error || "Could not save your details.");
      setInfo(d);
      await UserSession.updateDetails({ name: String(d?.name || name), email: String(d?.officialEmail || officialEmail) });
      setEditing(false);
      const msg = "Your details were updated.";
      Platform.OS === "web" ? window.alert(msg) : Alert.alert("Saved", msg);
    } catch (e: any) {
      setEditError(e?.message || "Could not save your details.");
    } finally {
      setSaving(false);
    }
  };
  // public legal pages: a new tab on the website, the in-app browser on the phone
  const openLink = async (url: string) => {
    try {
      if (Platform.OS === "web") window.open(url, "_blank", "noopener");
      else await WebBrowser.openBrowserAsync(url);
    } catch {
      const msg = `Please open ${url} in your browser.`;
      Platform.OS === "web" ? window.alert(msg) : Alert.alert("Could not open the page", msg);
    }
  };
  const sendDeletion = async () => {
    setDelBusy(true);
    setDelError("");
    try {
      const res = await fetch(`${BASE_HOST}/api/profile/${encodeURIComponent(UserSession.empId)}/deletion-request`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ reason: delReason.trim() }),
      });
      const d = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(d?.message || d?.error || "Could not send the request.");
      setInfo((p: any) => ({ ...(p || {}), deletionRequestedAt: d?.requestedAt || new Date().toISOString().slice(0, 16).replace("T", " ") }));
      setDelReason("");
      const msg = d?.message || "Your request was sent to HR.";
      Platform.OS === "web" ? window.alert(msg) : Alert.alert("Request sent", msg);
    } catch (e: any) {
      setDelError(e?.message || "Could not send the request.");
    } finally {
      setDelBusy(false);
    }
  };
  const askDeletion = () => {
    const msg = "Your employer's HR will be asked to deactivate your account and delete your personal data. You will not be able to sign in after that. Send the request?";
    if (Platform.OS === "web") {
      if (window.confirm(msg)) sendDeletion();
    } else {
      Alert.alert("Delete my account", msg, [
        { text: "Cancel", style: "cancel" },
        { text: "Send request", style: "destructive", onPress: sendDeletion },
      ]);
    }
  };
  const dash = (v?: string | null) => (v && String(v).trim() ? String(v) : "—");

  const name = String(info?.name || UserSession.name || "");
  const role = String(info?.designation || UserSession.designation || UserSession.role || "");
  const initials = name.split(/\s+/).filter(Boolean).slice(0, 2).map((w: string) => w[0]).join("").toUpperCase() || "?";
  const bankLine = info?.bankName || info?.bankAccount ? `${dash(info?.bankName)}${info?.bankAccount ? ` •••• ${info.bankAccount}` : ""}` : "Not added yet";

  const groups = [
    { title: "My details", items: [
      { id: "personal", title: "Personal Information", sub: "ID, department, email and phone", icon: User, color: bt.primary },
      { id: "bank", title: "Bank Details", sub: bankLine, icon: Landmark, color: GREEN },
      { id: "tax", title: "Tax Information", sub: "Tax & statutory info", icon: FileText, color: AMBER },
    ] },
    { title: "Preferences & security", items: [
      { id: "notifications", title: "Notification Settings", sub: "Alerts and sounds", icon: Bell, color: BLUE },
      { id: "password", title: "Change Password", sub: "Update your login password", icon: Lock, color: bt.accent },
    ] },
    { title: "Support & legal", items: [
      { id: "help", title: "Help & Support", sub: "Get help with the app", icon: HelpCircle, color: bt.muted },
      { id: "privacy", title: "Privacy Policy", sub: "How your data is used and protected", icon: ShieldCheck, color: GREEN, url: PRIVACY_POLICY_URL },
      { id: "terms", title: "Terms of Use", sub: "Rules for using the app", icon: ScrollText, color: BLUE, url: TERMS_URL },
      { id: "deleteAccount", title: "Delete my account", sub: "Ask for your account and data to be deleted", icon: Trash2, color: RED },
    ] },
  ];

const handleLogoutPress = () => {
  const confirmLogout = async () => {
    if (onLogout) {
      // Calls App.tsx handleLogout -> triggers clean transition to LoginScreen
       onLogout();
    } else {
      await clearActiveSessionOnly();
      navigation?.reset?.({
        index: 0,
        routes: [{ name: "Login" }],
      });
    }
  };

  if (Platform.OS === "web") {
    if (window.confirm("Are you sure you want to log out?")) {
      confirmLogout();
    }
  } else {
    Alert.alert("Confirm Logout", "Are you sure you want to log out of your session?", [
      { text: "Cancel", style: "cancel" },
      { text: "Logout", style: "destructive", onPress: confirmLogout },
    ]);
  }
};

  const goBack = () => ((navigation as any).canGoBack?.() ? navigation.goBack?.() : navigation.navigate("Home"));

  // ----------------------------------------------------------------- theme
  const card = [{ backgroundColor: bt.card, borderWidth: 1, borderColor: alpha(bt.hero, 0.06), borderRadius: RADIUS.card }, fin.card];
  const glass = { borderWidth: 1, borderColor: "rgba(255,255,255,0.2)", backgroundColor: "rgba(255,255,255,0.10)" };
  const glassHover = (st: any) => (st.hovered ? { backgroundColor: "rgba(255,255,255,0.18)" } : null);

  // ----------------------------------------------------------------- hero
  const avatarSize = wide ? 76 : 72;
  const avatar = (
    <View style={{ width: avatarSize + 8, height: avatarSize + 8, borderRadius: (avatarSize + 8) / 2, padding: 4, backgroundColor: "rgba(255,255,255,0.16)", borderWidth: 1, borderColor: "rgba(255,255,255,0.3)" }}>
      <View style={{ flex: 1, borderRadius: avatarSize / 2, overflow: "hidden", backgroundColor: "#FFFFFF", alignItems: "center", justifyContent: "center" }}>
        {!photoFailed ? (
          <Image
            source={{ uri: `${BASE_HOST}/api/profile/${encodeURIComponent(UserSession.empId || "")}/photo?v=${(UserSession as any).photoVersion || 0}` }}
            onError={() => setPhotoFailed(true)}
            style={{ width: "100%", height: "100%" }}
            resizeMode="cover"
          />
        ) : (
          <Text style={{ fontSize: 24, fontWeight: "900", color: bt.primary }}>{initials}</Text>
        )}
      </View>
    </View>
  );
  const chip = (Icon: any, text: string) => (
    <View style={[{ height: 28, paddingHorizontal: 10, borderRadius: 9, flexDirection: "row", alignItems: "center", gap: 6, maxWidth: "100%" }, glass]}>
      <Icon size={13} color="#FFFFFF" />
      <Text style={{ fontSize: 12, fontWeight: "800", color: "#FFFFFF", flexShrink: 1 }} numberOfLines={1}>{text}</Text>
    </View>
  );
  const identity = (
    <View style={{ flex: 1, minWidth: 0 }}>
      <Text style={{ fontSize: 12, fontWeight: "800", color: "rgba(255,255,255,0.7)", textTransform: "uppercase", letterSpacing: 0.8 }}>Settings</Text>
      <Text style={{ fontSize: wide ? 28 : 24, lineHeight: wide ? 34 : 30, fontWeight: "800", letterSpacing: -0.5, color: "#FFFFFF", marginTop: 2 }} numberOfLines={1}>{name || "My account"}</Text>
      {!!role && <Text style={{ fontSize: 13.5, fontWeight: "600", color: "rgba(255,255,255,0.8)", marginTop: 2 }} numberOfLines={1}>{role}</Text>}
      <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 6, marginTop: 10 }}>
        {!!UserSession.empId && chip(BadgeCheck, String(UserSession.empId))}
        {!!info?.department && chip(Building, String(info.department))}
      </View>
    </View>
  );
  const backBtn = Platform.OS === "web" ? (
    <Pressable onPress={goBack} accessibilityRole="button" accessibilityLabel="Go back"
      style={(st: any) => [{ width: wide ? 48 : 44, height: wide ? 48 : 44, borderRadius: 15, alignItems: "center", justifyContent: "center" }, glass, glassHover(st)]}>
      <ChevronLeft size={20} color="#FFFFFF" />
    </Pressable>
  ) : null;
  const logoutGlass = (
    <Pressable onPress={handleLogoutPress} accessibilityRole="button" accessibilityLabel="Logout"
      style={(st: any) => [{ height: wide ? 48 : 44, paddingHorizontal: 16, borderRadius: 15, flexDirection: "row", alignItems: "center", gap: 8 }, glass, glassHover(st)]}>
      <LogOut size={16} color="#FFFFFF" />
      <Text style={{ fontSize: 13, fontWeight: "900", color: "#FFFFFF" }}>Logout</Text>
    </Pressable>
  );
  const hero = (
    <LinearGradient colors={fin.heroGradient} locations={[0, 0.55, 1]} start={{ x: 0.15, y: 0 }} end={{ x: 0.85, y: 1 }}
      style={wide
        ? { borderRadius: 28, paddingTop: 26, paddingBottom: 92, paddingHorizontal: 26, overflow: "hidden" }
        : { paddingTop: 14, paddingBottom: 84, paddingHorizontal: 18, borderBottomLeftRadius: 30, borderBottomRightRadius: 30, overflow: "hidden" }}>
      <LinearGradient pointerEvents="none" colors={[alpha(bt.accent, 0.24), alpha(bt.accent, 0)]} start={{ x: 1, y: 0 }} end={{ x: 0.5, y: 0.8 }}
        style={{ position: "absolute", top: 0, left: 0, right: 0, bottom: 0 }} />
      {wide ? (
        <View style={{ flexDirection: "row", alignItems: "center", gap: 18 }}>
          {backBtn}
          {avatar}
          {identity}
          {logoutGlass}
        </View>
      ) : (
        <>
          {backBtn && <View style={{ flexDirection: "row", marginBottom: 14 }}>{backBtn}</View>}
          <View style={{ flexDirection: "row", alignItems: "center", gap: 14, marginTop: backBtn ? 0 : 10 }}>
            {avatar}
            {identity}
          </View>
        </>
      )}
    </LinearGradient>
  );

  // ----------------------------------------------------------------- summary
  const Fact = ({ icon: Icon, color, value, sub }: { icon: any; color: string; value: string; sub: string }) => (
    <View style={{ flexGrow: 1, flexBasis: wide ? 0 : "100%", minWidth: 0, flexDirection: "row", alignItems: "center", gap: 11 }}>
      <View style={{ width: wide ? 44 : 38, height: wide ? 44 : 38, borderRadius: 13, backgroundColor: alpha(color, 0.12), alignItems: "center", justifyContent: "center" }}>
        <Icon size={wide ? 19 : 17} color={color} />
      </View>
      <View style={{ flex: 1, minWidth: 0 }}>
        <Text style={{ fontSize: 11.5, fontWeight: "700", color: bt.muted }} numberOfLines={1}>{sub}</Text>
        <Text style={{ fontSize: 14.5, fontWeight: "900", color: bt.dark }} numberOfLines={1}>{value}</Text>
      </View>
    </View>
  );
  const summary = (
    <View style={[card, fin.float, { marginTop: wide ? -64 : -60, padding: wide ? 18 : 16, flexDirection: "row", flexWrap: "wrap", rowGap: 14, columnGap: 18 }]}>
      <Fact icon={Mail} color={bt.primary} value={dash(info?.officialEmail || UserSession.email)} sub="Official email" />
      <Fact icon={Phone} color={GREEN} value={dash(info?.phone)} sub="Phone" />
      <Fact icon={Landmark} color={AMBER} value={bankLine} sub="Salary account" />
    </View>
  );

  // ----------------------------------------------------------------- menu
  const row = (it: (typeof groups)[number]["items"][number], i: number) => (
    <Pressable key={it.id} onPress={() => ((it as any).url ? openLink((it as any).url) : setActiveModal(it.id))} accessibilityRole="button" accessibilityLabel={it.title}
      style={(st: any) => ({ flexDirection: "row", alignItems: "center", gap: 13, paddingVertical: 13, paddingHorizontal: 12, borderRadius: 16,
        backgroundColor: st.hovered || st.pressed ? bt.canvas : "transparent", borderTopWidth: 0, marginTop: i ? 2 : 0 })}>
      <View style={{ width: 42, height: 42, borderRadius: 13, backgroundColor: alpha(it.color, 0.12), alignItems: "center", justifyContent: "center" }}>
        <it.icon size={19} color={it.color} />
      </View>
      <View style={{ flex: 1, minWidth: 0 }}>
        <Text style={{ fontSize: 14.5, fontWeight: "900", color: bt.dark }} numberOfLines={1}>{it.title}</Text>
        <Text style={{ fontSize: 12, fontWeight: "600", color: bt.muted, marginTop: 1 }} numberOfLines={1}>{it.sub}</Text>
      </View>
      <View style={{ width: 30, height: 30, borderRadius: 10, backgroundColor: bt.canvas, alignItems: "center", justifyContent: "center" }}>
        <ChevronRight size={16} color={bt.muted} />
      </View>
    </Pressable>
  );
  const groupCard = (g: (typeof groups)[number]) => (
    <View key={g.title} style={[card, { padding: wide ? 12 : 8 }]}>
      <Text style={{ fontSize: 11, fontWeight: "900", color: bt.muted, textTransform: "uppercase", letterSpacing: 0.8, paddingHorizontal: 12, paddingTop: 8, paddingBottom: 6 }}>{g.title}</Text>
      {g.items.map(row)}
    </View>
  );
  const logoutCard = (
    <Pressable onPress={handleLogoutPress} accessibilityRole="button" accessibilityLabel="Logout"
      style={(st: any) => [card, { padding: 14, flexDirection: "row", alignItems: "center", gap: 13, borderColor: alpha(RED, 0.2),
        backgroundColor: st.hovered || st.pressed ? alpha(RED, 0.06) : bt.card }]}>
      <View style={{ width: 42, height: 42, borderRadius: 13, backgroundColor: alpha(RED, 0.1), alignItems: "center", justifyContent: "center" }}>
        <LogOut size={19} color={RED} />
      </View>
      <View style={{ flex: 1, minWidth: 0 }}>
        <Text style={{ fontSize: 14.5, fontWeight: "900", color: RED }}>Logout</Text>
        <Text style={{ fontSize: 12, fontWeight: "600", color: bt.muted, marginTop: 1 }} numberOfLines={1}>Sign out of this device</Text>
      </View>
    </Pressable>
  );

  const content = (
    <View style={{ gap: 18, paddingBottom: 24 }}>
      {summary}
      {wide ? (
        <View style={{ flexDirection: "row", alignItems: "flex-start", gap: 18 }}>
          <View style={{ flex: 1, minWidth: 0, gap: 18 }}>{groupCard(groups[0])}{groupCard(groups[1])}</View>
          <View style={{ width: 360, gap: 18 }}>{groupCard(groups[2])}{logoutCard}</View>
        </View>
      ) : (
        <>
          {groups.map(groupCard)}
          {logoutCard}
        </>
      )}
    </View>
  );

  // ----------------------------------------------------------------- pop-up
  const modalTitle: Record<string, string> = {
    personal: "Personal Information",
    bank: "Verified Bank Account",
    tax: "Tax & Statutory Info",
    notifications: "Notification Preferences",
    password: "Security & Password",
    help: "Help & Support",
    deleteAccount: "Delete my account",
  };
  const current = groups.flatMap((g) => g.items).find((it) => it.id === activeModal);
  const infoRow = (Icon: any, label: string, value: string, last?: boolean) => (
    <View key={label} style={{ flexDirection: "row", alignItems: "center", gap: 12, paddingVertical: 12, borderBottomWidth: last ? 0 : 1, borderBottomColor: bt.line }}>
      <View style={{ width: 34, height: 34, borderRadius: 11, backgroundColor: bt.canvas, alignItems: "center", justifyContent: "center" }}>
        <Icon size={16} color={bt.muted} />
      </View>
      <Text style={{ fontSize: 13, fontWeight: "700", color: bt.muted }}>{label}</Text>
      <Text style={{ flex: 1, textAlign: "right", fontSize: 13.5, fontWeight: "900", color: bt.dark }} numberOfLines={1}>{value}</Text>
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

      <Modal visible={!!activeModal} transparent animationType="fade" onRequestClose={closeModal}>
        <View nativeID="paycore-themed" style={{ flex: 1, backgroundColor: alpha(bt.heroDeep, 0.5), justifyContent: "center", alignItems: "center", padding: 16 }}>
          <View style={[{ width: "100%", maxWidth: 460, backgroundColor: bt.card, borderRadius: 24, borderWidth: 1, borderColor: alpha(bt.hero, 0.08), padding: 22 }, fin.float]}>
            <View style={{ flexDirection: "row", alignItems: "center", gap: 12, marginBottom: 14 }}>
              {current && (
                <View style={{ width: 44, height: 44, borderRadius: 14, backgroundColor: alpha(current.color, 0.12), alignItems: "center", justifyContent: "center" }}>
                  <current.icon size={20} color={current.color} />
                </View>
              )}
              <Text style={{ flex: 1, fontSize: 17, fontWeight: "900", color: bt.dark }} numberOfLines={1}>{activeModal ? modalTitle[activeModal] : ""}</Text>
              <Pressable onPress={closeModal} accessibilityRole="button" accessibilityLabel="Close"
                style={(st: any) => ({ width: 34, height: 34, borderRadius: 11, alignItems: "center", justifyContent: "center", backgroundColor: st.hovered ? bt.border : bt.canvas })}>
                <X size={17} color={bt.muted} />
              </Pressable>
            </View>

            {activeModal === "password" && <ChangePasswordForm onDone={() => setActiveModal(null)} />}

            {activeModal === "personal" && !editing && (
              <View>
                {infoRow(BadgeCheck, "Employee ID", String(UserSession.empId || "—"))}
                {infoRow(User, "Name", dash(info?.name || UserSession.name))}
                {infoRow(Building, "Department", dash(info?.department))}
                {infoRow(Mail, "Official Email", dash(info?.officialEmail || UserSession.email))}
                {infoRow(Phone, "Mobile", dash(info?.phone))}
                {infoRow(Cake, "Date of Birth", dash(info?.dob), true)}
                <Pressable onPress={startEdit} accessibilityRole="button" accessibilityLabel="Edit my details"
                  style={(st: any) => ({ marginTop: 14, height: 46, borderRadius: 14, flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 8,
                    borderWidth: 1, borderColor: alpha(bt.primary, 0.3), backgroundColor: alpha(bt.primary, st.hovered ? 0.14 : 0.08) })}>
                  <Pencil size={15} color={bt.primary} />
                  <Text style={{ fontSize: 13.5, fontWeight: "900", color: bt.primary }}>Edit my details</Text>
                </Pressable>
              </View>
            )}

            {activeModal === "personal" && editing && (
              <View style={{ gap: 12 }}>
                <EditField label="Name" icon={User} value={edit.name} onChange={(t) => change((p) => ({ ...p, name: t }))} maxLength={100} />
                <EditField label="Official email" icon={Mail} value={edit.officialEmail} keyboard="email-address" autoCapitalize="none"
                  onChange={(t) => change((p) => ({ ...p, officialEmail: t.trim() }))} maxLength={150} placeholder="name@company.com" />
                <EditField label="Mobile number" icon={Phone} value={edit.phone} keyboard="phone-pad"
                  onChange={(t) => change((p) => ({ ...p, phone: t.replace(/\D/g, "").slice(0, 10) }))} maxLength={10} placeholder="10-digit mobile number" />
                <View style={{ gap: 6 }}>
                  <Text style={{ fontSize: 11, fontWeight: "800", color: bt.muted, textTransform: "uppercase", letterSpacing: 0.4 }}>Date of birth</Text>
                  <DateField
                    value={edit.dob}
                    onChange={(ymd) => change((p) => ({ ...p, dob: ymd }))}
                    placeholder="Select your date of birth"
                    title="Date of birth"
                    maximumDate={new Date()}
                    minimumDate={new Date(1930, 0, 1)}
                    openAt={new Date(new Date().getFullYear() - 25, 0, 1)}
                    boxClassName=""
                    textClassName="text-[14px] font-semibold text-brand-dark"
                    style={{ height: 46, borderRadius: 13, borderWidth: 1, borderColor: bt.border, backgroundColor: alpha(bt.primary, 0.03), paddingHorizontal: 12, justifyContent: "center" }}
                  />
                </View>
                <View style={{ flexDirection: "row", gap: 8, padding: 11, borderRadius: 12, backgroundColor: bt.canvas }}>
                  <Info size={15} color={bt.muted} style={{ marginTop: 1 }} />
                  <Text style={{ flex: 1, fontSize: 12, fontWeight: "600", color: bt.muted, lineHeight: 17 }}>
                    Login codes (OTP) are sent to your official email. Bank, department and other records are changed by HR only.
                  </Text>
                </View>
                {!!editError && <Text style={{ fontSize: 12.5, fontWeight: "800", color: RED }}>{editError}</Text>}
                <View style={{ flexDirection: "row", gap: 10, marginTop: 2 }}>
                  <Pressable onPress={() => { setEditing(false); setEditError(""); }} disabled={saving} accessibilityRole="button"
                    style={(st: any) => ({ flex: 1, height: 48, borderRadius: 14, alignItems: "center", justifyContent: "center", borderWidth: 1, borderColor: bt.border,
                      backgroundColor: st.hovered ? bt.canvas : bt.card })}>
                    <Text style={{ fontSize: 13.5, fontWeight: "900", color: bt.muted }}>Cancel</Text>
                  </Pressable>
                  <Pressable onPress={saveEdit} disabled={saving} accessibilityRole="button" accessibilityLabel="Save my details"
                    style={(st: any) => [{ flex: 1, height: 48, borderRadius: 14, flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 8,
                      opacity: saving ? 0.7 : 1, backgroundColor: st.hovered ? bt.primaryDark : bt.primary }, fin.primaryGlow]}>
                    {saving ? <ActivityIndicator size="small" color="#FFFFFF" /> : null}
                    <Text style={{ fontSize: 13.5, fontWeight: "900", color: "#FFFFFF" }}>{saving ? "Saving..." : "Save"}</Text>
                  </Pressable>
                </View>
              </View>
            )}

            {activeModal === "bank" && (
              <View style={{ padding: 16, borderRadius: 18, backgroundColor: alpha(GREEN, 0.06), borderWidth: 1, borderColor: alpha(GREEN, 0.18) }}>
                <Text style={{ fontSize: 11.5, fontWeight: "800", color: bt.muted, textTransform: "uppercase", letterSpacing: 0.6 }}>Salary Credit Account</Text>
                <Text style={{ fontSize: 17, fontWeight: "900", color: bt.dark, marginTop: 6 }}>{bankLine}</Text>
                <Text style={{ fontSize: 12, fontWeight: "600", color: bt.muted, marginTop: 8 }}>To change your bank details, please contact HR.</Text>
              </View>
            )}

            {activeModal === "deleteAccount" && (
              <View style={{ gap: 12 }}>
                <Text style={{ fontSize: 13, fontWeight: "600", color: bt.dark, lineHeight: 19 }}>
                  This sends a request to your employer's HR. They deactivate your account and delete your profile, photos, location history and documents
                  within 30 days. Salary, payslip and tax records the law requires are kept for the legal period.
                </Text>
                {info?.deletionRequestedAt ? (
                  <View style={{ flexDirection: "row", gap: 8, padding: 12, borderRadius: 12, backgroundColor: alpha(AMBER, 0.08), borderWidth: 1, borderColor: alpha(AMBER, 0.25) }}>
                    <Info size={15} color={AMBER} style={{ marginTop: 1 }} />
                    <Text style={{ flex: 1, fontSize: 12.5, fontWeight: "700", color: AMBER, lineHeight: 18 }}>
                      Request sent on {String(info.deletionRequestedAt).slice(0, 16)}. HR will contact you.
                    </Text>
                  </View>
                ) : (
                  <>
                    <View style={{ gap: 6 }}>
                      <Text style={{ fontSize: 11, fontWeight: "800", color: bt.muted, textTransform: "uppercase", letterSpacing: 0.4 }}>Reason (optional)</Text>
                      <TextInput
                        value={delReason}
                        onChangeText={(t) => { setDelReason(t.slice(0, 500)); setDelError(""); }}
                        placeholder="Why do you want to delete your account?"
                        placeholderTextColor={alpha(bt.muted, 0.55)}
                        multiline
                        style={[{ minHeight: 70, borderRadius: 13, borderWidth: 1, borderColor: bt.border, backgroundColor: alpha(bt.primary, 0.03), paddingHorizontal: 12,
                          paddingTop: 10, paddingBottom: 10, fontSize: 14, color: bt.dark, textAlignVertical: "top", fontFamily: fontFamilyFor(bt.font, "600") },
                          Platform.OS === "web" ? ({ outlineStyle: "none" } as any) : null]}
                      />
                    </View>
                    {!!delError && <Text style={{ fontSize: 12.5, fontWeight: "800", color: RED }}>{delError}</Text>}
                    <Pressable onPress={askDeletion} disabled={delBusy} accessibilityRole="button" accessibilityLabel="Send deletion request"
                      style={(st: any) => ({ height: 48, borderRadius: 14, flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 8, opacity: delBusy ? 0.7 : 1,
                        backgroundColor: st.hovered ? "#C2362E" : RED })}>
                      {delBusy ? <ActivityIndicator size="small" color="#FFFFFF" /> : <Trash2 size={15} color="#FFFFFF" />}
                      <Text style={{ fontSize: 13.5, fontWeight: "900", color: "#FFFFFF" }}>{delBusy ? "Sending..." : "Send deletion request"}</Text>
                    </Pressable>
                  </>
                )}
                <Pressable onPress={() => openLink(DELETE_ACCOUNT_URL)} accessibilityRole="link"
                  style={{ flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 6, paddingVertical: 4 }}>
                  <ExternalLink size={13} color={bt.primary} />
                  <Text style={{ fontSize: 12.5, fontWeight: "800", color: bt.primary }}>How account deletion works</Text>
                </Pressable>
              </View>
            )}

            {activeModal !== "personal" && activeModal !== "bank" && activeModal !== "password" && activeModal !== "deleteAccount" && (
              <View style={{ paddingVertical: 16, paddingHorizontal: 14, borderRadius: 16, backgroundColor: bt.canvas, alignItems: "center" }}>
                <Text style={{ fontSize: 13, fontWeight: "600", color: bt.muted, textAlign: "center" }}>
                  Record details are synced with corporate enterprise servers.
                </Text>
              </View>
            )}

            {activeModal !== "password" && !(activeModal === "personal" && editing) && (
              <Pressable onPress={closeModal} accessibilityRole="button"
                style={(st: any) => [{ marginTop: 16, height: 48, borderRadius: 14, alignItems: "center", justifyContent: "center", backgroundColor: st.hovered ? bt.primaryDark : bt.primary }, fin.primaryGlow]}>
                <Text style={{ fontSize: 13.5, fontWeight: "900", color: "#FFFFFF" }}>Close</Text>
              </Pressable>
            )}
          </View>
        </View>
      </Modal>
    </View>
  );
}
