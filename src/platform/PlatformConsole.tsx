// PayCore Console: the developer side (platform_admins), web only, at /paycore-console.
// Completely apart from the company app: own login (e-mail + password + e-mail code), own token, no company menus.
// Opened by App.tsx before the company app starts, so no company login is needed or used here.
import React, { useEffect, useState } from "react";
import { Platform, Pressable, ScrollView, Text, View } from "react-native";
import { Building2, FileSpreadsheet, Fingerprint, LogOut, ScrollText, ShieldCheck, Users } from "lucide-react-native";
import { Btn, Card, Input, Txt, ui } from "../components/web/webUi";
import { loadPlatformSession, onPlatformSessionChange, pcall, platformEmail, setPlatformSession } from "./platformApi";
import ConsoleCompanies from "./ConsoleCompanies";
import ConsoleImport from "./ConsoleImport";
import ConsoleBiometric from "./ConsoleBiometric";
import { ConsoleAdmins, ConsoleAudit } from "./ConsoleAdmins";

const c = ui.color;

/** true when the browser is on the console address (checked once by App.tsx). */
export function isPlatformConsolePath(): boolean {
  if (Platform.OS !== "web" || typeof window === "undefined") return false;
  return window.location.pathname.replace(/\/+$/, "").toLowerCase().endsWith("/paycore-console");
}

// ------------------------------------------------------------------ login

function ConsoleLogin({ onDone }: { onDone: () => void }) {
  const [step, setStep] = useState<"password" | "code">("password");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [code, setCode] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [newPassword2, setNewPassword2] = useState("");
  const [setPw, setSetPw] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [info, setInfo] = useState<string | null>(null);

  const login = async () => {
    setError(null);
    if (!email.trim()) { setError("Enter your e-mail."); return; }
    setBusy(true);
    try {
      const r = await pcall("/auth/login", "POST", { email: email.trim(), password });
      setSetPw(!!r.setPassword);
      setInfo(r.message + (r.devOtp ? ` (dev code: ${r.devOtp})` : ""));
      setStep("code");
    } catch (e: any) {
      setError(e.message);
    } finally {
      setBusy(false);
    }
  };

  const verify = async () => {
    setError(null);
    if (!/^\d{6}$/.test(code.trim())) { setError("Enter the 6-digit code from the e-mail."); return; }
    if (setPw && newPassword !== newPassword2) { setError("The two passwords are not the same."); return; }
    setBusy(true);
    try {
      const r = await pcall("/auth/verify", "POST", { email: email.trim(), otp: code.trim(), newPassword: setPw ? newPassword : undefined });
      setPlatformSession(r.token, r.admin?.email ?? email.trim().toLowerCase());
      onDone();
    } catch (e: any) {
      setError(e.message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <View style={{ flex: 1, backgroundColor: c.canvas, alignItems: "center", justifyContent: "center", padding: 24 }}>
      <Card style={{ width: "100%", maxWidth: 400, padding: 28, gap: 16 }}>
        <View style={{ flexDirection: "row", alignItems: "center", gap: 10 }}>
          <View style={{ width: 36, height: 36, borderRadius: 8, backgroundColor: c.ink, alignItems: "center", justifyContent: "center" }}>
            <ShieldCheck size={18} color="#FFFFFF" />
          </View>
          <View>
            <Txt variant="section">PayCore Console</Txt>
            <Txt variant="caption">For PayCore staff only</Txt>
          </View>
        </View>

        {step === "password" ? (
          <>
            <Input label="E-mail" value={email} onChangeText={setEmail} autoCapitalize="none" keyboardType="email-address"
              autoComplete="email" onSubmitEditing={login} />
            <Input label="Password" value={password} onChangeText={setPassword} secureTextEntry autoComplete="current-password"
              onSubmitEditing={login} />
            <Txt variant="caption">First login? Leave the password empty: you choose it in the next step.</Txt>
            {error ? <Txt style={{ color: c.danger }}>{error}</Txt> : null}
            <Btn label="Continue" onPress={login} busy={busy} />
          </>
        ) : (
          <>
            {info ? <Txt>{info}</Txt> : null}
            <Input label="Code from the e-mail" value={code} onChangeText={setCode} keyboardType="number-pad" maxLength={6}
              autoComplete="one-time-code" onSubmitEditing={setPw ? undefined : verify} />
            {setPw ? (
              <>
                <Input label="Choose a password (10+ characters, letters and numbers)" value={newPassword} onChangeText={setNewPassword}
                  secureTextEntry autoComplete="new-password" />
                <Input label="Type the password again" value={newPassword2} onChangeText={setNewPassword2} secureTextEntry
                  autoComplete="new-password" onSubmitEditing={verify} />
              </>
            ) : null}
            {error ? <Txt style={{ color: c.danger }}>{error}</Txt> : null}
            <Btn label="Log in" onPress={verify} busy={busy} />
            <Btn label="Back" variant="secondary" onPress={() => { setStep("password"); setCode(""); setError(null); }} />
          </>
        )}
      </Card>
    </View>
  );
}

// ------------------------------------------------------------------ shell

type Section = "companies" | "import" | "biometric" | "admins" | "audit";

const NAV: { key: Section; label: string; icon: any }[] = [
  { key: "companies", label: "Companies", icon: Building2 },
  { key: "import", label: "Import from Excel", icon: FileSpreadsheet },
  { key: "biometric", label: "Biometric machines", icon: Fingerprint },
  { key: "admins", label: "PayCore staff", icon: Users },
  { key: "audit", label: "Change log", icon: ScrollText },
];

export default function PlatformConsole() {
  const [loggedIn, setLoggedIn] = useState(() => !!loadPlatformSession().token);
  const [section, setSection] = useState<Section>("companies");

  useEffect(() => {
    if (typeof document !== "undefined") document.title = "PayCore Console";
    return onPlatformSessionChange(() => setLoggedIn(!!loadPlatformSession().token));
  }, []);

  // a stored token may have expired: ask the server once
  useEffect(() => {
    if (!loggedIn) return;
    pcall("/me").catch(() => { /* 401 clears the session itself */ });
  }, [loggedIn]);

  if (Platform.OS !== "web") {
    return (
      <View style={{ flex: 1, alignItems: "center", justifyContent: "center", padding: 24 }}>
        <Text>The PayCore Console opens on a computer browser.</Text>
      </View>
    );
  }

  if (!loggedIn) return <ConsoleLogin onDone={() => setLoggedIn(true)} />;

  const logout = () => setPlatformSession(null, null);

  return (
    <View style={{ flex: 1, flexDirection: "row", backgroundColor: c.canvas, minHeight: "100%" as any }}>
      {/* left menu */}
      <View style={{ width: 232, backgroundColor: c.ink, paddingVertical: 20, paddingHorizontal: 12 }}>
        <View style={{ flexDirection: "row", alignItems: "center", gap: 10, paddingHorizontal: 8, marginBottom: 24 }}>
          <ShieldCheck size={20} color="#FFFFFF" />
          <Text style={{ fontFamily: ui.font, color: "#FFFFFF", fontSize: 16, fontWeight: "600" }}>PayCore Console</Text>
        </View>
        {NAV.map((n) => {
          const on = n.key === section;
          const Icon = n.icon;
          return (
            <Pressable key={n.key} onPress={() => setSection(n.key)} accessibilityRole="button" accessibilityState={{ selected: on }}
              style={(s: any) => ({
                flexDirection: "row", alignItems: "center", gap: 10, paddingHorizontal: 10, height: 38, borderRadius: 8, marginBottom: 2,
                backgroundColor: on ? "rgba(255,255,255,0.14)" : s.hovered ? "rgba(255,255,255,0.07)" : "transparent",
              })}>
              <Icon size={16} color={on ? "#FFFFFF" : "#B9B5DA"} />
              <Text style={{ fontFamily: ui.font, fontSize: 14, fontWeight: on ? "600" : "500", color: on ? "#FFFFFF" : "#D6D3EE" }}>{n.label}</Text>
            </Pressable>
          );
        })}
        <View style={{ flex: 1 }} />
        <View style={{ borderTopWidth: 1, borderTopColor: "rgba(255,255,255,0.12)", paddingTop: 12, paddingHorizontal: 8, gap: 8 }}>
          <Text style={{ fontFamily: ui.font, color: "#B9B5DA", fontSize: 12 }} numberOfLines={1}>{platformEmail()}</Text>
          <Pressable onPress={logout} accessibilityRole="button" style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
            <LogOut size={14} color="#FFFFFF" />
            <Text style={{ fontFamily: ui.font, color: "#FFFFFF", fontSize: 13, fontWeight: "500" }}>Log out</Text>
          </Pressable>
        </View>
      </View>

      {/* page */}
      <ScrollView style={{ flex: 1 }} contentContainerStyle={{ padding: 28, paddingBottom: 80 }}>
        <View style={{ maxWidth: 1180, width: "100%", alignSelf: "center" }}>
          {section === "companies" && <ConsoleCompanies />}
          {section === "import" && <ConsoleImport onOpenCompanies={() => setSection("companies")} />}
          {section === "biometric" && <ConsoleBiometric />}
          {section === "admins" && <ConsoleAdmins />}
          {section === "audit" && <ConsoleAudit />}
        </View>
      </ScrollView>
    </View>
  );
}
