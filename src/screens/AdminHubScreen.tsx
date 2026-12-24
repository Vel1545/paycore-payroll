import React, { useState, useEffect } from "react";
import {
  View,
  TouchableOpacity,
  TextInput,
  ScrollView,
  Alert,
  Platform,
  Modal,
  Switch,
  ActivityIndicator,
  useWindowDimensions,
  FlatList,
  Pressable
} from "react-native";
import CrossPlatformDatePicker from "../components/CrossPlatformDatePicker";
import MonthFilter from "../components/MonthFilter";
import UserManagementDesktop from "../components/web/UserManagementDesktop";
import { checkUserForm, cleanMobile, problemsText } from "../utils/requiredFields";
import OverallDashboard, { DashboardHeroControls } from "../components/adminHub/OverallDashboard";
import { LinearGradient } from "expo-linear-gradient";
import { SafeAreaView } from "react-native-safe-area-context";
import { Text } from "../components/ui/AppText";
import ScreenContainer from "../components/ScreenContainer";
import { alpha, useBrand } from "../theme/brandTheme";
import { finish, RADIUS } from "../theme/finish";
import { fontFamilyFor } from "../theme/fonts";
import { useTabBarSpace } from "../hooks/useTabBarSpace";
import {
  Users, ArrowRight, ChevronLeft,
  Search, Navigation, ChevronRight,
  Landmark,  Edit3,
  UserPlus, X, ClipboardList, BarChart3, FileSpreadsheet, ShieldCheck, CalendarDays,
  ChevronDown,CalendarOff, Database, CalendarCheck, Settings
} from "lucide-react-native";
import { BASE_HOST } from "../constants/config";
import { UserSession } from "../services/UserSession";
import { AccessFeature, canEdit, canView, useAccessVersion } from "../services/Access";
import UserConfigPanel from "../components/Userconfigpanel";
import WeekOffApprovalsPanel, { WeekOffHeroTabs, type WeekOffFilter } from "../components/Weekoffapprovalspanel";

interface AdminHubScreenProps {
  navigation: any;
  route?: any;
}

export type RoleType = "EMPLOYEE" | "MANAGER" | "ADMIN";

export interface UserItem {
  id?: number;
  empId: string;
  fullName: string;
  email: string;
  mobileNumber?: string;
  role: RoleType;
  active: boolean;
}

export interface WorkforceMetrics {
  total: number;
  present: number;
  presentPercentage: number;
  od: number;
  odPercentage: number;
  absent: number;
  absentPercentage: number;
  permissionCount: number;
  permissionPercentage: number;
}

// Fallback to ngrok/env if available, otherwise local LAN
const API_BASE_URL = `${BASE_HOST}/api/admin`;
const ATTENDANCE_API_URL = `${BASE_HOST}/api/attendance`;

// Standard headers for ngrok + JSON
const DEFAULT_HEADERS = {
  "Content-Type": "application/json",
  "ngrok-skip-browser-warning": "true",
};

// ==========================================
// NATIVE-COMPATIBLE DROPDOWN SELECTOR (REPLACES <select> & <option>)
// ==========================================
interface DropdownProps {
  label: string;
  selectedValue: string;
  options: { label: string; value: string }[];
  onSelect: (val: string) => void;
  isDesktop: boolean;
}

const NativeDropdown = ({ label, selectedValue, options, onSelect, isDesktop }: DropdownProps) => {
  const [modalVisible, setModalVisible] = useState(false);
  const selectedLabel = options.find((o) => o.value === selectedValue)?.label || selectedValue;

  return (
    <View className="flex-1">
      <Text className="text-[10px] font-black text-brand-muted uppercase tracking-wider mb-1.5">
        {label}
      </Text>
      <TouchableOpacity
        activeOpacity={0.8}
        onPress={() => setModalVisible(true)}
        className="bg-brand-canvas border border-brand-border rounded-2xl px-3.5 py-3 flex-row items-center justify-between"
      >
        <Text style={{ fontSize: 12 }} className="font-bold text-brand-dark" numberOfLines={1}>
          {selectedLabel}
        </Text>
        <ChevronDown size={14} color="#7A76A6" />
      </TouchableOpacity>

      <Modal visible={modalVisible} transparent animationType="fade">
        <TouchableOpacity
          activeOpacity={1}
          onPress={() => setModalVisible(false)}
          className="flex-1 bg-black/40 justify-center items-center p-5"
        >
          <View className="w-full max-w-sm bg-white rounded-3xl p-4 shadow-xl border border-brand-border">
            <View className="flex-row justify-between items-center pb-2 mb-2 border-b border-slate-100">
              <Text className="font-black text-sm text-brand-dark uppercase tracking-wider">
                Select {label}
              </Text>
              <TouchableOpacity onPress={() => setModalVisible(false)}>
                <X size={16} color="#7A76A6" />
              </TouchableOpacity>
            </View>
            <FlatList
              data={options}
              keyExtractor={(item) => item.value}
              renderItem={({ item }) => {
                const isSelected = item.value === selectedValue;
                return (
                  <TouchableOpacity
                    onPress={() => {
                      onSelect(item.value);
                      setModalVisible(false);
                    }}
                    className={`p-3 rounded-xl mb-1 flex-row items-center justify-between ${isSelected ? "bg-brand-cardTint" : "bg-transparent active:bg-slate-50"
                      }`}
                  >
                    <Text className={`font-bold text-sm ${isSelected ? "text-brand-primary" : "text-brand-dark"}`}>
                      {item.label}
                    </Text>
                    {isSelected ? <View className="w-2 h-2 rounded-full bg-brand-primary" /> : null}
                  </TouchableOpacity>
                );
              }}
            />
          </View>
        </TouchableOpacity>
      </Modal>
    </View>
  );
};

// ==========================================
// ADMIN MODULE MENU
// ==========================================
type ModuleKey =
  | "users" | "onboarding" | "policy" | "userReports"
  | "daily" | "monthly" | "weekoff" | "leavePolicy" | "dashboard"
  | "reports" | "backups" | "companySettings";

const MODULE_SECTIONS: {
  key: string;
  title: string;
  /** feature = what the person needs at least VIEW on (Company Settings > Modules & Access) to see the card */
  items: { key: ModuleKey; feature: AccessFeature; title: string; desc: string; color: string; icon: any }[];
}[] = [
  {
    key: "people",
    title: "People",
    items: [
      { key: "users", feature: "EMPLOYEES", title: "Add / Edit User", desc: "Manage directory, salaries & roles", color: "#059669", icon: Users },
      { key: "onboarding", feature: "ONBOARDING", title: "Onboarding", desc: "Generate secure links & review submissions", color: "#4F46E5", icon: UserPlus },
      { key: "policy", feature: "HR_POLICY", title: "Policy Acceptance", desc: "New joiners: welcome mail & signed policies", color: "#7C3AED", icon: ShieldCheck },
      { key: "userReports", feature: "EMPLOYEES", title: "User Reports", desc: "Shift rosters & statutory configs", color: "#C026D3", icon: FileSpreadsheet },
    ],
  },
  {
    key: "attendance",
    title: "Attendance",
    items: [
      { key: "daily", feature: "DAILY_ATTENDANCE", title: "Daily Attendance", desc: "Check-ins, leaves, permissions & penalties for a day", color: "#0D9488", icon: ClipboardList },
      { key: "monthly", feature: "MONTHLY_ATTENDANCE", title: "Monthly Attendance", desc: "Every employee, day by day, with monthly totals", color: "#0891B2", icon: CalendarDays },
      { key: "weekoff", feature: "WEEKOFF_APPROVALS", title: "Week-off Approvals", desc: "Approve or reject flexible week-off requests", color: "#EA580C", icon: CalendarOff },
      { key: "leavePolicy", feature: "LEAVE_POLICY", title: "Leave Policy", desc: "Yearly or cycle leave credit & each employee's balances", color: "#16A34A", icon: CalendarCheck },
      { key: "dashboard", feature: "DAILY_ATTENDANCE", title: "Overall Dashboard", desc: "Real-time attendance metrics & pulse", color: "#2563EB", icon: BarChart3 },
    ],
  },
  {
    key: "data",
    title: "Reports & data",
    items: [
      { key: "reports", feature: "REPORTS", title: "Download Reports", desc: "Export employee master records & audit sheets", color: "#D97706", icon: Landmark },
      { key: "backups", feature: "DATA_BACKUPS", title: "Old Data & Backups", desc: "Location & punch data: backup to S3, then delete", color: "#E11D48", icon: Database },
    ],
  },
  {
    key: "settings",
    title: "Settings",
    items: [
      { key: "companySettings", feature: "COMPANY_SETTINGS", title: "Company Settings", desc: "Modules your company uses & what each role can do", color: "#475569", icon: Settings },
    ],
  },
];

// White card in the company theme: tinted icon tile in the module colour, title, one-line description, arrow.
// Hover / press lifts it and shows the module colour.
const ModuleCard = ({
  width,
  title,
  desc,
  color,
  icon: Icon,
  onPress,
}: {
  width: any;
  title: string;
  desc: string;
  color: string;
  icon: any;
  onPress: () => void;
}) => {
  const bt = useBrand();
  const f = finish(bt);
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={title}
      style={(s: any) => {
        const lit = s.hovered || s.pressed;
        return [
          {
            width,
            backgroundColor: bt.card,
            borderRadius: 20,
            borderWidth: 1,
            borderColor: lit ? alpha(color, 0.4) : f.hairline,
            padding: 18,
            transform: [{ translateY: s.hovered ? -2 : 0 }],
          },
          f.card,
          lit ? { boxShadow: `0 1px 2px ${alpha(bt.heroDeep, 0.05)}, 0 18px 32px -16px ${alpha(color, 0.5)}` } : null,
          Platform.OS === "web" ? ({ transition: "all 160ms ease", cursor: "pointer" } as any) : null,
        ];
      }}
    >
      {(s: any) => {
        const lit = s.hovered || s.pressed;
        return (
          <View style={{ flexDirection: "row", alignItems: "center", gap: 14 }}>
            <LinearGradient
              colors={[alpha(color, 0.18), alpha(color, 0.07)]}
              start={{ x: 0, y: 0 }}
              end={{ x: 1, y: 1 }}
              style={{ width: 48, height: 48, borderRadius: RADIUS.tile, borderWidth: 1, borderColor: alpha(color, 0.18), alignItems: "center", justifyContent: "center" }}
            >
              <Icon size={21} color={color} />
            </LinearGradient>
            <View style={{ flex: 1, minHeight: 44, justifyContent: "center" }}>
              <Text style={{ fontSize: 15, fontWeight: "800", color: bt.dark }} numberOfLines={1}>
                {title}
              </Text>
              <Text style={{ fontSize: 12.5, fontWeight: "500", color: bt.muted, marginTop: 3, lineHeight: 18 }} numberOfLines={2}>
                {desc}
              </Text>
            </View>
            <View
              style={{ width: 32, height: 32, borderRadius: 16, alignItems: "center", justifyContent: "center", backgroundColor: lit ? color : bt.canvas }}
            >
              <ArrowRight size={15} color={lit ? "#FFFFFF" : color} strokeWidth={2.5} />
            </View>
          </View>
        );
      }}
    </Pressable>
  );
};

export default function AdminHubScreen({ navigation, route }: AdminHubScreenProps) {
  const { width } = useWindowDimensions();
  const isDesktop = width >= 1024;
  const isWebDesktop = Platform.OS === "web" && isDesktop;
  const bt = useBrand();
  const f = finish(bt);
  const tabSpace = useTabBarSpace();
  // text boxes in the company font (bold, like the old font-bold class)
  const inputFont = { fontFamily: fontFamilyFor(bt.font, "700"), fontWeight: "normal" as const };
  // Three module cards per row on a wide laptop/PC window
  const moduleCardWidth: any = isWebDesktop && width >= 1280 ? "calc(33.33% - 11px)" : isDesktop ? "48%" : "100%";

  // Admin / Super Admin only (the server checks the role again)
  const sessionRole = String(UserSession.role || "").toUpperCase().replace(/[\s-]+/g, "_");
  // Company Settings > Modules & Access: cards need VIEW, add / edit / holiday buttons need EDIT
  useAccessVersion(); // re-render when the access levels change while this page is open
  const canEditPeople = canEdit("EMPLOYEES");
  const canAnnounceHoliday = canEdit("HOLIDAYS");
  const canManageWork = (sessionRole === "ADMIN" || sessionRole === "SUPER_ADMIN") && canEditPeople;
  const VIEW_FEATURE: Record<"users" | "dashboard" | "weekoff", AccessFeature> = {
    users: "EMPLOYEES", dashboard: "DAILY_ATTENDANCE", weekoff: "WEEKOFF_APPROVALS",
  };

  const [adminView, setAdminView] = useState<"menu" | "users" | "dashboard" | "weekoff">("menu");
  const [moduleQuery, setModuleQuery] = useState("");

  // Opened from the Reports Hub ("Go to") with { view: "weekoff" }: open that panel, then forget the param
  const paramView: string | undefined = route?.params?.view;
  useEffect(() => {
    if (paramView !== "weekoff" && paramView !== "dashboard" && paramView !== "users") return;
    if (!canView(VIEW_FEATURE[paramView])) return;
    setAdminView(paramView);
    navigation?.setParams?.({ view: undefined, tab: undefined, month: undefined, date: undefined });
  }, [paramView, navigation]);

  // Where each module card goes (unchanged destinations)
  const openModule = (key: ModuleKey) => {
    switch (key) {
      case "users": return setAdminView("users");
      case "dashboard": return setAdminView("dashboard");
      case "weekoff": return setAdminView("weekoff");
      case "onboarding": return navigation.navigate("AdminOnboardingSubmissions");
      case "policy": return navigation.navigate("PolicyAcceptanceReport");
      case "backups": return navigation.navigate("DataRetention");
      case "leavePolicy": return navigation.navigate("LeavePolicy");
      case "reports": return navigation.navigate("AdminReports", { initialTab: "reports" });
      case "daily": return navigation.navigate("AttendanceAuditTabs");
      case "monthly": return navigation.navigate("MonthlyAttendance");
      case "userReports": return navigation.navigate("UserDirectory");
      case "companySettings": return navigation.navigate("CompanySettings");
    }
  };

  const [usersList, setUsersList] = useState<UserItem[]>([]);
  const [selectedUserEmpId, setSelectedUserEmpId] = useState<string>("");
  const [userSubTab, setUserSubTab] = useState<"personal" | "work">("personal");
  const [searchQuery, setSearchQuery] = useState("");
  const [loadingUsers, setLoadingUsers] = useState(false);

  const [showUserModal, setShowUserModal] = useState(false);
  const [isEditingUser, setIsEditingUser] = useState(false);
  const [formEmpId, setFormEmpId] = useState("");
  const [formFullName, setFormFullName] = useState("");
  const [formEmail, setFormEmail] = useState("");
  const [formMobile, setFormMobile] = useState("");
  const [formRole, setFormRole] = useState<RoleType>("EMPLOYEE");
  // the role the edited user already has: kept selectable when it is not one of the three choices
  const [formOriginalRole, setFormOriginalRole] = useState("");
  const roleChoices = (["EMPLOYEE", "MANAGER", "ADMIN"] as string[]).concat(
    isEditingUser && formOriginalRole && !["EMPLOYEE", "MANAGER", "ADMIN"].includes(formOriginalRole.toUpperCase()) ? [formOriginalRole] : [],
  );
  const [formActive, setFormActive] = useState(true);
  const [savingUser, setSavingUser] = useState(false);

  // Dashboard Filters & State
  const [dashboardStartDate, setDashboardStartDate] = useState<any>(new Date());
  const [dashboardEndDate, setDashboardEndDate] = useState<any>(new Date());
  const [selectedDashboardDept, setSelectedDashboardDept] = useState("All Departments");
  const [selectedStatusFilter, setSelectedStatusFilter] = useState("ALL");
  const [loadingMetrics, setLoadingMetrics] = useState(false);

  const [workforce, setWorkforce] = useState<WorkforceMetrics>({
    total: 0,
    present: 0,
    presentPercentage: 0,
    od: 0,
    odPercentage: 0,
    absent: 0,
    absentPercentage: 0,
    permissionCount: 0,
    permissionPercentage: 0,
  });

  const departmentOptions = [
    { label: "All Departments", value: "All Departments" },
    { label: "Digital Team", value: "Digital Team" },
    { label: "HR", value: "HR" },
    { label: "Finance", value: "Finance" },
    { label: "Sales", value: "Sales" },
  ];

  const statusOptions = [
    { label: "All", value: "ALL" },
    { label: "Present", value: "PRESENT" },
    { label: "Leave", value: "LEAVE" },
    { label: "Permission", value: "PERMISSION" },
    { label: "On duty", value: "OD" },
    { label: "Absent", value: "ABSENT" },
  ];

  // Real department names (from today's attendance list); the fixed list above is only a fallback
  const [realDepts, setRealDepts] = useState<string[]>([]);
  const [metricsUpdatedAt, setMetricsUpdatedAt] = useState<Date | null>(null);
  const deptOptions = realDepts.length
    ? [{ label: "All", value: "All Departments" }, ...realDepts.map((d) => ({ label: d, value: d }))]
    : departmentOptions.map((o) => (o.value === "All Departments" ? { ...o, label: "All" } : o));

  useEffect(() => {
    if (adminView !== "dashboard" || realDepts.length) return;
    (async () => {
      try {
        const day = formatDateToIso(new Date());
        const res = await fetch(`${ATTENDANCE_API_URL}/audit-summary?fromDate=${day}&toDate=${day}&empId=ALL&department=ALL`, {
          headers: DEFAULT_HEADERS,
        });
        if (!res.ok) return;
        const json = await res.json();
        const names = new Set<string>();
        [...(json.attendanceList || []), ...(json.leaveList || [])].forEach((r: any) => {
          const d = String(r?.department || "").trim();
          if (d) names.add(d);
        });
        if (names.size) setRealDepts([...names].sort((a, b) => a.localeCompare(b)));
      } catch {
        /* keep the fallback list */
      }
    })();
  }, [adminView]);

  const formatDateToIso = (d: any) => {
    if (!d) return new Date().toISOString().split("T")[0];
    if (typeof d === "string") return d.split("T")[0];
    if (d instanceof Date) {
      const year = d.getFullYear();
      const month = String(d.getMonth() + 1).padStart(2, "0");
      const day = String(d.getDate()).padStart(2, "0");
      return `${year}-${month}-${day}`;
    }
    return new Date().toISOString().split("T")[0];
  };

  // week-off view: the tabs sit in the header, the list below
  const [weekOffFilter, setWeekOffFilter] = useState<WeekOffFilter>("PENDING");
  const [weekOffReload, setWeekOffReload] = useState(0);
  const [weekOffCount, setWeekOffCount] = useState<number | null>(null);
  const [weekOffLoading, setWeekOffLoading] = useState(false);

  const metricsSeq = React.useRef(0);
  const fetchWorkforceMetrics = async () => {
    const my = ++metricsSeq.current; // a newer filter's request wins over a slower older one
    try {
      setLoadingMetrics(true);
      const formattedDate = formatDateToIso(dashboardStartDate);
      const queryParams = new URLSearchParams({
        targetDate: formattedDate,
        department: selectedDashboardDept,
        statusFilter: selectedStatusFilter,
      });

      const res = await fetch(`${ATTENDANCE_API_URL}/workforce-summary?${queryParams.toString()}`, {
        headers: DEFAULT_HEADERS,
      });
      if (res.ok) {
        const data = await res.json();
        if (my !== metricsSeq.current) return;
        setWorkforce({
          total: data.total || 0,
          present: data.present || 0,
          presentPercentage: data.presentPercentage || 0,
          od: data.od || 0,
          odPercentage: data.odPercentage || 0,
          absent: data.absent || 0,
          absentPercentage: data.absentPercentage || 0,
          permissionCount: data.permissionCount || 0,
          permissionPercentage: data.permissionPercentage || 0,
        });
        setMetricsUpdatedAt(new Date());
      }
    } catch (e) {
      console.warn("Could not fetch workforce dashboard metrics:", e);
    } finally {
      if (my === metricsSeq.current) setLoadingMetrics(false);
    }
  };

  useEffect(() => {
    if (adminView === "dashboard") {
      fetchWorkforceMetrics();
    }
  }, [adminView, dashboardStartDate, dashboardEndDate, selectedDashboardDept, selectedStatusFilter]);

  const fetchUsersFromDb = async () => {
    try {
      setLoadingUsers(true);
      const res = await fetch(`${API_BASE_URL}/users`, {
        headers: DEFAULT_HEADERS,
      });
      const data = await res.json();
      if (Array.isArray(data) && data.length > 0) {
        setUsersList(data);
        setSelectedUserEmpId((prevId) =>
          data.some((u: UserItem) => u.empId === prevId) ? prevId : data[0].empId
        );
      } else {
        setUsersList([]);
        setSelectedUserEmpId("");
      }
    } catch (e) {
      console.log("Failed to fetch users from database API.");
    } finally {
      setLoadingUsers(false);
    }
  };

  useEffect(() => {
    fetchUsersFromDb();
  }, []);

  const selectedUserObj = usersList.find((u) => u.empId === selectedUserEmpId) || usersList[0];

  const handleOpenAddModal = () => {
    setIsEditingUser(false);
    setFormEmpId("");
    setFormFullName("");
    setFormEmail("");
    setFormMobile("");
    setFormRole("EMPLOYEE");
    setFormOriginalRole("");
    setFormActive(true);
    setShowUserModal(true);
  };

  const handleOpenEditModal = (user: UserItem) => {
    setIsEditingUser(true);
    setFormEmpId(user.empId);
    setFormFullName(user.fullName);
    setFormEmail(user.email);
    setFormMobile(user.mobileNumber || "");
    setFormRole(user.role || "EMPLOYEE");
    setFormOriginalRole(String(user.role || ""));
    setFormActive(user.active ?? true);
    setShowUserModal(true);
  };

  const handleSaveUser = async () => {
    // every mandatory field is checked before anything is sent (src/utils/requiredFields.ts)
    const problems = checkUserForm({
      empId: formEmpId, fullName: formFullName, email: formEmail, mobile: formMobile, role: formRole, creating: !isEditingUser,
      keepRole: isEditingUser ? formOriginalRole : undefined,
    });
    if (problems.length) {
      const msg = problemsText(problems);
      Platform.OS === "web" ? window.alert(msg) : Alert.alert("Required fields", msg);
      return;
    }
    const mobile = cleanMobile(formMobile);   // stored as 10 digits, no spaces

    setSavingUser(true);
    try {
      const url = isEditingUser
        ? `${API_BASE_URL}/users/${formEmpId}`
        : `${API_BASE_URL}/users`;

      const method = isEditingUser ? "PUT" : "POST";
      const payload = isEditingUser
        ? { fullName: formFullName.trim(), email: formEmail.trim(), mobileNumber: mobile, role: formRole, active: formActive }
        : { empId: formEmpId.trim().toUpperCase(), fullName: formFullName.trim(), email: formEmail.trim(), mobileNumber: mobile, role: formRole };

      const res = await fetch(url, {
        method,
        headers: DEFAULT_HEADERS,
        body: JSON.stringify(payload),
      });

      const data = await res.json();
      if (data.success || res.ok) {
        setShowUserModal(false);
        await fetchUsersFromDb();
        if (!isEditingUser) setSelectedUserEmpId(formEmpId.trim().toUpperCase());
        const msg = isEditingUser ? "User updated successfully!" : "New user created successfully!";
        Platform.OS === "web" ? window.alert(msg) : Alert.alert("Success", msg);
      } else {
        const err = data.error || "Failed to save user details.";
        Platform.OS === "web" ? window.alert(err) : Alert.alert("Error", err);
      }
    } catch (e) {
      Alert.alert("Network Error", "Unable to connect to backend server.");
    } finally {
      setSavingUser(false);
    }
  };

  const filteredUsers = usersList.filter(
    (u) =>
      u.fullName?.toLowerCase().includes(searchQuery.toLowerCase()) ||
      u.empId?.toLowerCase().includes(searchQuery.toLowerCase()) ||
      u.role?.toLowerCase().includes(searchQuery.toLowerCase())
  );

  // Laptop/PC website: the Users page has its own layout. Same data and same save functions as below.
  if (isWebDesktop && adminView === "users") {
    return (
      <UserManagementDesktop
        users={filteredUsers}
        allUsersCount={usersList.length}
        loading={loadingUsers}
        search={searchQuery}
        onSearch={setSearchQuery}
        selected={selectedUserObj}
        onSelect={setSelectedUserEmpId}
        subTab={userSubTab}
        onSubTab={setUserSubTab}
        canManageWork={canManageWork}
        canEdit={canEditPeople}
        adminEmpId={String(UserSession.empId || "")}
        onBack={() => setAdminView("menu")}
        onAdd={handleOpenAddModal}
        onEdit={handleOpenEditModal}
        onOpenFullDetails={() => navigation.navigate("UserDirectory", { openEmpId: selectedUserObj?.empId || selectedUserEmpId, edit: true })}
        form={{
          visible: showUserModal,
          editing: isEditingUser,
          saving: savingUser,
          empId: formEmpId,
          fullName: formFullName,
          email: formEmail,
          mobile: formMobile,
          role: formRole,
          roleChoices,
          active: formActive,
          setEmpId: setFormEmpId,
          setFullName: setFormFullName,
          setEmail: setFormEmail,
          setMobile: setFormMobile,
          setRole: setFormRole,
          setActive: setFormActive,
          close: () => setShowUserModal(false),
          save: handleSaveUser,
        }}
      />
    );
  }

  // ---------- look (TL finish, company theme) ----------
  const viewTitle = adminView === "menu" ? "Team Hub" : adminView === "dashboard" ? "Overall dashboard" : adminView === "weekoff" ? "Week-off approvals" : "Users";
  const goBack = () => {
    if (adminView !== "menu") setAdminView("menu");
    else navigation?.canGoBack?.() ? navigation.goBack() : navigation?.navigate("Home");
  };
  const glass = { borderWidth: 1, borderColor: "rgba(255,255,255,0.2)", backgroundColor: "rgba(255,255,255,0.10)" };
  const glassBtn = (s: any) => [
    { height: 44, borderRadius: 14, paddingHorizontal: 14, flexDirection: "row" as const, alignItems: "center" as const, justifyContent: "center" as const, gap: 7 },
    glass,
    s?.hovered ? { backgroundColor: "rgba(255,255,255,0.18)" } : null,
  ];

  const backBtn = (
    <Pressable onPress={goBack} accessibilityRole="button" accessibilityLabel={adminView === "menu" ? "Back" : "Back to Team Hub"}
      style={(s: any) => [...glassBtn(s), { width: isWebDesktop ? 48 : 44, height: isWebDesktop ? 48 : 44, paddingHorizontal: 0 }]}>
      <ChevronLeft size={20} color="#FFFFFF" />
    </Pressable>
  );
  const holidayBtn = canAnnounceHoliday ? (
    <Pressable onPress={() => navigation?.navigate("AdminHolidays")} accessibilityRole="button" accessibilityLabel="Announce holiday"
      style={(s: any) => [...glassBtn(s), !isWebDesktop ? { height: 36, borderRadius: 999, paddingHorizontal: 12, gap: 6 } : null]}>
      <CalendarOff size={isWebDesktop ? 16 : 13} color="#FFFFFF" />
      <Text style={{ fontSize: isWebDesktop ? 13.5 : 11.5, fontWeight: "700", color: "#FFFFFF" }}>{isWebDesktop ? "Announce holiday" : "Holiday"}</Text>
    </Pressable>
  ) : null;
  const rolePill = (
    <View style={{ height: isWebDesktop ? 44 : 36, borderRadius: 999, paddingHorizontal: isWebDesktop ? 14 : 12, flexDirection: "row", alignItems: "center", gap: 6,
      borderWidth: 1, borderColor: "rgba(110,231,183,0.35)", backgroundColor: "rgba(16,185,129,0.18)" }}>
      <ShieldCheck size={isWebDesktop ? 15 : 13} color="#6EE7B7" />
      <Text style={{ fontSize: isWebDesktop ? 12.5 : 11.5, fontWeight: "700", color: "#D1FAE5" }}>Admin role</Text>
    </View>
  );
  const heroTitle = (
    <View style={{ flex: isWebDesktop ? 1 : undefined, minWidth: 0 }}>
      <Text style={{ fontSize: isWebDesktop ? 28 : 24, lineHeight: isWebDesktop ? 34 : 30, fontWeight: "800", letterSpacing: -0.5, color: "#FFFFFF" }} numberOfLines={1}>{viewTitle}</Text>
      {adminView === "menu" ? (
        <Text style={{ fontSize: 13, fontWeight: "500", color: "rgba(255,255,255,0.74)", marginTop: 2 }} numberOfLines={1}>Human capital command center</Text>
      ) : (
        <Pressable onPress={() => setAdminView("menu")} accessibilityRole="link" style={{ flexDirection: "row", alignItems: "center", gap: 2, marginTop: 2, alignSelf: "flex-start" }}>
          <Text style={{ fontSize: 13, fontWeight: "600", color: "rgba(255,255,255,0.78)" }}>Team Hub</Text>
          <ChevronRight size={13} color="rgba(255,255,255,0.6)" />
          <Text style={{ fontSize: 13, fontWeight: "500", color: "rgba(255,255,255,0.6)" }} numberOfLines={1}>{viewTitle}</Text>
        </Pressable>
      )}
    </View>
  );

  // gradient header: full-bleed on the phone, a rounded card on the website.
  // Its bottom padding leaves room for the card that floats over it (menu search, dashboard figures, week-off list).
  const dashboardDay = dashboardStartDate instanceof Date ? dashboardStartDate : new Date(dashboardStartDate);
  const heroPadBottom = isWebDesktop
    ? ({ menu: 92, dashboard: 108, weekoff: 92 } as Record<string, number>)[adminView] ?? 26
    : ({ menu: 80, dashboard: 92, weekoff: 80 } as Record<string, number>)[adminView] ?? 24;
  const heroBox = (
    <LinearGradient
      colors={f.heroGradient}
      locations={[0, 0.55, 1]}
      start={{ x: 0.15, y: 0 }}
      end={{ x: 0.85, y: 1 }}
      style={
        isWebDesktop
          ? { borderRadius: 28, paddingTop: 26, paddingBottom: heroPadBottom, paddingHorizontal: 26, overflow: "hidden" }
          : { paddingTop: 14, paddingBottom: heroPadBottom, paddingHorizontal: 18, borderBottomLeftRadius: 30, borderBottomRightRadius: 30, overflow: "hidden" }
      }
    >
      <LinearGradient pointerEvents="none" colors={[alpha(bt.accent, 0.24), alpha(bt.accent, 0)]} start={{ x: 1, y: 0 }} end={{ x: 0.5, y: 0.8 }}
        style={{ position: "absolute", top: 0, left: 0, right: 0, bottom: 0 }} />
      {isWebDesktop ? (
        <View style={{ flexDirection: "row", flexWrap: "wrap", alignItems: "center", gap: 16 }}>
          <View style={{ flexDirection: "row", alignItems: "center", gap: 16, flex: 1, minWidth: 300 }}>
            {backBtn}
            {heroTitle}
          </View>
          <View style={{ flexDirection: "row", alignItems: "center", gap: 10 }}>
            {holidayBtn}
            {rolePill}
          </View>
        </View>
      ) : (
        <>
          <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
            {backBtn}
            <View style={{ flex: 1 }} />
            {holidayBtn}
            {rolePill}
          </View>
          <View style={{ marginTop: 16 }}>{heroTitle}</View>
        </>
      )}
      {adminView === "dashboard" ? (
        <DashboardHeroControls
          date={dashboardDay}
          onDateChange={(d) => { setDashboardStartDate(d); setDashboardEndDate(d); }}
          loading={loadingMetrics}
          updatedAt={metricsUpdatedAt}
          onRefresh={fetchWorkforceMetrics}
          wide={isWebDesktop}
        />
      ) : null}
      {adminView === "weekoff" ? (
        <WeekOffHeroTabs
          filter={weekOffFilter}
          onFilterChange={(v) => { setWeekOffFilter(v); setWeekOffCount(null); }}
          count={weekOffCount}
          loading={weekOffLoading}
          onRefresh={() => setWeekOffReload((n) => n + 1)}
          wide={isWebDesktop}
        />
      ) : null}
    </LinearGradient>
  );

  // ---------- module menu ----------
  const q = moduleQuery.trim().toLowerCase();
  const sections = MODULE_SECTIONS.map((sec) => ({
    ...sec,
    items: sec.items.filter((m) => canView(m.feature)
      && (!q || m.title.toLowerCase().includes(q) || m.desc.toLowerCase().includes(q))),
  })).filter((sec) => sec.items.length > 0);
  const nothingAllowed = !MODULE_SECTIONS.some((sec) => sec.items.some((m) => canView(m.feature)));
  const moduleCount = MODULE_SECTIONS.reduce((n, sec) => n + sec.items.filter((m) => canView(m.feature)).length, 0);

  // floats over the bottom of the header: heading + module search
  const menuFloat = (
    <View style={[{ marginTop: isWebDesktop ? -66 : -58, marginHorizontal: isWebDesktop ? 18 : 16, padding: isWebDesktop ? 18 : 14, borderRadius: RADIUS.card, backgroundColor: bt.card,
      flexDirection: isDesktop ? "row" : "column", alignItems: isDesktop ? "center" : "stretch", gap: isDesktop ? 16 : 12 }, f.float]}>
      <View style={{ flexDirection: "row", alignItems: "center", gap: 14, flex: isDesktop ? 1 : undefined }}>
        <LinearGradient colors={[bt.primary, bt.primaryDark]} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }}
          style={[{ width: 48, height: 48, borderRadius: RADIUS.tile, alignItems: "center", justifyContent: "center" }, f.primaryGlow]}>
          <Settings size={21} color="#FFFFFF" />
        </LinearGradient>
        <View style={{ flex: 1, minWidth: 0 }}>
          <Text style={{ fontSize: isDesktop ? 18 : 16.5, fontWeight: "800", color: bt.dark, letterSpacing: -0.2 }}>
            Administration{moduleCount ? <Text style={{ fontSize: 13, fontWeight: "700", color: bt.primary }}>  · {moduleCount} modules</Text> : null}
          </Text>
          <Text style={{ fontSize: 12.5, fontWeight: "500", color: bt.muted, marginTop: 2 }} numberOfLines={2}>
            Choose a module to manage people, attendance and company data.
          </Text>
        </View>
      </View>
      <View style={{ width: isDesktop ? 320 : "100%", height: 46, borderRadius: 14, borderWidth: 1, borderColor: bt.border, backgroundColor: bt.canvas, flexDirection: "row", alignItems: "center", paddingHorizontal: 14 }}>
        <Search size={16} color={bt.low} />
        <TextInput
          value={moduleQuery}
          onChangeText={setModuleQuery}
          placeholder="Search modules"
          placeholderTextColor={bt.low}
          style={[{ flex: 1, marginLeft: 9, fontSize: 14, color: bt.dark, fontFamily: fontFamilyFor(bt.font, "600") }, Platform.OS === "web" ? ({ outlineStyle: "none" } as any) : null]}
        />
        {moduleQuery ? (
          <TouchableOpacity onPress={() => setModuleQuery("")} accessibilityLabel="Clear search">
            <X size={15} color={bt.muted} />
          </TouchableOpacity>
        ) : null}
      </View>
    </View>
  );

  const emptyNote = (title: string, text: string) => (
    <View style={[{ paddingVertical: 36, paddingHorizontal: 20, alignItems: "center", borderRadius: RADIUS.card, backgroundColor: bt.card }, f.card]}>
      <View style={{ width: 52, height: 52, borderRadius: 17, backgroundColor: bt.cardTint, alignItems: "center", justifyContent: "center", marginBottom: 12 }}>
        <Search size={21} color={bt.primary} />
      </View>
      <Text style={{ fontSize: 15, fontWeight: "800", color: bt.dark }}>{title}</Text>
      <Text style={{ fontSize: 12.5, fontWeight: "500", color: bt.muted, marginTop: 4, textAlign: "center" }}>{text}</Text>
    </View>
  );

  const content = (
    <>
      {heroBox}
      {adminView === "menu" ? menuFloat : null}

      <View style={{ marginTop: adminView === "menu" ? 26 : adminView === "dashboard" || adminView === "weekoff" ? 0 : 20, paddingHorizontal: isWebDesktop ? 0 : 16 }}>
          {/* MENU VIEW */}
          {adminView === "menu" && (
            <View style={{ gap: 28 }}>
              {nothingAllowed
                ? emptyNote("No admin modules for your role", "Ask your admin to give your role access in Company Settings › Modules & Access.")
                : sections.length === 0
                  ? emptyNote(`No module matches “${moduleQuery.trim()}”`, "Try another word, e.g. attendance, report or user.")
                  : null}

              {sections.map((sec) => (
                <View key={sec.key}>
                  <View style={{ flexDirection: "row", alignItems: "center", gap: 10, marginBottom: 12 }}>
                    <Text style={{ fontSize: 11.5, fontWeight: "800", color: bt.muted, textTransform: "uppercase", letterSpacing: 0.8 }}>{sec.title}</Text>
                    <View style={{ minWidth: 22, paddingHorizontal: 7, height: 20, borderRadius: 10, backgroundColor: bt.cardTint, alignItems: "center", justifyContent: "center" }}>
                      <Text style={{ fontSize: 10.5, fontWeight: "800", color: bt.primary }}>{sec.items.length}</Text>
                    </View>
                    <View style={{ flex: 1, height: 1, backgroundColor: f.hairline }} />
                  </View>
                  <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 16 }}>
                    {sec.items.map((m) => (
                      <ModuleCard
                        key={m.key}
                        width={moduleCardWidth}
                        title={m.title}
                        desc={m.desc}
                        color={m.color}
                        icon={m.icon}
                        onPress={() => openModule(m.key)}
                      />
                    ))}
                  </View>
                </View>
              ))}
            </View>
          )}


          {/* WEEK-OFF APPROVALS VIEW */}
          {adminView === "weekoff" && (
            <View style={{ marginHorizontal: isWebDesktop ? 18 : 0 }}>
              <WeekOffApprovalsPanel
                adminEmpId={String(UserSession.empId || "")}
                isDesktop={isDesktop}
                filter={weekOffFilter}
                reloadKey={weekOffReload}
                onCount={setWeekOffCount}
                onLoading={setWeekOffLoading}
                floatTop={isWebDesktop ? -64 : -58}
              />
            </View>
          )}

          {/* DASHBOARD VIEW */}
          {adminView === "dashboard" && (
            <OverallDashboard
              metrics={workforce}
              loading={loadingMetrics}
              department={selectedDashboardDept}
              departments={deptOptions}
              onDepartmentChange={setSelectedDashboardDept}
              status={selectedStatusFilter}
              statuses={statusOptions}
              onStatusChange={setSelectedStatusFilter}
              navigation={navigation}
              isDesktop={isDesktop}
              floatTop={isWebDesktop ? -80 : -70}
              floatInset={isWebDesktop ? 18 : 0}
            />
          )}
          {/* USERS VIEW */}
          {adminView === "users" && (
            <View style={{ flexDirection: isDesktop ? "row" : "column", gap: 24, alignItems: "flex-start", width: "100%" }}>
              {/* Directory Left Column */}
              <View style={{ width: isDesktop ? 380 : "100%", gap: 14 }}>
                <View className="flex-row items-center gap-2">
                  <View className="flex-1 bg-brand-card border border-brand-border rounded-2xl px-3.5 py-3 flex-row items-center" style={f.card}>
                    <Search size={isDesktop ? 18 : 16} color={bt.muted} />
                    <TextInput
                      value={searchQuery}
                      onChangeText={setSearchQuery}
                      placeholder="Search by Employee ID, Name or Role..."
                      placeholderTextColor={bt.low}
                      style={{ fontSize: isDesktop ? 14 : 12, ...inputFont }}
                      className="flex-1 ml-2 font-semibold text-brand-dark"
                    />
                    {searchQuery ? (
                      <TouchableOpacity onPress={() => setSearchQuery("")}>
                        <X size={isDesktop ? 16 : 14} color={bt.muted} />
                      </TouchableOpacity>
                    ) : null}
                  </View>

                  {canEditPeople && <TouchableOpacity
                    onPress={handleOpenAddModal}
                    className="bg-brand-primary px-4 py-3 rounded-2xl flex-row items-center justify-center active:opacity-90 shadow-xs shrink-0"
                  >
                    <UserPlus size={isDesktop ? 16 : 14} color="#FFFFFF" />
                    <Text style={{ fontSize: isDesktop ? 14 : 12 }} className="text-white font-black ml-1.5">Add</Text>
                  </TouchableOpacity>}
                </View>

                <View className="bg-brand-card rounded-3xl p-4 w-full" style={[{ borderRadius: RADIUS.card }, f.card]}>
                  <View className="flex-row items-center justify-between pb-2.5 mb-2 border-b border-slate-100 px-1">
                    <Text style={{ fontSize: isDesktop ? 13 : 11 }} className="font-black text-brand-dark uppercase tracking-wider">
                      Staff Directory ({filteredUsers.length})
                    </Text>
                    {canEditPeople && <TouchableOpacity onPress={handleOpenAddModal}>
                      <Text style={{ fontSize: isDesktop ? 13 : 11 }} className="font-black text-brand-primary">+ New</Text>
                    </TouchableOpacity>}
                  </View>

                  {loadingUsers ? (
                    <View className="py-6 justify-center items-center flex-row">
                      <ActivityIndicator size="small" color={bt.primary} />
                      <Text style={{ fontSize: isDesktop ? 13 : 11 }} className="text-brand-muted ml-2 font-bold">Loading users...</Text>
                    </View>
                  ) : filteredUsers.length === 0 ? (
                    <View className="py-4 px-2">
                      <Text style={{ fontSize: isDesktop ? 13 : 11 }} className="text-brand-muted font-bold">No employees found.</Text>
                    </View>
                  ) : isDesktop ? (
                    <View style={{ gap: 8, maxHeight: 600 }} className="pr-1">
                      {filteredUsers.map((u) => {
                        const isSelected = selectedUserEmpId === u.empId;
                        return (
                          <TouchableOpacity
                            key={u.empId}
                            onPress={() => setSelectedUserEmpId(u.empId)}
                            className={`p-3.5 rounded-2xl border flex-row items-center justify-between ${isSelected
                                ? "bg-brand-cardTint border-brand-primary"
                                : "bg-brand-canvas border-brand-border"
                              }`}
                          >
                            <View className="flex-row items-center gap-3.5 flex-1 pr-1">
                              <View className={`w-10 h-10 rounded-xl items-center justify-center ${isSelected ? "bg-brand-primary" : "bg-brand-border"}`}>
                                <Text style={{ fontSize: 14 }} className={`font-black ${isSelected ? "text-white" : "text-brand-primary"}`}>
                                  {u.fullName?.charAt(0)?.toUpperCase() || "U"}
                                </Text>
                              </View>
                              <View className="flex-1">
                                <Text style={{ fontSize: 14 }} className="font-bold text-brand-dark" numberOfLines={1}>{u.fullName}</Text>
                                <Text style={{ fontSize: 12 }} className="text-brand-muted mt-0.5" numberOfLines={1}>{u.empId} • {u.role}</Text>
                              </View>
                            </View>
                            <ChevronRight size={16} color={isSelected ? bt.primary : bt.low} />
                          </TouchableOpacity>
                        );
                      })}
                    </View>
                  ) : (
                    <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 8 }}>
                      {filteredUsers.map((u) => {
                        const isSelected = selectedUserEmpId === u.empId;
                        return (
                          <TouchableOpacity
                            key={u.empId}
                            onPress={() => setSelectedUserEmpId(u.empId)}
                            className={`px-3.5 py-2 rounded-xl border flex-row items-center ${isSelected
                                ? "bg-brand-primary border-brand-primary shadow-xs"
                                : "bg-brand-canvas border-brand-border"
                              }`}
                          >
                            <Text style={{ fontSize: 12 }} className={`font-bold ${isSelected ? "text-white" : "text-brand-dark"}`}>
                              {u.fullName?.split(" ")?.[0] || "User"} ({u.role?.substring(0, 3)})
                            </Text>
                          </TouchableOpacity>
                        );
                      })}
                    </ScrollView>
                  )}
                </View>
              </View>

              {/* User Detail Right Column */}
              <View style={{ flex: 1, width: "100%", gap: 16 }}>
                <View className="web:lg:self-start web:lg:w-[380px] flex-row bg-brand-cardTint/70 border border-brand-border p-1.5 rounded-2xl justify-between gap-2">
                  {[
                    { key: "personal", label: "Personal" },
                    ...(canManageWork ? [{ key: "work", label: "Work settings" }] : []),
                  ].map((st) => {
                    const isActive = userSubTab === st.key;
                    return (
                      <TouchableOpacity
                        key={st.key}
                        onPress={() => setUserSubTab(st.key as any)}
                        className={`flex-1 py-3 rounded-xl items-center justify-center ${isActive ? "bg-brand-primary shadow-xs" : ""
                          }`}
                      >
                        <Text style={{ fontSize: isDesktop ? 14 : 12 }} className={`font-black ${isActive ? "text-white" : "text-brand-muted"}`}>
                          {st.label}
                        </Text>
                      </TouchableOpacity>
                    );
                  })}
                </View>

                {userSubTab === "personal" && selectedUserObj ? (
                  <View className="bg-brand-card rounded-3xl p-6 md:p-7 gap-5" style={[{ borderRadius: RADIUS.card }, f.card]}>
                    <View className="flex-row justify-between items-center pb-3 border-b border-slate-100">
                      <View>
                        <Text style={{ fontSize: isDesktop ? 15 : 12 }} className="font-black text-brand-dark uppercase tracking-wider">
                          Personal & Official Master
                        </Text>
                        <Text style={{ fontSize: isDesktop ? 13 : 10 }} className="font-bold text-brand-muted mt-0.5">
                          ID: {selectedUserObj.empId} • Role: {selectedUserObj.role} • Status: {selectedUserObj.active ? "Active" : "Inactive"}
                        </Text>
                      </View>

                      {canEditPeople && <TouchableOpacity
                        onPress={() => handleOpenEditModal(selectedUserObj)}
                        className="w-10 h-10 rounded-xl bg-brand-cardTint border border-brand-primary/20 items-center justify-center active:opacity-80"
                      >
                        <Edit3 size={isDesktop ? 18 : 16} color={bt.primary} />
                      </TouchableOpacity>}
                    </View>

                    <View style={{ flexDirection: isDesktop ? "row" : "column", gap: 16 }}>
                      <View style={{ flex: 1 }}>
                        <Text style={{ fontSize: isDesktop ? 12 : 10 }} className="font-bold text-brand-muted uppercase mb-1.5">Full Name</Text>
                        <TextInput value={selectedUserObj.fullName} editable={false} style={{ fontSize: isDesktop ? 14 : 12, ...inputFont }} className="bg-brand-canvas border border-brand-border rounded-xl p-3.5 font-bold text-brand-dark" />
                      </View>
                      <View style={{ flex: 1 }}>
                        <Text style={{ fontSize: isDesktop ? 12 : 10 }} className="font-bold text-brand-muted uppercase mb-1.5">Employee ID</Text>
                        <TextInput value={selectedUserObj.empId} editable={false} style={{ fontSize: isDesktop ? 14 : 12, ...inputFont }} className="bg-brand-canvas border border-brand-border rounded-xl p-3.5 font-bold text-brand-dark" />
                      </View>
                    </View>

                    <View style={{ flexDirection: isDesktop ? "row" : "column", gap: 16 }}>
                      <View style={{ flex: 1 }}>
                        <Text style={{ fontSize: isDesktop ? 12 : 10 }} className="font-bold text-brand-muted uppercase mb-1.5">Official Email</Text>
                        <TextInput value={selectedUserObj.email} editable={false} style={{ fontSize: isDesktop ? 14 : 12, ...inputFont }} className="bg-brand-canvas border border-brand-border rounded-xl p-3.5 font-bold text-brand-dark" />
                      </View>
                      <View style={{ flex: 1 }}>
                        <Text style={{ fontSize: isDesktop ? 12 : 10 }} className="font-bold text-brand-muted uppercase mb-1.5">Mobile Number</Text>
                        <TextInput value={selectedUserObj.mobileNumber || "Not Provided"} editable={false} style={{ fontSize: isDesktop ? 14 : 12, ...inputFont }} className="bg-brand-canvas border border-brand-border rounded-xl p-3.5 font-bold text-brand-dark" />
                      </View>
                    </View>

                    {canEditPeople && <TouchableOpacity onPress={() => handleOpenEditModal(selectedUserObj)} style={{ width: isDesktop ? 260 : "100%" }} className="bg-brand-primary py-3.5 rounded-xl items-center shadow-xs active:opacity-90">
                      <Text style={{ fontSize: isDesktop ? 13 : 11 }} className="text-white font-black uppercase tracking-wider">Edit & Save Personal Details</Text>
                    </TouchableOpacity>}
                    <TouchableOpacity onPress={() => navigation.navigate("UserDirectory", { openEmpId: selectedUserObj?.empId || selectedUserEmpId, edit: true })} style={{ width: isDesktop ? 260 : "100%" }} className="border border-brand-primary/30 py-3.5 rounded-xl items-center active:opacity-90">
                      <Text style={{ fontSize: isDesktop ? 13 : 11 }} className="text-brand-primary font-black uppercase tracking-wider">Salary, bank & full details</Text>
                    </TouchableOpacity>
                  </View>
                ) : null}

                {userSubTab === "work" && canManageWork && selectedUserObj ? (
                  <UserConfigPanel
                    empId={selectedUserObj.empId}
                    adminEmpId={String(UserSession.empId || "")}
                    isDesktop={isDesktop}
                  />
                ) : null}
              </View>
            </View>
          )}

      </View>
    </>
  );

  return (
    // nativeID: the website's shared stylesheet leaves this page in the company font (see webDesktopStyles.web.ts)
    <View nativeID="paycore-themed" style={{ flex: 1, backgroundColor: bt.canvas }}>
      {isWebDesktop ? (
        <ScreenContainer>{content}</ScreenContainer>
      ) : (
        <SafeAreaView style={{ flex: 1, backgroundColor: bt.primaryDark }} edges={["top"]}>
          <ScrollView
            style={{ flex: 1 }}
            showsVerticalScrollIndicator={false}
            keyboardShouldPersistTaps="handled"
            // the floating tab bar (with the fingerprint button) never covers the last buttons
            contentContainerStyle={{ flexGrow: 1, backgroundColor: bt.canvas, paddingBottom: tabSpace.contentPadding }}
          >
            {content}
          </ScrollView>
        </SafeAreaView>
      )}


      {/* 5. ADD / EDIT EMPLOYEE MODAL */}
      <Modal visible={showUserModal} transparent animationType="fade">
        <View nativeID="paycore-themed" className="flex-1 justify-center items-center p-4" style={{ backgroundColor: alpha(bt.heroDeep, 0.5) }}>
          {/* backdrop behind the card (a sibling, not a parent): a tap inside the form never closes it */}
          <Pressable
            accessibilityLabel="Close dialog"
            onPress={() => setShowUserModal(false)}
            style={{ position: "absolute", top: 0, right: 0, bottom: 0, left: 0 }}
          />
          <View className="w-full max-w-md bg-brand-card rounded-3xl p-5 md:p-6 gap-4" style={[{ borderRadius: RADIUS.card }, f.float]}>
            <View className="flex-row items-center justify-between pb-3 border-b border-slate-100">
              <Text style={{ fontSize: isDesktop ? 18 : 16 }} className="font-black text-brand-dark">
                {isEditingUser ? "Edit Employee Details" : "Add New Employee"}
              </Text>
              <TouchableOpacity onPress={() => setShowUserModal(false)}>
                <X size={18} color={bt.muted} />
              </TouchableOpacity>
            </View>

            <ScrollView className="max-h-96" contentContainerStyle={{ gap: 14 }} showsVerticalScrollIndicator={false}>
              <View>
                <Text style={{ fontSize: isDesktop ? 12 : 10 }} className="font-bold text-brand-muted uppercase mb-1">Employee ID *</Text>
                <TextInput
                  value={formEmpId}
                  onChangeText={setFormEmpId}
                  editable={!isEditingUser}
                  placeholder="e.g. EMP-1050"
                  placeholderTextColor={bt.low}
                  autoCapitalize="characters"
                  style={{ fontSize: isDesktop ? 14 : 12, ...inputFont }}
                  className={`border rounded-xl p-3 font-bold ${isEditingUser
                      ? "bg-slate-100 border-slate-200 text-slate-500"
                      : "bg-brand-canvas border-brand-border text-brand-dark"
                    }`}
                />
              </View>

              <View>
                <Text style={{ fontSize: isDesktop ? 12 : 10 }} className="font-bold text-brand-muted uppercase mb-1">Full Name *</Text>
                <TextInput
                  value={formFullName}
                  onChangeText={setFormFullName}
                  placeholder="e.g. Alex Sterling"
                  placeholderTextColor={bt.low}
                  style={{ fontSize: isDesktop ? 14 : 12, ...inputFont }}
                  className="bg-brand-canvas border border-brand-border rounded-xl p-3 font-bold text-brand-dark"
                />
              </View>

              <View>
                <Text style={{ fontSize: isDesktop ? 12 : 10 }} className="font-bold text-brand-muted uppercase mb-1">Official Email *</Text>
                <TextInput
                  value={formEmail}
                  onChangeText={setFormEmail}
                  keyboardType="email-address"
                  autoCapitalize="none"
                  placeholder="alex@paycore.io"
                  placeholderTextColor={bt.low}
                  style={{ fontSize: isDesktop ? 14 : 12, ...inputFont }}
                  className="bg-brand-canvas border border-brand-border rounded-xl p-3 font-bold text-brand-dark"
                />
              </View>

              <View>
                <Text style={{ fontSize: isDesktop ? 12 : 10 }} className="font-bold text-brand-muted uppercase mb-1">Mobile Number *</Text>
                <TextInput
                  value={formMobile}
                  onChangeText={setFormMobile}
                  keyboardType="phone-pad"
                  placeholder="+91 9876543210"
                  placeholderTextColor={bt.low}
                  style={{ fontSize: isDesktop ? 14 : 12, ...inputFont }}
                  className="bg-brand-canvas border border-brand-border rounded-xl p-3 font-bold text-brand-dark"
                />
              </View>

              <View>
                <Text style={{ fontSize: isDesktop ? 12 : 10 }} className="font-bold text-brand-muted uppercase mb-1">System Role *</Text>
                <View className="flex-row gap-2">
                  {roleChoices.map((r) => {
                    const isSelected = formRole === r;
                    return (
                      <TouchableOpacity
                        key={r}
                        onPress={() => setFormRole(r as RoleType)}
                        className={`flex-1 py-2.5 rounded-xl border items-center ${isSelected
                            ? "bg-brand-primary border-brand-primary"
                            : "bg-brand-canvas border-brand-border"
                          }`}
                      >
                        <Text style={{ fontSize: isDesktop ? 12 : 10 }} className={`font-black ${isSelected ? "text-white" : "text-brand-dark"}`}>
                          {r}
                        </Text>
                      </TouchableOpacity>
                    );
                  })}
                </View>
              </View>

              {isEditingUser && (
                <View className="flex-row items-center justify-between pt-1">
                  <View>
                    <Text style={{ fontSize: isDesktop ? 14 : 12 }} className="font-bold text-brand-dark">Account Status</Text>
                    <Text style={{ fontSize: isDesktop ? 12 : 10 }} className="text-brand-muted">Allow employee system login</Text>
                  </View>
                  <Switch
                    value={formActive}
                    onValueChange={setFormActive}
                    trackColor={{ false: "#CBD5E1", true: bt.primary }}
                  />
                </View>
              )}
            </ScrollView>

            <View className="flex-row gap-2.5 pt-2 border-t border-slate-100">
              <TouchableOpacity
                onPress={() => setShowUserModal(false)}
                className="flex-1 bg-brand-canvas border border-brand-border py-3 rounded-xl items-center active:bg-slate-100"
              >
                <Text style={{ fontSize: isDesktop ? 13 : 11 }} className="font-black text-brand-dark">Cancel</Text>
              </TouchableOpacity>

              <TouchableOpacity
                onPress={handleSaveUser}
                disabled={savingUser}
                className="flex-1 bg-brand-primary py-3 rounded-xl items-center shadow-xs active:opacity-90"
              >
                <Text style={{ fontSize: isDesktop ? 13 : 11 }} className="font-black text-white">
                  {savingUser ? "Saving..." : isEditingUser ? "Save Changes" : "Create Employee"}
                </Text>
              </TouchableOpacity>
            </View>
          </View>
        </View>
      </Modal>

    </View>
  );
}