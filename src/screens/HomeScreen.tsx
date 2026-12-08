import React, { useState, useEffect, useMemo,useCallback } from "react";
import { 
  View, 
  Text, 
  TouchableOpacity, 
  Image, 
  ScrollView, 
  useWindowDimensions,
  ActivityIndicator,
  RefreshControl
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { useFocusEffect } from "@react-navigation/native";
import NotificationBell from "../components/Notificationbell";
import BirthdayTodayCard from "../components/BirthdayTodayCard";
import {
  Bell, LogOut, ChevronRight, ArrowUpRight,
  Clock, Calendar as CalendarIcon, Fingerprint,
  User, Users, Cake, Scale, MessageSquare, Receipt,
  ShieldUser, ChevronLeft, AlertCircle, Sparkles,
  ShieldCheck, Mail, FileText, IndianRupee
} from "lucide-react-native";
import { clearActiveSessionOnly } from "../utils/authStorage";
import { LinearGradient } from "expo-linear-gradient";
import { UserSession } from "../services/UserSession";
import { BASE_HOST } from "../constants/config";
import { can } from "../services/Access";
import { useChatUnread } from "../utils/Usechatunread";
import { useResponsive } from "../hooks/useResponsive";

interface HomeScreenProps {
  navigation: any;
  userSession?: { empId: string; isAdmin: boolean };
  onLogout?: () => Promise<void> | void;
}

const API_BASE_URL = `${BASE_HOST}/api/attendance`;

// Module-level in-memory cache
let cachedOverview: any = null;
let lastFetchTimestamp = 0;
let cachedKey = "";

export default function HomeScreen({ navigation, userSession, onLogout }: HomeScreenProps) {
  const { width } = useWindowDimensions();
  const isDesktop = width >= 1024;
  const { isWebDesktop } = useResponsive();

  const isAdmin = userSession?.isAdmin ?? false;
  const empId = userSession?.empId || UserSession.empId || "EMP1042";
  // role-based pages (role comes from UserSession): super admin = admin pages only, sales head = live tracking only
  const allow = (f: Parameters<typeof can>[0]) => can(f, isAdmin);
  const showUserHome = allow("HOME");
  const { total: chatUnread } = useChatUnread(empId, showUserHome);   // number on the Chats icon

  // Dynamic Date Initialization
  const today = useMemo(() => new Date(), []);
  const [currentDate, setCurrentDate] = useState<Date>(new Date(today.getFullYear(), today.getMonth(), 1));
  const [selectedDayNumber, setSelectedDayNumber] = useState<number>(today.getDate());

  // Attendance State
  const [isLoading, setIsLoading] = useState<boolean>(false);
  const [todaySummary, setTodaySummary] = useState({
    checkIn: "--:--",
    checkOut: "--:--",
    totalHours: "00h 00m",
    hasCheckedIn: false,
    isCheckedOut: false,
    shiftStart:"9.00 AM",
    shiftEnd:"6.00 PM"

  });
  const [monthCalendarData, setMonthCalendarData] = useState<Record<string, any>>({});

  const monthNames = [
    "January", "February", "March", "April", "May", "June",
    "July", "August", "September", "October", "November", "December"
  ];
  const dayLabels = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

  // Fetch Attendance Overview
  const fetchAttendanceOverview = async (force = false) => {
    const year = currentDate.getFullYear();
    const month = currentDate.getMonth() + 1;
    const requestKey = `${empId}-${year}-${month}`;
    const now = Date.now();

    if (!force && cachedKey === requestKey && now - lastFetchTimestamp < 300000 && cachedOverview) {
      setTodaySummary(cachedOverview.today);
      setMonthCalendarData(cachedOverview.calendar || {});
      return;
    }

    try {
      setIsLoading(true);
      const res = await fetch(`${API_BASE_URL}/overview?empId=${empId}&year=${year}&month=${month}`, {
        headers: {
          "Content-Type": "application/json",
          "ngrok-skip-browser-warning": "true"
        }
      });
      if (res.ok) {
        const data = await res.json();
        cachedOverview = data;
        cachedKey = requestKey;
        lastFetchTimestamp = Date.now();

        setTodaySummary(data.today || {
          checkIn: "--:--",
          checkOut: "--:--",
          totalHours: "00h 00m",
          hasCheckedIn: false,
          isCheckedOut: false,
          shiftStart: "9.00 AM",
          shiftEnd:"6.00 PM"
        });
        setMonthCalendarData(data.calendar || {});
      }
    } catch (error) {
      console.warn("Could not fetch attendance overview:", error);
    } finally {
      setIsLoading(false);
    }
  };

// Refresh every time the Home tab is shown, and when the month or user changes,
// so a check-in made on the Punch tab appears straight away.
useFocusEffect(
  useCallback(() => {
    fetchAttendanceOverview(true);
  }, [currentDate, empId])
);

// profile photo saved on the server for this employee (404 / error -> initials)
const [photoFailed, setPhotoFailed] = useState(false);
const [photoV, setPhotoV] = useState<number>((UserSession as any).photoVersion || 0);
useFocusEffect(
  useCallback(() => {
    // picks up a photo changed in My Hub when this screen is shown again
    setPhotoV((UserSession as any).photoVersion || 0);
    setPhotoFailed(false);
  }, [])
);
const initials = String(UserSession.name || "").split(/\s+/).filter(Boolean).slice(0, 2).map((w: string) => w[0]).join("").toUpperCase() || "?";

const [isPullRefreshing, setIsPullRefreshing] = useState(false);
const onPullRefresh = async () => {
  setIsPullRefreshing(true);
  await fetchAttendanceOverview(true);
  setIsPullRefreshing(false);
};

  // Month Navigation
  const handlePrevMonth = () => {
    setCurrentDate((prev) => {
      const nextDate = new Date(prev.getFullYear(), prev.getMonth() - 1, 1);
      setSelectedDayNumber(1);
      return nextDate;
    });
  };

  const handleNextMonth = () => {
    setCurrentDate((prev) => {
      const nextDate = new Date(prev.getFullYear(), prev.getMonth() + 1, 1);
      setSelectedDayNumber(1);
      return nextDate;
    });
  };

  // Generate 7-column calendar matrix
  const calendarCells = useMemo(() => {
    const year = currentDate.getFullYear();
    const month = currentDate.getMonth();

    const firstDayIndex = new Date(year, month, 1).getDay();
    const daysInMonth = new Date(year, month + 1, 0).getDate();
    const daysInPrevMonth = new Date(year, month, 0).getDate();

    const cells: { day: number; isCurrentMonth: boolean; dayOfWeek: number; dateString: string }[] = [];

    // Leading days
    for (let i = firstDayIndex - 1; i >= 0; i--) {
      cells.push({
        day: daysInPrevMonth - i,
        isCurrentMonth: false,
        dayOfWeek: cells.length % 7,
        dateString: "",
      });
    }

    // Month days
    for (let i = 1; i <= daysInMonth; i++) {
      const dateString = `${year}-${String(month + 1).padStart(2, "0")}-${String(i).padStart(2, "0")}`;
      cells.push({
        day: i,
        isCurrentMonth: true,
        dayOfWeek: cells.length % 7,
        dateString,
      });
    }

    // Trailing days
    const remaining = (7 - (cells.length % 7)) % 7;
    for (let i = 1; i <= remaining; i++) {
      cells.push({
        day: i,
        isCurrentMonth: false,
        dayOfWeek: cells.length % 7,
        dateString: "",
      });
    }

    return cells;
  }, [currentDate]);

  // Safe selected record calculation
  const { selectedStatus, leaveBadgeText, selectedNote } = useMemo(() => {
    const y = currentDate.getFullYear();
    const m = String(currentDate.getMonth() + 1).padStart(2, "0");
    const d = String(selectedDayNumber ?? 1).padStart(2, "0");
    const key = `${y}-${m}-${d}`;

    const rec = monthCalendarData ? monthCalendarData[key] : undefined;
    const status = typeof rec === "string" ? rec : rec?.status || rec?.attendance_status || "REGULAR";
    const nature = typeof rec === "object" ? rec?.nature : null;
    const badgeText = nature ? `APPROVED LEAVE • ${String(nature).toUpperCase()}` : "APPROVED LEAVE";

    const note = typeof rec === "object" && rec?.note ? String(rec.note) : "";
    return { selectedStatus: status, leaveBadgeText: badgeText, selectedNote: note };
  }, [currentDate, selectedDayNumber, monthCalendarData]);

const handleLogoutPress = async () => {
  cachedOverview = null;
  if (onLogout) {
    // This will invoke handleLogout in App.tsx and re-render to LoginScreen
     onLogout();
  } else {
    await clearActiveSessionOnly();
    navigation?.reset?.({
      index: 0,
      routes: [{ name: "Login" }],
    });
  }
};

  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: "#F4F6F9" }} edges={["top"]}>
      <ScrollView refreshControl={
    <RefreshControl refreshing={isPullRefreshing} onRefresh={onPullRefresh} colors={["#5B4FD1"]} tintColor="#5B4FD1" />
  }
      
        showsVerticalScrollIndicator={false} 
        contentContainerStyle={{ flexGrow: 1, paddingBottom: 120 }}
        style={{ flex: 1 }}
      >
        {/* 1. HERO HEADER */}
        <LinearGradient
          colors={["#4F46E5", "#6366F1", "#818CF8"]}
          start={{ x: 0, y: 0 }}
          end={{ x: 1, y: 1 }}
          style={{
            paddingTop: isWebDesktop ? 24 : 16,
            paddingBottom: isWebDesktop ? 76 : 90,
            paddingHorizontal: isWebDesktop ? 40 : 20,
            borderBottomLeftRadius: 22,
            borderBottomRightRadius: 22
          }}
          className="relative overflow-hidden shadow-xl"
        >
          <View className="absolute -top-10 -right-10 w-52 h-52 rounded-full bg-white/10 blur-2xl pointer-events-none" />
          <View className="absolute bottom-0 left-10 w-44 h-44 rounded-full bg-indigo-900/20 blur-2xl pointer-events-none" />

          {/* Laptop/PC: name and photo on the left, actions on the right, in one short row */}
          <View className="max-w-6xl web:lg:max-w-page mx-auto w-full web:lg:flex-row-reverse web:lg:items-center web:lg:justify-between">
            <View className="flex-row items-center justify-between web:lg:gap-3" style={{ marginBottom: isWebDesktop ? 0 : 8 }}>
              <TouchableOpacity 
                onPress={() => (isAdmin ? navigation.navigate("Approvals") : null)}
                className="w-12 h-12 rounded-2xl bg-white/15 border border-white/25 items-center justify-center relative active:opacity-80 shadow-sm"
              >
              <NotificationBell navigation={navigation} empId={empId} isAdmin={isAdmin} />
                {isAdmin ? (
                  <View className="absolute top-3 right-3 w-2.5 h-2.5 rounded-full bg-rose-400 border border-brand-primary" />
                ) : null}
              </TouchableOpacity>

              <TouchableOpacity
                testID="home-logout"
                accessibilityLabel="Log out"
                onPress={handleLogoutPress}
                className="w-12 h-12 rounded-2xl bg-white/15 border border-white/25 items-center justify-center active:opacity-80 shadow-sm"
              >
                <LogOut size={18} color="#FFD1D1" />
              </TouchableOpacity>
            </View>

            <View className="items-center justify-center web:lg:flex-row web:lg:gap-4" style={{ marginTop: 0, marginBottom: isWebDesktop ? 0 : 16 }}>
              <View className="relative" style={{ marginBottom: isWebDesktop ? 0 : 12 }}>
                <View className="w-24 h-24 web:lg:w-16 web:lg:h-16 rounded-full bg-indigo-900/40 border-2 border-white/60 items-center justify-center shadow-xl overflow-hidden">
                  {!photoFailed ? (
                    <Image
                      source={{ uri: `${BASE_HOST}/api/profile/${encodeURIComponent(empId)}/photo?v=${photoV}` }}
                      onError={() => setPhotoFailed(true)}
                      className="w-full h-full"
                      resizeMode="cover"
                    />
                  ) : (
                    <Text className="text-3xl font-black text-white">{initials}</Text>
                  )}
                </View>
                <View className="absolute -inset-1 rounded-full border border-white/30 pointer-events-none" />
              </View>

              <View>
                <Text className="text-xl md:text-2xl font-black text-white tracking-tight text-center web:lg:text-left">
                  {UserSession.name? UserSession.name:"Employee"}
                </Text>
                <Text className="text-xs font-bold text-purple-200 uppercase tracking-widest text-center web:lg:text-left" style={{ marginTop: 5 }}>
                  {UserSession.designation?UserSession.designation:"Employee"}
                </Text>
              </View>
            </View>
          </View>
        </LinearGradient>

        {/* 2. BODY CONTENT */}
        <View className="max-w-6xl web:lg:max-w-page mx-auto w-full px-5 md:px-10">
          
          {/* Today Attendance Floating Card (employee / admin only) */}
          {allow("ATTENDANCE") ? (
            <View 
              className="bg-white rounded-[18px] p-5 md:p-6 shadow-2xl border border-slate-100 z-10"
              style={{ marginTop: -60, marginBottom: 40 }}
            >
              <View className="flex-row justify-between items-center mb-4">
                <View className="flex-row items-center gap-2.5">
                  <View className="w-9 h-9 rounded-xl bg-brand-cardTint items-center justify-center">
                    <Clock size={18} color="#5B4FD1" />
                  </View>
                  <Text className="text-sm md:text-base font-black text-brand-dark">Today Attendance Status</Text>
                </View>
                <View className="bg-brand-cardTint px-3.5 py-1 rounded-full border border-brand-primary/10">
                  <Text className="text-[10px] font-black text-brand-primary uppercase tracking-wider">
                    ID #{empId.replace(/[^0-9]/g, "")}
                  </Text>
                </View>
              </View>

              <View className="flex-row justify-between items-stretch gap-2 pt-2">
                <View className="flex-1 bg-white border border-slate-200 rounded-2xl py-3 px-0.5 items-center justify-center shadow-sm">
                  <Text className="text-sm md:text-xl font-black text-brand-dark" numberOfLines={1} adjustsFontSizeToFit>
                    {todaySummary.checkIn}
                  </Text>
                  <Text className="text-[9px] font-bold text-brand-muted mt-1 tracking-wide uppercase">
                    CHECK-IN
                  </Text>
                </View>

                <View className="flex-1 bg-white border border-slate-200 rounded-2xl py-3 px-0.5 items-center justify-center shadow-sm">
                  <Text className="text-sm md:text-xl font-black text-brand-dark" numberOfLines={1} adjustsFontSizeToFit>
                    {todaySummary.checkOut}
                  </Text>
                  <Text className="text-[9px] font-bold text-brand-muted mt-1 tracking-wide uppercase">
                    CHECK-OUT
                  </Text>
                </View>

                <View className="flex-1 bg-emerald-50 border border-emerald-200/90 rounded-2xl py-3 px-0.5 items-center justify-center shadow-sm">
                  <Text className="text-sm md:text-xl font-black text-emerald-700" numberOfLines={1} adjustsFontSizeToFit>
                    {todaySummary.totalHours}
                  </Text>
                  <Text className="text-[9px] font-bold text-emerald-800 mt-1 tracking-wide uppercase">
                    TOTAL HOURS
                  </Text>
                </View>
              </View>
            </View>
          ) : null}

          {/* 3. 4-CARD SERVICE GRID */}
          <View className="mb-10" style={allow("ATTENDANCE") ? undefined : { marginTop: -60 }}>
            <View className="flex-row justify-between items-center mb-3 px-1">
              <Text className="text-xs md:text-sm font-black text-brand-dark uppercase tracking-wider">
                Please Choose Services
              </Text>
              <Text className="text-xs font-black text-brand-primary uppercase tracking-widest">
                Quick Actions
              </Text>
            </View>

            <View className="flex-row flex-wrap justify-between gap-3">
              {/* Requests */}
              {(allow("LEAVE_APPROVALS") || allow("APPLY")) ? (
                <TouchableOpacity 
                  onPress={() => navigation.navigate("Approvals")}
                  activeOpacity={0.85}
                  className="overflow-hidden rounded-[22px] border border-emerald-100"
                  style={{ 
                    minHeight: 150, 
                    width: isDesktop ? "23.5%" : "48%",
                    elevation: 3
                  }}
                >
                  <LinearGradient
                    colors={["#FFFFFF", "#ECFDF5", "#D1FAE5"]}
                    start={{ x: 0, y: 0 }}
                    end={{ x: 1, y: 1 }}
                    style={{ minHeight: 150, padding: 16 }}
                    className="items-start justify-between relative rounded-[22px] overflow-hidden"
                  >
                    <View className="absolute -bottom-4 -right-3 items-center justify-center opacity-[0.14] pointer-events-none">
                      <Mail size={100} color="#059669" />
                    </View>
                    <View 
                      className="items-center justify-center pointer-events-none"
                      style={{ width: 40, height: 40, borderRadius: 20, backgroundColor: "#059669" }}
                    >
                      <Mail size={20} color="#FFFFFF" />
                    </View>
                    <View 
                      className="absolute bg-emerald-500/15 rounded-full border border-emerald-500/25" 
                      style={{ top: 14, right: 14, paddingHorizontal: 10, paddingVertical: 4, maxWidth: 84 }}
                    >
                      <Text className="text-[9px] font-black text-emerald-700 uppercase tracking-wider text-center" numberOfLines={1}>
                        {isAdmin ? "04 Active" : "100"}
                      </Text>
                    </View>
                    <View style={{ marginTop: 20 }}>
                      <Text className="text-base font-black text-brand-dark tracking-wide">Requests</Text>
                      <Text className="text-[11px] font-semibold text-emerald-700/80" style={{ marginTop: 3 }}>
                        Manage requests
                      </Text>
                    </View>
                  </LinearGradient>
                </TouchableOpacity>
              ) : null}

              {/* Leaves */}
              {allow("APPLY") ? (
                <TouchableOpacity 
                  onPress={() => navigation.navigate("Apply", { tab: "leave" })}
                  activeOpacity={0.85}
                  className="overflow-hidden rounded-[22px] border border-rose-100"
                  style={{ 
                    minHeight: 150, 
                    width: isDesktop ? "23.5%" : "48%",
                    elevation: 3
                  }}
                >
                  <LinearGradient
                    colors={["#FFFFFF", "#FFF1F2", "#FFE4E6"]}
                    start={{ x: 0, y: 0 }}
                    end={{ x: 1, y: 1 }}
                    style={{ minHeight: 150, padding: 16 }}
                    className="items-start justify-between relative rounded-[22px] overflow-hidden"
                  >
                    <View className="absolute -bottom-4 -right-3 items-center justify-center opacity-[0.14] pointer-events-none">
                      <CalendarIcon size={100} color="#E11D48" />
                    </View>
                    <View 
                      className="items-center justify-center pointer-events-none"
                      style={{ width: 40, height: 40, borderRadius: 20, backgroundColor: "#E11D48" }}
                    >
                      <CalendarIcon size={20} color="#FFFFFF" />
                    </View>
                    <View 
                      className="absolute bg-rose-500/15 rounded-full border border-rose-500/25" 
                      style={{ top: 14, right: 14, paddingHorizontal: 10, paddingVertical: 4, maxWidth: 84 }}
                    >
                      <Text className="text-[9px] font-black text-rose-700 uppercase tracking-wider text-center" numberOfLines={1}>
                        12 Left
                      </Text>
                    </View>
                    <View style={{ marginTop: 20 }}>
                      <Text className="text-base font-black text-brand-dark tracking-wide">Leaves</Text>
                      <Text className="text-[11px] font-semibold text-rose-700/80" style={{ marginTop: 3 }}>
                        Apply & track
                      </Text>
                    </View>
                  </LinearGradient>
                </TouchableOpacity>
              ) : null}

              {/* Pay Slip */}
              {(allow("PAYSLIP") || allow("SALARY_VIEW")) ? (
                <TouchableOpacity 
                     onPress={() => navigation.navigate(isAdmin || allow("SALARY_VIEW") ? "SalaryView" : "MyHub", { initialTab: "payslip" })}
                  activeOpacity={0.85}
                  className="overflow-hidden rounded-[22px] border border-amber-100"
                  style={{ 
                    minHeight: 150, 
                    width: isDesktop ? "23.5%" : "48%",
                    elevation: 3
                  }}
                >
                  <LinearGradient
                    colors={["#FFFFFF", "#FFF7E6", "#FEF0CC"]}
                    start={{ x: 0, y: 0 }}
                    end={{ x: 1, y: 1 }}
                    style={{ minHeight: 150, padding: 16 }}
                    className="items-start justify-between relative rounded-[22px] overflow-hidden"
                  >
                    <View className="absolute -bottom-4 -right-3 items-center justify-center opacity-[0.14] pointer-events-none">
                      <IndianRupee size={100} color="#D97706" />
                    </View>
                    <View 
                      className="items-center justify-center pointer-events-none"
                      style={{ width: 40, height: 40, borderRadius: 20, backgroundColor: "#D97706" }}
                    >
                      <IndianRupee size={20} color="#FFFFFF" />
                    </View>
                    <View 
                      className="absolute bg-amber-500/15 rounded-full border border-amber-500/25" 
                      style={{ top: 14, right: 14, paddingHorizontal: 10, paddingVertical: 4, maxWidth: 84 }}
                    >
                      <Text className="text-[9px] font-black text-amber-700 uppercase tracking-wider text-center" numberOfLines={1}>
                        Available
                      </Text>
                    </View>
                    <View style={{ marginTop: 20 }}>
                      <Text className="text-base font-black text-brand-dark tracking-wide">Pay Slip</Text>
                      <Text className="text-[11px] font-semibold text-amber-700/80" style={{ marginTop: 3 }}>
                        View & download
                      </Text>
                    </View>
                  </LinearGradient>
                </TouchableOpacity>
              ) : null}

              {/* Punch Entry */}
              {allow("ATTENDANCE") ? (
                <TouchableOpacity 
                  onPress={() => navigation.navigate("PunchClock")}
                  activeOpacity={0.85}
                  className="overflow-hidden rounded-[22px] border border-indigo-100"
                  style={{ 
                    minHeight: 150, 
                    width: isDesktop ? "23.5%" : "48%",
                    elevation: 3
                  }}
                >
                  <LinearGradient
                    colors={["#FFFFFF", "#F5F3FF", "#EDE9FE"]}
                    start={{ x: 0, y: 0 }}
                    end={{ x: 1, y: 1 }}
                    style={{ minHeight: 150, padding: 16 }}
                    className="items-start justify-between relative rounded-[22px] overflow-hidden"
                  >
                    <View className="absolute -bottom-4 -right-3 items-center justify-center opacity-[0.14] pointer-events-none">
                      <Fingerprint size={100} color="#5B4FD1" />
                    </View>
                    <View 
                      className="items-center justify-center pointer-events-none"
                      style={{ width: 40, height: 40, borderRadius: 20, backgroundColor: "#5B4FD1" }}
                    >
                      <Fingerprint size={20} color="#FFFFFF" />
                    </View>
                    <View 
                      className="absolute bg-indigo-500/15 rounded-full border border-indigo-500/25" 
                      style={{ top: 14, right: 14, paddingHorizontal: 10, paddingVertical: 4, maxWidth: 84 }}
                    >
                      <Text className="text-[9px] font-black text-brand-primary uppercase tracking-wider text-center" numberOfLines={1}>
                        In-Office
                      </Text>
                    </View>
                    <View style={{ marginTop: 20 }}>
                      <Text className="text-base font-black text-brand-dark tracking-wide">Punch Entry</Text>
                      <Text className="text-[11px] font-semibold text-indigo-700/80" style={{ marginTop: 3 }}>
                        Time & attendance
                      </Text>
                    </View>
                  </LinearGradient>
                </TouchableOpacity>
              ) : null}

              {/* Admin Hub */}
              {isAdmin && allow("LEAVE_APPROVALS") ? (
                <TouchableOpacity 
                  onPress={() => navigation.navigate("AdminHub")}
                  activeOpacity={0.85}
                  className="overflow-hidden rounded-[22px] border border-indigo-200"
                  style={{ 
                    minHeight: 150, 
                    width: isDesktop ? "23.5%" : "48%",
                    elevation: 3
                  }}
                >
                  <LinearGradient
                    colors={["#FFFFFF", "#F5F3FF", "#EDE9FE"]}
                    start={{ x: 0, y: 0 }}
                    end={{ x: 1, y: 1 }}
                    style={{ minHeight: 150, padding: 16 }}
                    className="items-start justify-between relative rounded-[22px] overflow-hidden"
                  >
                    <View className="absolute -bottom-4 -right-3 items-center justify-center opacity-[0.14] pointer-events-none">
                      <ShieldUser size={100} color="#5B4FD1" />
                    </View>
                    <View 
                      className="items-center justify-center pointer-events-none"
                      style={{ width: 40, height: 40, borderRadius: 20, backgroundColor: "#5B4FD1" }}
                    >
                      <ShieldUser size={20} color="#FFFFFF" />
                    </View>
                    <View 
                      className="absolute bg-indigo-500/15 rounded-full border border-indigo-500/25" 
                      style={{ top: 14, right: 14, paddingHorizontal: 10, paddingVertical: 4, maxWidth: 84 }}
                    >
                      <Text className="text-[9px] font-black text-brand-primary uppercase tracking-wider text-center" numberOfLines={1}>
                        Secure
                      </Text>
                    </View>
                    <View style={{ marginTop: 20 }}>
                      <Text className="text-base font-black text-brand-dark tracking-wide">Admin Hub</Text>
                      <Text className="text-[11px] font-semibold text-indigo-700/80" style={{ marginTop: 3 }}>
                        Command Center
                      </Text>
                    </View>
                  </LinearGradient>
                </TouchableOpacity>
              ) : null}

              {/* Live Tracking: sales head / account head (admins reach it from Admin Hub) */}
              {allow("LIVE_TRACKING") && !allow("LEAVE_APPROVALS") ? (
                <TouchableOpacity
                  onPress={() => navigation.navigate("LiveTracking")}
                  activeOpacity={0.85}
                  className="overflow-hidden rounded-[22px] border border-sky-100"
                  style={{ minHeight: 150, width: isDesktop ? "23.5%" : "48%", elevation: 3 }}
                >
                  <LinearGradient
                    colors={["#FFFFFF", "#F0F9FF", "#E0F2FE"]}
                    start={{ x: 0, y: 0 }}
                    end={{ x: 1, y: 1 }}
                    style={{ minHeight: 150, padding: 16 }}
                    className="items-start justify-between relative rounded-[22px] overflow-hidden"
                  >
                    <View style={{ width: 40, height: 40, borderRadius: 20, backgroundColor: "#0284C7" }} className="items-center justify-center">
                      <Users size={20} color="#FFFFFF" />
                    </View>
                    <View style={{ marginTop: 20 }}>
                      <Text className="text-base font-black text-brand-dark tracking-wide">Live Tracking</Text>
                      <Text className="text-[11px] font-semibold text-sky-700/80" style={{ marginTop: 3 }}>Team locations</Text>
                    </View>
                  </LinearGradient>
                </TouchableOpacity>
              ) : null}

              {/* Monthly Attendance: people given the page in user_roles without Admin Hub (admins reach it from Admin Hub) */}
              {allow("MONTHLY_ATTENDANCE") && !allow("LEAVE_APPROVALS") ? (
                <TouchableOpacity
                  onPress={() => navigation.navigate("MonthlyAttendance")}
                  activeOpacity={0.85}
                  className="overflow-hidden rounded-[22px] border border-cyan-100"
                  style={{ minHeight: 150, width: isDesktop ? "23.5%" : "48%", elevation: 3 }}
                >
                  <LinearGradient
                    colors={["#FFFFFF", "#ECFEFF", "#CFFAFE"]}
                    start={{ x: 0, y: 0 }}
                    end={{ x: 1, y: 1 }}
                    style={{ minHeight: 150, padding: 16 }}
                    className="items-start justify-between relative rounded-[22px] overflow-hidden"
                  >
                    <View style={{ width: 40, height: 40, borderRadius: 20, backgroundColor: "#0891B2" }} className="items-center justify-center">
                      <CalendarIcon size={20} color="#FFFFFF" />
                    </View>
                    <View style={{ marginTop: 20 }}>
                      <Text className="text-base font-black text-brand-dark tracking-wide">Monthly Attendance</Text>
                      <Text className="text-[11px] font-semibold text-cyan-700/80" style={{ marginTop: 3 }}>Team, day by day</Text>
                    </View>
                  </LinearGradient>
                </TouchableOpacity>
              ) : null}
            </View>
          </View>

          {/* Today's birthdays (hidden when there are none) */}
          <BirthdayTodayCard empId={empId} onOpen={() => navigation.navigate("Celebrations")} />

          {/* 4. CALENDAR MATRIX */}
          {allow("ATTENDANCE") ? (
          <View className="bg-white rounded-[32px] border border-slate-100 shadow-xl overflow-hidden mb-10">
            {/* Header: Month Selector */}
            <View className="flex-row items-center justify-between px-6 py-4 border-b border-slate-100 bg-slate-50/50">
              <View className="flex-row items-center gap-3">
                <Text className="text-base md:text-lg font-black text-brand-dark">
                  {monthNames[currentDate.getMonth()]} {currentDate.getFullYear()}
                </Text>
                {currentDate.getMonth() === today.getMonth() && currentDate.getFullYear() === today.getFullYear() ? (
                  <View className="bg-emerald-100 px-3 py-0.5 rounded-full">
                    <Text className="text-[9px] font-black text-emerald-800 uppercase tracking-widest">Live</Text>
                  </View>
                ) : null}
              </View>

              <View className="flex-row items-center gap-1.5 bg-white border border-slate-200 rounded-2xl p-1 shadow-xs">
                <TouchableOpacity 
                  onPress={handlePrevMonth}
                  className="w-8 h-8 rounded-xl items-center justify-center active:bg-slate-100"
                >
                  <ChevronLeft size={16} color="#1F1B3D" />
                </TouchableOpacity>
                <TouchableOpacity 
                  onPress={handleNextMonth}
                  className="w-8 h-8 rounded-xl items-center justify-center active:bg-slate-100"
                >
                  <ChevronRight size={16} color="#1F1B3D" />
                </TouchableOpacity>
              </View>
            </View>

            {/* Day Labels */}
            <View className="flex-row border-b border-slate-100 bg-slate-50/30 py-3">
              {dayLabels.map((label, idx) => {
                const isSun = idx === 0;
                return (
                  <View key={label} className="flex-1 items-center justify-center">
                    <Text className={`text-[11px] font-black tracking-wider ${isSun ? "text-rose-500" : "text-brand-muted"}`}>
                      {label}
                    </Text>
                  </View>
                );
              })}
            </View>

            {/* Matrix */}
            {isLoading && Object.keys(monthCalendarData).length === 0 ? (
              <View className="h-56 items-center justify-center">
                <ActivityIndicator size="small" color="#5B4FD1" />
              </View>
            ) : (
              <View className="flex-row flex-wrap p-3">
                {calendarCells.map((cell, index) => {
                  const isSunday = cell.dayOfWeek === 0;

                  const isRealToday = 
                    cell.isCurrentMonth &&
                    cell.day === today.getDate() &&
                    currentDate.getMonth() === today.getMonth() &&
                    currentDate.getFullYear() === today.getFullYear();

                  const isSelected = cell.isCurrentMonth && selectedDayNumber === cell.day;
                  
                  const cellRawRecord = cell.dateString ? monthCalendarData[cell.dateString] : undefined;
                  const cellStatus = typeof cellRawRecord === "string" 
                    ? cellRawRecord 
                    : cellRawRecord?.status || cellRawRecord?.attendance_status;

                  const isPresent = cellStatus === "PRESENT";
                  const isAbsent = cellStatus === "ABSENT";
                  const isLeave = cellStatus === "LEAVE" || cellStatus === "ON_LEAVE";
                  const isHalfDay = cellStatus === "HALF_DAY";
                  // display-only statuses from the server: weekly off / holiday / before joining
                  const isOff = cellStatus === "OFF";
                  const isHoliday = cellStatus === "HOLIDAY";
                  const isNotJoined = cellStatus === "NOT_JOINED";

                  return (
                    <TouchableOpacity
                      key={cell.dateString || `cell-${index}`}
                      activeOpacity={0.8}
                      onPress={() => {
                        if (cell.isCurrentMonth) {
                          setSelectedDayNumber(cell.day);
                        }
                      }}
                      style={{ width: "14.285%", height: 54 }}
                      className="p-1 items-center justify-center relative"
                    >
                      <View 
                        style={isSelected ? { elevation: 3, shadowColor: "#5B4FD1", shadowOpacity: 0.25, shadowRadius: 5 } : undefined}
                        className={`w-10 h-10 rounded-2xl items-center justify-center ${
                          isSelected
                            ? "bg-brand-primary"
                            : isAbsent
                            ? "bg-[#FDE9E8] border border-[#E4453C]/40"
                            : isLeave
                            ? "bg-[#FEF2D9] border border-[#D08A0C]/40"
                            : isHoliday
                            ? "bg-[#F3E8FF] border border-[#9333EA]/30"
                            : isRealToday
                            ? "bg-brand-cardTint border border-brand-primary/40"
                            : "bg-transparent"
                        }`}
                      >
                        <Text
                          className={`text-xs md:text-sm font-black ${
                            isSelected
                              ? "text-white"
                              : isAbsent
                              ? "text-[#E4453C]"
                              : isLeave
                              ? "text-[#D08A0C]"
                              : isHoliday
                              ? "text-[#9333EA]"
                              : !cell.isCurrentMonth || isNotJoined
                              ? "text-slate-300"
                              : isSunday || isOff
                              ? "text-rose-500"
                              : "text-brand-dark"
                          }`}
                        >
                          {cell.day}
                        </Text>

                        {cell.isCurrentMonth && !isSelected ? (
                          <View className="absolute bottom-1.5 flex-row gap-0.5 items-center">
                            {isPresent ? <View className="w-1.5 h-1.5 rounded-full bg-[#1FAE5C]" /> : null}
                            {isAbsent ? <View className="w-1.5 h-1.5 rounded-full bg-[#E4453C]" /> : null}
                            {isLeave ? <View className="w-1.5 h-1.5 rounded-full bg-[#D08A0C]" /> : null}
                            {isHalfDay ? <View className="w-1.5 h-1.5 rounded-full bg-amber-500" /> : null}
                            {isOff ? <View className="w-1.5 h-1.5 rounded-full bg-[#FB7185]" /> : null}
                            {isHoliday ? <View className="w-1.5 h-1.5 rounded-full bg-[#9333EA]" /> : null}
                          </View>
                        ) : null}
                      </View>
                    </TouchableOpacity>
                  );
                })}
              </View>
            )}

            {/* Attendance Legend */}
            <View className="flex-row flex-wrap items-center justify-around px-4 py-3 border-t border-slate-100 bg-slate-50/40" style={{ rowGap: 6 }}>
              {([
                ["#1FAE5C", "Present"],
                ["#F59E0B", "Half day"],
                ["#E4453C", "Absent"],
                ["#D08A0C", "Leave"],
                ["#FB7185", "Week off"],
                ["#9333EA", "Holiday"],
              ] as const).map(([color, label]) => (
                <View key={label} className="flex-row items-center gap-1.5 px-1">
                  <View className="w-2.5 h-2.5 rounded-full" style={{ backgroundColor: color }} />
                  <Text className="text-[11px] font-bold text-brand-muted">{label}</Text>
                </View>
              ))}
            </View>

            {/* Selected Day Status Footer */}
            <View className="p-4 bg-white border-t border-slate-100 flex-row justify-between items-center">
              <View className="flex-row items-center gap-2.5">
                <CalendarIcon size={16} color="#5B4FD1" />
                <Text className="text-xs md:text-sm font-bold text-brand-dark">
                  {monthNames[currentDate.getMonth()]} {selectedDayNumber}, {currentDate.getFullYear()}
                </Text>
                {selectedDayNumber === today.getDate() && 
                 currentDate.getMonth() === today.getMonth() && 
                 currentDate.getFullYear() === today.getFullYear() ? (
                  <View className="bg-purple-100 px-2 py-0.5 rounded-md">
                    <Text className="text-[9px] font-black text-brand-primary">TODAY</Text>
                  </View>
                ) : null}
              </View>

              {selectedStatus === "ABSENT" ? (
                <View className="bg-[#FDE9E8] border border-[#E4453C]/30 px-3 py-1 rounded-full flex-row items-center gap-1.5">
                  <AlertCircle size={12} color="#E4453C" />
                  <Text className="text-[10px] font-black text-[#E4453C] uppercase">
                    Absent • Unpaid
                  </Text>
                </View>
              ) : selectedStatus === "LEAVE" || selectedStatus === "ON_LEAVE" ? (
                <View className="bg-[#FEF2D9] border border-[#D08A0C]/30 px-3 py-1 rounded-full">
                  <Text className="text-[10px] font-black text-[#D08A0C] uppercase">
                    {leaveBadgeText}
                  </Text>
                </View>
              ) : selectedStatus === "HALF_DAY" ? (
                <View className="bg-amber-50 border border-amber-300 px-3 py-1 rounded-full">
                  <Text className="text-[10px] font-black text-amber-700 uppercase">
                    Half Day
                  </Text>
                </View>
              ) : selectedStatus === "OFF" || selectedStatus === "HOLIDAY" || selectedStatus === "NOT_JOINED" ? (
                <View className={`px-3 py-1 rounded-full border ${selectedStatus === "HOLIDAY" ? "bg-[#F3E8FF] border-[#9333EA]/30" : "bg-rose-50 border-rose-200"}`}>
                  <Text className={`text-[10px] font-black uppercase ${selectedStatus === "HOLIDAY" ? "text-[#9333EA]" : selectedStatus === "NOT_JOINED" ? "text-slate-500" : "text-rose-500"}`} numberOfLines={1}>
                    {selectedStatus === "HOLIDAY" ? `Holiday${selectedNote ? ` • ${selectedNote}` : ""}` : selectedStatus === "NOT_JOINED" ? "Not joined yet" : "Week off"}
                  </Text>
                </View>
              ) : (
                <View className="bg-[#E7FAEE] border border-[#1FAE5C]/30 px-3 py-1 rounded-full">
                  <Text className="text-[10px] font-black text-[#1FAE5C] uppercase">
                    Shift • {todaySummary.shiftStart?todaySummary.shiftStart:"9.30 AM"} - {todaySummary.shiftEnd?todaySummary.shiftEnd:"6.30 PM"}
                  </Text>
                </View>
              )}
            </View>
          </View>

          ) : null}

          {/* 5. QUICK MODULES */}
          {showUserHome ? (
          <>
          <Text className="text-xs md:text-sm font-black text-brand-dark uppercase tracking-wider mb-3 px-1">
            Other Details & Quick Modules
          </Text>

          <TouchableOpacity
            onPress={() => navigation.navigate("MyHub", { initialTab: "payslip" })}
            activeOpacity={0.85}
            className="bg-white rounded-3xl p-4 md:p-5 shadow-sm border border-slate-100 flex-row items-center justify-between mb-4"
          >
            <View className="flex-row items-center gap-4">
              <View className="w-12 h-12 rounded-2xl bg-brand-cardTint items-center justify-center">
                <Receipt size={22} color="#5B4FD1" />
              </View>
              <View>
                <Text className="text-sm md:text-base font-black text-brand-dark">My HUB</Text>
                <Text className="text-xs font-semibold text-brand-muted mt-0.5">Check-in · Pay Slip · Form 16</Text>
              </View>
            </View>
            <ChevronRight size={20} color="#7A76A6" />
          </TouchableOpacity>

          <View className="bg-white rounded-3xl p-4 md:p-5 shadow-sm border border-slate-100 flex-row justify-between items-center mb-8">
            <TouchableOpacity onPress={() => navigation.navigate("Profile")} className="items-center flex-1 py-1.5 active:opacity-75">
              <View className="w-11 h-11 rounded-2xl bg-brand-cardTint items-center justify-center mb-1.5 mx-auto">
                <User size={20} color="#5B4FD1" />
              </View>
              <Text className="text-xs font-bold text-brand-dark text-center">{isAdmin ? "Admin Profile" : "Profile"}</Text>
            </TouchableOpacity>

            <TouchableOpacity onPress={() => navigation.navigate("Celebrations")} className="items-center flex-1 py-1.5 active:opacity-75">
              <View className="w-11 h-11 rounded-2xl bg-brand-cardTint items-center justify-center mb-1.5 mx-auto">
                <Cake size={20} color="#5B4FD1" />
              </View>
              <Text className="text-xs font-bold text-brand-dark text-center">
                Celebrations
              </Text>
            </TouchableOpacity>

            <TouchableOpacity onPress={() => navigation.navigate("HrPolicy")} className="items-center flex-1 py-1.5 active:opacity-75">
              <View className="w-11 h-11 rounded-2xl bg-brand-cardTint items-center justify-center mb-1.5 mx-auto">
                <Scale size={20} color="#5B4FD1" />
              </View>
              <Text className="text-xs font-bold text-brand-dark text-center">
                {isAdmin ? "Directory" : "Policy"}
              </Text>
            </TouchableOpacity>

            <TouchableOpacity onPress={() => navigation.navigate("Chat")} className="items-center flex-1 py-1.5 active:opacity-75">
              <View className="w-11 h-11 rounded-2xl bg-brand-cardTint items-center justify-center mb-1.5 mx-auto">
                <MessageSquare size={20} color="#5B4FD1" />
                {chatUnread > 0 ? (
                  <View
                    style={{ position: "absolute", top: -6, right: -6, minWidth: 20, height: 20, borderRadius: 10, paddingHorizontal: 5, backgroundColor: "#16A34A", borderWidth: 2, borderColor: "#FFFFFF" }}
                    className="items-center justify-center"
                  >
                    <Text className="text-[10px] font-black text-white">{chatUnread > 99 ? "99+" : chatUnread}</Text>
                  </View>
                ) : null}
              </View>
              <Text className="text-xs font-bold text-brand-dark text-center">Chats</Text>
            </TouchableOpacity>
          </View>
          </>
          ) : null}

        </View>
      </ScrollView>
    </SafeAreaView>
  );
}