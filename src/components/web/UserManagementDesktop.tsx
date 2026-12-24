// Add / Edit Users page for the laptop/PC website. All data and saving stay in AdminHubScreen.
// Company-themed: gradient header, employee list and profile floating over it, add / edit dialog.
import React from "react";
import { Modal, Platform, Pressable, ScrollView, Switch, View, ActivityIndicator } from "react-native";
import { LinearGradient } from "expo-linear-gradient";
import {
  BadgeCheck,
  Briefcase,
  ChevronLeft,
  ChevronRight,
  IdCard,
  Mail,
  Pencil,
  Phone,
  Power,
  Search,
  ShieldCheck,
  User,
  UserPlus,
  Users,
  Wallet,
  X,
} from "lucide-react-native";
import UserConfigPanel from "../Userconfigpanel";
import { Text } from "../ui/AppText";
import { alpha, useBrand } from "../../theme/brandTheme";
import { finish, RADIUS } from "../../theme/finish";
import { PAGE_MAX_WIDTH } from "../../hooks/useResponsive";
import { Avatar, Btn, Card, CardHead, Detail, IconBtn, Input, Pill, Tabs, Txt, thinScrollbar, twoColumn } from "./themedUi";

const ROLES = ["EMPLOYEE", "MANAGER", "ADMIN"];
const ROLE_NOTE: Record<string, string> = {
  EMPLOYEE: "Own attendance, leave and payslips",
  MANAGER: "Also approves the team's requests",
  ADMIN: "Full access to Team Hub",
};

// "SUPER_ADMIN" -> "Super admin"
const roleLabel = (r?: string) => {
  const s = String(r || "").replace(/_/g, " ").toLowerCase();
  return s ? s.charAt(0).toUpperCase() + s.slice(1) : "No role";
};

interface Props {
  users: any[];
  allUsersCount: number;
  loading: boolean;
  search: string;
  onSearch: (q: string) => void;
  selected: any;
  onSelect: (empId: string) => void;
  subTab: "personal" | "work";
  onSubTab: (t: "personal" | "work") => void;
  canManageWork: boolean;
  adminEmpId: string;
  onBack: () => void;
  /** false = view-only access to Employees (Company Settings > Modules & Access): no add / edit buttons */
  canEdit?: boolean;
  onAdd: () => void;
  onEdit: (user: any) => void;
  onOpenFullDetails: () => void;
  form: {
    visible: boolean;
    editing: boolean;
    saving: boolean;
    empId: string;
    fullName: string;
    email: string;
    mobile: string;
    role: string;
    /** the three choices, plus the edited user's own role when it is another one (kept, never forced down) */
    roleChoices?: string[];
    active: boolean;
    setEmpId: (v: string) => void;
    setFullName: (v: string) => void;
    setEmail: (v: string) => void;
    setMobile: (v: string) => void;
    setRole: (v: any) => void;
    setActive: (v: boolean) => void;
    close: () => void;
    save: () => void;
  };
}

const glass = { borderWidth: 1, borderColor: "rgba(255,255,255,0.2)", backgroundColor: "rgba(255,255,255,0.10)" };

export default function UserManagementDesktop(p: Props) {
  const bt = useBrand();
  const f = finish(bt);
  const u = p.selected;
  const activeCount = p.users.filter((x) => x.active !== false).length;

  // ---------- header ----------
  const hero = (
    <LinearGradient colors={f.heroGradient} locations={[0, 0.55, 1]} start={{ x: 0.15, y: 0 }} end={{ x: 0.85, y: 1 }}
      style={{ borderRadius: 28, paddingTop: 26, paddingBottom: 92, paddingHorizontal: 26, overflow: "hidden" }}>
      <LinearGradient pointerEvents="none" colors={[alpha(bt.accent, 0.24), alpha(bt.accent, 0)]} start={{ x: 1, y: 0 }} end={{ x: 0.5, y: 0.8 }}
        style={{ position: "absolute", top: 0, left: 0, right: 0, bottom: 0 }} />
      <View style={{ flexDirection: "row", flexWrap: "wrap", alignItems: "center", gap: 16 }}>
        <View style={{ flexDirection: "row", alignItems: "center", gap: 16, flex: 1, minWidth: 300 }}>
          <Pressable onPress={p.onBack} accessibilityRole="button" accessibilityLabel="Back to Team Hub"
            style={(s: any) => [{ width: 48, height: 48, borderRadius: 15, alignItems: "center", justifyContent: "center" }, glass, s.hovered ? { backgroundColor: "rgba(255,255,255,0.18)" } : null]}>
            <ChevronLeft size={20} color="#FFFFFF" />
          </Pressable>
          <View style={{ flex: 1, minWidth: 0 }}>
            <Text style={{ fontSize: 30, lineHeight: 36, fontWeight: "800", letterSpacing: -0.6, color: "#FFFFFF" }} numberOfLines={1}>Add / Edit users</Text>
            <View style={{ flexDirection: "row", alignItems: "center", gap: 6, marginTop: 2 }}>
              <Pressable onPress={p.onBack} accessibilityRole="link">
                <Text style={{ fontSize: 13.5, fontWeight: "700", color: "rgba(255,255,255,0.85)" }}>Team Hub</Text>
              </Pressable>
              <ChevronRight size={13} color="rgba(255,255,255,0.6)" />
              <Text style={{ fontSize: 13.5, fontWeight: "600", color: "rgba(255,255,255,0.7)" }}>Employees</Text>
            </View>
          </View>
        </View>
        <View style={{ flexDirection: "row", alignItems: "center", gap: 10 }}>
          <View style={[{ height: 44, paddingHorizontal: 14, borderRadius: 14, flexDirection: "row", alignItems: "center", gap: 8 }, glass]}>
            <Users size={16} color="#FFFFFF" />
            <Text style={{ fontSize: 13.5, fontWeight: "800", color: "#FFFFFF" }}>{p.allUsersCount}</Text>
            <Text style={{ fontSize: 13, fontWeight: "600", color: "rgba(255,255,255,0.75)" }}>employees</Text>
          </View>
          {p.canEdit !== false ? <Btn label="Add employee" variant="white" onPress={p.onAdd} icon={<UserPlus size={16} color={bt.hero} />} /> : null}
        </View>
      </View>
    </LinearGradient>
  );

  // ---------- employee list ----------
  const list = (
    <Card float style={{ width: 350, overflow: "hidden" }}>
      <View style={{ padding: 16, paddingBottom: 10, gap: 10 }}>
        <Input
          value={p.search}
          onChangeText={p.onSearch}
          placeholder="Search by name, ID or role"
          accessibilityLabel="Search employees"
          leading={<Search size={16} color={bt.low} />}
          trailing={p.search ? <IconBtn label="Clear search" onPress={() => p.onSearch("")}><X size={14} color={bt.muted} /></IconBtn> : null}
        />
        <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between", paddingHorizontal: 2 }}>
          <Text style={{ fontSize: 11, fontWeight: "700", letterSpacing: 0.7, color: bt.muted }}>
            {p.search ? `${p.users.length} OF ${p.allUsersCount} EMPLOYEES` : `${p.allUsersCount} EMPLOYEES`}
          </Text>
          {!p.loading && p.users.length ? (
            <Text style={{ fontSize: 11.5, fontWeight: "700", color: "#1B7A4A" }}>{activeCount} active</Text>
          ) : null}
        </View>
      </View>
      {p.loading ? (
        <View style={{ flexDirection: "row", alignItems: "center", gap: 8, padding: 18 }}>
          <ActivityIndicator size="small" color={bt.primary} />
          <Txt variant="label">Loading employees</Txt>
        </View>
      ) : p.users.length === 0 ? (
        <View style={{ alignItems: "center", paddingVertical: 32, paddingHorizontal: 20 }}>
          <View style={{ width: 48, height: 48, borderRadius: 16, backgroundColor: bt.cardTint, alignItems: "center", justifyContent: "center" }}>
            <Search size={20} color={bt.primary} />
          </View>
          <Txt variant="strong" style={{ marginTop: 10 }}>No employees found</Txt>
          <Txt variant="caption" style={{ marginTop: 2, textAlign: "center" }}>Try a name, employee ID or role.</Txt>
        </View>
      ) : (
        <ScrollView style={[{ flex: 1 }, thinScrollbar]} contentContainerStyle={{ paddingHorizontal: 10, paddingBottom: 14 }}>
          {p.users.map((item) => {
            const on = u?.empId === item.empId;
            return (
              <Pressable
                key={item.empId}
                onPress={() => p.onSelect(item.empId)}
                accessibilityRole="button"
                accessibilityLabel={item.fullName}
                accessibilityState={{ selected: on }}
                style={(s: any) => [{
                  flexDirection: "row", alignItems: "center", gap: 12, paddingHorizontal: 10, paddingVertical: 10, marginBottom: 3, borderRadius: 16,
                  backgroundColor: on ? bt.cardTint : s.hovered ? bt.canvas : "transparent",
                }, Platform.OS === "web" ? ({ transition: "background-color 120ms ease" } as any) : null]}
              >
                {on ? <View style={{ position: "absolute", left: 0, top: 14, bottom: 14, width: 3, borderRadius: 2, backgroundColor: bt.primary }} /> : null}
                <Avatar name={item.fullName} size={40} />
                <View style={{ flex: 1, minWidth: 0 }}>
                  <Text style={{ fontSize: 14, fontWeight: "800", color: on ? bt.primary : bt.dark }} numberOfLines={1}>{item.fullName}</Text>
                  <Text style={{ fontSize: 12, fontWeight: "500", color: bt.muted }} numberOfLines={1}>{item.empId} · {roleLabel(item.role)}</Text>
                </View>
                {item.active === false ? <Pill label="Inactive" tone="danger" /> : null}
                <ChevronRight size={16} color={on ? bt.primary : bt.low} />
              </Pressable>
            );
          })}
        </ScrollView>
      )}
    </Card>
  );

  // ---------- selected employee ----------
  const profile = u ? (
    <Card float style={{ padding: 22, flexDirection: "row", flexWrap: "wrap", alignItems: "center", justifyContent: "space-between", gap: 18 }}>
      <View style={{ flexDirection: "row", alignItems: "center", gap: 16, flexShrink: 1 }}>
        <Avatar name={u.fullName} size={64} gradient />
        <View style={{ flexShrink: 1, gap: 7 }}>
          <Text style={{ fontSize: 22, lineHeight: 28, fontWeight: "800", letterSpacing: -0.3, color: bt.dark }} numberOfLines={1}>{u.fullName}</Text>
          <View style={{ flexDirection: "row", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
            <Pill label={u.empId} tone="neutral" />
            <Pill label={roleLabel(u.role)} tone="primary" />
            <Pill label={u.active ? "Active" : "Inactive"} tone={u.active ? "success" : "danger"} />
          </View>
        </View>
      </View>
      <View style={{ flexDirection: "row", gap: 10, flexWrap: "wrap" }}>
        <Btn label="Salary, bank & full details" variant="secondary" onPress={p.onOpenFullDetails} icon={<Wallet size={16} color={bt.dark} />} />
        {p.canEdit !== false ? <Btn label="Edit details" onPress={() => p.onEdit(u)} icon={<Pencil size={15} color="#FFFFFF" />} /> : null}
      </View>
    </Card>
  ) : null;

  const personal = u ? (
    <Card style={{ padding: 22, gap: 18 }}>
      <CardHead icon={<User size={19} color={bt.primary} />} title="Personal and official details" sub="Used for login, payslips and mails" />
      <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 16 }}>
        <Detail style={twoColumn} icon={<User size={16} color={bt.primary} />} label="Full name" value={u.fullName} />
        <Detail style={twoColumn} icon={<IdCard size={16} color={bt.primary} />} label="Employee ID" value={u.empId} />
        <Detail style={twoColumn} icon={<Mail size={16} color={bt.primary} />} label="Official email" value={u.email} />
        <Detail style={twoColumn} icon={<Phone size={16} color={bt.primary} />} label="Mobile number" value={u.mobileNumber} />
        <Detail style={twoColumn} icon={<ShieldCheck size={16} color={bt.primary} />} label="Role" value={roleLabel(u.role)} />
        <Detail style={twoColumn} icon={<Power size={16} color={u.active ? "#1B7A4A" : "#C2352C"} />} label="Account status"
          value={<Text style={{ fontSize: 14, fontWeight: "700", color: u.active ? "#1B7A4A" : "#C2352C", marginTop: 2 }}>{u.active ? "Active · can log in" : "Inactive · cannot log in"}</Text>} />
      </View>
    </Card>
  ) : null;

  const right = (
    <ScrollView style={[{ flex: 1 }, thinScrollbar]} contentContainerStyle={{ paddingBottom: 30, paddingRight: 4 }}>
      {!u ? (
        <Card float style={{ paddingVertical: 56, paddingHorizontal: 24, alignItems: "center" }}>
          <View style={{ width: 60, height: 60, borderRadius: 20, backgroundColor: bt.cardTint, alignItems: "center", justifyContent: "center" }}>
            <Users size={26} color={bt.primary} />
          </View>
          <Txt variant="section" style={{ marginTop: 14 }}>No employee selected</Txt>
          <Txt variant="label" style={{ marginTop: 3 }}>Choose an employee from the list, or add a new one.</Txt>
        </Card>
      ) : (
        <View style={{ width: "100%", maxWidth: 1080, alignSelf: "center", gap: 18 }}>
          {profile}
          {p.canManageWork ? (
            <Tabs
              items={[
                { key: "personal", label: "Personal", icon: User },
                { key: "work", label: "Work settings", icon: Briefcase },
              ]}
              active={p.subTab}
              onChange={(k) => p.onSubTab(k as any)}
            />
          ) : null}
          {p.subTab === "personal" || !p.canManageWork ? personal : <UserConfigPanel empId={u.empId} adminEmpId={p.adminEmpId} isDesktop webDesign />}
        </View>
      )}
    </ScrollView>
  );

  return (
    // nativeID: keeps the company font on this page (webDesktopStyles.web.ts)
    <View nativeID="paycore-themed" style={{ flex: 1, backgroundColor: bt.canvas }}>
      <View style={{ flex: 1, minHeight: 0, width: "100%", maxWidth: PAGE_MAX_WIDTH, marginHorizontal: "auto", paddingHorizontal: 32, paddingTop: 24, paddingBottom: 24 }}>
        {hero}
        <View style={{ flex: 1, minHeight: 0, flexDirection: "row", gap: 20, marginTop: -64, marginHorizontal: 18 }}>
          {list}
          {right}
        </View>
      </View>
      <EmployeeFormDialog form={p.form} />
    </View>
  );
}

function EmployeeFormDialog({ form: fm }: { form: Props["form"] }) {
  const bt = useBrand();
  const f = finish(bt);
  const choices = fm.roleChoices && fm.roleChoices.length ? fm.roleChoices : ROLES;
  return (
    <Modal visible={fm.visible} transparent animationType="fade" onRequestClose={fm.close}>
      <View nativeID="paycore-themed" style={{ flex: 1, alignItems: "center", justifyContent: "center", padding: 24 }}>
        <Pressable accessibilityLabel="Close dialog" onPress={fm.close}
          style={{ position: "absolute", top: 0, right: 0, bottom: 0, left: 0, backgroundColor: alpha(bt.heroDeep, 0.5) }} />
        <View accessibilityRole={"dialog" as any}
          style={[{ width: "100%", maxWidth: 640, maxHeight: "92%", backgroundColor: bt.card, borderRadius: RADIUS.card, overflow: "hidden" }, f.float]}>
          {/* title */}
          <View style={{ flexDirection: "row", alignItems: "center", gap: 14, padding: 22, paddingBottom: 18 }}>
            <LinearGradient colors={[bt.primary, bt.primaryDark]} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }}
              style={[{ width: 48, height: 48, borderRadius: RADIUS.tile, alignItems: "center", justifyContent: "center" }, f.primaryGlow]}>
              {fm.editing ? <Pencil size={20} color="#FFFFFF" /> : <UserPlus size={21} color="#FFFFFF" />}
            </LinearGradient>
            <View style={{ flex: 1 }}>
              <Txt variant="heading">{fm.editing ? "Edit employee" : "Add employee"}</Txt>
              <Txt variant="label" style={{ fontWeight: "500", marginTop: 1 }}>
                {fm.editing ? "Update this employee's official details." : "Create an account for a new employee."}
              </Txt>
            </View>
            <IconBtn label="Close" onPress={fm.close}><X size={18} color={bt.muted} /></IconBtn>
          </View>
          <View style={{ height: 1, backgroundColor: f.hairline }} />

          <ScrollView contentContainerStyle={{ padding: 22, gap: 20 }}>
            <View style={{ gap: 12 }}>
              <Text style={{ fontSize: 11, fontWeight: "700", letterSpacing: 0.7, color: bt.muted }}>OFFICIAL DETAILS</Text>
              <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 16 }}>
                <Input style={twoColumn} label="Employee ID *" value={fm.empId} onChangeText={fm.setEmpId} editable={!fm.editing}
                  placeholder="e.g. EMP-1050" autoCapitalize="characters" leading={<IdCard size={16} color={bt.low} />} />
                <Input style={twoColumn} label="Full name *" value={fm.fullName} onChangeText={fm.setFullName} placeholder="e.g. Alex Sterling"
                  leading={<User size={16} color={bt.low} />} />
                <Input style={twoColumn} label="Official email *" value={fm.email} onChangeText={fm.setEmail} keyboardType="email-address"
                  autoCapitalize="none" placeholder="alex@paycore.io" leading={<Mail size={16} color={bt.low} />} />
                <Input style={twoColumn} label="Mobile number *" value={fm.mobile} onChangeText={fm.setMobile} keyboardType="phone-pad"
                  placeholder="+91 9876543210" leading={<Phone size={16} color={bt.low} />} />
              </View>
            </View>

            <View style={{ gap: 12 }}>
              <Text style={{ fontSize: 11, fontWeight: "700", letterSpacing: 0.7, color: bt.muted }}>SYSTEM ROLE *</Text>
              <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 10 }}>
                {choices.map((r) => {
                  const on = fm.role === r;
                  return (
                    <Pressable key={r} accessibilityRole="radio" accessibilityState={{ selected: on }} accessibilityLabel={roleLabel(r)} onPress={() => fm.setRole(r)}
                      style={(s: any) => ({ flexGrow: 1, flexBasis: 160, padding: 14, borderRadius: 16, borderWidth: 1.5,
                        borderColor: on ? bt.primary : bt.border, backgroundColor: on ? bt.cardTint : s.hovered ? bt.canvas : bt.card })}>
                      <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between" }}>
                        <Text style={{ fontSize: 14, fontWeight: "800", color: on ? bt.primary : bt.dark }}>{roleLabel(r)}</Text>
                        <View style={{ width: 20, height: 20, borderRadius: 10, borderWidth: on ? 0 : 1.5, borderColor: bt.border, backgroundColor: on ? bt.primary : "transparent", alignItems: "center", justifyContent: "center" }}>
                          {on ? <BadgeCheck size={14} color="#FFFFFF" /> : null}
                        </View>
                      </View>
                      <Text style={{ fontSize: 12, fontWeight: "500", color: bt.muted, marginTop: 3 }} numberOfLines={2}>{ROLE_NOTE[r] ?? "Keeps this person's current access"}</Text>
                    </Pressable>
                  );
                })}
              </View>
            </View>

            {fm.editing ? (
              <View style={{ flexDirection: "row", alignItems: "center", gap: 12, padding: 14, borderRadius: 16, backgroundColor: bt.canvas }}>
                <View style={{ width: 38, height: 38, borderRadius: 12, backgroundColor: bt.card, alignItems: "center", justifyContent: "center" }}>
                  <Power size={17} color={fm.active ? "#1B7A4A" : "#C2352C"} />
                </View>
                <View style={{ flex: 1 }}>
                  <Txt variant="strong">Account active</Txt>
                  <Txt variant="caption">{fm.active ? "This employee can log in" : "This employee cannot log in"}</Txt>
                </View>
                <Switch value={fm.active} onValueChange={fm.setActive} accessibilityLabel="Account active"
                  trackColor={{ false: bt.border, true: bt.primary }} thumbColor="#FFFFFF" {...({ activeThumbColor: "#FFFFFF" } as any)} />
              </View>
            ) : null}
          </ScrollView>

          <View style={{ flexDirection: "row", justifyContent: "flex-end", gap: 10, paddingVertical: 16, paddingHorizontal: 22, borderTopWidth: 1, borderTopColor: f.hairline, backgroundColor: bt.canvas }}>
            <Btn label="Cancel" variant="secondary" onPress={fm.close} />
            <Btn label={fm.saving ? "Saving" : fm.editing ? "Save changes" : "Create employee"} onPress={fm.save} busy={fm.saving} />
          </View>
        </View>
      </View>
    </Modal>
  );
}
