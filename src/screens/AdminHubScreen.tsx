import React, { useState, useEffect } from "react";
import {
  View,
  Text,
  TouchableOpacity,
  TextInput,
  ScrollView,
  Alert,
  Platform,
  Modal,
  Switch,
  ActivityIndicator,
  useWindowDimensions,
  FlatList
} from "react-native";
import CrossPlatformDatePicker from "../components/CrossPlatformDatePicker";
import MonthFilter from "../components/MonthFilter";
import UserManagementDesktop from "../components/web/UserManagementDesktop";
import { LinearGradient } from "expo-linear-gradient";
import {
  Users, ArrowRight, ChevronLeft,
  Search, Navigation, ChevronRight,
  Landmark,  Edit3,
  UserPlus, X, ClipboardList, BarChart3, FileSpreadsheet, ShieldCheck, CalendarDays,
  ChevronDown,CalendarOff, Database
} from "lucide-react-native";
import { BASE_HOST } from "../constants/config";
import { UserSession } from "../services/UserSession";
import UserConfigPanel from "../components/Userconfigpanel";
import WeekOffApprovalsPanel from "../components/Weekoffapprovalspanel";
import { Badge, Btn, WebPageHeader, ui } from "../components/web/webUi";

interface AdminHubScreenProps {
  navigation: any;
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

export default function AdminHubScreen({ navigation }: AdminHubScreenProps) {
  const { width } = useWindowDimensions();
  const isDesktop = width >= 1024;
  const isWebDesktop = Platform.OS === "web" && isDesktop;
  // Three module cards per row on a wide laptop/PC window
  const moduleCardWidth: any = isWebDesktop && width >= 1280 ? "calc(33.33% - 11px)" : isDesktop ? "48%" : "100%";

  // Admin / Super Admin only (the server checks the role again)
  const sessionRole = String(UserSession.role || "").toUpperCase().replace(/[\s-]+/g, "_");
  const canManageWork = sessionRole === "ADMIN" || sessionRole === "SUPER_ADMIN";

  const [adminView, setAdminView] = useState<"menu" | "users" | "dashboard" | "weekoff">("menu");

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
    { label: "All Status Types", value: "ALL" },
    { label: "Present", value: "PRESENT" },
    { label: "Leave", value: "LEAVE" },
    { label: "Permission", value: "PERMISSION" },
    { label: "On Duty (OD)", value: "OD" },
    { label: "Absent / Unpaid", value: "ABSENT" },
  ];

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

  const fetchWorkforceMetrics = async () => {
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
      }
    } catch (e) {
      console.warn("Could not fetch workforce dashboard metrics:", e);
    } finally {
      setLoadingMetrics(false);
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
    setFormActive(user.active ?? true);
    setShowUserModal(true);
  };

  const handleSaveUser = async () => {
    if (!formFullName.trim() || !formEmail.trim() || (!isEditingUser && !formEmpId.trim())) {
      const msg = "Please enter Employee ID, Full Name, and Official Email.";
      Platform.OS === "web" ? window.alert(msg) : Alert.alert("Required Fields", msg);
      return;
    }

    setSavingUser(true);
    try {
      const url = isEditingUser
        ? `${API_BASE_URL}/users/${formEmpId}`
        : `${API_BASE_URL}/users`;

      const method = isEditingUser ? "PUT" : "POST";
      const payload = isEditingUser
        ? { fullName: formFullName.trim(), email: formEmail.trim(), mobileNumber: formMobile.trim(), role: formRole, active: formActive }
        : { empId: formEmpId.trim().toUpperCase(), fullName: formFullName.trim(), email: formEmail.trim(), mobileNumber: formMobile.trim(), role: formRole };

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

  return (
    <View className="flex-1 bg-[#F4F6F9]">
      <ScrollView
        showsVerticalScrollIndicator={false}
        // phones: extra bottom room so the floating tab bar (with the fingerprint button) never covers the last buttons
        contentContainerStyle={{ flexGrow: 1, paddingBottom: isDesktop ? 120 : 200 }}
        className="flex-1"
      >
        {/* 1. HERO HEADER */}
        {isWebDesktop ? <WebPageHeader title={adminView === "menu" ? "Team Hub" : adminView === "dashboard" ? "Overall dashboard" : adminView === "weekoff" ? "Week-off approvals" : "Users"} subtitle="Human capital command center" onBack={() => { if (adminView !== "menu") { setAdminView("menu"); } else { navigation?.canGoBack?.() ? navigation.goBack() : navigation?.navigate("Home"); } }}><Btn label="Announce holiday" variant="secondary" onPress={() => navigation?.navigate("AdminHolidays")} icon={<CalendarOff size={15} color={ui.color.ink} />} /><Badge label="Admin role" tone="success" /></WebPageHeader> : null}
        {!isWebDesktop && (
        <LinearGradient
          colors={["#4F46E5", "#6366F1", "#818CF8"]}
          start={{ x: 0, y: 0 }}
          end={{ x: 1, y: 1 }}
          style={isWebDesktop ? { paddingTop: 20, paddingBottom: 24, paddingHorizontal: 40 } : { paddingTop: 44, paddingBottom: 36, paddingHorizontal: 24 }}
          className="relative overflow-hidden shadow-xl shadow-indigo-950/25 rounded-b-[36px] mb-6"
        >
          <View className="absolute -top-12 -right-12 w-56 h-56 rounded-full bg-white/10 blur-2xl pointer-events-none" />
          <View className="absolute bottom-0 left-10 w-44 h-44 rounded-full bg-indigo-900/20 blur-2xl pointer-events-none" />

          <View className="max-w-6xl web:lg:max-w-page mx-auto w-full">
            <View className="flex-row items-center justify-between mb-6">
              <TouchableOpacity
                onPress={() => {
                  if (adminView !== "menu") {
                    setAdminView("menu");
                  } else {
                    navigation?.canGoBack?.() ? navigation.goBack() : navigation?.navigate("Home");
                  }
                }}
                style={{ width: 44, height: 44 }}
                className="bg-white/15 border border-white/25 rounded-2xl items-center justify-center active:opacity-80 shadow-xs"
              >
                <ChevronLeft size={20} color="#FFFFFF" />
              </TouchableOpacity>

              <View className="flex-row items-center gap-2">
  <TouchableOpacity
    onPress={() => navigation?.navigate("AdminHolidays")}
    activeOpacity={0.85}
    className="bg-white/15 border border-white/25 px-3.5 py-1.5 rounded-full flex-row items-center gap-1.5 active:opacity-80"
  >
    <CalendarOff size={13} color="#FFFFFF" />
    <Text className="text-[10px] font-black text-white uppercase tracking-wider">Announce Holiday</Text>
  </TouchableOpacity>

  <View className="bg-emerald-500/20 border border-emerald-400/30 px-3.5 py-1.5 rounded-full flex-row items-center gap-1.5">
    <ShieldCheck size={13} color="#34D399" />
    <Text className="text-[10px] font-black text-emerald-200 uppercase tracking-wider">ADMIN ROLE</Text>
  </View>
</View>
            </View>

            <View className="mt-1">
              <Text className="text-2xl md:text-3xl font-black text-white tracking-tight">
                {adminView === "menu" ? "Team Hub" : `Admin • ${adminView.toUpperCase()}`}
              </Text>
              <Text className="text-xs font-bold text-purple-200 mt-1 uppercase tracking-wider">
                Human Capital Command Center
              </Text>
            </View>
          </View>
        </LinearGradient>
        )}

        {adminView !== "menu" && !isWebDesktop && (
          <View className="max-w-6xl web:lg:max-w-page mt-1 mx-auto w-full px-5 md:px-10 mb-4">
            <TouchableOpacity
              onPress={() => setAdminView("menu")}
              className="flex-row items-center gap-2 bg-brand-cardTint px-4 py-2.5 rounded-2xl self-start border border-brand-primary/20 shadow-xs"
            >
              <ChevronLeft size={16} color="#5B4FD1" />
              <Text className="text-xs font-black text-brand-primary uppercase">Back to Admin Hub Menu</Text>
            </TouchableOpacity>
          </View>
        )}

        {/* 2. MAIN CONTAINER BODY */}
        <View className="max-w-6xl web:lg:max-w-page mx-auto w-full px-5 md:px-10 web:lg:mt-6">

          {/* MENU VIEW */}
          {adminView === "menu" && (
            <View className="gap-4">
              <Text style={{ fontSize: isDesktop ? 18 : 16 }} className="font-black text-brand-dark mb-1 mt-5">
                Select an Administration Module
              </Text>

              <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 16 }}>
                {/* Onboarding */}
                <TouchableOpacity
                  onPress={() => navigation.navigate("AdminOnboardingSubmissions")}
                  activeOpacity={0.85}
                  className="overflow-hidden rounded-[24px] border border-indigo-200/80"
                  style={{ width: moduleCardWidth, minHeight: 140 }}
                >
                  <LinearGradient colors={["#F8F7FF", "#EEEDFE", "#E2E0FD"]} style={{ minHeight: 140, padding: 20 }}>
                    <View className="flex-row items-center justify-between">
                      <View className="flex-row items-center gap-3.5 flex-1 pr-3">
                        <View style={{ width: 44, height: 44, borderRadius: 14, backgroundColor: "#EEEDFE", borderWidth: 1, borderColor: "#D4D2FC" }} className="items-center justify-center">
                          <UserPlus size={22} color="#5B4FD1" />
                        </View>
                        <Text style={{ fontSize: isDesktop ? 18 : 16 }} className="font-black text-brand-dark tracking-tight">Onboarding</Text>
                      </View>
                      <View style={{ width: 54, height: 34, borderRadius: 17, backgroundColor: "#4F46E5", alignItems: "center", justifyContent: "center" }}>
                        <ArrowRight size={20} color="#FFFFFF" strokeWidth={3} />
                      </View>
                    </View>
                    <Text style={{ fontSize: isDesktop ? 13 : 11 }} className="font-semibold text-brand-muted mt-3">Generate secure links & review submissions</Text>
                  </LinearGradient>
                </TouchableOpacity>

                {/* Policy acceptance (new joiners) */}
                <TouchableOpacity
                  onPress={() => navigation.navigate("PolicyAcceptanceReport")}
                  activeOpacity={0.85}
                  className="overflow-hidden rounded-[24px] border border-indigo-200/80"
                  style={{ width: moduleCardWidth, minHeight: 140 }}
                >
                  <LinearGradient colors={["#F8F7FF", "#EEEDFE", "#E2E0FD"]} style={{ minHeight: 140, padding: 20 }}>
                    <View className="flex-row items-center justify-between">
                      <View className="flex-row items-center gap-3.5 flex-1 pr-3">
                        <View style={{ width: 44, height: 44, borderRadius: 14, backgroundColor: "#EEEDFE", borderWidth: 1, borderColor: "#D4D2FC" }} className="items-center justify-center">
                          <ShieldCheck size={22} color="#5B4FD1" />
                        </View>
                        <Text style={{ fontSize: isDesktop ? 18 : 16 }} className="font-black text-brand-dark tracking-tight">Policy Acceptance</Text>
                      </View>
                      <View style={{ width: 54, height: 34, borderRadius: 17, backgroundColor: "#4F46E5", alignItems: "center", justifyContent: "center" }}>
                        <ArrowRight size={20} color="#FFFFFF" strokeWidth={3} />
                      </View>
                    </View>
                    <Text style={{ fontSize: isDesktop ? 13 : 11 }} className="font-semibold text-brand-muted mt-3">New joiners: welcome mail & signed policies</Text>
                  </LinearGradient>
                </TouchableOpacity>

                {/* Old data: backup to S3 + delete (location traces, raw punch events) */}
                <TouchableOpacity
                  onPress={() => navigation.navigate("DataRetention")}
                  activeOpacity={0.85}
                  className="overflow-hidden rounded-[24px] border border-rose-200/80"
                  style={{ width: moduleCardWidth, minHeight: 140 }}
                >
                  <LinearGradient colors={["#FFF7F7", "#FFE4E6", "#FECDD3"]} style={{ minHeight: 140, padding: 20 }}>
                    <View className="flex-row items-center justify-between">
                      <View className="flex-row items-center gap-3.5 flex-1 pr-3">
                        <View style={{ width: 44, height: 44, borderRadius: 14, backgroundColor: "#FFE4E6", borderWidth: 1, borderColor: "#FECDD3" }} className="items-center justify-center">
                          <Database size={22} color="#E11D48" />
                        </View>
                        <Text style={{ fontSize: isDesktop ? 18 : 16 }} className="font-black text-brand-dark tracking-tight">Old Data & Backups</Text>
                      </View>
                      <View style={{ width: 54, height: 34, borderRadius: 17, backgroundColor: "#E11D48", alignItems: "center", justifyContent: "center" }}>
                        <ArrowRight size={20} color="#FFFFFF" strokeWidth={3} />
                      </View>
                    </View>
                    <Text style={{ fontSize: isDesktop ? 13 : 11 }} className="font-semibold text-brand-muted mt-3">Location & punch data: backup to S3, then delete</Text>
                  </LinearGradient>
                </TouchableOpacity>

                {/* Users */}
                <TouchableOpacity
                  onPress={() => setAdminView("users")}
                  activeOpacity={0.85}
                  className="overflow-hidden rounded-[24px] border border-emerald-200/80"
                  style={{ width: moduleCardWidth, minHeight: 140 }}
                >
                  <LinearGradient colors={["#ECFDF5", "#D1FAE5", "#A7F3D0"]} style={{ minHeight: 140, padding: 20 }}>
                    <View className="flex-row items-center justify-between">
                      <View className="flex-row items-center gap-3.5 flex-1 pr-3">
                        <View style={{ width: 44, height: 44, borderRadius: 14, backgroundColor: "#D1FAE5", borderWidth: 1, borderColor: "#A7F3D0" }} className="items-center justify-center">
                          <Users size={22} color="#059669" />
                        </View>
                        <Text style={{ fontSize: isDesktop ? 18 : 16 }} className="font-black text-[#064E3B] tracking-tight">Add / Edit User</Text>
                      </View>
                      <View style={{ width: 54, height: 34, borderRadius: 17, backgroundColor: "#059669", alignItems: "center", justifyContent: "center" }}>
                        <ArrowRight size={20} color="#FFFFFF" strokeWidth={3} />
                      </View>
                    </View>
                    <Text style={{ fontSize: isDesktop ? 13 : 11 }} className="font-semibold text-[#047857] mt-3">Manage directory, salaries & roles</Text>
                  </LinearGradient>
                </TouchableOpacity>

                {/* Reports */}
                <TouchableOpacity
                  onPress={() => navigation.navigate("AdminReports", { initialTab: "reports" })}
                  activeOpacity={0.85}
                  className="overflow-hidden rounded-[24px] border border-amber-200/80"
                  style={{ width: moduleCardWidth, minHeight: 140 }}
                >
                  <LinearGradient colors={["#FFFBEB", "#FEF3C7", "#FDE68A"]} style={{ minHeight: 140, padding: 20 }}>
                    <View className="flex-row items-center justify-between">
                      <View className="flex-row items-center gap-3.5 flex-1 pr-3">
                        <View style={{ width: 44, height: 44, borderRadius: 14, backgroundColor: "#FEF3C7", borderWidth: 1, borderColor: "#FCD34D" }} className="items-center justify-center">
                          <Landmark size={22} color="#D97706" />
                        </View>
                        <Text style={{ fontSize: isDesktop ? 18 : 16 }} className="font-black text-[#78350F] tracking-tight">Download Reports</Text>
                      </View>
                      <View style={{ width: 54, height: 34, borderRadius: 17, backgroundColor: "#D97706", alignItems: "center", justifyContent: "center" }}>
                        <ArrowRight size={20} color="#FFFFFF" strokeWidth={3} />
                      </View>
                    </View>
                    <Text style={{ fontSize: isDesktop ? 13 : 11 }} className="font-semibold text-[#92400E] mt-3">Export employee master records & audit sheets</Text>
                  </LinearGradient>
                </TouchableOpacity>

                {/* Dashboard */}
                <TouchableOpacity
                  onPress={() => setAdminView("dashboard")}
                  activeOpacity={0.85}
                  className="overflow-hidden rounded-[24px] border border-blue-200/80"
                  style={{ width: moduleCardWidth, minHeight: 140 }}
                >
                  <LinearGradient colors={["#EFF6FF", "#DBEAFE", "#BFDBFE"]} style={{ minHeight: 140, padding: 20 }}>
                    <View className="flex-row items-center justify-between">
                      <View className="flex-row items-center gap-3.5 flex-1 pr-3">
                        <View style={{ width: 44, height: 44, borderRadius: 14, backgroundColor: "#DBEAFE", borderWidth: 1, borderColor: "#BFDBFE" }} className="items-center justify-center">
                          <BarChart3 size={22} color="#2563EB" />
                        </View>
                        <Text style={{ fontSize: isDesktop ? 18 : 16 }} className="font-black text-[#1E3A8A] tracking-tight">Overall Dashboard</Text>
                      </View>
                      <View style={{ width: 54, height: 34, borderRadius: 17, backgroundColor: "#2563EB", alignItems: "center", justifyContent: "center" }}>
                        <ArrowRight size={20} color="#FFFFFF" strokeWidth={3} />
                      </View>
                    </View>
                    <Text style={{ fontSize: isDesktop ? 13 : 11 }} className="font-semibold text-[#1E40AF] mt-3">Real-time attendance metrics & pulse</Text>
                  </LinearGradient>
                </TouchableOpacity>

                {/* Attendance Audit */}
                <TouchableOpacity
                  onPress={() => navigation.navigate("AttendanceAuditTabs")}
                  activeOpacity={0.85}
                  className="overflow-hidden rounded-[24px] border border-teal-200/80"
                  style={{ width: moduleCardWidth, minHeight: 140 }}
                >
                  <LinearGradient colors={["#F0FDFA", "#CCFBF1", "#99F6E4"]} style={{ minHeight: 140, padding: 20 }}>
                    <View className="flex-row items-center justify-between">
                      <View className="flex-row items-center gap-3.5 flex-1 pr-3">
                        <View style={{ width: 44, height: 44, borderRadius: 14, backgroundColor: "#CCFBF1", borderWidth: 1, borderColor: "#99F6E4" }} className="items-center justify-center">
                          <ClipboardList size={22} color="#0D9488" />
                        </View>
                        <Text style={{ fontSize: isDesktop ? 18 : 16 }} className="font-black text-[#134E4A] tracking-tight">Overall Attendance</Text>
                      </View>
                      <View style={{ width: 54, height: 34, borderRadius: 17, backgroundColor: "#0D9488", alignItems: "center", justifyContent: "center" }}>
                        <ArrowRight size={20} color="#FFFFFF" strokeWidth={3} />
                      </View>
                    </View>
                    <Text style={{ fontSize: isDesktop ? 13 : 11 }} className="font-semibold text-[#115E59] mt-3">Check-in logs, leaves, and permissions</Text>
                  </LinearGradient>
                </TouchableOpacity>

                {/* Monthly Attendance */}
                <TouchableOpacity
                  onPress={() => navigation.navigate("MonthlyAttendance")}
                  activeOpacity={0.85}
                  className="overflow-hidden rounded-[24px] border border-cyan-200/80"
                  style={{ width: moduleCardWidth, minHeight: 140 }}
                >
                  <LinearGradient colors={["#ECFEFF", "#CFFAFE", "#A5F3FC"]} style={{ minHeight: 140, padding: 20 }}>
                    <View className="flex-row items-center justify-between">
                      <View className="flex-row items-center gap-3.5 flex-1 pr-3">
                        <View style={{ width: 44, height: 44, borderRadius: 14, backgroundColor: "#CFFAFE", borderWidth: 1, borderColor: "#A5F3FC" }} className="items-center justify-center">
                          <CalendarDays size={22} color="#0891B2" />
                        </View>
                        <Text style={{ fontSize: isDesktop ? 18 : 16 }} className="font-black text-[#164E63] tracking-tight">Monthly Attendance</Text>
                      </View>
                      <View style={{ width: 54, height: 34, borderRadius: 17, backgroundColor: "#0891B2", alignItems: "center", justifyContent: "center" }}>
                        <ArrowRight size={20} color="#FFFFFF" strokeWidth={3} />
                      </View>
                    </View>
                    <Text style={{ fontSize: isDesktop ? 13 : 11 }} className="font-semibold text-[#155E75] mt-3">Every employee, day by day, with monthly totals</Text>
                  </LinearGradient>
                </TouchableOpacity>

                {/* User Directory */}
                <TouchableOpacity
                  onPress={() => navigation.navigate("UserDirectory")}
                  activeOpacity={0.85}
                  className="overflow-hidden rounded-[24px] border border-purple-200/80"
                  style={{ width: moduleCardWidth, minHeight: 140 }}
                >
                  <LinearGradient colors={["#FAF5FF", "#F3E8FF", "#E9D5FF"]} style={{ minHeight: 140, padding: 20 }}>
                    <View className="flex-row items-center justify-between">
                      <View className="flex-row items-center gap-3.5 flex-1 pr-3">
                        <View style={{ width: 44, height: 44, borderRadius: 14, backgroundColor: "#F3E8FF", borderWidth: 1, borderColor: "#E9D5FF" }} className="items-center justify-center">
                          <FileSpreadsheet size={22} color="#7E22CE" />
                        </View>
                        <Text style={{ fontSize: isDesktop ? 18 : 16 }} className="font-black text-[#581C87] tracking-tight">User Reports</Text>
                      </View>
                      <View style={{ width: 54, height: 34, borderRadius: 17, backgroundColor: "#7E22CE", alignItems: "center", justifyContent: "center" }}>
                        <ArrowRight size={20} color="#FFFFFF" strokeWidth={3} />
                      </View>
                    </View>
                    <Text style={{ fontSize: isDesktop ? 13 : 11 }} className="font-semibold text-[#6B21A8] mt-3">Access shift rosters & statutory configs</Text>
                  </LinearGradient>
                </TouchableOpacity>

                {/* Week-off approvals */}
                <TouchableOpacity
                  onPress={() => setAdminView("weekoff")}
                  activeOpacity={0.85}
                  className="overflow-hidden rounded-[24px] border border-amber-200/80"
                  style={{ width: moduleCardWidth, minHeight: 140 }}
                >
                  <LinearGradient colors={["#FFFBEB", "#FEF3C7", "#FDE68A"]} style={{ minHeight: 140, padding: 20 }}>
                    <View className="flex-row items-center justify-between">
                      <View className="flex-row items-center gap-3.5 flex-1 pr-3">
                        <View style={{ width: 44, height: 44, borderRadius: 14, backgroundColor: "#FEF3C7", borderWidth: 1, borderColor: "#FDE68A" }} className="items-center justify-center">
                          <CalendarOff size={22} color="#D97706" />
                        </View>
                        <Text style={{ fontSize: isDesktop ? 18 : 16 }} className="font-black text-[#78350F] tracking-tight">Week-off Approvals</Text>
                      </View>
                      <View style={{ width: 54, height: 34, borderRadius: 17, backgroundColor: "#D97706", alignItems: "center", justifyContent: "center" }}>
                        <ArrowRight size={20} color="#FFFFFF" strokeWidth={3} />
                      </View>
                    </View>
                    <Text style={{ fontSize: isDesktop ? 13 : 11 }} className="font-semibold text-[#92400E] mt-3">Approve or reject flexible week-off requests</Text>
                  </LinearGradient>
                </TouchableOpacity>
              </View>
            </View>
          )}

          {/* WEEK-OFF APPROVALS VIEW */}
          {adminView === "weekoff" && (
            <WeekOffApprovalsPanel adminEmpId={String(UserSession.empId || "")} isDesktop={isDesktop} />
          )}

          {/* DASHBOARD VIEW */}
          {adminView === "dashboard" && (
            <View className="w-full gap-4">

              {/* FILTER BAR WITH NATIVE DROPDOWNS */}
              <View className="bg-white border border-brand-border rounded-3xl p-4 md:p-5 shadow-xs gap-4">
                <View className="flex-col sm:flex-row sm:items-center sm:justify-between pb-3 border-b border-slate-100 gap-2">
                  <View className="flex-1 pr-1">
                    <Text className="text-xs font-black text-brand-dark uppercase tracking-wider">
                      Dashboard Filter Controls
                    </Text>
                    <Text className="text-[10px] font-semibold text-brand-muted mt-0.5 leading-tight">
                      Select parameters to filter workforce analytics in real-time
                    </Text>
                  </View>

                  <View className="self-start sm:self-auto bg-brand-cardTint px-2.5 py-1 rounded-full border border-brand-primary/20 shrink-0">
                    <Text className="text-[9px] font-black text-brand-primary uppercase">Parametric Engine</Text>
                  </View>
                </View>

                {/* Row 1: Whole month, then Date Pickers */}
                <MonthFilter
                  from={dashboardStartDate}
                  to={dashboardEndDate}
                  onChange={(f, t) => { setDashboardStartDate(f); setDashboardEndDate(t); }}
                />
                <View className="flex-col md:flex-row gap-3">
                  <CrossPlatformDatePicker
                    label="From Date"
                    value={dashboardStartDate}
                    onChange={setDashboardStartDate}
                  />
                  <CrossPlatformDatePicker
                    label="To Date"
                    value={dashboardEndDate}
                    onChange={setDashboardEndDate}
                  />
                </View>

                {/* Row 2: Native Dropdowns (Zero <option> tags) */}
                <View className="flex-col md:flex-row gap-3 pt-1">
                  <NativeDropdown
                    label="Department Filter"
                    selectedValue={selectedDashboardDept}
                    options={departmentOptions}
                    onSelect={setSelectedDashboardDept}
                    isDesktop={isDesktop}
                  />

                  <NativeDropdown
                    label="Leave / Status Type Filter"
                    selectedValue={selectedStatusFilter}
                    options={statusOptions}
                    onSelect={setSelectedStatusFilter}
                    isDesktop={isDesktop}
                  />
                </View>
              </View>

              {/* Real-Time Workforce Attendance */}
              <View className="bg-white border border-brand-border rounded-3xl p-5 md:p-6 shadow-xs gap-4">
                <View className="flex-row items-center justify-between">
                  <Text style={{ fontSize: isDesktop ? 13 : 11 }} className="font-black text-brand-dark uppercase tracking-wider">
                    Real-Time Workforce Attendance ({selectedDashboardDept} • {selectedStatusFilter})
                  </Text>
                  {loadingMetrics ? <ActivityIndicator size="small" color="#5B4FD1" /> : null}
                </View>

                <View className="flex-col sm:flex-row items-center justify-between gap-5">
                  <View className="w-32 h-32 rounded-full border-[10px] border-brand-primary border-t-amber-500 border-r-rose-500 items-center justify-center bg-brand-canvas shadow-inner shrink-0">
                    <Text style={{ fontSize: isDesktop ? 26 : 22 }} className="font-black text-brand-dark">
                      {workforce.total}
                    </Text>
                    <Text style={{ fontSize: isDesktop ? 11 : 9 }} className="font-bold text-brand-muted uppercase">
                      Total Staff
                    </Text>
                  </View>

                  <View className="flex-1 w-full gap-2.5">
                    <View className="flex-row items-center justify-between p-3 rounded-xl bg-brand-canvas border border-brand-border">
                      <View className="flex-row items-center gap-2">
                        <View className="w-3.5 h-3.5 rounded-md bg-brand-primary" />
                        <Text style={{ fontSize: isDesktop ? 14 : 12 }} className="font-bold text-brand-dark">Present</Text>
                      </View>
                      <Text style={{ fontSize: isDesktop ? 14 : 12 }} className="font-black text-brand-primary">
                        {workforce.present} ({workforce.presentPercentage}%)
                      </Text>
                    </View>

                    <View className="flex-row items-center justify-between p-3 rounded-xl bg-brand-canvas border border-brand-border">
                      <View className="flex-row items-center gap-2">
                        <View className="w-3.5 h-3.5 rounded-md bg-amber-500" />
                        <Text style={{ fontSize: isDesktop ? 14 : 12 }} className="font-bold text-brand-dark">On Duty (OD)</Text>
                      </View>
                      <Text style={{ fontSize: isDesktop ? 14 : 12 }} className="font-black text-amber-600">
                        {workforce.od} ({workforce.odPercentage}%)
                      </Text>
                    </View>

                    <View className="flex-row items-center justify-between p-3 rounded-xl bg-brand-canvas border border-brand-border">
                      <View className="flex-row items-center gap-2">
                        <View className="w-3.5 h-3.5 rounded-md bg-[#E4453C]" />
                        <Text style={{ fontSize: isDesktop ? 14 : 12 }} className="font-bold text-brand-dark">Absent / Unpaid</Text>
                      </View>
                      <Text style={{ fontSize: isDesktop ? 14 : 12 }} className="font-black text-[#E4453C]">
                        {workforce.absent} ({workforce.absentPercentage}%)
                      </Text>
                    </View>
                  </View>
                </View>
              </View>

              {/* LIVE FLEET TRACKING ACTION CARD */}
              <View className="bg-white border border-brand-border rounded-3xl p-5 shadow-xs gap-4">
                <View className="flex-row items-center justify-between">
                  <View className="flex-1 pr-2">
                    <View className="flex-row items-center gap-2">
                      <Text style={{ fontSize: isDesktop ? 13 : 11 }} className="font-black text-brand-dark uppercase tracking-wider">
                        Live Fleet & Remote Tracker
                      </Text>
                      <View className="w-2.5 h-2.5 rounded-full bg-emerald-500" />
                    </View>
                    <Text style={{ fontSize: isDesktop ? 12 : 10 }} className="font-semibold text-brand-muted mt-0.5">
                      Live GPS breadcrumbs for on-shift Sales & WFH staff
                    </Text>
                  </View>

                  <View className="bg-emerald-50 border border-emerald-200 px-3 py-1 rounded-full">
                    <Text style={{ fontSize: isDesktop ? 11 : 9 }} className="font-black text-emerald-700 uppercase">
                      Live GPS Active
                    </Text>
                  </View>
                </View>

                <View className="flex-col sm:flex-row items-center justify-between gap-4 p-4 rounded-2xl bg-brand-canvas border border-brand-border">
                  <View className="flex-row items-center gap-3">
                    <View className="w-12 h-12 rounded-2xl bg-brand-primary items-center justify-center shadow-xs">
                      <Navigation size={22} color="#FFFFFF" />
                    </View>
                    <View>
                      <Text style={{ fontSize: isDesktop ? 18 : 16 }} className="font-black text-brand-dark">
                        Field & Remote Workforce
                      </Text>
                      <Text style={{ fontSize: isDesktop ? 12 : 10 }} className="font-semibold text-brand-muted">
                        Real-time location stream & travel paths
                      </Text>
                    </View>
                  </View>

                  <TouchableOpacity
                    activeOpacity={0.85}
                    onPress={() => navigation.navigate("LiveTracking")}
                    className="w-full sm:w-auto bg-brand-primary px-5 py-3 rounded-2xl flex-row items-center justify-center gap-2 shadow-xs"
                  >
                    <Text style={{ fontSize: isDesktop ? 13 : 11 }} className="text-white font-black">
                      Open Live Tracking Fleet
                    </Text>
                    <ChevronRight size={16} color="#FFFFFF" strokeWidth={2.5} />
                  </TouchableOpacity>
                </View>
              </View>

              {/* CARD 2: Active Permissions */}
              <View className="bg-white border border-brand-border rounded-3xl p-5 shadow-xs gap-3">
                <View className="flex-row items-center justify-between">
                  <Text style={{ fontSize: isDesktop ? 13 : 11 }} className="font-black text-brand-dark uppercase tracking-wider">
                    Active Permissions
                  </Text>
                  <View className="bg-[#FEF2D9] border border-amber-300 px-3 py-0.5 rounded-full">
                    <Text style={{ fontSize: isDesktop ? 12 : 10 }} className="font-black text-amber-800">
                      {workforce.permissionCount} Staff
                    </Text>
                  </View>
                </View>

                <View className="bg-white rounded-[24px] p-5 shadow-sm border border-slate-100 mb-4">
                  <View className="flex-row items-center justify-between">
                    <View className="flex-1 pr-3">
                      <Text style={{ fontSize: isDesktop ? 26 : 22 }} className="font-black text-brand-dark">
                        {workforce.permissionPercentage}%
                      </Text>
                      <Text style={{ fontSize: isDesktop ? 13 : 11 }} className="font-semibold text-brand-muted mt-0.5 leading-snug">
                        Of total workforce currently on permission
                      </Text>
                    </View>

                    <TouchableOpacity
                      onPress={() => navigation.navigate("AttendanceAuditTabs")}
                      activeOpacity={0.85}
                      className="bg-brand-primary px-4 py-3 rounded-2xl flex-row items-center justify-center shrink-0 shadow-xs"
                    >
                      <Text style={{ fontSize: isDesktop ? 13 : 11 }} className="text-white font-bold mr-1.5">
                        View Staff List
                      </Text>
                      <ChevronRight size={isDesktop ? 16 : 14} color="#FFFFFF" strokeWidth={2.5} />
                    </TouchableOpacity>
                  </View>
                </View>

              </View>

            </View>
          )}

          {/* USERS VIEW */}
          {adminView === "users" && (
            <View style={{ flexDirection: isDesktop ? "row" : "column", gap: 24, alignItems: "flex-start", width: "100%" }}>
              {/* Directory Left Column */}
              <View style={{ width: isDesktop ? 380 : "100%", gap: 14 }}>
                <View className="flex-row items-center gap-2">
                  <View className="flex-1 bg-white border border-brand-border rounded-2xl px-3.5 py-3 shadow-xs flex-row items-center">
                    <Search size={isDesktop ? 18 : 16} color="#7A76A6" />
                    <TextInput
                      value={searchQuery}
                      onChangeText={setSearchQuery}
                      placeholder="Search by Employee ID, Name or Role..."
                      placeholderTextColor="#A6A2CE"
                      style={{ fontSize: isDesktop ? 14 : 12 }}
                      className="flex-1 ml-2 font-semibold text-brand-dark"
                    />
                    {searchQuery ? (
                      <TouchableOpacity onPress={() => setSearchQuery("")}>
                        <X size={isDesktop ? 16 : 14} color="#7A76A6" />
                      </TouchableOpacity>
                    ) : null}
                  </View>

                  <TouchableOpacity
                    onPress={handleOpenAddModal}
                    className="bg-brand-primary px-4 py-3 rounded-2xl flex-row items-center justify-center active:opacity-90 shadow-xs shrink-0"
                  >
                    <UserPlus size={isDesktop ? 16 : 14} color="#FFFFFF" />
                    <Text style={{ fontSize: isDesktop ? 14 : 12 }} className="text-white font-black ml-1.5">Add</Text>
                  </TouchableOpacity>
                </View>

                <View className="bg-white border border-brand-border rounded-3xl p-4 shadow-xs w-full">
                  <View className="flex-row items-center justify-between pb-2.5 mb-2 border-b border-slate-100 px-1">
                    <Text style={{ fontSize: isDesktop ? 13 : 11 }} className="font-black text-brand-dark uppercase tracking-wider">
                      Staff Directory ({filteredUsers.length})
                    </Text>
                    <TouchableOpacity onPress={handleOpenAddModal}>
                      <Text style={{ fontSize: isDesktop ? 13 : 11 }} className="font-black text-brand-primary">+ New</Text>
                    </TouchableOpacity>
                  </View>

                  {loadingUsers ? (
                    <View className="py-6 justify-center items-center flex-row">
                      <ActivityIndicator size="small" color="#5B4FD1" />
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
                            <ChevronRight size={16} color={isSelected ? "#5B4FD1" : "#A6A2CE"} />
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
                  <View className="bg-white border border-brand-border rounded-3xl p-6 md:p-7 gap-5 shadow-xs">
                    <View className="flex-row justify-between items-center pb-3 border-b border-slate-100">
                      <View>
                        <Text style={{ fontSize: isDesktop ? 15 : 12 }} className="font-black text-brand-dark uppercase tracking-wider">
                          Personal & Official Master
                        </Text>
                        <Text style={{ fontSize: isDesktop ? 13 : 10 }} className="font-bold text-brand-muted mt-0.5">
                          ID: {selectedUserObj.empId} • Role: {selectedUserObj.role} • Status: {selectedUserObj.active ? "Active" : "Inactive"}
                        </Text>
                      </View>

                      <TouchableOpacity
                        onPress={() => handleOpenEditModal(selectedUserObj)}
                        className="w-10 h-10 rounded-xl bg-brand-cardTint border border-brand-primary/20 items-center justify-center active:opacity-80"
                      >
                        <Edit3 size={isDesktop ? 18 : 16} color="#5B4FD1" />
                      </TouchableOpacity>
                    </View>

                    <View style={{ flexDirection: isDesktop ? "row" : "column", gap: 16 }}>
                      <View style={{ flex: 1 }}>
                        <Text style={{ fontSize: isDesktop ? 12 : 10 }} className="font-bold text-brand-muted uppercase mb-1.5">Full Name</Text>
                        <TextInput value={selectedUserObj.fullName} editable={false} style={{ fontSize: isDesktop ? 14 : 12 }} className="bg-brand-canvas border border-brand-border rounded-xl p-3.5 font-bold text-brand-dark" />
                      </View>
                      <View style={{ flex: 1 }}>
                        <Text style={{ fontSize: isDesktop ? 12 : 10 }} className="font-bold text-brand-muted uppercase mb-1.5">Employee ID</Text>
                        <TextInput value={selectedUserObj.empId} editable={false} style={{ fontSize: isDesktop ? 14 : 12 }} className="bg-brand-canvas border border-brand-border rounded-xl p-3.5 font-bold text-brand-dark" />
                      </View>
                    </View>

                    <View style={{ flexDirection: isDesktop ? "row" : "column", gap: 16 }}>
                      <View style={{ flex: 1 }}>
                        <Text style={{ fontSize: isDesktop ? 12 : 10 }} className="font-bold text-brand-muted uppercase mb-1.5">Official Email</Text>
                        <TextInput value={selectedUserObj.email} editable={false} style={{ fontSize: isDesktop ? 14 : 12 }} className="bg-brand-canvas border border-brand-border rounded-xl p-3.5 font-bold text-brand-dark" />
                      </View>
                      <View style={{ flex: 1 }}>
                        <Text style={{ fontSize: isDesktop ? 12 : 10 }} className="font-bold text-brand-muted uppercase mb-1.5">Mobile Number</Text>
                        <TextInput value={selectedUserObj.mobileNumber || "Not Provided"} editable={false} style={{ fontSize: isDesktop ? 14 : 12 }} className="bg-brand-canvas border border-brand-border rounded-xl p-3.5 font-bold text-brand-dark" />
                      </View>
                    </View>

                    <TouchableOpacity onPress={() => handleOpenEditModal(selectedUserObj)} style={{ width: isDesktop ? 260 : "100%" }} className="bg-brand-primary py-3.5 rounded-xl items-center shadow-xs active:opacity-90">
                      <Text style={{ fontSize: isDesktop ? 13 : 11 }} className="text-white font-black uppercase tracking-wider">Edit & Save Personal Details</Text>
                    </TouchableOpacity>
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
      </ScrollView>

      {/* 5. ADD / EDIT EMPLOYEE MODAL */}
      <Modal visible={showUserModal} transparent animationType="fade">
        <TouchableOpacity
          activeOpacity={1}
          onPress={() => setShowUserModal(false)}
          className="flex-1 bg-black/40 justify-center items-center p-4"
        >
          <View className="w-full max-w-md bg-white border border-brand-border rounded-3xl p-5 md:p-6 shadow-xl gap-4">
            <View className="flex-row items-center justify-between pb-3 border-b border-slate-100">
              <Text style={{ fontSize: isDesktop ? 18 : 16 }} className="font-black text-brand-dark">
                {isEditingUser ? "Edit Employee Details" : "Add New Employee"}
              </Text>
              <TouchableOpacity onPress={() => setShowUserModal(false)}>
                <X size={18} color="#7A76A6" />
              </TouchableOpacity>
            </View>

            <ScrollView className="max-h-96 gap-3.5" showsVerticalScrollIndicator={false}>
              <View>
                <Text style={{ fontSize: isDesktop ? 12 : 10 }} className="font-bold text-brand-muted uppercase mb-1">Employee ID</Text>
                <TextInput
                  value={formEmpId}
                  onChangeText={setFormEmpId}
                  editable={!isEditingUser}
                  placeholder="e.g. EMP-1050"
                  placeholderTextColor="#A6A2CE"
                  autoCapitalize="characters"
                  style={{ fontSize: isDesktop ? 14 : 12 }}
                  className={`border rounded-xl p-3 font-bold ${isEditingUser
                      ? "bg-slate-100 border-slate-200 text-slate-500"
                      : "bg-brand-canvas border-brand-border text-brand-dark"
                    }`}
                />
              </View>

              <View>
                <Text style={{ fontSize: isDesktop ? 12 : 10 }} className="font-bold text-brand-muted uppercase mb-1">Full Name</Text>
                <TextInput
                  value={formFullName}
                  onChangeText={setFormFullName}
                  placeholder="e.g. Alex Sterling"
                  placeholderTextColor="#A6A2CE"
                  style={{ fontSize: isDesktop ? 14 : 12 }}
                  className="bg-brand-canvas border border-brand-border rounded-xl p-3 font-bold text-brand-dark"
                />
              </View>

              <View>
                <Text style={{ fontSize: isDesktop ? 12 : 10 }} className="font-bold text-brand-muted uppercase mb-1">Official Email</Text>
                <TextInput
                  value={formEmail}
                  onChangeText={setFormEmail}
                  keyboardType="email-address"
                  autoCapitalize="none"
                  placeholder="alex@paycore.io"
                  placeholderTextColor="#A6A2CE"
                  style={{ fontSize: isDesktop ? 14 : 12 }}
                  className="bg-brand-canvas border border-brand-border rounded-xl p-3 font-bold text-brand-dark"
                />
              </View>

              <View>
                <Text style={{ fontSize: isDesktop ? 12 : 10 }} className="font-bold text-brand-muted uppercase mb-1">Mobile Number</Text>
                <TextInput
                  value={formMobile}
                  onChangeText={setFormMobile}
                  keyboardType="phone-pad"
                  placeholder="+91 9876543210"
                  placeholderTextColor="#A6A2CE"
                  style={{ fontSize: isDesktop ? 14 : 12 }}
                  className="bg-brand-canvas border border-brand-border rounded-xl p-3 font-bold text-brand-dark"
                />
              </View>

              <View>
                <Text style={{ fontSize: isDesktop ? 12 : 10 }} className="font-bold text-brand-muted uppercase mb-1">System Role</Text>
                <View className="flex-row gap-2">
                  {(["EMPLOYEE", "MANAGER", "ADMIN"] as RoleType[]).map((r) => {
                    const isSelected = formRole === r;
                    return (
                      <TouchableOpacity
                        key={r}
                        onPress={() => setFormRole(r)}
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
                    trackColor={{ false: "#CBD5E1", true: "#5B4FD1" }}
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
        </TouchableOpacity>
      </Modal>

    </View>
  );
}