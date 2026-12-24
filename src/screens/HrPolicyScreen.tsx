import React, { useEffect, useState } from "react";
import { View, ScrollView, Pressable, ActivityIndicator } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { LinearGradient } from "expo-linear-gradient";
import { ChevronLeft, FileText, ShieldCheck, BookOpen, Lock, Award, Briefcase, CheckCircle2, Scale } from "lucide-react-native";
import ScreenContainer from "../components/ScreenContainer";
import { useResponsive } from "../hooks/useResponsive";
import { useTabBarSpace } from "../hooks/useTabBarSpace";
import { Text } from "../components/ui/AppText";
import { alpha, useBrand } from "../theme/brandTheme";
import { finish, RADIUS } from "../theme/finish";
import { BASE_HOST } from "../constants/config";
import { UserSession } from "../services/UserSession";
import { useAuth } from "../context/AuthContext";

interface HrPolicyScreenProps {
  navigation?: {
    goBack?: () => void;
    navigate?: (screen: string, params?: any) => void;
    canGoBack?: () => boolean;
  };
}

const AMBER = "#D97706";
const GREEN = "#059669";

// A policy row from company_policies (GET /api/policies/status).
interface DbPolicy {
  id: number;
  code?: string;
  title?: string;
  category?: string;
  summary?: string;
  body?: string;
  version?: number;
  accepted?: boolean;
  audience?: "SALES" | "OFFICE" | "ALL";
}

type Audience = "ALL" | "SALES" | "OFFICE";
const AUDIENCE_LABEL: Record<string, string> = { SALES: "Sales staff", OFFICE: "Office staff", ALL: "All staff" };

// Rows titled "Terms and condition(s)" / "Terms & Conditions" are terms: their category is the term's heading.
const isTermsRow = (p: DbPolicy) => /^\s*terms\s*(and|&)\s*conditions?\s*$/i.test(p.title || "");

function iconFor(category: string) {
  const c = category.toLowerCase();
  if (/conduct|ethic|harass|posh|discipl/.test(c)) return ShieldCheck;
  if (/leave|attend|time|holiday|shift/.test(c)) return BookOpen;
  if (/secur|data|privacy|confiden|it\b|compliance/.test(c)) return Lock;
  if (/perform|apprais|growth|reward/.test(c)) return Award;
  return FileText;
}

export default function HrPolicyAndTermsScreen({ navigation }: HrPolicyScreenProps) {
  const { isWebDesktop } = useResponsive();
  const bt = useBrand();
  const fin = finish(bt);
  const tabSpace = useTabBarSpace();
  const wide = isWebDesktop;

  const [activeTab, setActiveTab] = useState<"policy" | "terms">("policy");
  // Company policies from the database. null = still loading; [] = none saved (or offline) -> the default list below.
  const [dbPolicies, setDbPolicies] = useState<DbPolicy[] | null>(null);
  const [open, setOpen] = useState<Record<string, boolean>>({});
  // Employees get only their own set from the server (Sales staff -> Sales, others -> Office).
  // Admins get every policy and can filter by staff group.
  const { user } = useAuth();
  const isAdmin = !!((user as any)?.isAdmin || String((user as any)?.role || "").toUpperCase() === "ADMIN");
  const [audFilter, setAudFilter] = useState<Audience>("ALL");

  useEffect(() => {
    let alive = true;
    const empId = UserSession.empId;
    if (!empId) { setDbPolicies([]); return; }
    const own = () =>
      fetch(`${BASE_HOST}/api/policies/status?empId=${encodeURIComponent(String(empId))}`, { cache: "no-store" } as any)
        .then((r) => (r.ok ? r.json() : null));
    const load = isAdmin
      ? fetch(`${BASE_HOST}/api/admin/policies/all`, { cache: "no-store" } as any)
          .then((r) => (r.ok ? r.json() : own()))
          .catch(() => own())
      : own();
    load
      .then((j: any) => { if (alive) setDbPolicies(Array.isArray(j?.policies) ? j.policies : []); })
      .catch(() => { if (alive) setDbPolicies([]); });
    return () => { alive = false; };
  }, [isAdmin]);

  const defaultPolicies = [
    {
      id: "POL-01",
      title: "Code of Conduct & Ethics",
      category: "Workplace Standards",
      description: "Guidelines on professional integrity, anti-harassment, conflict of interest, and maintaining a respectful corporate culture.",
      Icon: ShieldCheck,
      color: bt.primary,
    },
    {
      id: "POL-02",
      title: "Leave & Attendance Policy",
      category: "Time Management",
      description: "Standard operating procedures for casual leaves, earned leaves, sick leaves, compensatory off, and regularizing time logs.",
      Icon: BookOpen,
      color: "#2563EB",
    },
    {
      id: "POL-03",
      title: "Information Security & Data Privacy",
      category: "Compliance",
      description: "Protocols regarding confidential enterprise data, customer records, secure password handling, and prohibition of unauthorized leaks.",
      Icon: Lock,
      color: GREEN,
    },
    {
      id: "POL-04",
      title: "Performance & Appraisal Framework",
      category: "Growth",
      description: "Yearly review cycles, KPI benchmarking, promotion evaluation metrics, and professional development allowances.",
      Icon: Award,
      color: AMBER,
    },
  ];

  const palette = [bt.primary, "#2563EB", GREEN, AMBER];
  const shown = (dbPolicies || []).filter((p) =>
    !isAdmin || audFilter === "ALL" || !p.audience || p.audience === "ALL" || p.audience === audFilter);
  const dbPolicyRows = shown.filter((p) => !isTermsRow(p));
  const dbTermRows = shown.filter(isTermsRow);
  const fromDb = dbPolicyRows.length > 0;
  const termsFromDb = dbTermRows.length > 0;
  const hrPolicies: { id: string; title: string; category: string; description: string; body?: string; version?: number; accepted?: boolean; audience?: string; Icon: any; color: string }[] =
    fromDb
      ? dbPolicyRows.map((p, i) => {
          const category = (p.category || "").trim() || "Company policy";
          const body = (p.body || "").trim();
          const summary = (p.summary || "").trim();
          return {
            id: (p.code || "").trim() || `POL-${String(i + 1).padStart(2, "0")}`,
            title: (p.title || "").trim() || "Policy",
            category,
            description: summary || (body.length > 180 ? body.slice(0, 180).trimEnd() + "…" : body),
            body: body && body !== summary ? body : undefined,
            version: p.version,
            accepted: !!p.accepted,
            audience: p.audience,
            Icon: iconFor(category),
            color: palette[i % palette.length],
          };
        })
      : defaultPolicies;
  const areas = Array.from(new Set(hrPolicies.map((p) => p.category)));

  const defaultTerms: { id: string; title: string; clause: string; detail: string; body?: string; accepted?: boolean; audience?: string }[] = [
    {
      id: "TRM-01",
      title: "Employment Agreement & Tenure",
      clause: "Section 1.1",
      detail: "Employment with the organization is subject to successful background verification, compliance with assigned designation terms, and adherence to notice period clauses upon separation.",
    },
    {
      id: "TRM-02",
      title: "Compensation, Payroll & Statutory Deductions",
      clause: "Section 2.4",
      detail: "Salaries are processed on or before the last working day of every month. Deductions include applicable Provident Fund (PF), Professional Tax, Income Tax (TDS), and authorized insurance schemes.",
    },
    {
      id: "TRM-03",
      title: "Intellectual Property & Work Product",
      clause: "Section 4.2",
      detail: "All software code, designs, documentation, patents, and deliverables created during employment hours or utilizing company hardware remain the exclusive property of the organization.",
    },
    {
      id: "TRM-04",
      title: "Non-Disclosure & Confidentiality Obligations",
      clause: "Section 5.0",
      detail: "Employees are bound by strict non-disclosure covenants during and after their active tenure, protecting trade secrets, client databases, and proprietary business architectures.",
    },
  ];

  const companyTerms = termsFromDb
    ? dbTermRows.map((p, i) => {
        const body = (p.body || "").trim();
        const summary = (p.summary || "").trim();
        return {
          id: `TRM-${String(i + 1).padStart(2, "0")}`,
          title: (p.category || "").trim() || "Terms and conditions",
          clause: (p.code || "").trim() + (p.version ? `${p.code ? " · " : ""}v${p.version}` : ""),
          detail: summary || (body.length > 220 ? body.slice(0, 220).trimEnd() + "…" : body),
          body: body && body !== summary ? body : undefined,
          accepted: !!p.accepted,
          audience: p.audience,
        };
      })
    : defaultTerms;
  // Admin only: who the item is for (the employee never needs this; they only see their own set).
  const audienceChip = (a?: string) =>
    isAdmin && a && a !== "ALL" ? (
      <View style={{ height: 22, paddingHorizontal: 8, borderRadius: 7, justifyContent: "center",
        backgroundColor: alpha(a === "SALES" ? "#2563EB" : "#7C3AED", 0.1) }}>
        <Text style={{ fontSize: 10.5, fontWeight: "900", color: a === "SALES" ? "#2563EB" : "#7C3AED" }}>{AUDIENCE_LABEL[a] || a}</Text>
      </View>
    ) : null;

  const goBack = () => (navigation?.canGoBack?.() ? navigation.goBack?.() : navigation?.navigate?.("Home"));

  // ----------------------------------------------------------------- theme
  const card = [{ backgroundColor: bt.card, borderWidth: 1, borderColor: alpha(bt.hero, 0.06), borderRadius: RADIUS.card }, fin.card];
  const glass = { borderWidth: 1, borderColor: "rgba(255,255,255,0.2)", backgroundColor: "rgba(255,255,255,0.10)" };

  // ----------------------------------------------------------------- hero
  const backBtn = (
    <Pressable onPress={goBack} accessibilityRole="button" accessibilityLabel="Go back"
      style={(st: any) => [{ width: wide ? 48 : 44, height: wide ? 48 : 44, borderRadius: 15, alignItems: "center", justifyContent: "center" }, glass,
        st.hovered ? { backgroundColor: "rgba(255,255,255,0.18)" } : null]}>
      <ChevronLeft size={20} color="#FFFFFF" />
    </Pressable>
  );
  const tabs = (
    <View accessibilityRole="tablist" style={[{ flexDirection: "row", padding: 4, borderRadius: 16, gap: 4 }, glass, wide ? { width: 440 } : { alignSelf: "stretch" }]}>
      {([["policy", "HR policies", hrPolicies.length], ["terms", "Terms & conditions", companyTerms.length]] as const).map(([key, lbl, n]) => {
        const on = activeTab === key;
        return (
          <Pressable key={key} onPress={() => setActiveTab(key)} accessibilityRole="tab" accessibilityState={{ selected: on }}
            style={(st: any) => ({ flex: 1, height: 42, borderRadius: 12, flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 8,
              backgroundColor: on ? "#FFFFFF" : st.hovered ? "rgba(255,255,255,0.12)" : "transparent" })}>
            <Text style={{ fontSize: 13, fontWeight: "900", color: on ? bt.primary : "#FFFFFF" }} numberOfLines={1}>{lbl}</Text>
            <View style={{ minWidth: 22, height: 20, paddingHorizontal: 6, borderRadius: 7, alignItems: "center", justifyContent: "center",
              backgroundColor: on ? alpha(bt.primary, 0.12) : "rgba(255,255,255,0.18)" }}>
              <Text style={{ fontSize: 11, fontWeight: "900", color: on ? bt.primary : "#FFFFFF" }}>{n}</Text>
            </View>
          </Pressable>
        );
      })}
    </View>
  );
  const heroTitle = (
    <View style={{ flex: 1, minWidth: 0 }}>
      <Text style={{ fontSize: wide ? 30 : 26, lineHeight: wide ? 36 : 32, fontWeight: "800", letterSpacing: -0.6, color: "#FFFFFF" }} numberOfLines={1}>HR Policy & Terms</Text>
      <Text style={{ fontSize: 13.5, fontWeight: "600", color: "rgba(255,255,255,0.78)", marginTop: 2 }} numberOfLines={2}>
        Corporate guidelines, compliance, and terms of service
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
          {tabs}
        </View>
      ) : (
        <>
          <View style={{ flexDirection: "row", alignItems: "center", minHeight: 44 }}>{backBtn}</View>
          <View style={{ marginTop: 16 }}>{heroTitle}</View>
          <View style={{ marginTop: 16 }}>{tabs}</View>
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
      <Stat icon={ShieldCheck} color={bt.primary} value={`${hrPolicies.length} policies`} sub={wide ? "Active HR policies" : "All active"} />
      <Stat icon={Scale} color={AMBER} value={`${companyTerms.length} terms`} sub={wide ? "Terms of employment" : "Of employment"} />
      <Stat icon={Briefcase} color={bt.accent} value={`${areas.length} areas`} sub={wide ? (fromDb ? areas.slice(0, 4).join(", ") : "Conduct, time, data, growth") : "Covered"} />
      <Stat icon={CheckCircle2} color={GREEN} value="Applies to all" sub={wide ? "Every employee must comply" : "Employees"} />
    </View>
  );

  // ----------------------------------------------------------------- content
  const banner = (Icon: any, color: string, title: string, text: string) => (
    <View style={{ flexDirection: "row", alignItems: "center", gap: 12, padding: 16, borderRadius: 20, backgroundColor: alpha(color, 0.07), borderWidth: 1, borderColor: alpha(color, 0.18) }}>
      <View style={{ width: 40, height: 40, borderRadius: 13, backgroundColor: alpha(color, 0.14), alignItems: "center", justifyContent: "center" }}>
        <Icon size={19} color={color} />
      </View>
      <View style={{ flex: 1, minWidth: 0 }}>
        <Text style={{ fontSize: 14, fontWeight: "900", color: bt.dark }}>{title}</Text>
        <Text style={{ fontSize: 12.5, fontWeight: "600", color: bt.muted, marginTop: 2, lineHeight: 18 }}>{text}</Text>
      </View>
    </View>
  );

  const policyCard = (p: (typeof hrPolicies)[number]) => (
    <View key={p.id} style={[card, { flex: 1, minWidth: 0, padding: wide ? 22 : 18 }]}>
      <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 10 }}>
        <View style={{ width: 48, height: 48, borderRadius: 16, backgroundColor: alpha(p.color, 0.12), alignItems: "center", justifyContent: "center" }}>
          <p.Icon size={22} color={p.color} />
        </View>
        <View style={{ height: 24, paddingHorizontal: 10, borderRadius: 8, justifyContent: "center", backgroundColor: alpha(p.color, 0.1) }}>
          <Text style={{ fontSize: 10.5, fontWeight: "900", color: p.color, textTransform: "uppercase", letterSpacing: 0.5 }} numberOfLines={1}>{p.category}</Text>
        </View>
      </View>
      <Text style={{ fontSize: 16.5, fontWeight: "900", color: bt.dark, marginTop: 14, letterSpacing: -0.2 }}>{p.title}</Text>
      <Text style={{ fontSize: 13, fontWeight: "500", color: bt.muted, marginTop: 6, lineHeight: 20, flexGrow: 1 }}>{p.description}</Text>
      {!!p.body && open[p.id] && (
        <View style={{ marginTop: 12, padding: 14, borderRadius: 14, backgroundColor: alpha(p.color, 0.05), borderWidth: 1, borderColor: alpha(p.color, 0.14) }}>
          <Text style={{ fontSize: 13, fontWeight: "500", color: bt.dark, lineHeight: 21 }}>{p.body}</Text>
        </View>
      )}
      {!!p.body && (
        <Pressable onPress={() => setOpen((o) => ({ ...o, [p.id]: !o[p.id] }))} accessibilityRole="button" hitSlop={8}
          style={{ alignSelf: "flex-start", marginTop: 10, paddingVertical: 4 }}>
          <Text style={{ fontSize: 12.5, fontWeight: "900", color: p.color }}>{open[p.id] ? "Hide full policy" : "Read full policy"}</Text>
        </Pressable>
      )}
      <View style={{ marginTop: 16, paddingTop: 12, borderTopWidth: 1, borderTopColor: bt.line, flexDirection: "row", alignItems: "center", justifyContent: "space-between" }}>
        <View style={{ flexDirection: "row", alignItems: "center", gap: 8, flexShrink: 1 }}>
          <Text style={{ fontSize: 11.5, fontWeight: "800", color: bt.low }}>ID {p.id}{p.version ? `  ·  v${p.version}` : ""}</Text>
          {audienceChip(p.audience)}
        </View>
        <View style={{ flexDirection: "row", alignItems: "center", gap: 5, height: 24, paddingHorizontal: 9, borderRadius: 8, backgroundColor: alpha(GREEN, 0.1) }}>
          <CheckCircle2 size={12} color={GREEN} />
          <Text style={{ fontSize: 10.5, fontWeight: "900", color: GREEN, textTransform: "uppercase", letterSpacing: 0.4 }}>{p.accepted ? "Accepted" : "Active"}</Text>
        </View>
      </View>
    </View>
  );

  const policies = (
    <View style={{ gap: 16 }}>
      {banner(Briefcase, bt.primary, "Workplace guidelines", "All employees are required to review and comply with active company policies.")}
      {dbPolicies === null ? (
        <View style={[card, { padding: 28, alignItems: "center", gap: 10 }]}>
          <ActivityIndicator color={bt.primary} />
          <Text style={{ fontSize: 13, fontWeight: "700", color: bt.muted }}>Loading company policies…</Text>
        </View>
      ) : wide ? (
        Array.from({ length: Math.ceil(hrPolicies.length / 2) }, (_, r) => {
          const pair = hrPolicies.slice(r * 2, r * 2 + 2);
          return (
            <View key={r} style={{ flexDirection: "row", gap: 16 }}>
              {pair.map(policyCard)}
              {pair.length === 1 && <View style={{ flex: 1 }} />}
            </View>
          );
        })
      ) : (
        hrPolicies.map(policyCard)
      )}
    </View>
  );

  const terms = (
    <View style={{ gap: 16 }}>
      {banner(FileText, AMBER, "Legal terms of service", "Binding terms governing employment relationship and corporate responsibilities.")}
      {dbPolicies === null ? (
        <View style={[card, { padding: 28, alignItems: "center", gap: 10 }]}>
          <ActivityIndicator color={bt.primary} />
          <Text style={{ fontSize: 13, fontWeight: "700", color: bt.muted }}>Loading terms and conditions…</Text>
        </View>
      ) : (
      <View style={[card, { padding: wide ? 8 : 4 }]}>
        {companyTerms.map((t, i) => (
          <View key={t.id} style={{ flexDirection: "row", gap: wide ? 16 : 12, padding: wide ? 18 : 14, borderTopWidth: i ? 1 : 0, borderTopColor: bt.line }}>
            <View style={{ width: wide ? 44 : 38, height: wide ? 44 : 38, borderRadius: 13, backgroundColor: alpha(AMBER, 0.1), borderWidth: 1, borderColor: alpha(AMBER, 0.25), alignItems: "center", justifyContent: "center" }}>
              <Text style={{ fontSize: 13, fontWeight: "900", color: "#92400E" }}>{t.id.replace("TRM-", "")}</Text>
            </View>
            <View style={{ flex: 1, minWidth: 0 }}>
              <View style={{ flexDirection: wide ? "row" : "column", alignItems: wide ? "center" : "flex-start", gap: wide ? 12 : 6 }}>
                <Text style={{ flexShrink: 1, fontSize: 15.5, fontWeight: "900", color: bt.dark, lineHeight: 21 }}>{t.title}</Text>
                {!!t.clause && (
                  <View style={{ height: 22, paddingHorizontal: 8, borderRadius: 7, justifyContent: "center", backgroundColor: alpha(bt.primary, 0.08) }}>
                    <Text style={{ fontSize: 11, fontWeight: "900", color: bt.primary }}>{t.clause}</Text>
                  </View>
                )}
                {audienceChip(t.audience)}
                {t.accepted && (
                  <View style={{ flexDirection: "row", alignItems: "center", gap: 4, height: 22, paddingHorizontal: 8, borderRadius: 7, backgroundColor: alpha(GREEN, 0.1) }}>
                    <CheckCircle2 size={11} color={GREEN} />
                    <Text style={{ fontSize: 10.5, fontWeight: "900", color: GREEN }}>ACCEPTED</Text>
                  </View>
                )}
              </View>
              <Text style={{ fontSize: 13, fontWeight: "500", color: bt.muted, marginTop: 6, lineHeight: 20 }}>{t.detail}</Text>
              {!!t.body && open[t.id] && (
                <View style={{ marginTop: 10, padding: 14, borderRadius: 14, backgroundColor: alpha(AMBER, 0.05), borderWidth: 1, borderColor: alpha(AMBER, 0.16) }}>
                  <Text style={{ fontSize: 13, fontWeight: "500", color: bt.dark, lineHeight: 21 }}>{t.body}</Text>
                </View>
              )}
              {!!t.body && (
                <Pressable onPress={() => setOpen((o) => ({ ...o, [t.id]: !o[t.id] }))} accessibilityRole="button" hitSlop={8}
                  style={{ alignSelf: "flex-start", marginTop: 8, paddingVertical: 4 }}>
                  <Text style={{ fontSize: 12.5, fontWeight: "900", color: "#92400E" }}>{open[t.id] ? "Hide full text" : "Read full text"}</Text>
                </Pressable>
              )}
            </View>
          </View>
        ))}
      </View>
      )}
    </View>
  );

  const audienceFilter = isAdmin && (dbPolicies || []).some((p) => p.audience && p.audience !== "ALL") ? (
    <View style={{ flexDirection: "row", flexWrap: "wrap", alignItems: "center", gap: 8 }}>
      <Text style={{ fontSize: 12.5, fontWeight: "800", color: bt.muted, marginRight: 4 }}>Show policies for</Text>
      {(["ALL", "SALES", "OFFICE"] as Audience[]).map((k) => {
        const on = audFilter === k;
        return (
          <Pressable key={k} onPress={() => setAudFilter(k)} accessibilityRole="button" accessibilityState={{ selected: on }}
            style={{ height: 34, paddingHorizontal: 14, borderRadius: 11, justifyContent: "center", borderWidth: 1,
              borderColor: on ? bt.primary : bt.line, backgroundColor: on ? alpha(bt.primary, 0.1) : bt.card }}>
            <Text style={{ fontSize: 12.5, fontWeight: "900", color: on ? bt.primary : bt.dark }}>{k === "ALL" ? "Everyone" : AUDIENCE_LABEL[k]}</Text>
          </Pressable>
        );
      })}
    </View>
  ) : null;

  const content = (
    <View style={{ gap: 18, paddingBottom: 24 }}>
      {summary}
      {audienceFilter}
      {activeTab === "policy" ? policies : terms}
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
