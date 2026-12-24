import React, { useCallback, useEffect, useMemo, useState } from "react";
import { View, TouchableOpacity, TextInput, ActivityIndicator, Alert, Platform, Modal, Switch, Pressable, ScrollView } from "react-native";
import { AlertTriangle, CheckCircle2, ChevronLeft, Layers, ShieldCheck, Plus, X, Info, Lock, RefreshCw, RotateCcw, Save, Trash2, Users } from "lucide-react-native";
import { LinearGradient } from "expo-linear-gradient";
import { SafeAreaView } from "react-native-safe-area-context";
import ScreenContainer from "../components/ScreenContainer";
import { BASE_HOST } from "../constants/config";
import { useResponsive } from "../hooks/useResponsive";
import { useTabBarSpace } from "../hooks/useTabBarSpace";
import { Text } from "../components/ui/AppText";
import { alpha, useBrand } from "../theme/brandTheme";
import { finish, RADIUS } from "../theme/finish";
import { fontFamilyFor } from "../theme/fonts";
import { UserSession } from "../services/UserSession";

// Company Settings > Modules & Access (backend CompanySettingsController, db/2026-12-11_company_modules_role_access.sql)
//   Modules tab : which parts of the app the company uses (off = hidden for everyone)
//   Roles tab   : per role, None / View / Edit on each feature
const API = `${BASE_HOST}/api/admin/company-settings/modules-access`;

type Level = "NONE" | "VIEW" | "EDIT";
// entitled=false: not in the company's PayCore plan (set by PayCore) -> hidden here, always off
type ModuleRow = { key: string; label: string; employee: boolean; locked: boolean; on: boolean; entitled?: boolean };
type FeatureRow = { key: string; label: string; module: string; employee: boolean; entitled?: boolean };
type RoleRow = { id: string; name: string; employeeModules: boolean; features: Record<string, Level>; holders: number; fixed: boolean };
type Page = { modules: ModuleRow[]; features: FeatureRow[]; roles: RoleRow[]; saved: boolean; canEdit: boolean };

const notify = (t: string, m: string) => (Platform.OS === "web" ? window.alert(`${t}\n\n${m}`) : Alert.alert(t, m));
const confirmAsk = (t: string, m: string, ok: string, onOk: () => void) => {
  if (Platform.OS === "web") { if (window.confirm(`${t}\n\n${m}`)) onOk(); return; }
  Alert.alert(t, m, [{ text: "Cancel", style: "cancel" }, { text: ok, onPress: onOk }]);
};

async function call(url: string, init?: RequestInit) {
  const res = await fetch(url, { cache: "no-store", ...init, headers: { "Content-Type": "application/json", ...(init?.headers || {}) } });
  const j = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(j?.message || `Request failed (${res.status})`);
  return j;
}

const LEVELS: { v: Level; l: string; hint: string }[] = [
  { v: "NONE", l: "No access", hint: "Page is hidden" },
  { v: "VIEW", l: "View only", hint: "Can see, cannot change" },
  { v: "EDIT", l: "Full access", hint: "Can see and change" },
];

const clone = <T,>(v: T): T => JSON.parse(JSON.stringify(v));

/** None / View / Edit as three buttons side by side */
const LevelPicker = ({ value, onChange, disabled, full }: { value: Level; onChange: (l: Level) => void; disabled?: boolean; full?: boolean }) => {
  const bt = useBrand();
  return (
    <View style={{ flexDirection: "row", backgroundColor: bt.canvas, borderWidth: 1, borderColor: bt.border, borderRadius: 12, padding: 3, gap: 3, alignSelf: full ? "stretch" : "auto" }}>
      {LEVELS.map((o) => {
        const on = value === o.v;
        const bg = on ? (o.v === "EDIT" ? "#059669" : o.v === "VIEW" ? "#2563EB" : "#64748B") : "transparent";
        return (
          <TouchableOpacity
            key={o.v}
            disabled={disabled}
            onPress={() => onChange(o.v)}
            accessibilityRole="button"
            accessibilityState={{ selected: on, disabled }}
            accessibilityLabel={o.l}
            style={{ flex: full ? 1 : undefined, height: 32, paddingHorizontal: 12, borderRadius: 9, alignItems: "center", justifyContent: "center", backgroundColor: bg, opacity: disabled && !on ? 0.5 : 1 }}
          >
            <Text style={{ fontSize: 12, fontWeight: on ? "900" : "700", color: on ? "#FFFFFF" : bt.muted }} numberOfLines={1}>{o.l}</Text>
          </TouchableOpacity>
        );
      })}
    </View>
  );
};

export default function CompanySettingsScreen({ navigation }: { navigation?: any }) {
  const { isWebDesktop } = useResponsive();
  const bt = useBrand();
  const fin = finish(bt);
  const tabSpace = useTabBarSpace();
  const goBack = () => (navigation?.canGoBack?.() ? navigation.goBack() : navigation?.navigate("AdminHub"));

  const [page, setPage] = useState<Page | null>(null);
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [tab, setTab] = useState<"modules" | "roles">("modules");

  // working copy (what the admin is changing)
  const [modules, setModules] = useState<Record<string, boolean>>({});
  const [roles, setRoles] = useState<RoleRow[]>([]);
  const [roleId, setRoleId] = useState<string>("EMPLOYEE");
  const [rolesChanged, setRolesChanged] = useState(false);

  const [addOpen, setAddOpen] = useState(false);
  const [newName, setNewName] = useState("");

  const applyPage = (p: Page) => {
    setPage(p);
    const m: Record<string, boolean> = {};
    p.modules.forEach((x) => (m[x.key] = x.on));
    setModules(m);
    setRoles(clone(p.roles));
    setRolesChanged(false);
    setRoleId((cur) => (p.roles.some((r) => r.id === cur) ? cur : p.roles[0]?.id ?? "EMPLOYEE"));
  };

  const load = useCallback(async () => {
    setLoading(true);
    setLoadError(null);
    try {
      applyPage(await call(`${API}?adminEmpId=${encodeURIComponent(UserSession.empId)}`));
    } catch (e: any) {
      setLoadError(e.message);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { load(); }, [load]);

  const canEdit = !!page?.canEdit;
  const modulesChanged = !!page && page.modules.some((m) => modules[m.key] !== m.on);
  const dirty = modulesChanged || rolesChanged;
  const role = roles.find((r) => r.id === roleId);

  const updateRole = (id: string, change: (r: RoleRow) => void) => {
    setRoles((list) => list.map((r) => { if (r.id !== id) return r; const c = clone(r); change(c); return c; }));
    setRolesChanged(true);
  };

  const undo = () => page && applyPage(page);

  const save = () => {
    if (!page) return;
    const body: any = { adminEmpId: UserSession.empId, modules };
    if (rolesChanged || !page.saved) {
      body.roles = {};
      roles.forEach((r) => {
        const f: Record<string, Level> = {};
        Object.entries(r.features).forEach(([k, v]) => { if (v !== "NONE") f[k] = v; });
        body.roles[r.id] = { name: r.name, employeeModules: r.employeeModules, features: f };
      });
    }
    const off = page.modules.filter((m) => m.entitled !== false && !modules[m.key]).map((m) => m.label);
    const msg = [
      off.length ? `These modules will be hidden for everyone: ${off.join(", ")}.` : "Every module stays on.",
      body.roles ? "Role access will be saved as shown." : "",
      "People see the change the next time they open the app (within a minute for the server).",
    ].filter(Boolean).join("\n\n");
    confirmAsk("Save company settings?", msg, "Save", async () => {
      setSaving(true);
      try {
        applyPage(await call(API, { method: "PUT", body: JSON.stringify(body) }));
        notify("Saved", "Company settings are saved.");
      } catch (e: any) {
        notify("Not saved", e.message);
      } finally {
        setSaving(false);
      }
    });
  };

  const addRole = () => {
    const name = newName.trim();
    const id = name.toUpperCase().replace(/[^A-Z0-9]+/g, "_").replace(/^_+|_+$/g, "");
    if (!/^[A-Z][A-Z0-9_]{1,39}$/.test(id)) {
      notify("Role name", "Use letters and numbers, starting with a letter (for example: Team Lead).");
      return;
    }
    if (roles.some((r) => r.id === id)) {
      notify("Role name", "This role already exists.");
      return;
    }
    const features: Record<string, Level> = {};
    page?.features.forEach((f) => (features[f.key] = "NONE"));
    setRoles((l) => [...l, { id, name, employeeModules: true, features, holders: 0, fixed: false }]);
    setRolesChanged(true);
    setRoleId(id);
    setNewName("");
    setAddOpen(false);
  };

  const removeRole = (r: RoleRow) => {
    if (r.holders > 0) {
      notify("Role in use", `${r.holders} ${r.holders === 1 ? "person has" : "people have"} this role. Take it away from them first (User roles).`);
      return;
    }
    confirmAsk("Remove role?", `Remove "${r.name}" from this list?`, "Remove", () => {
      setRoles((l) => l.filter((x) => x.id !== r.id));
      setRolesChanged(true);
      setRoleId("EMPLOYEE");
    });
  };

  // features grouped by module, for the selected role
  const groups = useMemo(() => {
    if (!page || !role) return [];
    const wantEmployee = role.id === "EMPLOYEE";
    return page.modules
      .filter((m) => m.entitled !== false)
      .map((m) => ({ module: m, features: page.features.filter((f) => f.module === m.key && f.employee === wantEmployee && f.entitled !== false) }))
      .filter((g) => g.features.length > 0);
  }, [page, role]);

  const planModules = page ? page.modules.filter((m) => m.entitled !== false) : [];
  const moduleCount = planModules.filter((m) => modules[m.key]).length;

  // ------------------------------------------------------------------ render
  const wide = isWebDesktop;
  const card = [{ backgroundColor: bt.card, borderWidth: 1, borderColor: alpha(bt.hero, 0.06), borderRadius: RADIUS.card }, fin.card];
  const glass = { borderWidth: 1, borderColor: "rgba(255,255,255,0.2)", backgroundColor: "rgba(255,255,255,0.10)" };
  const switchProps = { trackColor: { true: bt.primary, false: alpha(bt.muted, 0.35) }, thumbColor: "#FFFFFF", ...(Platform.OS === "web" ? ({ activeThumbColor: "#FFFFFF" } as any) : {}) };
  const peopleWithRoles = roles.filter((r) => r.id !== "EMPLOYEE").reduce((s, r) => s + (r.holders || 0), 0);
  const tabs = [
    { k: "modules" as const, l: "Modules", n: `${moduleCount}/${planModules.length}`, icon: Layers },
    { k: "roles" as const, l: "Roles & access", n: String(roles.length), icon: ShieldCheck },
  ];

  const backBtn = navigation ? (
    <Pressable onPress={goBack} accessibilityRole="button" accessibilityLabel="Go back"
      style={(s: any) => [{ width: wide ? 48 : 44, height: wide ? 48 : 44, borderRadius: 15, alignItems: "center", justifyContent: "center" }, glass,
        s.hovered ? { backgroundColor: "rgba(255,255,255,0.18)" } : null]}>
      <ChevronLeft size={20} color="#FFFFFF" />
    </Pressable>
  ) : null;
  const badge = page ? (
    <View style={[{ height: 32, paddingHorizontal: 12, borderRadius: 999, flexDirection: "row", alignItems: "center", gap: 6 }, glass]}>
      {page.saved ? <CheckCircle2 size={14} color="#FFFFFF" /> : <Info size={14} color="#FFFFFF" />}
      <Text style={{ fontSize: 12, fontWeight: "800", letterSpacing: 0.3, color: "#FFFFFF" }}>{page.saved ? "Saved" : "Not saved yet"}</Text>
    </View>
  ) : null;
  const heroTitle = (
    <View style={{ flex: 1, minWidth: 0 }}>
      <Text style={{ fontSize: wide ? 30 : 26, lineHeight: wide ? 36 : 32, fontWeight: "800", letterSpacing: -0.6, color: "#FFFFFF" }} numberOfLines={1}>Company settings</Text>
      <Text style={{ fontSize: 13.5, fontWeight: "600", color: "rgba(255,255,255,0.78)", marginTop: 2 }} numberOfLines={wide ? 1 : 2}>
        {wide ? "Modules your company uses and what each role can do" : "Modules and what each role can do"}
      </Text>
    </View>
  );
  const tabBar = page ? (
    <View style={[{ flexDirection: "row", gap: 4, padding: 4, borderRadius: 15, marginTop: wide ? 22 : 18, alignSelf: wide ? "flex-start" : "stretch" }, glass]}>
      {tabs.map((t) => {
        const on = tab === t.k;
        const Icon = t.icon;
        return (
          <Pressable key={t.k} onPress={() => setTab(t.k)} accessibilityRole="tab" accessibilityState={{ selected: on }}
            style={(s: any) => ({ flex: wide ? undefined : 1, height: 40, paddingHorizontal: wide ? 16 : 10, borderRadius: 11, flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 7,
              backgroundColor: on ? "#FFFFFF" : s.hovered ? "rgba(255,255,255,0.12)" : "transparent" })}>
            <Icon size={15} color={on ? bt.hero : "rgba(255,255,255,0.85)"} />
            <Text style={{ fontSize: 13.5, fontWeight: on ? "800" : "700", color: on ? bt.hero : "#FFFFFF" }} numberOfLines={1}>{t.l}</Text>
            <View style={{ minWidth: 22, height: 20, paddingHorizontal: 6, borderRadius: 999, alignItems: "center", justifyContent: "center",
              backgroundColor: on ? alpha(bt.hero, 0.1) : "rgba(255,255,255,0.18)" }}>
              <Text style={{ fontSize: 11, fontWeight: "900", color: on ? bt.hero : "#FFFFFF" }}>{t.n}</Text>
            </View>
          </Pressable>
        );
      })}
    </View>
  ) : null;
  const floats = !!page;
  const hero = (
    <LinearGradient colors={fin.heroGradient} locations={[0, 0.55, 1]} start={{ x: 0.15, y: 0 }} end={{ x: 0.85, y: 1 }}
      style={wide
        ? { borderRadius: 28, paddingTop: 26, paddingBottom: floats ? 92 : 26, paddingHorizontal: 26, overflow: "hidden" }
        : { paddingTop: 14, paddingBottom: floats ? 84 : 24, paddingHorizontal: 18, borderBottomLeftRadius: 30, borderBottomRightRadius: 30, overflow: "hidden" }}>
      <LinearGradient pointerEvents="none" colors={[alpha(bt.accent, 0.24), alpha(bt.accent, 0)]} start={{ x: 1, y: 0 }} end={{ x: 0.5, y: 0.8 }}
        style={{ position: "absolute", top: 0, left: 0, right: 0, bottom: 0 }} />
      {wide ? (
        <View style={{ flexDirection: "row", alignItems: "center", gap: 16 }}>
          {backBtn}
          {heroTitle}
          {badge}
        </View>
      ) : (
        <>
          <View style={{ flexDirection: "row", alignItems: "center", gap: 8, minHeight: 44 }}>
            {backBtn}
            <View style={{ flex: 1 }} />
            {badge}
          </View>
          <View style={{ marginTop: 16 }}>{heroTitle}</View>
        </>
      )}
      {tabBar}
    </LinearGradient>
  );

  const Stat = ({ icon: Icon, color, value, label }: { icon: any; color: string; value: string; label: string }) => (
    <View style={{ flex: 1, minWidth: wide ? 0 : "30%", flexDirection: wide ? "row" : "column", alignItems: wide ? "center" : "flex-start", gap: wide ? 12 : 8, paddingHorizontal: wide ? 6 : 0 }}>
      <View style={{ width: wide ? 44 : 36, height: wide ? 44 : 36, borderRadius: wide ? 14 : 12, backgroundColor: alpha(color, 0.12), alignItems: "center", justifyContent: "center" }}>
        <Icon size={wide ? 19 : 16} color={color} />
      </View>
      <View style={{ minWidth: 0 }}>
        <Text style={{ fontSize: wide ? 22 : 19, fontWeight: "900", color: bt.dark, letterSpacing: -0.4 }}>{value}</Text>
        <Text style={{ fontSize: 12, fontWeight: "700", color: bt.muted }} numberOfLines={1}>{label}</Text>
      </View>
    </View>
  );
  const divider = wide ? <View style={{ width: 1, alignSelf: "stretch", backgroundColor: alpha(bt.hero, 0.08) }} /> : null;
  const summary = page ? (
    <View style={[card, fin.float, { marginTop: wide ? -64 : -60, padding: wide ? 18 : 16, flexDirection: "row", gap: wide ? 18 : 10 }]}>
      <Stat icon={Layers} color={bt.primary} value={`${moduleCount}/${planModules.length}`} label="Modules on" />
      {divider}
      <Stat icon={ShieldCheck} color="#0E9F6E" value={String(roles.length)} label="Roles" />
      {divider}
      <Stat icon={Users} color="#D97706" value={String(peopleWithRoles)} label={wide ? "People with an admin role" : "With a role"} />
    </View>
  ) : null;

  const notice = (color: string, Icon: any, text: string) => (
    <View style={{ flexDirection: "row", alignItems: "flex-start", gap: 10, padding: 14, borderRadius: 16, backgroundColor: alpha(color, 0.07), borderWidth: 1, borderColor: alpha(color, 0.22) }}>
      <Icon size={16} color={color} style={{ marginTop: 1 }} />
      <Text style={{ flex: 1, fontSize: 13, fontWeight: "600", color, lineHeight: 19 }}>{text}</Text>
    </View>
  );

  const moduleCard = (sec: { title: string; desc: string; icon: any; color: string; list: ModuleRow[] }) => {
    const Icon = sec.icon;
    const onCount = sec.list.filter((m) => modules[m.key]).length;
    return (
      <View key={sec.title} style={[card, { flex: wide ? 1 : undefined, minWidth: 0, padding: wide ? 20 : 16 }]}>
        <View style={{ flexDirection: "row", alignItems: "center", gap: 12, marginBottom: 8 }}>
          <View style={{ width: 40, height: 40, borderRadius: 13, backgroundColor: alpha(sec.color, 0.12), alignItems: "center", justifyContent: "center" }}>
            <Icon size={18} color={sec.color} />
          </View>
          <View style={{ flex: 1 }}>
            <Text style={{ fontSize: 15, fontWeight: "900", color: bt.dark }}>{sec.title}</Text>
            <Text style={{ fontSize: 12.5, fontWeight: "600", color: bt.muted, marginTop: 1 }}>{sec.desc}</Text>
          </View>
          <View style={{ height: 26, paddingHorizontal: 10, borderRadius: 999, justifyContent: "center", backgroundColor: alpha(sec.color, 0.1) }}>
            <Text style={{ fontSize: 11.5, fontWeight: "900", color: sec.color }}>{onCount}/{sec.list.length} on</Text>
          </View>
        </View>
        {sec.list.map((m) => {
          const on = !!modules[m.key];
          const changed = page ? page.modules.find((x) => x.key === m.key)?.on !== on : false;
          return (
            <View key={m.key} style={{ flexDirection: "row", alignItems: "center", gap: 12, paddingVertical: 12, borderTopWidth: 1, borderTopColor: alpha(bt.hero, 0.07) }}>
              <View style={{ width: 8, height: 8, borderRadius: 4, backgroundColor: on ? "#15803D" : alpha(bt.muted, 0.45) }} />
              <View style={{ flex: 1 }}>
                <View style={{ flexDirection: "row", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
                  <Text style={{ fontSize: 14, fontWeight: "800", color: bt.dark }}>{m.label}</Text>
                  {changed && (
                    <View style={{ height: 20, paddingHorizontal: 7, borderRadius: 6, justifyContent: "center", backgroundColor: alpha("#D97706", 0.12) }}>
                      <Text style={{ fontSize: 10.5, fontWeight: "900", color: "#B45309" }}>Changed</Text>
                    </View>
                  )}
                </View>
                <Text style={{ fontSize: 12, fontWeight: "600", color: on ? bt.muted : "#B45309", marginTop: 2 }}>
                  {m.locked ? "Always on" : on ? "On" : "Off: hidden for everyone in the company"}
                </Text>
              </View>
              {m.locked ? (
                <View style={{ height: 28, paddingHorizontal: 10, borderRadius: 9, flexDirection: "row", alignItems: "center", gap: 5, backgroundColor: bt.canvas, borderWidth: 1, borderColor: bt.border }}>
                  <Lock size={12} color={bt.muted} />
                  <Text style={{ fontSize: 11.5, fontWeight: "800", color: bt.muted }}>Locked</Text>
                </View>
              ) : (
                <Switch value={on} disabled={!canEdit} onValueChange={(v) => setModules((cur) => ({ ...cur, [m.key]: v }))} accessibilityLabel={m.label} {...switchProps} />
              )}
            </View>
          );
        })}
      </View>
    );
  };

  const roleList = (
    <View style={[card, { width: wide ? 290 : "100%", padding: 14 }]}>
      <Text style={{ fontSize: 11, fontWeight: "800", color: bt.muted, textTransform: "uppercase", letterSpacing: 0.8, paddingHorizontal: 4, marginBottom: 10 }}>Roles</Text>
      <View style={{ flexDirection: wide ? "column" : "row", flexWrap: wide ? "nowrap" : "wrap", gap: 8 }}>
        {roles.map((r) => {
          const on = r.id === roleId;
          return (
            <Pressable key={r.id} onPress={() => setRoleId(r.id)} accessibilityRole="button" accessibilityState={{ selected: on }}
              style={(s: any) => [{ flexDirection: "row", alignItems: "center", gap: 10, paddingVertical: 10, paddingLeft: 10, paddingRight: 14, borderRadius: 14, borderWidth: 1,
                borderColor: on ? bt.primary : bt.border, backgroundColor: on ? bt.primary : s.hovered ? alpha(bt.primary, 0.05) : bt.canvas }, on ? fin.primaryGlow : null]}>
              <View style={{ width: 32, height: 32, borderRadius: 10, alignItems: "center", justifyContent: "center", backgroundColor: on ? "rgba(255,255,255,0.18)" : alpha(bt.primary, 0.1) }}>
                <Text style={{ fontSize: 13, fontWeight: "900", color: on ? "#FFFFFF" : bt.primary }}>{(r.name || "?").charAt(0).toUpperCase()}</Text>
              </View>
              <View style={{ flex: wide ? 1 : undefined, minWidth: 0 }}>
                <Text style={{ fontSize: 13.5, fontWeight: "900", color: on ? "#FFFFFF" : bt.dark }} numberOfLines={1}>{r.name}</Text>
                <Text style={{ fontSize: 11.5, fontWeight: "600", color: on ? "rgba(255,255,255,0.8)" : bt.muted }} numberOfLines={1}>
                  {r.id === "EMPLOYEE" ? `Everyone · ${r.holders} people` : `${r.holders} ${r.holders === 1 ? "person" : "people"}`}
                </Text>
              </View>
            </Pressable>
          );
        })}
      </View>
      {canEdit && (
        <Pressable onPress={() => setAddOpen(true)} accessibilityRole="button"
          style={(s: any) => ({ marginTop: 12, height: 44, borderRadius: 14, borderWidth: 1.5, borderStyle: "dashed", borderColor: alpha(bt.primary, 0.45),
            backgroundColor: s.hovered ? alpha(bt.primary, 0.05) : "transparent", flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 7 })}>
          <Plus size={15} color={bt.primary} />
          <Text style={{ fontSize: 13.5, fontWeight: "900", color: bt.primary }}>Add role</Text>
        </Pressable>
      )}
    </View>
  );

  const roleDetail = role ? (
    <View style={[card, { flex: wide ? 1 : undefined, width: wide ? undefined : "100%", minWidth: 0, padding: wide ? 22 : 16 }]}>
      <View style={{ flexDirection: "row", alignItems: "flex-start", gap: 12 }}>
        <View style={{ width: 44, height: 44, borderRadius: 14, backgroundColor: alpha(bt.primary, 0.1), alignItems: "center", justifyContent: "center" }}>
          <ShieldCheck size={20} color={bt.primary} />
        </View>
        <View style={{ flex: 1 }}>
          <Text style={{ fontSize: 18, fontWeight: "900", color: bt.dark }}>{role.name}</Text>
          <Text style={{ fontSize: 12.5, fontWeight: "600", color: bt.muted, marginTop: 2, lineHeight: 18 }}>
            {role.id === "EMPLOYEE"
              ? "What every employee can use. Every role below gets these too, unless you switch it off for that role."
              : "Extra pages for people with this role."}
          </Text>
        </View>
        {canEdit && !role.fixed && (
          <Pressable onPress={() => removeRole(role)} accessibilityRole="button" accessibilityLabel={`Remove ${role.name}`}
            style={(s: any) => ({ height: 36, paddingHorizontal: 12, borderRadius: 11, flexDirection: "row", alignItems: "center", gap: 6,
              backgroundColor: s.hovered ? "rgba(194,53,44,0.12)" : "rgba(194,53,44,0.07)" })}>
            <Trash2 size={14} color="#C2352C" />
            {wide ? <Text style={{ fontSize: 12.5, fontWeight: "800", color: "#C2352C" }}>Remove</Text> : null}
          </Pressable>
        )}
      </View>

      {role.id !== "EMPLOYEE" && (
        <View style={{ flexDirection: "row", alignItems: "center", gap: 12, marginTop: 16, paddingHorizontal: 14, paddingVertical: 12, borderRadius: 14, backgroundColor: bt.canvas, borderWidth: 1, borderColor: bt.border }}>
          <View style={{ flex: 1 }}>
            <Text style={{ fontSize: 13.5, fontWeight: "800", color: bt.dark }}>Also uses employee pages</Text>
            <Text style={{ fontSize: 12, fontWeight: "600", color: bt.muted, marginTop: 1 }}>Punch in / out, leave, requests and own payslip</Text>
          </View>
          <Switch value={role.employeeModules} disabled={!canEdit} onValueChange={(v) => updateRole(role.id, (r) => { r.employeeModules = v; })}
            accessibilityLabel="Also uses employee pages" {...switchProps} />
        </View>
      )}

      {groups.map((g) => {
        const moduleOff = !modules[g.module.key];
        return (
          <View key={g.module.key} style={{ marginTop: 20 }}>
            <View style={{ flexDirection: "row", alignItems: "center", gap: 8, marginBottom: 4 }}>
              <View style={{ width: 4, height: 14, borderRadius: 2, backgroundColor: moduleOff ? bt.low : bt.primary }} />
              <Text style={{ fontSize: 11.5, fontWeight: "900", color: bt.muted, textTransform: "uppercase", letterSpacing: 0.8 }}>{g.module.label}</Text>
              {moduleOff && (
                <View style={{ height: 20, paddingHorizontal: 8, borderRadius: 999, justifyContent: "center", backgroundColor: alpha(bt.muted, 0.12) }}>
                  <Text style={{ fontSize: 10.5, fontWeight: "800", color: bt.muted }}>Module off</Text>
                </View>
              )}
            </View>
            {g.features.map((f) => (
              <View key={f.key} style={{ flexDirection: wide ? "row" : "column", alignItems: wide ? "center" : "stretch", gap: wide ? 12 : 8, paddingVertical: 11,
                borderTopWidth: 1, borderTopColor: alpha(bt.hero, 0.07), opacity: moduleOff ? 0.5 : 1 }}>
                <Text style={{ flex: wide ? 1 : undefined, fontSize: 13.5, fontWeight: "800", color: bt.dark }}>{f.label}</Text>
                <LevelPicker value={role.features[f.key] ?? "NONE"} disabled={!canEdit} full={!wide}
                  onChange={(l) => updateRole(role.id, (r) => { r.features[f.key] = l; })} />
              </View>
            ))}
          </View>
        );
      })}
      <View style={{ flexDirection: "row", gap: 9, marginTop: 18, paddingHorizontal: 12, paddingVertical: 10, borderRadius: 12, backgroundColor: bt.canvas }}>
        <Info size={14} color={bt.muted} style={{ marginTop: 1 }} />
        <Text style={{ flex: 1, fontSize: 12, fontWeight: "600", color: bt.muted, lineHeight: 17 }}>
          Someone with more than one role gets the highest access of their roles. Who has which role is set in User roles.
        </Text>
      </View>
    </View>
  ) : null;

  const content = (
    <View style={{ paddingBottom: dirty ? 120 : 24 }}>
      {loading && !page ? (
        <View style={[card, { marginTop: 18, paddingVertical: 56, alignItems: "center" }]}><ActivityIndicator color={bt.primary} /></View>
      ) : loadError && !page ? (
        <View style={[card, { marginTop: 18, padding: 24, alignItems: "center" }]}>
          <Text style={{ fontSize: 15, fontWeight: "900", color: bt.dark, marginBottom: 4 }}>Could not open Company Settings</Text>
          <Text style={{ fontSize: 13, fontWeight: "600", color: bt.muted, textAlign: "center", marginBottom: 16 }}>{loadError}</Text>
          <TouchableOpacity onPress={load} accessibilityRole="button"
            style={{ height: 42, paddingHorizontal: 18, borderRadius: 12, backgroundColor: bt.primary, flexDirection: "row", alignItems: "center", gap: 8 }}>
            <RefreshCw size={14} color="#FFFFFF" />
            <Text style={{ fontSize: 13, fontWeight: "900", color: "#FFFFFF" }}>Try again</Text>
          </TouchableOpacity>
        </View>
      ) : page ? (
        <View style={{ gap: 16 }}>
          {summary}
          {!canEdit && notice("#B45309", Lock, "You can view these settings. Only someone with full access to Company settings can change them.")}
          {!page.saved && notice("#1D4ED8", Info, "Role access shown here is worked out from your current roles. Nothing changes for anyone until you press Save.")}

          {tab === "modules" && (
            <View style={{ gap: 16 }}>
              {planModules.length < page.modules.length && (
                <Text style={{ fontSize: 12.5, fontWeight: "600", color: bt.muted, paddingHorizontal: 2 }}>
                  Modules that are not in your PayCore plan are not shown. To add one, contact PayCore support.
                </Text>
              )}
              <View style={{ flexDirection: wide ? "row" : "column", gap: 16, alignItems: wide ? "flex-start" : "stretch" }}>
                {moduleCard({ title: "For every employee", desc: "Pages every employee uses on their phone.", icon: Users, color: "#0E9F6E", list: planModules.filter((m) => m.employee) })}
                {moduleCard({ title: "Admin modules", desc: "Pages for admins and the roles you choose.", icon: ShieldCheck, color: bt.primary, list: planModules.filter((m) => !m.employee) })}
              </View>
            </View>
          )}

          {tab === "roles" && (
            <View style={{ flexDirection: wide ? "row" : "column", gap: 16, alignItems: "flex-start" }}>
              {roleList}
              {roleDetail}
            </View>
          )}
        </View>
      ) : null}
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

      {/* save bar (outside the scroll area so it stays on screen) */}
      {dirty && canEdit && (
        <View pointerEvents="box-none" style={{ position: "absolute", left: 0, right: 0, bottom: wide ? 20 : tabSpace.bottomOffset + 72 + 26, paddingHorizontal: 16, alignItems: "center" }}>
          <View style={[{ width: "100%", maxWidth: wide ? 1036 : undefined, borderRadius: 20, paddingVertical: 12, paddingLeft: 18, paddingRight: 12, flexDirection: "row", alignItems: "center", gap: 10,
            backgroundColor: bt.hero }, fin.float]}>
            <AlertTriangle size={16} color="#FFD58A" />
            <Text style={{ flex: 1, fontSize: 13.5, fontWeight: "800", color: "#FFFFFF" }} numberOfLines={2}>{wide ? "You have unsaved changes" : "Unsaved changes"}</Text>
            <TouchableOpacity onPress={undo} disabled={saving} accessibilityRole="button"
              style={{ height: 42, paddingHorizontal: 14, borderRadius: 12, borderWidth: 1, borderColor: "rgba(255,255,255,0.35)", backgroundColor: "rgba(255,255,255,0.08)", flexDirection: "row", alignItems: "center", gap: 7 }}>
              <RotateCcw size={14} color="#FFFFFF" />
              <Text style={{ fontSize: 13, fontWeight: "800", color: "#FFFFFF" }}>Undo</Text>
            </TouchableOpacity>
            <TouchableOpacity onPress={save} disabled={saving} accessibilityRole="button"
              style={{ height: 42, paddingHorizontal: 18, borderRadius: 12, backgroundColor: "#FFFFFF", flexDirection: "row", alignItems: "center", gap: 7 }}>
              {saving ? <ActivityIndicator size="small" color={bt.primary} /> : <Save size={14} color={bt.primary} />}
              <Text style={{ fontSize: 13, fontWeight: "900", color: bt.primary }}>{saving ? "Saving…" : "Save"}</Text>
            </TouchableOpacity>
          </View>
        </View>
      )}

      {/* add role */}
      <Modal visible={addOpen} transparent animationType="fade" onRequestClose={() => setAddOpen(false)}>
        <View nativeID="paycore-themed" style={{ flex: 1, justifyContent: "center", alignItems: "center", padding: 20 }}>
          <Pressable style={{ position: "absolute", top: 0, left: 0, right: 0, bottom: 0, backgroundColor: alpha(bt.heroDeep, 0.5) }} onPress={() => setAddOpen(false)} accessibilityLabel="Close" />
          <View style={[{ width: "100%", maxWidth: 400, backgroundColor: bt.card, borderRadius: 24, borderWidth: 1, borderColor: alpha(bt.hero, 0.08), padding: 22 }, fin.float]}>
            <View style={{ flexDirection: "row", alignItems: "center", gap: 10, marginBottom: 16 }}>
              <View style={{ width: 36, height: 36, borderRadius: 12, backgroundColor: alpha(bt.primary, 0.12), alignItems: "center", justifyContent: "center" }}>
                <ShieldCheck size={17} color={bt.primary} />
              </View>
              <Text style={{ flex: 1, fontSize: 17, fontWeight: "900", color: bt.dark }}>Add role</Text>
              <TouchableOpacity onPress={() => setAddOpen(false)} accessibilityLabel="Close" hitSlop={8}
                style={{ width: 34, height: 34, borderRadius: 11, backgroundColor: bt.canvas, borderWidth: 1, borderColor: bt.border, alignItems: "center", justifyContent: "center" }}>
                <X size={16} color={bt.muted} />
              </TouchableOpacity>
            </View>
            <Text style={{ fontSize: 11, fontWeight: "800", color: bt.muted, textTransform: "uppercase", letterSpacing: 0.7, marginBottom: 7 }}>Role name</Text>
            <TextInput value={newName} onChangeText={setNewName} placeholder="e.g. Team Lead" placeholderTextColor={bt.low} autoFocus onSubmitEditing={addRole}
              style={[{ height: 48, paddingHorizontal: 14, borderRadius: 14, backgroundColor: bt.canvas, borderWidth: 1, borderColor: bt.border, fontSize: 14.5, color: bt.dark,
                fontFamily: fontFamilyFor(bt.font, "700"), fontWeight: "normal" }, Platform.OS === "web" ? ({ outlineStyle: "none" } as any) : null]} />
            <Text style={{ fontSize: 12, fontWeight: "600", color: bt.muted, marginTop: 8, lineHeight: 17 }}>The new role starts with no admin pages. Choose what it can do, then press Save.</Text>
            <TouchableOpacity onPress={addRole} accessibilityRole="button"
              style={[{ marginTop: 18, height: 50, borderRadius: 15, backgroundColor: bt.primary, alignItems: "center", justifyContent: "center" }, fin.primaryGlow]}>
              <Text style={{ fontSize: 14.5, fontWeight: "900", color: "#FFFFFF" }}>Add</Text>
            </TouchableOpacity>
          </View>
        </View>
      </Modal>
    </View>
  );
}
