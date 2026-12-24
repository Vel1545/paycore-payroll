import React, { useState, useEffect, useMemo,useCallback } from "react";
import { 
  View, 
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
  Clock, Calendar as CalendarIcon, Fingerprint, LogIn,
  User, Users, Cake, Scale, MessageSquare, Receipt,
  ShieldUser, ChevronLeft, AlertCircle, Sparkles,
  ShieldCheck, Mail, FileText, IndianRupee
} from "lucide-react-native";
import { clearActiveSessionOnly } from "../utils/authStorage";
import { LinearGradient } from "expo-linear-gradient";
import { UserSession } from "../services/UserSession";
import { BASE_HOST } from "../constants/config";
import { can, useAccessVersion } from "../services/Access";
import { useChatUnread } from "../utils/Usechatunread";
import { useResponsive, PAGE_MAX_WIDTH } from "../hooks/useResponsive";
import { useTabBarSpace } from "../hooks/useTabBarSpace";
import { useHomeTheme, type HomeTheme } from "../theme/homeTheme";
import { finish, RADIUS, type Finish } from "../theme/finish";
import { alpha } from "../theme/brandTheme";
import { Text } from "../components/ui/AppText";
import { IconTile, PillButton, RowChevron } from "../components/ui/Finish";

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
  const { contentPadding } = useTabBarSpace();   // room under the last card for the floating tab bar

  const isAdmin = userSession?.isAdmin ?? false;
  const empId = userSession?.empId || UserSession.empId || "EMP1042";
  // role-based pages (role comes from UserSession): super admin = admin pages only, sales head = live tracking only
  useAccessVersion(); // re-render when roles / modules change while the app is open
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


  // ---------------------------------------------------------------- look (TL finish, company theme)
  const t = useHomeTheme();
  const f = finish(t);
  const hour = new Date().getHours();
  const greeting = hour < 12 ? "Good morning" : hour < 17 ? "Good afternoon" : "Good evening";
  const idDigits = empId.replace(/[^0-9]/g, "");
  // names saved in capitals ("ADMIN PERSON") are shown as "Admin Person"; mixed-case names stay as typed
  const rawName = String(UserSession.name || "").trim();
  const displayName = !rawName
    ? "Employee"
    : rawName === rawName.toUpperCase()
    ? rawName.toLowerCase().replace(/(^|[\s.'-])(\p{L})/gu, (_m, sep, ch) => sep + ch.toUpperCase())
    : rawName;

  // status chip on the attendance card, from the same summary as before
  const dayState = todaySummary.isCheckedOut
    ? { text: "Checked out", bg: t.cardTint, fg: t.primaryDark }
    : todaySummary.hasCheckedIn
    ? { text: "Working", bg: "#E4F6EC", fg: "#1B7A4A" }
    : { text: "Not checked in", bg: t.accentSoft, fg: t.accentText };
  const punchLabel = todaySummary.isCheckedOut ? "View attendance" : todaySummary.hasCheckedIn ? "Punch out" : "Punch in";
  const punchVariant = todaySummary.isCheckedOut ? "soft" : todaySummary.hasCheckedIn ? "deep" : "accent";

  // "03h 48m" -> big 03 h 48 m; anything else is shown as it comes
  const worked = /(\d+)\s*h\D*?(\d+)\s*m/i.exec(String(todaySummary.totalHours || ""));
  const shiftText = `${todaySummary.shiftStart ? todaySummary.shiftStart : "9.30 AM"} – ${todaySummary.shiftEnd ? todaySummary.shiftEnd : "6.30 PM"}`;

  const cardWidth = isDesktop ? "23.5%" : "48%";
  const card = [{ backgroundColor: t.card, borderRadius: RADIUS.card }, f.card];

  // team / admin pages: same checks and pages as before
  const teamRows = [
    isAdmin && allow("LEAVE_APPROVALS")
      ? { key: "hub", title: "Admin Hub", sub: "Command Center", Icon: ShieldCheck, go: () => navigation.navigate("AdminHub") }
      : null,
    allow("LIVE_TRACKING") && !allow("LEAVE_APPROVALS")
      ? { key: "live", title: "Live Tracking", sub: "Team locations", Icon: Users, go: () => navigation.navigate("LiveTracking") }
      : null,
    allow("MONTHLY_ATTENDANCE") && !allow("LEAVE_APPROVALS")
      ? { key: "month", title: "Monthly Attendance", sub: "Team, day by day", Icon: CalendarIcon, go: () => navigation.navigate("MonthlyAttendance") }
      : null,
  ].filter(Boolean) as { key: string; title: string; sub: string; Icon: any; go: () => void }[];

  const isViewingToday =
    selectedDayNumber === today.getDate() &&
    currentDate.getMonth() === today.getMonth() &&
    currentDate.getFullYear() === today.getFullYear();

  const eyebrow = { fontSize: 11, fontWeight: "700" as const, letterSpacing: 1.2, textTransform: "uppercase" as const, color: t.low };

  // Website (laptop/PC) gets its own arrangement of the same cards; the phone layout is unchanged.
  const wide = isWebDesktop;

  // ---- 1. HEADER (phone: full-width band; website: rounded card with a margin)
  const header = (
    <LinearGradient
      colors={f.heroGradient}
      locations={[0, 0.55, 1]}
      start={{ x: 0.15, y: 0 }}
      end={{ x: 0.85, y: 1 }}
      style={
        wide
          ? {
              marginTop: 20, marginHorizontal: 28, borderRadius: 28,
              paddingTop: 24, paddingHorizontal: 28, paddingBottom: allow("ATTENDANCE") ? 112 : 28,
              overflow: "hidden",
            }
          : {
              paddingTop: 16,
              paddingBottom: allow("ATTENDANCE") ? 112 : 28,
              paddingHorizontal: 20,
              borderBottomLeftRadius: 32,
              borderBottomRightRadius: 32,
              overflow: "hidden",
            }
      }
    >
      {/* soft accent glow in the top-right corner */}
      <LinearGradient
        pointerEvents="none"
        colors={[alpha(t.accent, 0.24), alpha(t.accent, 0)]}
        start={{ x: 1, y: 0 }}
        end={{ x: 0.45, y: 0.65 }}
        style={{ position: "absolute", top: 0, left: 0, right: 0, bottom: 0 }}
      />
      <View className={wide ? "w-full flex-row items-center" : "max-w-6xl mx-auto w-full flex-row items-center"} style={{ gap: wide ? 16 : 12 }}>
        <View style={[{ borderRadius: wide ? 20 : 19 }, f.accentGlow]}>
          <LinearGradient
            colors={f.accentGradient}
            start={{ x: 0.2, y: 0 }}
            end={{ x: 0.8, y: 1 }}
            style={{ width: wide ? 60 : 54, height: wide ? 60 : 54, borderRadius: wide ? 20 : 19, overflow: "hidden", alignItems: "center", justifyContent: "center" }}
          >
            {!photoFailed ? (
              <Image
                source={{ uri: `${BASE_HOST}/api/profile/${encodeURIComponent(empId)}/photo?v=${photoV}` }}
                onError={() => setPhotoFailed(true)}
                style={{ width: "100%", height: "100%" }}
                resizeMode="cover"
              />
            ) : (
              <Text style={{ fontSize: wide ? 19 : 17, fontWeight: "800", color: t.onAccent }}>{initials}</Text>
            )}
          </LinearGradient>
        </View>

        <View style={{ flex: 1, minWidth: 0 }}>
          <Text style={{ fontSize: wide ? 13.5 : 13, fontWeight: "500", color: "rgba(255,255,255,0.72)" }}>{greeting}</Text>
          <Text
            style={{ fontSize: wide ? 26 : 20, lineHeight: wide ? 32 : 26, fontWeight: "800", letterSpacing: wide ? -0.5 : -0.4, color: "#FFFFFF", marginTop: 2 }}
            numberOfLines={1}
          >
            {displayName}
          </Text>
          {/* designation and ID side by side; the ID moves to the next line when there is no room */}
          <View style={{ flexDirection: "row", flexWrap: "wrap", alignItems: "center", columnGap: 8, rowGap: 4, marginTop: 4 }}>
            <Text
              style={{ flexShrink: 1, fontSize: wide ? 11.5 : 11, fontWeight: "700", letterSpacing: 0.6, textTransform: "uppercase", color: t.accentLight }}
              numberOfLines={1}
            >
              {UserSession.designation ? UserSession.designation : "Employee"}
            </Text>
            {idDigits ? (
              <View style={{ backgroundColor: "rgba(255,255,255,0.12)", borderRadius: 999, paddingHorizontal: 8, paddingVertical: 2 }}>
                <Text style={{ fontSize: wide ? 11.5 : 11, fontWeight: "700", letterSpacing: 0.4, color: "#FFFFFF" }}>ID #{idDigits}</Text>
              </View>
            ) : null}
          </View>
        </View>

        <TouchableOpacity
          onPress={() => (isAdmin ? navigation.navigate("Approvals") : null)}
          activeOpacity={0.85}
          className="relative"
        >
          <NotificationBell navigation={navigation} empId={empId} isAdmin={isAdmin} />
        </TouchableOpacity>

        <TouchableOpacity
          testID="home-logout"
          accessibilityLabel="Log out"
          onPress={handleLogoutPress}
          activeOpacity={0.85}
          style={{ width: 42, height: 42, borderRadius: 14, backgroundColor: "rgba(255,255,255,0.10)", borderWidth: 1, borderColor: "rgba(255,255,255,0.16)" }}
          className="items-center justify-center"
        >
          <LogOut size={19} color="#FFFFFF" />
        </TouchableOpacity>
      </View>
    </LinearGradient>
  );

  // ---- today's attendance: the pieces (same data on phone and website)
  const statusChip = (
    <View className="flex-row items-center" style={{ alignSelf: "flex-start", gap: 7, backgroundColor: dayState.bg, borderRadius: 999, paddingLeft: 11, paddingRight: 13, paddingVertical: 7 }}>
      <View style={{ width: 7, height: 7, borderRadius: 4, backgroundColor: dayState.fg }} />
      <Text style={{ fontSize: 12, fontWeight: "700", color: dayState.fg }}>{dayState.text}</Text>
    </View>
  );
  const workedBig = (
    <View className="flex-row items-end" style={{ gap: 10 }}>
      {worked ? (
        <Text style={{ fontSize: 44, lineHeight: 50, fontWeight: "800", letterSpacing: -1.5, color: t.dark, fontVariant: ["tabular-nums"] }} numberOfLines={1}>
          {worked[1].padStart(2, "0")}
          <Text style={{ fontSize: 22, fontWeight: "700", letterSpacing: 0, color: t.low }}>h </Text>
          {worked[2].padStart(2, "0")}
          <Text style={{ fontSize: 22, fontWeight: "700", letterSpacing: 0, color: t.low }}>m</Text>
        </Text>
      ) : (
        <Text style={{ fontSize: 34, lineHeight: 42, fontWeight: "800", color: t.dark, letterSpacing: -0.5 }} numberOfLines={1} adjustsFontSizeToFit>
          {todaySummary.totalHours}
        </Text>
      )}
      <Text style={{ fontSize: 13, fontWeight: "600", color: t.low, marginBottom: 8 }}>worked</Text>
    </View>
  );
  const timeTiles = (
    <View className="flex-row" style={{ gap: 10 }}>
      {[
        { v: todaySummary.checkIn, l: "Check-in", Icon: LogIn },
        { v: todaySummary.checkOut, l: "Check-out", Icon: LogOut },
      ].map((x) => (
        <View
          key={x.l}
          className="flex-row items-center"
          style={{ flex: 1, minWidth: 0, gap: 8, backgroundColor: t.canvas, borderWidth: 1, borderColor: f.hairline, borderRadius: RADIUS.inner, paddingVertical: 12, paddingHorizontal: 10 }}
        >
          <IconTile Icon={x.Icon} size={32} variant="white" />
          <View style={{ flex: 1, minWidth: 0 }}>
            <TimeValue t={t} value={x.v} />
            <Text style={{ fontSize: 12, fontWeight: "600", color: t.low, marginTop: 1 }}>{x.l}</Text>
          </View>
        </View>
      ))}
    </View>
  );
  const punchButton = (style?: object, height?: number) => (
    <PillButton
      label={punchLabel}
      Icon={Fingerprint}
      variant={punchVariant}
      onPress={() => navigation.navigate("PunchClock")}
      style={style}
      height={height}
    />
  );
  const bezel = [
    { padding: 6, borderRadius: 32, backgroundColor: "rgba(255,255,255,0.55)", borderWidth: 1, borderColor: "rgba(255,255,255,0.75)" },
    f.float,
  ];

  // phone: double frame floating over the header
  const todayCard = allow("ATTENDANCE") ? (
    <View style={bezel}>
      <View style={{ backgroundColor: t.card, borderRadius: 26, borderWidth: 1, borderColor: f.hairline, paddingTop: 22, paddingHorizontal: 20, paddingBottom: 20 }}>
        <View className="flex-row items-center justify-between" style={{ gap: 8, paddingBottom: 16, borderBottomWidth: 1, borderBottomColor: f.hairline }}>
          <View style={{ flex: 1, minWidth: 0 }}>
            <Text style={eyebrow}>Today</Text>
            <Text style={{ fontSize: 12, fontWeight: "700", letterSpacing: 1, color: t.muted, marginTop: 2 }} numberOfLines={1}>
              {shiftText}
            </Text>
          </View>
          {statusChip}
        </View>
        <View style={{ marginVertical: 18 }}>{workedBig}</View>
        {timeTiles}
        {punchButton({ marginTop: 18 })}
      </View>
    </View>
  ) : null;

  // website: one wide strip floating over the header
  const divider = <View style={{ width: 1, alignSelf: "stretch", backgroundColor: f.hairline, marginHorizontal: 22 }} />;
  const todayStrip = allow("ATTENDANCE") ? (
    <View style={[bezel, { marginTop: -88, marginHorizontal: 44 }]}>
      <View
        className="flex-row items-center"
        style={{ backgroundColor: t.card, borderRadius: 26, borderWidth: 1, borderColor: f.hairline, paddingVertical: 22, paddingHorizontal: 24 }}
      >
        <View style={{ flex: 1, minWidth: 0 }}>
          <Text style={eyebrow}>Today</Text>
          <Text style={{ fontSize: 13, fontWeight: "700", letterSpacing: 0.5, color: t.muted, marginTop: 4, marginBottom: 12 }} numberOfLines={1}>
            {shiftText}
          </Text>
          {statusChip}
        </View>
        {divider}
        <View style={{ flex: 1.15, minWidth: 0 }}>{workedBig}</View>
        {divider}
        <View style={{ flex: 1.7, minWidth: 0 }}>{timeTiles}</View>
        {divider}
        <View style={{ width: 240 }}>{punchButton(undefined, 58)}</View>
      </View>
    </View>
  ) : null;

  // ---- Today's birthdays (hidden when there are none)
  const birthday = <BirthdayTodayCard empId={empId} onOpen={() => navigation.navigate("Celebrations")} />;

  // ---- 3. SERVICES
  const services = (
    <View style={{ gap: 14 }}>
      <SectionTitle t={t} title="Services" sub="Quick actions" />
      <View className="flex-row flex-wrap justify-between" style={{ rowGap: 12 }}>
        {(allow("LEAVE_APPROVALS") || allow("APPLY")) ? (
          <ServiceCard
            t={t} f={f} width={cardWidth} Icon={Mail}
            title="Requests" sub="Manage requests"
            badge={isAdmin ? "04 Active" : "100"} badgeBg={t.accentSoft} badgeFg={t.accentText}
            onPress={() => navigation.navigate("Approvals")}
          />
        ) : null}
        {allow("APPLY") ? (
          <ServiceCard
            t={t} f={f} width={cardWidth} Icon={CalendarIcon}
            title="Leaves" sub="Apply & track"
            badge="12 Left" badgeBg={t.cardTint} badgeFg={t.primaryDark}
            onPress={() => navigation.navigate("Apply", { tab: "leave" })}
          />
        ) : null}
        {(allow("PAYSLIP") || allow("SALARY_VIEW")) ? (
          <ServiceCard
            t={t} f={f} width={cardWidth} Icon={IndianRupee}
            title="Pay Slip" sub="View & download"
            badge="Available" badgeBg="#E4F6EC" badgeFg="#1B7A4A"
            onPress={() => navigation.navigate(isAdmin || allow("SALARY_VIEW") ? "SalaryView" : "MyHub", { initialTab: "payslip" })}
          />
        ) : null}
        {allow("ATTENDANCE") ? (
          <ServiceCard
            t={t} f={f} width={cardWidth} Icon={Fingerprint}
            title="Punch Entry" sub="Time & attendance"
            badge="In-Office" badgeBg={t.cardTint} badgeFg={t.primaryDark}
            onPress={() => navigation.navigate("PunchClock")}
          />
        ) : null}
      </View>
    </View>
  );

  // ---- Team & admin pages
  const team = teamRows.length > 0 ? (
    <View style={{ gap: 10 }}>
      <Text style={[eyebrow, { paddingHorizontal: 8 }]}>{isAdmin ? "Admin" : "Team"}</Text>
      {teamRows.map((r) => (
        <TouchableOpacity
          key={r.key}
          onPress={r.go}
          activeOpacity={0.85}
          className="flex-row items-center"
          style={[card, { gap: 14, padding: 16 }]}
        >
          <IconTile Icon={r.Icon} variant="dark" />
          <View style={{ flex: 1, minWidth: 0 }}>
            <Text style={{ fontSize: 16, fontWeight: "700", letterSpacing: -0.2, color: t.dark }} numberOfLines={1}>{r.title}</Text>
            <Text style={{ fontSize: 13, fontWeight: "500", color: t.low, marginTop: 2 }} numberOfLines={1}>{r.sub}</Text>
          </View>
          <RowChevron />
        </TouchableOpacity>
      ))}
    </View>
  ) : null;

  // ---- 4. CALENDAR
  const calendar = allow("ATTENDANCE") ? (
    <View style={{ gap: 14 }}>
      <SectionTitle t={t} title="Calendar" sub="Your attendance" />
      <View style={[card, { padding: wide ? 20 : 16 }]}>
        <View className="flex-row items-center justify-between" style={{ marginBottom: 12 }}>
          <View className="flex-row items-center" style={{ gap: 8, flexShrink: 1 }}>
            <Text style={{ fontSize: 17, fontWeight: "800", letterSpacing: -0.2, color: t.dark }} numberOfLines={1}>
              {monthNames[currentDate.getMonth()]} {currentDate.getFullYear()}
            </Text>
            {currentDate.getMonth() === today.getMonth() && currentDate.getFullYear() === today.getFullYear() ? (
              <View style={{ backgroundColor: "#E4F6EC", borderRadius: 999, paddingHorizontal: 9, paddingVertical: 3 }}>
                <Text style={{ fontSize: 11, fontWeight: "700", color: "#1B7A4A" }}>Live</Text>
              </View>
            ) : null}
          </View>
          <View className="flex-row" style={{ gap: 8 }}>
            {[
              { label: "Previous month", Icon: ChevronLeft, go: handlePrevMonth },
              { label: "Next month", Icon: ChevronRight, go: handleNextMonth },
            ].map((b) => (
              <TouchableOpacity
                key={b.label}
                onPress={b.go}
                accessibilityLabel={b.label}
                style={{ width: 36, height: 36, borderRadius: 12, borderWidth: 1, borderColor: f.hairline, backgroundColor: t.canvas }}
                className="items-center justify-center"
              >
                <b.Icon size={16} color={t.muted} />
              </TouchableOpacity>
            ))}
          </View>
        </View>

        {/* Day labels */}
        <View className="flex-row" style={{ paddingBottom: 4 }}>
          {dayLabels.map((label, idx) => (
            <View key={label} className="flex-1 items-center" style={{ paddingVertical: 4 }}>
              <Text style={{ fontSize: 11, fontWeight: "700", letterSpacing: 0.4, color: idx === 0 ? "#C2352C" : t.low }}>
                {isDesktop ? label.toUpperCase() : label[0]}
              </Text>
            </View>
          ))}
        </View>

        {/* Matrix */}
        {isLoading && Object.keys(monthCalendarData).length === 0 ? (
          <View className="h-56 items-center justify-center">
            <ActivityIndicator size="small" color={t.primary} />
          </View>
        ) : (
          <View className="flex-row flex-wrap">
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
              const isOff = cellStatus === "OFF";
              const isHoliday = cellStatus === "HOLIDAY";
              const isNotJoined = cellStatus === "NOT_JOINED";

              // same status rules as before; status colours stay fixed, the rest follows the theme
              const box = !cell.isCurrentMonth
                ? { bg: "transparent", bd: "transparent", fg: "#C3C7DA" }
                : isSelected
                ? { bg: t.primary, bd: t.primary, fg: "#FFFFFF" }
                : isAbsent
                ? { bg: "#FDE9E8", bd: "#FDE9E8", fg: "#C2352C" }
                : isLeave
                ? { bg: "#FEF2D9", bd: "#FEF2D9", fg: "#7A4F00" }
                : isHoliday
                ? { bg: "#F1EAFB", bd: "#F1EAFB", fg: "#6B3FA0" }
                : isRealToday
                ? { bg: t.cardTint, bd: t.primaryLight, fg: t.primaryDark }
                : isNotJoined
                ? { bg: t.canvas, bd: t.canvas, fg: "#B7BBD0" }
                : isSunday || isOff
                ? { bg: t.canvas, bd: t.canvas, fg: t.accentText }
                : { bg: t.canvas, bd: t.canvas, fg: t.dark };
              const dot = !cell.isCurrentMonth
                ? null
                : isPresent ? "#1F9D55"
                : isAbsent ? "#D93025"
                : isLeave ? "#B7790B"
                : isHalfDay ? "#D48A00"
                : isOff ? t.accent
                : isHoliday ? "#8E5CC7"
                : null;

              return (
                <TouchableOpacity
                  key={cell.dateString || `cell-${index}`}
                  activeOpacity={0.8}
                  onPress={() => {
                    if (cell.isCurrentMonth) setSelectedDayNumber(cell.day);
                  }}
                  style={{ width: "14.285%", padding: 3 }}
                >
                  <View
                    style={[
                      {
                        height: wide ? 50 : 42,
                        borderRadius: wide ? 13 : 12,
                        borderWidth: 1,
                        borderColor: box.bd,
                        backgroundColor: box.bg,
                        alignItems: "center",
                        justifyContent: "center",
                      },
                      isSelected ? f.primaryGlow : null,
                    ]}
                  >
                    <Text style={{ fontSize: wide ? 14 : 13.5, fontWeight: "600", color: box.fg, fontVariant: ["tabular-nums"] }}>{cell.day}</Text>
                    <View
                      style={{
                        width: 5,
                        height: 5,
                        borderRadius: 3,
                        marginTop: wide ? 4 : 3,
                        backgroundColor: dot ? (isSelected ? "#FFFFFF" : dot) : "transparent",
                      }}
                    />
                  </View>
                </TouchableOpacity>
              );
            })}
          </View>
        )}

        {/* Legend */}
        <View className="flex-row flex-wrap" style={{ marginTop: 12, paddingTop: 12, rowGap: 6, columnGap: wide ? 18 : 16, borderTopWidth: 1, borderTopColor: f.hairline }}>
          {([
            ["#1F9D55", "Present"],
            ["#D48A00", "Half day"],
            ["#D93025", "Absent"],
            ["#B7790B", "Leave"],
            [t.accent, "Week off"],
            ["#8E5CC7", "Holiday"],
          ] as const).map(([color, label]) => (
            <View key={label} className="flex-row items-center" style={{ gap: 6 }}>
              <View style={{ width: 7, height: 7, borderRadius: 4, backgroundColor: color }} />
              <Text style={{ fontSize: 12, fontWeight: "600", color: t.muted }}>{label}</Text>
            </View>
          ))}
        </View>

        {/* Selected day */}
        <View className="flex-row items-center justify-between" style={{ gap: 8, marginTop: 12 }}>
          <View className="flex-row items-center" style={{ gap: 6 }}>
            <Text style={{ fontSize: 13, fontWeight: "600", color: t.dark }}>
              {selectedDayNumber} {monthNames[currentDate.getMonth()].slice(0, 3)}
            </Text>
            {isViewingToday ? (
              <View style={{ backgroundColor: t.cardTint, borderRadius: 999, paddingHorizontal: 9, paddingVertical: 3 }}>
                <Text style={{ fontSize: 11, fontWeight: "700", color: t.primaryDark }}>Today</Text>
              </View>
            ) : null}
          </View>

          {selectedStatus === "ABSENT" ? (
            <View className="flex-row items-center" style={{ gap: 5, backgroundColor: "#FDE9E8", borderRadius: 999, paddingHorizontal: 10, paddingVertical: 5 }}>
              <AlertCircle size={12} color="#B3261E" />
              <Text style={{ fontSize: 11.5, fontWeight: "700", color: "#B3261E" }}>Absent • Unpaid</Text>
            </View>
          ) : selectedStatus === "LEAVE" || selectedStatus === "ON_LEAVE" ? (
            <View style={{ flexShrink: 1, backgroundColor: "#FEF2D9", borderRadius: 999, paddingHorizontal: 10, paddingVertical: 5 }}>
              <Text style={{ fontSize: 11.5, fontWeight: "700", color: "#7A4F00" }} numberOfLines={1}>{leaveBadgeText}</Text>
            </View>
          ) : selectedStatus === "HALF_DAY" ? (
            <View style={{ backgroundColor: "#FEF2D9", borderRadius: 999, paddingHorizontal: 10, paddingVertical: 5 }}>
              <Text style={{ fontSize: 11.5, fontWeight: "700", color: "#8A5A00" }}>Half Day</Text>
            </View>
          ) : selectedStatus === "OFF" || selectedStatus === "HOLIDAY" || selectedStatus === "NOT_JOINED" ? (
            <View style={{ flexShrink: 1, backgroundColor: selectedStatus === "HOLIDAY" ? "#F1EAFB" : t.accentSoft, borderRadius: 999, paddingHorizontal: 10, paddingVertical: 5 }}>
              <Text
                style={{ fontSize: 11.5, fontWeight: "700", color: selectedStatus === "HOLIDAY" ? "#6B3FA0" : selectedStatus === "NOT_JOINED" ? t.muted : t.accentText }}
                numberOfLines={1}
              >
                {selectedStatus === "HOLIDAY" ? `Holiday${selectedNote ? ` • ${selectedNote}` : ""}` : selectedStatus === "NOT_JOINED" ? "Not joined yet" : "Week off"}
              </Text>
            </View>
          ) : (
            <View style={{ flexShrink: 1, backgroundColor: "#E4F6EC", borderRadius: 999, paddingHorizontal: 10, paddingVertical: 5 }}>
              <Text style={{ fontSize: 11.5, fontWeight: "700", color: "#1B7A4A" }} numberOfLines={1}>Shift · {shiftText}</Text>
            </View>
          )}
        </View>
      </View>
    </View>
  ) : null;

  // ---- 5. MY HUB + OTHER DETAILS
  const quickLinks = [
    { key: "profile", label: isAdmin ? "Admin Profile" : "Profile", Icon: User, go: () => navigation.navigate("Profile") },
    { key: "celebrations", label: "Celebrations", Icon: Cake, go: () => navigation.navigate("Celebrations") },
    { key: "policy", label: isAdmin ? "Directory" : "Policy", Icon: Scale, go: () => navigation.navigate("HrPolicy") },
    { key: "chat", label: "Chats", Icon: MessageSquare, go: () => navigation.navigate("Chat"), badge: chatUnread },
  ];
  const unreadBadge = (n: number | undefined, pos: object) =>
    n && n > 0 ? (
      <View
        style={[{ position: "absolute", minWidth: 22, height: 20, borderRadius: 10, paddingHorizontal: 5, backgroundColor: t.accent, borderWidth: 2, borderColor: t.card }, pos]}
        className="items-center justify-center"
      >
        <Text style={{ fontSize: 10, fontWeight: "800", color: t.onAccent }}>{n > 99 ? "99+" : n}</Text>
      </View>
    ) : null;
  const myHub = showUserHome ? (
    <View style={{ gap: 14 }}>
      <TouchableOpacity
        onPress={() => navigation.navigate("MyHub", { initialTab: "payslip" })}
        activeOpacity={0.88}
        style={[{ borderRadius: RADIUS.card }, f.heroGlow]}
      >
        <LinearGradient
          colors={f.heroGradient}
          locations={[0, 0.6, 1]}
          start={{ x: 0.15, y: 0 }}
          end={{ x: 0.85, y: 1 }}
          style={{ borderRadius: RADIUS.card, padding: wide ? 18 : 16, flexDirection: "row", alignItems: "center", gap: 14, overflow: "hidden" }}
        >
          <LinearGradient
            pointerEvents="none"
            colors={[alpha(t.accent, 0.22), alpha(t.accent, 0)]}
            start={{ x: 1, y: 0 }}
            end={{ x: 0.4, y: 0.9 }}
            style={{ position: "absolute", top: 0, left: 0, right: 0, bottom: 0 }}
          />
          <IconTile Icon={Receipt} variant="glass" />
          <View style={{ flex: 1, minWidth: 0 }}>
            <Text style={{ fontSize: 17, fontWeight: "800", color: "#FFFFFF" }}>My HUB</Text>
            <Text style={{ fontSize: 13, fontWeight: "500", color: "rgba(255,255,255,0.75)", marginTop: 2 }} numberOfLines={1}>Check-in · Pay Slip · Form 16</Text>
          </View>
          <RowChevron onHero />
        </LinearGradient>
      </TouchableOpacity>

      {wide ? (
        // website: 2 x 2 tiles in the right column
        <View style={[card, { padding: 10, flexDirection: "row", flexWrap: "wrap", gap: 8 }]}>
          {quickLinks.map((q) => (
            <TouchableOpacity
              key={q.key}
              onPress={q.go}
              activeOpacity={0.8}
              className="flex-row items-center"
              style={{ flexBasis: "46%", flexGrow: 1, minWidth: 0, gap: 10, paddingVertical: 12, paddingHorizontal: 11, borderRadius: 18, backgroundColor: t.canvas, borderWidth: 1, borderColor: f.hairline }}
            >
              <View>
                <IconTile Icon={q.Icon} size={38} variant="white" />
                {unreadBadge(q.badge, { top: -7, right: -10 })}
              </View>
              <Text style={{ flex: 1, minWidth: 0, fontSize: 13.5, fontWeight: "700", color: t.dark }} numberOfLines={2}>{q.label}</Text>
            </TouchableOpacity>
          ))}
        </View>
      ) : (
        <View style={[card, { paddingVertical: 14, paddingHorizontal: 6, flexDirection: "row" }]}>
          {quickLinks.map((q) => (
            <TouchableOpacity key={q.key} onPress={q.go} activeOpacity={0.75} className="flex-1 items-center" style={{ paddingVertical: 2, gap: 8 }}>
              <View>
                <IconTile Icon={q.Icon} size={48} />
                {unreadBadge(q.badge, { top: -6, right: -8 })}
              </View>
              <Text style={{ fontSize: 12, fontWeight: "600", color: t.muted, textAlign: "center" }} numberOfLines={1}>{q.label}</Text>
            </TouchableOpacity>
          ))}
        </View>
      )}
    </View>
  ) : null;

  // ---------------- WEBSITE (laptop/PC): header, today strip, two columns ----------------
  if (wide) {
    return (
      <SafeAreaView style={{ flex: 1, backgroundColor: t.canvas }} edges={["top"]}>
        {/* nativeID: the website's shared stylesheet leaves this page in the company font (webDesktopStyles.web.ts) */}
        <View nativeID="paycore-themed" style={{ flex: 1 }}>
          <ScrollView
            showsVerticalScrollIndicator={false}
            contentContainerStyle={{ flexGrow: 1, paddingBottom: 40, backgroundColor: t.canvas }}
            style={{ flex: 1 }}
          >
            <View style={{ width: "100%", maxWidth: PAGE_MAX_WIDTH, alignSelf: "center" }}>
              {header}
              {todayStrip}
              <View className="flex-row items-start" style={{ gap: 22, paddingHorizontal: 44, marginTop: allow("ATTENDANCE") ? 24 : 20 }}>
                <View style={{ flex: 1, minWidth: 0, gap: 20 }}>
                  {services}
                  {calendar}
                </View>
                <View style={{ width: 372, gap: 20, marginTop: 40 }}>
                  {myHub}
                  {team}
                  {birthday}
                </View>
              </View>
            </View>
          </ScrollView>
        </View>
      </SafeAreaView>
    );
  }

  // ---------------- PHONE (and narrow windows): unchanged order ----------------
  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: t.primaryDark }} edges={["top"]}>
      <ScrollView
        refreshControl={
          <RefreshControl refreshing={isPullRefreshing} onRefresh={onPullRefresh} colors={[t.primary]} tintColor={t.onHero} />
        }
        showsVerticalScrollIndicator={false}
        contentContainerStyle={{ flexGrow: 1, paddingBottom: contentPadding, backgroundColor: t.canvas }}
        style={{ flex: 1 }}
      >
        {header}

        {/* 2. BODY */}
        <View className="max-w-6xl mx-auto w-full px-4 md:px-10" style={{ marginTop: allow("ATTENDANCE") ? -88 : 20, gap: 20 }}>
          {todayCard}
          {birthday}
          {services}
          {team}
          {calendar}
          {myHub}
        </View>
      </ScrollView>
    </SafeAreaView>
  );
}


// ---------------------------------------------------------------- small parts (look only)
/** "10:38 AM" -> 10:38 with a smaller AM, so it fits the half-width box in every company font */
function TimeValue({ t, value }: { t: HomeTheme; value: string }) {
  const m = /^(.*?)\s*([AaPp][Mm])$/.exec(String(value ?? ""));
  return (
    <Text style={{ fontSize: 16, fontWeight: "700", color: t.dark, fontVariant: ["tabular-nums"] }} numberOfLines={1}>
      {m ? m[1] : value}
      {m ? <Text style={{ fontSize: 11, fontWeight: "700", color: t.muted }}> {m[2].toUpperCase()}</Text> : null}
    </Text>
  );
}

function SectionTitle({ t, title, sub }: { t: HomeTheme; title: string; sub: string }) {
  return (
    <View className="flex-row items-baseline justify-between" style={{ paddingHorizontal: 6 }}>
      <Text style={{ fontSize: 20, lineHeight: 26, fontWeight: "800", letterSpacing: -0.4, color: t.dark }}>{title}</Text>
      <Text style={{ fontSize: 13, fontWeight: "600", color: t.low }}>{sub}</Text>
    </View>
  );
}

function ServiceCard({
  t, f, width, Icon, title, sub, badge, badgeBg, badgeFg, onPress,
}: {
  t: HomeTheme; f: Finish; width: string; Icon: any; title: string; sub: string;
  badge: string; badgeBg: string; badgeFg: string; onPress: () => void;
}) {
  return (
    <TouchableOpacity
      onPress={onPress}
      activeOpacity={0.85}
      style={[{ width: width as any, minHeight: 150, backgroundColor: t.card, borderRadius: RADIUS.card, padding: 16, justifyContent: "space-between" }, f.card]}
    >
      <View className="flex-row items-start justify-between" style={{ gap: 6 }}>
        <IconTile Icon={Icon} />
        <View style={{ flexShrink: 1, backgroundColor: badgeBg, borderRadius: 999, paddingHorizontal: 10, paddingVertical: 4 }}>
          <Text style={{ fontSize: 11, fontWeight: "700", color: badgeFg }} numberOfLines={1}>{badge}</Text>
        </View>
      </View>
      <View style={{ paddingTop: 20 }}>
        <Text style={{ fontSize: 16, lineHeight: 22, fontWeight: "700", letterSpacing: -0.2, color: t.dark }} numberOfLines={1}>{title}</Text>
        <Text style={{ fontSize: 13, fontWeight: "500", color: t.low, marginTop: 3 }} numberOfLines={1}>{sub}</Text>
      </View>
    </TouchableOpacity>
  );
}
