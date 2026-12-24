import React, { useCallback, useEffect, useState } from "react";
import {
  View,
  Pressable,
  TextInput,
  ScrollView,
  ActivityIndicator,
  KeyboardAvoidingView,
  Platform,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { ShieldCheck, ChevronDown, ChevronUp, CheckSquare, LogOut, PenLine, Check, Lock, BookOpen, AlertTriangle, ArrowRight } from "lucide-react-native";
import { LinearGradient } from "expo-linear-gradient";
import { Text } from "../components/ui/AppText";
import { useResponsive } from "../hooks/useResponsive";
import { alpha, useBrand } from "../theme/brandTheme";
import { finish, RADIUS } from "../theme/finish";
import { fontFamilyFor } from "../theme/fonts";

const RED = "#E4453C";
const GREEN = "#059669";
const AMBER = "#D97706";
import { BASE_HOST } from "../constants/config";
import { getOrCreateDeviceId } from "../utils/authStorage";
import { installedApp } from "../services/appUpdate";

type Policy = {
  id: number;
  code: string;
  title: string;
  category?: string;
  summary?: string;
  body: string;
  version: number;
  mandatory: boolean;
  accepted: boolean;
};

interface Props {
  empId: string;
  onAccepted: () => void;
  onLogout: () => void;
}

// First login of a new joiner: read every company policy, tick it, sign with the full name, then the app opens.
// No back / skip. The server decides who must see it (date of joining) and keeps the signed record.
export default function PolicyAcceptanceScreen({ empId, onAccepted, onLogout }: Props) {
  const insets = useSafeAreaInsets();
  const bt = useBrand();
  const fin = finish(bt);
  const wide = useResponsive().isWebDesktop;
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [policies, setPolicies] = useState<Policy[]>([]);
  const [employeeName, setEmployeeName] = useState("");
  const [companyName, setCompanyName] = useState("");
  const [open, setOpen] = useState<Record<number, boolean>>({});
  const [opened, setOpened] = useState<Record<number, boolean>>({});
  const [ticked, setTicked] = useState<Record<number, boolean>>({});
  const [signature, setSignature] = useState("");
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setLoadError(null);
    try {
      const res = await fetch(`${BASE_HOST}/api/policies/status?empId=${encodeURIComponent(empId)}`, { cache: "no-store" });
      const j = await res.json();
      if (!res.ok) throw new Error(j?.message || "Could not load the company policies.");
      if (j?.required === false) {
        onAccepted();
        return;
      }
      // only the policies still waiting for this employee
      setPolicies((j?.policies || []).filter((p: Policy) => !p.accepted));
      setEmployeeName(j?.employeeName || "");
      setCompanyName(j?.companyName || "");
    } catch (e: any) {
      setLoadError(e?.message || "No connection. Please check the internet and try again.");
    } finally {
      setLoading(false);
    }
  }, [empId, onAccepted]);

  useEffect(() => {
    load();
  }, [load]);

  const toggleOpen = (id: number) => {
    setOpen((o) => ({ ...o, [id]: !o[id] }));
    setOpened((o) => ({ ...o, [id]: true }));
  };

  const toggleTick = (p: Policy) => {
    if (!opened[p.id]) {
      setMsg(`Please open and read "${p.title}" first.`);
      return;
    }
    setMsg(null);
    setTicked((t) => ({ ...t, [p.id]: !t[p.id] }));
  };

  const mandatoryLeft = policies.filter((p) => p.mandatory && !ticked[p.id]).length;
  const canSubmit = !busy && policies.length > 0 && mandatoryLeft === 0 && signature.trim().length >= 2;

  const submit = async () => {
    if (!canSubmit) return;
    setBusy(true);
    setMsg(null);
    try {
      const deviceId = await getOrCreateDeviceId().catch(() => "");
      const app = installedApp();
      const res = await fetch(`${BASE_HOST}/api/policies/accept`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          empId,
          signatureName: signature.trim(),
          accepted: policies.filter((p) => ticked[p.id]).map((p) => ({ id: p.id, version: p.version })),
          deviceId,
          appBuild: app.build ? String(app.build) : Platform.OS,
        }),
      });
      const j = await res.json().catch(() => ({}));
      if (!res.ok || j?.status === "FAILED") throw new Error(j?.message || "Could not save. Please try again.");
      if (j?.required) {
        // a policy changed while reading: show the new list
        setMsg("A policy was updated. Please read the updated policy and accept again.");
        setTicked({});
        setOpened({});
        await load();
        return;
      }
      onAccepted();
    } catch (e: any) {
      setMsg(e?.message || "Could not save. Please try again.");
    } finally {
      setBusy(false);
    }
  };


  // ----------------------------------------------------------------- theme
  const tickedCount = policies.filter((p) => ticked[p.id]).length;
  const mandatoryTotal = policies.filter((p) => p.mandatory).length;
  const pct = policies.length ? Math.round((tickedCount / policies.length) * 100) : 0;
  const card = [{ backgroundColor: bt.card, borderWidth: 1, borderColor: alpha(bt.hero, 0.06), borderRadius: RADIUS.card }, fin.card];
  const glass = { borderWidth: 1, borderColor: "rgba(255,255,255,0.2)", backgroundColor: "rgba(255,255,255,0.10)" };
  const webInput = Platform.OS === "web" ? ({ outlineStyle: "none" } as any) : null;

  const logoutBtn = (onHero: boolean) => (
    <Pressable onPress={onLogout} accessibilityRole="button" accessibilityLabel="Log out"
      style={(st: any) => [{ height: 40, paddingHorizontal: 14, borderRadius: 13, flexDirection: "row", alignItems: "center", gap: 7 },
        onHero ? glass : { borderWidth: 1, borderColor: bt.border, backgroundColor: bt.card },
        st.hovered ? { backgroundColor: onHero ? "rgba(255,255,255,0.18)" : bt.canvas } : null]}>
      <LogOut size={15} color={onHero ? "#FFFFFF" : bt.muted} />
      <Text style={{ fontSize: 12.5, fontWeight: "900", color: onHero ? "#FFFFFF" : bt.muted }}>Log out</Text>
    </Pressable>
  );

  // ----------------------------------------------------------------- loading / error
  if (loading || loadError) {
    return (
      <View nativeID="paycore-themed" style={{ flex: 1, backgroundColor: bt.canvas, alignItems: "center", justifyContent: "center", padding: 24 }}>
        <View style={[card, fin.float, { width: "100%", maxWidth: 420, padding: 28, alignItems: "center" }]}>
          <LinearGradient colors={fin.heroGradient} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }}
            style={{ width: 64, height: 64, borderRadius: 20, alignItems: "center", justifyContent: "center" }}>
            {loading ? <ActivityIndicator color="#FFFFFF" /> : <ShieldCheck size={30} color="#FFFFFF" />}
          </LinearGradient>
          <Text style={{ fontSize: 18, fontWeight: "900", color: bt.dark, marginTop: 16, textAlign: "center" }}>Company policies</Text>
          <Text style={{ fontSize: 13, fontWeight: "600", color: bt.muted, marginTop: 6, textAlign: "center", lineHeight: 19 }}>
            {loading ? "Loading company policies..." : loadError}
          </Text>
          {!loading && (
            <>
              <Pressable onPress={load} accessibilityRole="button"
                style={(st: any) => [{ alignSelf: "stretch", height: 48, borderRadius: 14, marginTop: 20, alignItems: "center", justifyContent: "center", backgroundColor: st.hovered ? bt.primaryDark : bt.primary }, fin.primaryGlow]}>
                <Text style={{ fontSize: 14, fontWeight: "900", color: "#FFFFFF" }}>Retry</Text>
              </Pressable>
              <View style={{ marginTop: 12 }}>{logoutBtn(false)}</View>
            </>
          )}
        </View>
      </View>
    );
  }

  // ----------------------------------------------------------------- welcome panel (hero)
  const progress = (
    <View style={[{ borderRadius: 18, padding: 16, marginTop: 20 }, glass]}>
      <View style={{ flexDirection: "row", alignItems: "flex-end", justifyContent: "space-between" }}>
        <Text style={{ fontSize: 12, fontWeight: "800", color: "rgba(255,255,255,0.75)", textTransform: "uppercase", letterSpacing: 0.7 }}>Your progress</Text>
        <Text style={{ fontSize: 13, fontWeight: "900", color: "#FFFFFF" }}>{tickedCount} of {policies.length} accepted</Text>
      </View>
      <View style={{ height: 8, borderRadius: 4, backgroundColor: "rgba(255,255,255,0.18)", marginTop: 10, overflow: "hidden" }}>
        <View style={{ width: `${pct}%`, height: "100%", borderRadius: 4, backgroundColor: "#34D399" }} />
      </View>
      <Text style={{ fontSize: 12, fontWeight: "700", color: "rgba(255,255,255,0.75)", marginTop: 8 }}>
        {mandatoryLeft > 0 ? `${mandatoryLeft} required ${mandatoryLeft === 1 ? "policy" : "policies"} left` : mandatoryTotal ? "All required policies ticked" : "Tick the policies you agree with"}
      </Text>
    </View>
  );
  const steps = (
    <View style={{ gap: 12, marginTop: 20 }}>
      {[
        ["Open and read each policy", BookOpen],
        ["Tick \"I have read and agree\"", CheckSquare],
        ["Type your full name as your e-signature", PenLine],
      ].map(([t, Icon]: any, i) => (
        <View key={i} style={{ flexDirection: "row", alignItems: "center", gap: 12 }}>
          <View style={[{ width: 34, height: 34, borderRadius: 11, alignItems: "center", justifyContent: "center" }, glass]}>
            <Icon size={16} color="#FFFFFF" />
          </View>
          <Text style={{ flex: 1, fontSize: 13.5, fontWeight: "700", color: "#FFFFFF" }}>{t}</Text>
        </View>
      ))}
    </View>
  );
  const heroBody = (
    <>
      <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 12 }}>
        <View style={[{ height: 32, paddingHorizontal: 11, borderRadius: 11, flexDirection: "row", alignItems: "center", gap: 7, flexShrink: 1 }, glass]}>
          <ShieldCheck size={15} color="#FFFFFF" />
          <Text style={{ fontSize: 12, fontWeight: "900", color: "#FFFFFF", flexShrink: 1 }} numberOfLines={1}>{companyName || "Company policies"}</Text>
        </View>
        {logoutBtn(true)}
      </View>
      <Text style={{ fontSize: wide ? 32 : 26, lineHeight: wide ? 38 : 32, fontWeight: "800", letterSpacing: -0.6, color: "#FFFFFF", marginTop: wide ? 28 : 20 }}>
        Welcome{employeeName ? `, ${employeeName}` : ""}!
      </Text>
      <Text style={{ fontSize: 14, fontWeight: "600", color: "rgba(255,255,255,0.8)", marginTop: 6, lineHeight: 21 }}>
        Before you start, please read the {companyName || "company"} policies. You can check in after accepting.
      </Text>
      {wide && steps}
      {progress}
    </>
  );
  const heroFill = (
    <>
      <LinearGradient pointerEvents="none" colors={[alpha(bt.accent, 0.24), alpha(bt.accent, 0)]} start={{ x: 1, y: 0 }} end={{ x: 0.5, y: 0.8 }}
        style={{ position: "absolute", top: 0, left: 0, right: 0, bottom: 0 }} />
      <View pointerEvents="none" style={{ position: "absolute", top: -20, right: -20, width: 110, height: 110, borderRadius: 32, borderWidth: 2, borderColor: "rgba(255,255,255,0.12)", transform: [{ rotate: "18deg" }] }} />
    </>
  );

  // ----------------------------------------------------------------- policies
  const policyCard = (p: Policy, i: number) => {
    const isOpen = !!open[p.id];
    const isTicked = !!ticked[p.id];
    const wasOpened = !!opened[p.id];
    return (
      <View key={p.id} style={[card, { overflow: "hidden" }, isTicked ? { borderColor: alpha(GREEN, 0.45) } : null]}>
        <Pressable onPress={() => toggleOpen(p.id)} accessibilityRole="button" accessibilityState={{ expanded: isOpen }} accessibilityLabel={p.title}
          style={(st: any) => ({ flexDirection: "row", alignItems: "center", gap: 13, padding: wide ? 18 : 16, backgroundColor: st.hovered ? alpha(bt.primary, 0.03) : "transparent" })}>
          <View style={{ width: 44, height: 44, borderRadius: 14, alignItems: "center", justifyContent: "center",
            backgroundColor: isTicked ? alpha(GREEN, 0.12) : alpha(bt.primary, 0.1) }}>
            {isTicked ? <Check size={20} color={GREEN} /> : <Text style={{ fontSize: 15, fontWeight: "900", color: bt.primary }}>{i + 1}</Text>}
          </View>
          <View style={{ flex: 1, minWidth: 0 }}>
            <View style={{ flexDirection: "row", alignItems: "center", gap: 6, flexWrap: "wrap" }}>
              <Text style={{ fontSize: 11, fontWeight: "900", color: bt.primary, textTransform: "uppercase", letterSpacing: 0.6 }}>{p.category || "Policy"}</Text>
              {!p.mandatory && (
                <View style={{ height: 18, paddingHorizontal: 6, borderRadius: 6, justifyContent: "center", backgroundColor: alpha(bt.muted, 0.12) }}>
                  <Text style={{ fontSize: 10, fontWeight: "900", color: bt.muted }}>OPTIONAL</Text>
                </View>
              )}
            </View>
            <Text style={{ fontSize: 15.5, fontWeight: "900", color: bt.dark, marginTop: 2 }}>{p.title}</Text>
            {!!p.summary && <Text style={{ fontSize: 12.5, fontWeight: "600", color: bt.muted, marginTop: 2 }}>{p.summary}</Text>}
          </View>
          <View style={{ height: 32, paddingHorizontal: 10, borderRadius: 10, flexDirection: "row", alignItems: "center", gap: 4, backgroundColor: bt.canvas }}>
            {wide && <Text style={{ fontSize: 12, fontWeight: "800", color: bt.muted }}>{isOpen ? "Hide" : "Read"}</Text>}
            {isOpen ? <ChevronUp size={16} color={bt.muted} /> : <ChevronDown size={16} color={bt.muted} />}
          </View>
        </Pressable>

        {isOpen && (
          <View style={{ paddingHorizontal: wide ? 18 : 16, paddingBottom: 14 }}>
            <View style={{ backgroundColor: bt.canvas, borderRadius: 16, padding: 16 }}>
              <Text style={{ fontSize: 13.5, fontWeight: "500", color: bt.dark, lineHeight: 22 }}>{p.body}</Text>
            </View>
            <Text style={{ fontSize: 11.5, fontWeight: "700", color: bt.low, marginTop: 8 }}>{p.code} · version {p.version}</Text>
          </View>
        )}

        <Pressable onPress={() => toggleTick(p)} accessibilityRole="checkbox" accessibilityState={{ checked: isTicked }}
          style={(st: any) => ({ flexDirection: "row", alignItems: "center", gap: 11, paddingHorizontal: wide ? 18 : 16, paddingVertical: 14,
            borderTopWidth: 1, borderTopColor: bt.line,
            backgroundColor: isTicked ? alpha(GREEN, 0.06) : st.hovered && wasOpened ? alpha(bt.primary, 0.04) : "transparent" })}>
          <View style={{ width: 24, height: 24, borderRadius: 8, alignItems: "center", justifyContent: "center", borderWidth: 2,
            borderColor: isTicked ? GREEN : wasOpened ? bt.primary : bt.border, backgroundColor: isTicked ? GREEN : bt.card }}>
            {isTicked && <Check size={15} color="#FFFFFF" />}
          </View>
          <Text style={{ flex: 1, fontSize: 13.5, fontWeight: "800", color: isTicked ? GREEN : wasOpened ? bt.dark : bt.low }}>
            I have read and agree{p.mandatory ? "" : " (optional)"}
          </Text>
          {!wasOpened && (
            <View style={{ flexDirection: "row", alignItems: "center", gap: 5 }}>
              <Lock size={12} color={bt.low} />
              <Text style={{ fontSize: 11.5, fontWeight: "700", color: bt.low }}>Read first</Text>
            </View>
          )}
        </Pressable>
      </View>
    );
  };

  // ----------------------------------------------------------------- signature
  const signCard = (
    <View style={[card, { padding: wide ? 22 : 18 }]}>
      <View style={{ flexDirection: "row", alignItems: "center", gap: 12 }}>
        <View style={{ width: 42, height: 42, borderRadius: 13, backgroundColor: alpha(bt.accent, 0.12), alignItems: "center", justifyContent: "center" }}>
          <PenLine size={19} color={bt.accent} />
        </View>
        <View style={{ flex: 1, minWidth: 0 }}>
          <Text style={{ fontSize: 16, fontWeight: "900", color: bt.dark }}>E-signature</Text>
          <Text style={{ fontSize: 12, fontWeight: "600", color: bt.muted }}>Recorded with the date, time and this device</Text>
        </View>
      </View>
      <Text style={{ fontSize: 12.5, fontWeight: "600", color: bt.muted, marginTop: 14, marginBottom: 8, lineHeight: 18 }}>
        Type your full name{employeeName ? ` exactly as: ` : "."}
        {!!employeeName && <Text style={{ fontSize: 12.5, fontWeight: "900", color: bt.dark }}>{employeeName}</Text>}
      </Text>
      <TextInput
        value={signature}
        onChangeText={setSignature}
        placeholder="Your full name"
        placeholderTextColor={bt.low}
        autoCapitalize="words"
        autoCorrect={false}
        onSubmitEditing={submit}
        style={[{ height: 54, borderRadius: 15, borderWidth: 1, borderColor: signature.trim().length >= 2 ? alpha(bt.primary, 0.45) : bt.border, backgroundColor: bt.canvas,
          paddingHorizontal: 16, fontSize: 17, color: bt.dark, fontFamily: fontFamilyFor(bt.font, "700"), fontWeight: "normal", fontStyle: "italic" }, webInput]}
      />

      {mandatoryLeft > 0 && (
        <View style={{ flexDirection: "row", alignItems: "center", gap: 7, marginTop: 12 }}>
          <AlertTriangle size={14} color={AMBER} />
          <Text style={{ fontSize: 12.5, fontWeight: "800", color: "#B45309" }}>
            {mandatoryLeft} {mandatoryLeft === 1 ? "policy" : "policies"} still to accept.
          </Text>
        </View>
      )}
      {!!msg && (
        <View style={{ marginTop: 12, padding: 12, borderRadius: 13, backgroundColor: alpha(RED, 0.07), borderWidth: 1, borderColor: alpha(RED, 0.22) }}>
          <Text style={{ fontSize: 12.5, fontWeight: "800", color: RED }}>{msg}</Text>
        </View>
      )}

      <Pressable onPress={submit} disabled={!canSubmit} accessibilityRole="button" accessibilityLabel="Accept and continue"
        style={(st: any) => [{ height: 52, borderRadius: 15, marginTop: 16, flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 8,
          backgroundColor: canSubmit ? (st.hovered ? bt.primaryDark : bt.primary) : alpha(bt.muted, 0.25) }, canSubmit ? fin.primaryGlow : null]}>
        {busy ? <ActivityIndicator size="small" color="#FFFFFF" /> : (
          <>
            <Text style={{ fontSize: 14.5, fontWeight: "900", color: "#FFFFFF" }}>Accept & continue</Text>
            <ArrowRight size={17} color="#FFFFFF" />
          </>
        )}
      </Pressable>
    </View>
  );

  const list = (
    <View style={{ gap: 14 }}>
      {policies.map(policyCard)}
      {signCard}
    </View>
  );

  // ----------------------------------------------------------------- layout
  if (wide) {
    return (
      <View nativeID="paycore-themed" style={{ flex: 1, backgroundColor: bt.canvas }}>
        <ScrollView contentContainerStyle={{ padding: 28, flexGrow: 1 }} keyboardShouldPersistTaps="handled">
          <View style={{ width: "100%", maxWidth: 1180, alignSelf: "center", flexDirection: "row", alignItems: "flex-start", gap: 26 }}>
            <LinearGradient colors={fin.heroGradient} locations={[0, 0.55, 1]} start={{ x: 0.15, y: 0 }} end={{ x: 0.85, y: 1 }}
              style={[{ width: 420, borderRadius: 28, padding: 28, overflow: "hidden" }, Platform.OS === "web" ? ({ position: "sticky", top: 0 } as any) : null]}>
              {heroFill}
              {heroBody}
            </LinearGradient>
            <View style={{ flex: 1, minWidth: 0 }}>{list}</View>
          </View>
        </ScrollView>
      </View>
    );
  }

  return (
    <KeyboardAvoidingView nativeID="paycore-themed" style={{ flex: 1, backgroundColor: bt.canvas }} behavior={Platform.OS === "ios" ? "padding" : undefined}>
      <ScrollView contentContainerStyle={{ flexGrow: 1, paddingBottom: insets.bottom + 32 }} keyboardShouldPersistTaps="handled">
        <LinearGradient colors={fin.heroGradient} locations={[0, 0.55, 1]} start={{ x: 0.15, y: 0 }} end={{ x: 0.85, y: 1 }}
          style={{ paddingTop: insets.top + 14, paddingBottom: 56, paddingHorizontal: 18, borderBottomLeftRadius: 30, borderBottomRightRadius: 30, overflow: "hidden" }}>
          {heroFill}
          <View style={{ width: "100%", maxWidth: 680, alignSelf: "center" }}>{heroBody}</View>
        </LinearGradient>
        <View style={{ paddingHorizontal: 16, marginTop: -32, width: "100%", maxWidth: 712, alignSelf: "center" }}>{list}</View>
      </ScrollView>
    </KeyboardAvoidingView>
  );
}
