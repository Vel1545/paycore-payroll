import React, { useState, useEffect, useRef } from "react";
import { AppState, AppStateStatus } from "react-native";
import { sourceLabel } from "../components/SourceBadge";
import {
  View,
  RefreshControl,
  TouchableOpacity,
  Alert,
  StyleSheet,
  Platform,
  Image,
  ActivityIndicator,
  ScrollView,
  Modal,
  Linking,
} from "react-native";
import { CameraView, useCameraPermissions } from "expo-camera";
import AsyncStorage from "@react-native-async-storage/async-storage";
import * as Location from "expo-location";
import {
  ChevronLeft,
  Camera as CameraIcon,
  ChevronRight,
  MapPin,
  CheckCircle2,
  AlertTriangle,
  RefreshCw,
  Check,
  LogOut,
  Coffee,
  Utensils,
  Play,
  Pause,
  Building2,
  Home,
  Briefcase,
  Undo2,
  Lock,
  History,
} from "lucide-react-native";
import { UserSession } from "../services/UserSession";
import { startShiftTracking, stopShiftTracking, reportTrackingStatus } from "../services/shiftTrackingManager";
import { getTrackingReadiness, readinessMissing } from "../services/trackingReadiness";
import TrackingSetupModal from "../components/TrackingSetupModal";
import { BASE_HOST } from "../constants/config";
import { useIsFocused } from "@react-navigation/native";
import { useResponsive, PAGE_MAX_WIDTH } from "../hooks/useResponsive";

import { SafeAreaView } from "react-native-safe-area-context";
import { LinearGradient } from "expo-linear-gradient";
import { Text } from "../components/ui/AppText";
import { IconTile, PillButton, TimeText } from "../components/ui/Finish";
import { finish, RADIUS } from "../theme/finish";
import { useTabBarSpace } from "../hooks/useTabBarSpace";
import { alpha, useBrand } from "../theme/brandTheme";
// Optional: shrinks the selfie so low-memory phones do not crash on a full-size photo.
// Install with: npx expo install expo-image-manipulator (needs a new build)
let ImageManipulator: any = null;
try {
  ImageManipulator = require("expo-image-manipulator");
} catch {
  /* not installed: the photo is used as taken */
}

// Fallback when the in-app camera will not start: the phone's own camera app (expo-image-picker).
// Loaded safely so an older build without the module simply hides the "Use phone camera" button.
let ImagePicker: any = null;
try {
  ImagePicker = require("expo-image-picker");
} catch {
  /* not in this build */
}
const PHONE_CAMERA_AVAILABLE = Platform.OS !== "web" && typeof ImagePicker?.launchCameraAsync === "function";

interface PunchClockScreenProps {
  navigation: {
    goBack: () => void;
    navigate: (screen: string, params?: Record<string, unknown>) => void;
    canGoBack?: () => boolean;
  };
}

type PunchState = "NOT_CHECKED_IN" | "WORKING" | "ON_BREAK" | "CHECKED_OUT";
type AttendanceMode = "OFFICE" | "WFH" | "SALES";

interface BreakSessionItem {
  id: string;
  title: string;
  startTime: string;
  endTime: string;
  durationMinutes: number;
  durationSeconds?: number;
  type: "TEA" | "LUNCH" | "PERSONAL";
}

interface GeofenceConfig {
  branch_name?: string;
  latitude: number;
  longitude: number;
  radius_meters?: number;
}

interface PunchResponsePayload {
  status: string;
  statusCode?: number;
  workMode?: string;
  punchId?: string;
  message?: string;
  requiresLiveTracking?: boolean;
  recovered?: boolean;
  [key: string]: any;
}

interface Fix {
  latitude: number;
  longitude: number;
  isMock: boolean;
  accuracy: number | null; // meters; a large value means a weak / approximate position
  ts: number;
}

interface GeoResult {
  eligible: boolean;
  distance: number | null;
  branch: GeofenceConfig | null;
}

interface FetchResult {
  state: PunchState;
  requiresTracking?: boolean;
}

const API_BASE_URL = `${BASE_HOST}/api/attendance`;
const TOTAL_BREAK_LIMIT_MINS = 80;

// Server "break_rules" (BreakRuleService.status): fixed windows for office / WFH staff
type BreakSlotState = "UPCOMING" | "OPEN" | "ACTIVE" | "TAKEN" | "CLOSED";
type BreakSlotInfo = {
  slot: "MORNING" | "LUNCH" | "EVENING";
  title: string;
  state: BreakSlotState;
  window?: string;
  start?: string;
  end?: string;
  minutes?: number;
  closesInMinutes?: number;
};
type BreakRules = {
  applies: boolean;
  lunchMinutes?: number;
  penaltyInr?: number;
  autoPenalty?: boolean;   // false: penalty is only a warning, the admin decides
  slots?: BreakSlotInfo[];
  activeSlot?: string;
  activeDeadlineEpochMs?: number;
  activeEndBy?: string;
};

/** "₹50 penalty" when charged automatically, "₹50 penalty may apply" when the admin decides */
const penaltyText = (r: BreakRules | null) => `₹${r?.penaltyInr ?? 50} penalty${r?.autoPenalty ? "" : " may apply"}`;

const slotHint = (s: BreakSlotInfo, penalty: number, auto = true): string => {
  switch (s.state) {
    case "OPEN":
      return s.slot === "LUNCH"
        ? `Any time · max ${s.minutes ?? 50} min · ₹${penalty}${auto ? "" : " may apply"} if not ended`
        : `Open now till ${s.end}${s.closesInMinutes !== undefined ? ` (${s.closesInMinutes + 1} min left)` : ""}`;
    case "UPCOMING":
      return `Opens at ${s.start} (${s.window})`;
    case "TAKEN":
      return "Already taken today";
    case "ACTIVE":
      return "Running now";
    default:
      return `Closed · only ${s.window}`;
  }
};
const NETWORK_TIMEOUT_MS = 10000;
const PUNCH_TIMEOUT_MS = 25000; // slow servers / cold starts
const LOCATION_TIMEOUT_MS = 8000;
const LOCATION_MAX_AGE_MS = 20000; // a punch may reuse a fix this fresh
// Geofenced punches need a position at least this accurate. Stricter on iPhone (Precise Location can be off);
// lenient on Android for the first rollout, only clearly useless fixes (e.g. +-2000 m) are refused.
const MAX_PUNCH_ACCURACY_M = Platform.OS === "android" ? 300 : 150;
const PRECISE_LOCATION_HINT =
  Platform.OS === "ios"
    ? "Open Settings > Privacy & Security > Location Services, choose this app and turn on Precise Location."
    : Platform.OS === "web"
    ? "In Settings > Privacy & Security > Location Services, set Safari Websites to While Using the App and turn on Precise Location."
    : "Turn on 'Precise location' for this app in Settings.";
const CAMERA_CAPTURE_TIMEOUT_MS = 10000;
const CAMERA_REMOUNT_AFTER_BG_MS = 10000; // remount the camera only after a REAL background period
// Some phones (often Xiaomi / Oppo / Vivo / older Android) never send "camera ready" although the camera works:
// after this wait the camera is restarted once automatically, then "Take photo anyway" / "Use phone camera" appear.
const CAMERA_READY_TIMEOUT_MS = 12000;
const RESUME_REFRESH_MIN_AWAY_MS = 3000; // ignore brief focus blips (permission dialogs etc.)
const RESTART_WINDOW_MINUTES = 15; // matches the server-side window in restartShift()
// The selfie is only a camera check on the phone and is NOT stored, so no upload ticket is requested.
// Set to true only if you later store photos and /upload-ticket returns a real key.
const USE_UPLOAD_TICKET = false;
const SELFIE_NOT_STORED = "NOT_STORED";
// Punch made with "Continue without photo" (camera broken): sent as the selfie key so HR can find these punches
const SELFIE_CAMERA_FAILED = "CAMERA_FAILED";
const NO_PHOTO = "NO_PHOTO"; // capturedPhotoUri value meaning "continuing without a photo"

// ---------------------------------------------------------------------------
// Helpers (pure, outside the component so they never re-create)
// ---------------------------------------------------------------------------
const notify = (title: string, message: string) => {
  if (Platform.OS === "web") window.alert(`${title}\n\n${message}`);
  else Alert.alert(title, message);
};

// react-native-web has no Alert.alert, so confirmations use the browser dialog there
const confirmAction = (title: string, message: string, confirmText: string, onConfirm: () => void) => {
  if (Platform.OS === "web") {
    if (window.confirm(`${title}\n\n${message}`)) onConfirm();
    return;
  }
  Alert.alert(title, message, [
    { text: "Cancel", style: "cancel" },
    { text: confirmText, style: "destructive", onPress: onConfirm },
  ]);
};

const fetchWithTimeout = async (
  url: string,
  options: RequestInit = {},
  timeoutMs: number = NETWORK_TIMEOUT_MS
): Promise<Response> => {
  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(url, { ...options, signal: controller.signal });
  } finally {
    clearTimeout(timeoutId);
  }
};

const withTimeout = <T,>(promise: Promise<T>, ms: number, label: string): Promise<T> =>
  Promise.race([
    promise,
    new Promise<never>((_, reject) => setTimeout(() => reject(new Error(`${label} timed out`)), ms)),
  ]);

const sleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

// Full-size front-camera photos (12-48 MP) can run a 2-3 GB phone out of memory and white-screen the app
const shrinkPhoto = async (uri: string): Promise<string> => {
  if (!ImageManipulator) return uri;
  try {
    return await withTimeout(
      (async () => {
        if (typeof ImageManipulator.manipulate === "function") {
          const ctx = ImageManipulator.manipulate(uri); // current API
          ctx.resize({ width: 720 });
          const image = await ctx.renderAsync();
          const out = await image.saveAsync({ compress: 0.6, format: ImageManipulator.SaveFormat.JPEG });
          return out.uri as string;
        }
        const out = await ImageManipulator.manipulateAsync(uri, [{ resize: { width: 720 } }], {
          compress: 0.6,
          format: ImageManipulator.SaveFormat.JPEG,
        });
        return out.uri as string;
      })(),
      8000,
      "Photo resize"
    );
  } catch (e) {
    console.warn("Photo resize failed, using the original:", e);
    return uri;
  }
};

// Sends the punch. A busy server (500 / 503 / 429) saved nothing, so it is retried up to 3 times.
// A timeout is NOT retried blindly: the server may still be working, so the caller asks the server instead.
const postPunch = async (payload: object): Promise<{ res: Response; body: PunchResponsePayload }> => {
  let lastError: any = new Error("Failed to record attendance punch.");
  for (let attempt = 0; attempt < 3; attempt++) {
    if (attempt > 0) await sleep(attempt === 1 ? 1500 : 3500);
    try {
      const res = await fetchWithTimeout(
        `${API_BASE_URL}/punch`,
        { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(payload) },
        PUNCH_TIMEOUT_MS
      );
      let body: PunchResponsePayload = { status: "" };
      try {
        body = await res.json();
      } catch {
        /* the body was not JSON */
      }
      if (res.status === 500 || res.status === 503 || res.status === 429) {
        lastError = new Error(body.message || "The server is busy. Please try again.");
        continue;
      }
      return { res, body };
    } catch (e: any) {
      if (e?.name === "AbortError") throw e;
      lastError = e; // network error: retry
    }
  }
  throw lastError;
};

// Display formatter for IST
const formatToIST = (dateInput?: number | string | Date | null) => {
  if (!dateInput) return "--:--";
  try {
    let date: Date;
    if (typeof dateInput === "string") {
      // Fix Android Hermes issue with SQL "YYYY-MM-DD HH:mm:ss" timestamps
      date = new Date(dateInput.replace(" ", "T"));
    } else if (typeof dateInput === "number") {
      date = new Date(dateInput);
    } else {
      date = dateInput;
    }
    if (!date || isNaN(date.getTime())) return "--:--";
    return date.toLocaleTimeString("en-IN", {
      timeZone: "Asia/Kolkata",
      hour12: true,
      hour: "2-digit",
      minute: "2-digit",
      second: "2-digit",
    });
  } catch (e) {
    console.warn("Date formatting error:", e);
    return "--:--";
  }
};

// Same raw SQL timestamp shape, but as a Date for arithmetic
const parseRawTimestamp = (dateInput?: number | string | Date | null): Date | null => {
  if (!dateInput) return null;
  try {
    let date: Date;
    if (typeof dateInput === "string") date = new Date(dateInput.replace(" ", "T"));
    else if (typeof dateInput === "number") date = new Date(dateInput);
    else date = dateInput;
    return isNaN(date.getTime()) ? null : date;
  } catch {
    return null;
  }
};

const fmtHMS = (totalSeconds: number) => {
  const s = Math.max(0, Math.floor(totalSeconds));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const sec = s % 60;
  return `${String(h).padStart(2, "0")}:${String(m).padStart(2, "0")}:${String(sec).padStart(2, "0")}`;
};

const formatBreakDuration = (totalSeconds?: number, totalMinutes?: number) => {
  if (totalSeconds !== undefined) {
    const m = Math.floor(totalSeconds / 60);
    const s = totalSeconds % 60;
    if (m === 0) return `${s}s`;
    if (s === 0) return `${m}m`;
    return `${m}m ${s}s`;
  }
  return `${totalMinutes || 0}m`;
};

// Haversine distance (meters)
const calculateDistance = (lat1: number, lon1: number, lat2: number, lon2: number) => {
  const R = 6371e3;
  const phi1 = (lat1 * Math.PI) / 180;
  const phi2 = (lat2 * Math.PI) / 180;
  const deltaPhi = ((lat2 - lat1) * Math.PI) / 180;
  const deltaLambda = ((lon2 - lon1) * Math.PI) / 180;
  const a =
    Math.sin(deltaPhi / 2) * Math.sin(deltaPhi / 2) +
    Math.cos(phi1) * Math.cos(phi2) * Math.sin(deltaLambda / 2) * Math.sin(deltaLambda / 2);
  return Math.round(R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a)));
};

// Pure geofence decision for ONE fix. Used for both the on-screen status and the punch gate,
// so a punch is always judged on the fresh fix, never on an older state value.
const computeGeofence = (
  lat: number,
  lng: number,
  branches: GeofenceConfig[],
  mode: AttendanceMode,
  exempt: boolean
): GeoResult => {
  let minDistance = Infinity;
  let matched: GeofenceConfig | null = null;
  let inside = false;

  for (const b of branches || []) {
    const dist = calculateDistance(lat, lng, b.latitude, b.longitude);
    const radius = b.radius_meters || 200;
    if (dist < minDistance) {
      minDistance = dist;
      matched = b;
    }
    if (dist <= radius) inside = true;
  }

  const distance = minDistance === Infinity ? null : minDistance;
  if (mode === "WFH" || exempt) return { eligible: true, distance, branch: matched }; // distance is only informational
  if (!branches || branches.length === 0) return { eligible: false, distance: null, branch: null };
  return { eligible: inside, distance, branch: matched };
};

// ---------------------------------------------------------------------------
// Timer that ticks by itself, so the whole screen no longer re-renders every second
// ---------------------------------------------------------------------------
const LiveTimer = React.memo(function LiveTimer({
  baseSeconds,
  anchorMs,
  running,
  offsetMs,
  className,
  style,
}: {
  baseSeconds: number;
  anchorMs: number;
  running: boolean;
  offsetMs: number;
  className?: string;
  style?: any;
}) {
  const [, setTick] = useState(0);
  useEffect(() => {
    if (!running) return;
    const id = setInterval(() => setTick((t) => t + 1), 1000);
    return () => clearInterval(id);
  }, [running]);

  const elapsed = running ? Math.max(0, Math.floor((Date.now() + offsetMs - anchorMs) / 1000)) : 0;
  return <Text className={className} style={style}>{fmtHMS(baseSeconds + elapsed)}</Text>;
});

// ---------------------------------------------------------------------------
// Camera error boundary: a render error inside the camera block no longer blanks the screen
// ---------------------------------------------------------------------------
class CameraErrorBoundary extends React.Component<
  { children: React.ReactNode; onReset: () => void },
  { hasError: boolean }
> {
  constructor(props: any) {
    super(props);
    this.state = { hasError: false };
  }
  static getDerivedStateFromError() {
    return { hasError: true };
  }
  componentDidCatch(error: any, info: any) {
    console.warn("Camera section crashed:", error, info);
  }
  render() {
    if (this.state.hasError) {
      return (
        <View className="w-72 h-72 rounded-full border-2 border-dashed border-rose-400 bg-rose-50 items-center justify-center p-4">
          <AlertTriangle size={26} color="#E4453C" />
          <Text className="text-xs font-black text-brand-dark mt-2 text-center">Camera failed to load</Text>
          <TouchableOpacity
            onPress={() => {
              this.setState({ hasError: false });
              this.props.onReset();
            }}
            className="bg-brand-primary px-4 py-2 rounded-full mt-2.5 active:opacity-90 shadow-xs"
          >
            <Text className="text-white text-[10px] font-black uppercase">Retry Camera</Text>
          </TouchableOpacity>
        </View>
      );
    }
    return this.props.children;
  }
}

export default function PunchClockScreen({ navigation }: PunchClockScreenProps) {
  const { isWebDesktop } = useResponsive();
  const isFocused = useIsFocused();
  const cameraRef = useRef<any>(null);
  const [permission, requestPermission] = useCameraPermissions();
  const EMP_ID = UserSession.empId || "EMP1042";
  const role = UserSession.role || "IN_OFFICE";
  const [workMode, setWorkMode] = useState<string>("IN_OFFICE"); // default_work_mode from the employee config

  // ----- camera lifecycle -----
  const [cameraError, setCameraError] = useState<string | null>(null);
  const [cameraReady, setCameraReady] = useState(false);
  const [cameraKey, setCameraKey] = useState(0); // bump to force a full native remount
  // true = the camera never said "ready" even after one automatic restart; it stays on screen and
  // the user can still try the shutter ("Take photo anyway") or use the phone camera app
  const [cameraSlow, setCameraSlow] = useState(false);
  const cameraAutoRetried = useRef(false);
  const noPhotoRef = useRef(false); // the current punch is "without photo" (camera broken)
  const [appActive, setAppActive] = useState(AppState.currentState === "active");

  // ----- screen state -----
  const [stateStatus, setStateStatus] = useState<"loading" | "ready" | "error">("loading");
  const [currentDateIST, setCurrentDateIST] = useState("");
  const [userDistance, setUserDistance] = useState<number | null>(null);
  const [isWithinGeofence, setIsWithinGeofence] = useState(false);
  const [capturedPhotoUri, setCapturedPhotoUri] = useState<string | null>(null);
  const [isVerifying, setIsVerifying] = useState(false);
  const [isSyncing, setIsSyncing] = useState(false); // true only while a user action (punch / break) runs
  const [hasInitialFix, setHasInitialFix] = useState(false);
  const [userAccuracy, setUserAccuracy] = useState<number | null>(null);
  const [isPullRefreshing, setIsPullRefreshing] = useState(false);
  const [, setRestartTick] = useState(0);

  const [activeBranchName, setActiveBranchName] = useState<string>("Assigned Office");
  const [geofenceRules, setGeofenceRules] = useState<GeofenceConfig[]>([]);
  const [allowedRadiusMeters, setAllowedRadiusMeters] = useState<number>(200);
  const [isGeofenceExempt, setIsGeofenceExempt] = useState(false);

  // ----- today's schedule rules, sent by the server in /today -----
  const [schedule, setSchedule] = useState<{
    isFlexi: boolean;
    requiredMinutes: number;
    isWeeklyOff: boolean;
    wfhPolicy: boolean;
    wfhAllowedToday: boolean | null; // null = old server, keep the old behaviour
    odWaiverEnabled: boolean;
    odFullDay: boolean;
    odWindows: { from: string; to: string }[];
  }>({
    isFlexi: false,
    requiredMinutes: 460,
    isWeeklyOff: false,
    wfhPolicy: false,
    wfhAllowedToday: null,
    odWaiverEnabled: false,
    odFullDay: false,
    odWindows: [],
  });
  const scheduleRef = useRef(schedule);
  scheduleRef.current = schedule;

  const [activeMode, setActiveMode] = useState<AttendanceMode>("OFFICE");
  const [attendanceState, setAttendanceState] = useState<PunchState>("NOT_CHECKED_IN");
  const [checkInTime, setCheckInTime] = useState<string | null>(null);
  // where today's check-in / check-out came from (BIOMETRIC / PHONE), shown as "via Biometric"
  const [checkInSource, setCheckInSource] = useState<string | null>(null);
  const [checkOutSource, setCheckOutSource] = useState<string | null>(null);
  const [checkOutTime, setCheckOutTime] = useState<string | null>(null);
  const [lastCheckoutRaw, setLastCheckoutRaw] = useState<Date | null>(null);
  const [isRestarting, setIsRestarting] = useState(false);

  // worked time = base (from server) + time since anchor while WORKING
  const [workedBase, setWorkedBase] = useState(0);
  const [workedAnchorMs, setWorkedAnchorMs] = useState(Date.now());
  const [usedBreakMinutes, setUsedBreakMinutes] = useState(0);
  const [activeBreakType, setActiveBreakType] = useState<string | null>(null);
  const [activeBreakStartTime, setActiveBreakStartTime] = useState<string | null>(null);
  const [breakAnchorMs, setBreakAnchorMs] = useState<number | null>(null);
  const [isBreakModalVisible, setIsBreakModalVisible] = useState(false);
  // Fixed break times (office / WFH staff) from the server; applies = false keeps the old 80-minute pool
  const [breakRules, setBreakRules] = useState<BreakRules | null>(null);
  // an earlier day with a check-in but no check-out (phone or biometric machine): raise a missed check-out request
  const [openCheckoutDate, setOpenCheckoutDate] = useState<string | null>(null);
  const [breakHistory, setBreakHistory] = useState<BreakSessionItem[]>([]);

  // ----- refs (always hold the latest value, safe to read inside async code) -----
  const serverOffsetMs = useRef(0);
  const activeModeRef = useRef<AttendanceMode>(activeMode);
  const exemptRef = useRef(isGeofenceExempt);
  const geofenceRulesRef = useRef<GeofenceConfig[]>([]);
  const attendanceStateRef = useRef<PunchState>(attendanceState);
  const prevStateRef = useRef<PunchState | null>(null);
  const workedBaseRef = useRef(0);
  const workedAnchorRef = useRef(Date.now());
  const breakAnchorRef = useRef<number | null>(null);
  const stateReq = useRef(0); // newest state request wins; bumped by local changes too
  const lastFetchAtRef = useRef(0);
  const busyRef = useRef(false);
  const lastFixRef = useRef<Fix | null>(null);
  const inFlightLocation = useRef<Promise<Fix | null> | null>(null);
  const trackingResumeTried = useRef(false);
  const hasMountedOnce = useRef(false);

  activeModeRef.current = activeMode;
  exemptRef.current = isGeofenceExempt;
  attendanceStateRef.current = attendanceState;

  const getSyncedNowMs = () => Date.now() + serverOffsetMs.current;

  // True while an APPROVED On-Duty covers this moment (whole day, or inside the approved hours).
  // The server applies the same rule, so the app and server always agree.
  const isOdActiveNow = () => {
    const sc = scheduleRef.current;
    if (!sc.odWaiverEnabled) return false;
    if (sc.odFullDay) return true;
    if (sc.odWindows.length === 0) return false;
    let hhmm = new Date(getSyncedNowMs()).toLocaleTimeString("en-GB", {
      timeZone: "Asia/Kolkata",
      hour12: false,
      hour: "2-digit",
      minute: "2-digit",
    });
    if (hhmm.startsWith("24")) hhmm = "00" + hhmm.slice(2);
    return sc.odWindows.some((w) => hhmm >= w.from && hhmm <= w.to);
  };

  const updateDateLabel = () => {
    setCurrentDateIST(
      new Date(getSyncedNowMs()).toLocaleDateString("en-IN", {
        timeZone: "Asia/Kolkata",
        weekday: "short",
        day: "numeric",
        month: "short",
      })
    );
  };

  const resetCamera = () => {
    setCameraReady(false);
    setCameraError(null);
    setCameraSlow(false);
    setCameraKey((k) => k + 1);
  };

  // "without photo" lasts only while the placeholder is shown (cleared after the punch / on retake)
  useEffect(() => {
    if (capturedPhotoUri !== NO_PHOTO) noPhotoRef.current = false;
  }, [capturedPhotoUri]);

  // the user pressed "Retry camera": allow one more silent automatic restart after it
  const retryCamera = () => {
    cameraAutoRetried.current = false;
    resetCamera();
  };

  const setWork = (base: number, anchor: number) => {
    workedBaseRef.current = base;
    workedAnchorRef.current = anchor;
    setWorkedBase(base);
    setWorkedAnchorMs(anchor);
  };

  const setBreakAnchor = (ms: number | null) => {
    breakAnchorRef.current = ms;
    setBreakAnchorMs(ms);
  };

  // Single lock for every user action: no overlapping punches / breaks, one spinner, no double taps
  const runExclusive = async (fn: () => Promise<void>) => {
    if (busyRef.current) return;
    busyRef.current = true;
    setIsSyncing(true);
    try {
      await fn();
    } finally {
      busyRef.current = false;
      setIsSyncing(false);
    }
  };

  // ----------------------------- server time -----------------------------
  const syncServerTimeOffset = async () => {
    try {
      const response = await fetchWithTimeout(`${API_BASE_URL}/server-time`, {}, 6000);
      if (!response.ok) return;
      const data = await response.json();
      const serverTimestamp =
        typeof data.serverTime === "number" ? data.serverTime : new Date(data.serverTime).getTime();
      serverOffsetMs.current = serverTimestamp - Date.now();
      updateDateLabel();
    } catch (error) {
      console.warn("Could not sync server time offset; using local clock", error);
    }
  };

  // ----------------------------- location -----------------------------
  const applyGeofenceToScreen = (
    lat: number,
    lng: number,
    rules: GeofenceConfig[],
    mode: AttendanceMode,
    exempt: boolean
  ) => {
    const r = computeGeofence(lat, lng, rules, mode, exempt);
    setIsWithinGeofence(r.eligible);
    setUserDistance(r.distance);
    if (!(mode === "WFH" || exempt) && r.branch) {
      setActiveBranchName(r.branch.branch_name || "Office HQ");
      setAllowedRadiusMeters(r.branch.radius_meters || 200);
    }
  };

  // interactive=false never shows a dialog or alert (safe from background/focus triggers)
  const ensureLocationPermission = async (interactive: boolean): Promise<boolean> => {
    try {
      const current = await Location.getForegroundPermissionsAsync();
      if (current.status === "granted") return true;
      if (!interactive) return false;
      const asked = await Location.requestForegroundPermissionsAsync();
      if (asked.status === "granted") return true;
      if (Platform.OS === "web") {
        window.alert("GPS Location access is mandatory to punch attendance.");
      } else {
        Alert.alert(
          "Location Permission Needed",
          "GPS location is required to punch attendance. Please allow location access for this app in Settings.",
          [
            { text: "Cancel", style: "cancel" },
            { text: "Open Settings", onPress: () => Linking.openSettings() },
          ]
        );
      }
      return false;
    } catch {
      return false;
    }
  };

  const refreshLocation = (
    opts: { interactive?: boolean; maxAgeMs?: number; rules?: GeofenceConfig[]; exempt?: boolean } = {}
  ): Promise<Fix | null> => {
    const { interactive = false, maxAgeMs = 0, rules, exempt } = opts;

    const cached = lastFixRef.current;
    if (maxAgeMs > 0 && cached && Date.now() - cached.ts <= maxAgeMs) return Promise.resolve(cached);
    // A request is already running: share it instead of failing the caller
    if (inFlightLocation.current) return inFlightLocation.current;

    const run = (async (): Promise<Fix | null> => {
      setIsVerifying(true);
      try {
        if (!(await ensureLocationPermission(interactive))) return null;

        const location = await withTimeout(
          Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.High }),
          LOCATION_TIMEOUT_MS,
          "Location request"
        );
        if (!location?.coords) return null;

        const fix: Fix = {
          latitude: location.coords.latitude,
          longitude: location.coords.longitude,
          isMock: Boolean(location.mocked),
          accuracy: location.coords.accuracy ?? null,
          ts: Date.now(),
        };
        lastFixRef.current = fix;
        applyGeofenceToScreen(
          fix.latitude,
          fix.longitude,
          rules ?? geofenceRulesRef.current,
          activeModeRef.current,
          exempt ?? exemptRef.current
        );
        setHasInitialFix(true);
        setUserAccuracy(fix.accuracy);
        return fix;
      } catch (error) {
        console.warn("GPS error:", error);
        if (interactive) {
          notify("GPS Error", "Could not get your location. Please check that location is turned on and try again.");
        }
        return null;
      } finally {
        setIsVerifying(false);
        inFlightLocation.current = null;
      }
    })();

    inFlightLocation.current = run;
    return run;
  };

  // ----------------------------- tracking (never affects a punch result) -----------------------------
  // Setup screen (Allow all the time, precise, GPS, battery): after a sales check-in, and at most once a day when the
  // Punch screen opens during a tracked shift - only when something on the phone would stop the tracking.
  const [setupVisible, setSetupVisible] = useState(false);
  const maybeShowTrackingSetup = async (force: boolean) => {
    if (Platform.OS !== "android") return;
    try {
      const r = await getTrackingReadiness();
      if (r.batteryUnrestricted === false) {
        reportTrackingStatus(EMP_ID, "BATTERY_RESTRICTED",
          "Battery optimisation is ON for PayCore - the phone may stop tracking in the background").catch(() => {});
      }
      if (!readinessMissing(r)) return;
      const key = `tracking_setup_shown_${new Date().toISOString().slice(0, 10)}`;
      if (!force && (await AsyncStorage.getItem(key))) return;
      await AsyncStorage.setItem(key, "1");
      setSetupVisible(true);
    } catch {
      /* the setup screen is only a helper */
    }
  };

  const startTrackingIfNeeded = async (requires?: boolean) => {
    const track = requires ?? (exemptRef.current || activeModeRef.current === "SALES");
    if (!track) return;
    try {
      const r = await startShiftTracking(EMP_ID, "SALES");
      if (r?.warning) notify("Location Tracking", r.warning);
    } catch (e) {
      console.warn("Could not start tracking:", e);
    }
    maybeShowTrackingSetup(true);
  };

  // Resume after an app restart / stop after check-out. Tried once per screen mount so a denied
  // permission can never open a prompt or the settings page on every resume.
  const syncTracking = (state: PunchState, requires: boolean | undefined) => {
    const prev = prevStateRef.current;
    prevStateRef.current = state;
    const track = requires ?? exemptRef.current;
    if (!track) return;

    if ((state === "WORKING" || state === "ON_BREAK") && !trackingResumeTried.current) {
      trackingResumeTried.current = true;
      startShiftTracking(EMP_ID, "SALES")
        .catch((e) => console.warn("Resume tracking failed:", e))
        .finally(() => maybeShowTrackingSetup(false));
    } else if (state === "CHECKED_OUT" && prev !== "CHECKED_OUT") {
      stopShiftTracking().catch(() => {});
    }
  };

  // ----------------------------- attendance state -----------------------------
  // Applies the server state FIRST and starts GPS afterwards without waiting for it,
  // so the page never sits in "loading" because of a slow GPS fix.
  // quiet = state only (no GPS): used by the light poll that picks up breaks started on the biometric machine
  const fetchTodayAttendanceState = async (opts?: { quiet?: boolean }): Promise<FetchResult | null> => {
    lastFetchAtRef.current = Date.now();
    const my = ++stateReq.current;
    try {
      const response = await fetchWithTimeout(`${API_BASE_URL}/today?empId=${EMP_ID}`, {}, NETWORK_TIMEOUT_MS);
      if (!response.ok) throw new Error(`Attendance fetch returned ${response.status}`);
      const data = await response.json();

      // ---- parse everything first ----
      let parsedBranches: GeofenceConfig[] = geofenceRulesRef.current;
      if (data.config?.geofence_config_json) {
        try {
          const raw =
            typeof data.config.geofence_config_json === "string"
              ? JSON.parse(data.config.geofence_config_json)
              : data.config.geofence_config_json;
          parsedBranches = Array.isArray(raw) ? raw : [raw];
        } catch (parseErr) {
          console.warn("Failed to parse geofence_config_json:", parseErr);
        }
      }
      const exemptFlag = Boolean(data.config?.is_geofence_exempt);

      let history: BreakSessionItem[] | null = null;
      if (data.break_history_json) {
        try {
          const parsed =
            typeof data.break_history_json === "string" ? JSON.parse(data.break_history_json) : data.break_history_json;
          if (Array.isArray(parsed)) history = parsed;
        } catch (parseErr) {
          console.warn("Failed to parse break_history_json:", parseErr);
        }
      }

      const onBreak = Boolean(data.first_punch_in) && !data.last_punch_out && Boolean(data.is_on_break);
      let breakAnchor: number | null = null;
      if (onBreak) {
        // 1. the server's break start (works for machine breaks, other phones, reinstalls); 2. this phone's own; 3. now
        const serverStart = Number(data.active_break_start_epoch_ms);
        breakAnchor = Number.isFinite(serverStart) && serverStart > 0 ? serverStart : breakAnchorRef.current;
        if (!breakAnchor) {
          try {
            const saved = await AsyncStorage.getItem("active_break_timestamp");
            breakAnchor = saved ? parseInt(saved, 10) : getSyncedNowMs();
          } catch {
            breakAnchor = getSyncedNowMs();
          }
        }
      }

      // A newer request, or a local change (punch / break), already won: drop this stale answer
      if (my !== stateReq.current) return null;

      // ---- apply in one go ----
      geofenceRulesRef.current = parsedBranches;
      exemptRef.current = exemptFlag;
      setGeofenceRules(parsedBranches);
      setIsGeofenceExempt(exemptFlag);
      setWorkMode(String(data.config?.default_work_mode || "IN_OFFICE").toUpperCase());
      setSchedule({
        isFlexi: data.is_flexi === true,
        requiredMinutes: Number(data.required_work_minutes) > 0 ? Number(data.required_work_minutes) : 460,
        isWeeklyOff: data.is_weekly_off === true,
        wfhPolicy: data.wfh_policy === true,
        wfhAllowedToday: typeof data.wfh_allowed_today === "boolean" ? data.wfh_allowed_today : null,
        odWaiverEnabled: data.od_waiver_enabled === true,
        odFullDay: data.od_full_day === true,
        odWindows: Array.isArray(data.od_windows)
          ? data.od_windows.filter((w: any) => w && w.from && w.to).map((w: any) => ({ from: String(w.from), to: String(w.to) }))
          : [],
      });
      if (parsedBranches.length > 0) {
        setActiveBranchName(parsedBranches[0].branch_name || "Office HQ");
        setAllowedRadiusMeters(parsedBranches[0].radius_meters || 200);
      }

      if (data.work_mode) {
        const mode: AttendanceMode =
          data.work_mode === "SALES" ? "SALES" : data.work_mode === "WFH" ? "WFH" : "OFFICE";
        activeModeRef.current = mode;
        setActiveMode(mode);
      }

      setUsedBreakMinutes(data.break_minutes || 0);
      setOpenCheckoutDate(typeof data.open_checkout_date === "string" && data.open_checkout_date ? data.open_checkout_date : null);
      if (history) setBreakHistory(history);
      setBreakRules(data.break_rules && typeof data.break_rules === "object" ? (data.break_rules as BreakRules) : null);

      setCheckInSource(typeof data.check_in_source === "string" ? data.check_in_source : null);
      setCheckOutSource(typeof data.check_out_source === "string" ? data.check_out_source : null);
      let nextState: PunchState = "NOT_CHECKED_IN";
      if (data.first_punch_in) {
        setCheckInTime(formatToIST(data.first_punch_in));
        if (data.last_punch_out) {
          nextState = "CHECKED_OUT";
          setCheckOutTime(formatToIST(data.last_punch_out));
          setLastCheckoutRaw(parseRawTimestamp(data.last_punch_out));
          setBreakAnchor(null);
        } else if (onBreak) {
          nextState = "ON_BREAK";
          const startVal = data.active_break_start_time || data.current_break?.startTime;
          if (startVal) setActiveBreakStartTime(formatToIST(startVal));
          if (data.active_break_title || data.current_break?.title) {
            setActiveBreakType(data.active_break_title || data.current_break.title);
          }
          setBreakAnchor(breakAnchor);
        } else {
          nextState = "WORKING";
          setBreakAnchor(null);
          // the server says "not on break": drop any stale local break cache
          AsyncStorage.multiRemove(["active_break_timestamp", "active_break_type"]).catch(() => {});
        }
        setWork(data.worked_seconds || 0, getSyncedNowMs());
      } else {
        setCheckInTime(null);
        setLastCheckoutRaw(null);
        setWork(0, getSyncedNowMs());
      }

      attendanceStateRef.current = nextState;
      setAttendanceState(nextState);
      setStateStatus("ready");

      const requiresTracking: boolean | undefined =
        typeof data.requires_live_tracking === "boolean" ? data.requires_live_tracking : undefined;
      syncTracking(nextState, requiresTracking);

      // GPS runs in the background of the screen: never awaited here (skipped by the quiet poll)
      if (!opts?.quiet) refreshLocation({ interactive: false, rules: parsedBranches, exempt: exemptFlag }).catch(() => {});

      return { state: nextState, requiresTracking };
    } catch (error: any) {
      console.warn(error?.name === "AbortError" ? "Attendance fetch timed out." : "Attendance fetch failed:", error);
      setStateStatus((s) => (s === "ready" ? "ready" : "error")); // keep showing known state on a refresh failure
      return null;
    }
  };

  // ----------------------------- lifecycle -----------------------------
  useEffect(() => {
    syncServerTimeOffset();
    fetchTodayAttendanceState();
    updateDateLabel();

    let backgroundedAt: number | null = null;

    const sub = AppState.addEventListener("change", (next: AppStateStatus) => {
      // "inactive" (iOS app switcher, system dialogs) is ignored on purpose
      if (next === "background") {
        backgroundedAt = Date.now();
        setAppActive(false);
        return;
      }
      if (next === "active") {
        setAppActive(true);
        const away = backgroundedAt ? Date.now() - backgroundedAt : 0;
        backgroundedAt = null;

        if (away > RESUME_REFRESH_MIN_AWAY_MS) {
          syncServerTimeOffset();
          fetchTodayAttendanceState(); // also reconciles a punch whose answer was lost while minimised
          if (away > CAMERA_REMOUNT_AFTER_BG_MS) resetCamera();
        }
      }
    });

    const dateTimer = setInterval(updateDateLabel, 60000);

    return () => {
      sub.remove();
      clearInterval(dateTimer);
    };
  }, []);

  // Back on this tab: refresh once (state + silent GPS), at most every 3 seconds
  useEffect(() => {
    if (isFocused && hasMountedOnce.current && Date.now() - lastFetchAtRef.current > 3000) {
      fetchTodayAttendanceState();
    }
    hasMountedOnce.current = true;
  }, [isFocused]);

  // Mode / exemption changed: re-judge the last fix (no new GPS request)
  useEffect(() => {
    const f = lastFixRef.current;
    if (f) applyGeofenceToScreen(f.latitude, f.longitude, geofenceRulesRef.current, activeMode, isGeofenceExempt);
  }, [activeMode, isGeofenceExempt]);

  // A break can also be started / ended on the biometric machine: while this screen is open and the person is checked
  // in, re-read the state every 30 s (no GPS) so the break timer starts / stops on the phone by itself.
  useEffect(() => {
    if (!isFocused || !appActive) return;
    if (attendanceState !== "WORKING" && attendanceState !== "ON_BREAK") return;
    const id = setInterval(() => {
      if (Date.now() - lastFetchAtRef.current > 25_000) fetchTodayAttendanceState({ quiet: true });
    }, 30_000);
    return () => clearInterval(id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isFocused, appActive, attendanceState]);

  // Keeps the "restart shift" countdown fresh after check-out (the only thing that needs a ticker there)
  useEffect(() => {
    if (attendanceState !== "CHECKED_OUT") return;
    const id = setInterval(() => setRestartTick((t) => t + 1), 15000);
    return () => clearInterval(id);
  }, [attendanceState]);

  // Camera that never reports ready: restart it once by itself; if it is still not ready, keep it on screen and
  // offer "Take photo anyway" (the shutter often works without the ready signal) and "Use phone camera"
  useEffect(() => {
    if (
      !cameraReady &&
      !cameraError &&
      !cameraSlow &&
      isFocused &&
      appActive &&
      permission?.granted &&
      !capturedPhotoUri &&
      attendanceState !== "CHECKED_OUT"
    ) {
      const timeout = setTimeout(() => {
        if (!cameraAutoRetried.current) {
          cameraAutoRetried.current = true;
          resetCamera(); // silent second attempt
        } else {
          setCameraSlow(true);
        }
      }, CAMERA_READY_TIMEOUT_MS);
      return () => clearTimeout(timeout);
    }
  }, [cameraKey, isFocused, appActive, cameraReady, cameraError, cameraSlow, capturedPhotoUri, permission?.granted, attendanceState]);

  const handleManualRefresh = async () => {
    if (isPullRefreshing) return;
    setIsPullRefreshing(true);
    try {
      await Promise.all([syncServerTimeOffset(), fetchTodayAttendanceState()]);
      await refreshLocation({ interactive: true });
    } catch (error) {
      console.warn("Pull-to-refresh failed:", error);
    } finally {
      setIsPullRefreshing(false);
    }
  };

  // ----------------------------- punch -----------------------------
  // The selfie photo is not uploaded or stored. Only a placeholder key is sent with the punch.
  const executePunch = async (
    type: "CHECK_IN" | "CHECK_OUT",
    fix: Fix | null
  ): Promise<PunchResponsePayload | null> => {
    try {
      const lat = fix?.latitude ?? lastFixRef.current?.latitude ?? 0;
      const lng = fix?.longitude ?? lastFixRef.current?.longitude ?? 0;

      let cloudKey = noPhotoRef.current ? SELFIE_CAMERA_FAILED : SELFIE_NOT_STORED;
      if (USE_UPLOAD_TICKET && !noPhotoRef.current) {
        const ticketRes = await fetchWithTimeout(
          `${API_BASE_URL}/upload-ticket?empId=${EMP_ID}&punchType=${type}`,
          {},
          NETWORK_TIMEOUT_MS
        );
        if (!ticketRes.ok) throw new Error("Could not prepare the selfie upload. Please try again.");
        const ticketData = await ticketRes.json();
        cloudKey = ticketData.cloudKey || `selfies/${Date.now()}-${type}.jpg`;
      }

      const effectiveMode =
        activeModeRef.current === "SALES" ? "SALES" : activeModeRef.current === "WFH" ? "WFH" : "IN_OFFICE";

      const { res: punchRes, body: result } = await postPunch({
        empId: EMP_ID,
        punchType: type,
        selectedMode: effectiveMode,
        latitude: lat,
        longitude: lng,
        selfieCloudKey: cloudKey,
        deviceId: `${Platform.OS}-${Platform.Version}`,
        mockLocation: fix?.isMock ?? false,
      });
      // the backend can answer HTTP 200 with status FAILED (e.g. a check-in rejected by the geofence)
      if (!punchRes.ok || result.status === "FAILED") {
        throw new Error(result.message || "Failed to record attendance punch.");
      }

      stateReq.current++; // any older in-flight state request is now out of date
      const modeTitle =
        effectiveMode === "WFH" ? "Work-From-Home" : effectiveMode === "SALES" ? "Sales Visit" : `${activeBranchName} Office`;
      notify(
        "Punch Recorded",
        `Successfully ${type === "CHECK_IN" ? "Checked In" : "Checked Out"} at ${formatToIST(getSyncedNowMs())} via ${modeTitle}.` +
          (type === "CHECK_OUT" && Number(result?.odMinutesAdded) > 0
            ? `\nApproved OD time added: ${Math.floor(Number(result.odMinutesAdded) / 60)}h ${Number(result.odMinutesAdded) % 60}m.`
            : "") +
          (type === "CHECK_OUT" && Number(result?.shortfallMinutes) > 0
            ? `\nShort of the daily target by ${Number(result.shortfallMinutes)} min (shortfall penalty applies).`
            : "")
      );
      setCapturedPhotoUri(null);
      await fetchTodayAttendanceState();
      return result;
    } catch (error: any) {
      // The request may have reached the server even though the answer was lost
      // (app minimised, weak network, timeout). Let the server decide what really happened.
      const fetched = await fetchTodayAttendanceState();
      const recorded =
        !!fetched &&
        ((type === "CHECK_IN" && fetched.state !== "NOT_CHECKED_IN") ||
          (type === "CHECK_OUT" && fetched.state === "CHECKED_OUT"));

      if (recorded) {
        setCapturedPhotoUri(null);
        notify("Punch Recorded", `Your ${type === "CHECK_IN" ? "check-in" : "check-out"} was saved.`);
        return { status: "SUCCESS", recovered: true, requiresLiveTracking: fetched?.requiresTracking };
      }

      notify(
        "Attendance Error",
        error?.name === "AbortError"
          ? "The request took too long. Please check your connection and try again."
          : error?.message || "Attendance request failed. Verify connection."
      );
      return null;
    }
  };

  // force = "Take photo anyway": try the shutter although the camera never said it was ready
  const handleTakeSelfie = (force = false) =>
    runExclusive(async () => {
      if (!cameraRef.current || (!cameraReady && !force)) {
        notify("Camera Not Ready", "Please wait a moment and try again.");
        return;
      }

      const needsGps = !(activeModeRef.current === "WFH" || exemptRef.current || isOdActiveNow());

      // 1. Ask for location permission BEFORE the shutter: a system dialog during capture kills the camera session
      if (!(await ensureLocationPermission(needsGps)) && needsGps) return;

      // 2. Take the photo first (fast), so the shutter never waits for GPS
      let photoUri: string;
      try {
        const photo = await withTimeout<{ uri: string } | undefined>(
          // No skipProcessing: on Android it saves the raw front-camera frame, which many phones store flipped
          // (mirror image) or sideways. With processing the camera fixes the orientation, so the stored photo shows
          // the person as others see them (text on an ID card reads normally). mirror stays off (default).
          cameraRef.current.takePictureAsync({ quality: 0.6 }),
          CAMERA_CAPTURE_TIMEOUT_MS,
          "Camera capture"
        );
        if (!photo?.uri) throw new Error("The camera returned no photo");
        photoUri = await shrinkPhoto(photo.uri);
      } catch (err) {
        console.warn("Capture failed:", err);
        if (force || cameraSlow) {
          // the in-app camera really does not work on this phone right now: show the phone-camera option
          setCameraError(
            PHONE_CAMERA_AVAILABLE
              ? "The in-app camera is not responding. Use your phone camera instead."
              : "The in-app camera is not responding. Please retry."
          );
        } else {
          notify("Camera Error", "Could not capture the photo. Please try again.");
          resetCamera();
        }
        return;
      }
      setCapturedPhotoUri(photoUri);
      await continueWithPhoto(photoUri);
    });

  // Fallback: the phone's own camera app (works on phones where the in-app preview never starts)
  const handlePhoneCamera = () =>
    runExclusive(async () => {
      if (!PHONE_CAMERA_AVAILABLE) {
        notify("Not Available", "Please update the app to use the phone camera.");
        return;
      }
      const needsGps = !(activeModeRef.current === "WFH" || exemptRef.current || isOdActiveNow());
      if (!(await ensureLocationPermission(needsGps)) && needsGps) return;

      let photoUri: string;
      try {
        const perm = await ImagePicker.requestCameraPermissionsAsync();
        if (!perm?.granted) {
          notify("Camera Permission", "Allow the camera for this app in Settings, then try again.");
          return;
        }
        const res = await ImagePicker.launchCameraAsync({
          cameraType: ImagePicker.CameraType?.front ?? "front",
          quality: 0.6,
          allowsEditing: false,
          exif: false,
        });
        if (res?.canceled || !res?.assets?.[0]?.uri) return; // the user closed the camera
        photoUri = await shrinkPhoto(res.assets[0].uri);
      } catch (err) {
        console.warn("Phone camera failed:", err);
        notify("Camera Error", "Could not open the phone camera. Close other apps that use the camera and try again.");
        return;
      }
      setCameraError(null);
      setCameraSlow(false);
      setCapturedPhotoUri(photoUri);
      await continueWithPhoto(photoUri);
    });

  // Steps after a photo was taken (in-app or phone camera): location checks, then check-in when not checked in yet.
  // A photo taken while WORKING is only the check-out photo; the Check Out button uses it.
  const continueWithPhoto = async (photoUri: string) => {
      void photoUri;
      const needsGps = !(activeModeRef.current === "WFH" || exemptRef.current || isOdActiveNow());
      // 3. Position: reuse a fix that is at most 20 s old, otherwise ask once
      const fix = await refreshLocation({ interactive: false, maxAgeMs: LOCATION_MAX_AGE_MS });

      if (fix?.isMock) {
        notify("Security Alert", "Mock GPS spoofing detected. Disable mock locations in settings.");
        setCapturedPhotoUri(null);
        return;
      }
      if (needsGps) {
        if (!fix) {
          notify("Location Error", "Could not get current GPS coordinates. Please retry.");
          setCapturedPhotoUri(null);
          return;
        }
        // A 2 km-off 'approximate' position would make the geofence result random: ask for a better one
        if (fix.accuracy != null && fix.accuracy > MAX_PUNCH_ACCURACY_M) {
          lastFixRef.current = null; // do not reuse this weak fix
          notify(
            "Weak GPS Signal",
            `Your location is only accurate to about ${Math.round(fix.accuracy)} m, too weak to verify the office perimeter. ` +
              `${PRECISE_LOCATION_HINT} Then move near a window or outdoors and try again.`
          );
          setCapturedPhotoUri(null);
          return;
        }
        // judged on THIS fix, not on an older state value
        const geo = computeGeofence(
          fix.latitude,
          fix.longitude,
          geofenceRulesRef.current,
          activeModeRef.current,
          exemptRef.current
        );
        if (!geo.eligible) {
          notify(
            "Location Error",
            `Geofence violation: You are ${geo.distance ?? "--"}m away from ${
              geo.branch?.branch_name || activeBranchName
            }. Must be within ${geo.branch?.radius_meters || allowedRadiusMeters}m to clock in.`
          );
          setCapturedPhotoUri(null);
          return;
        }
      }

      // 4. Check-in (a selfie taken while WORKING is only the check-out photo, kept for the checkout button)
      if (attendanceStateRef.current === "NOT_CHECKED_IN") {
        const result = await executePunch("CHECK_IN", fix);
        if (result?.status === "SUCCESS") {
          trackingResumeTried.current = true;
          await startTrackingIfNeeded(result.requiresLiveTracking);
        }
      }
    };

  // Last resort when the camera does not work at all: continue WITHOUT a photo. Location rules stay the same
  // (GPS accuracy, office radius, mock GPS); the punch is sent with selfie key CAMERA_FAILED so HR can see it.
  const handleNoPhoto = () => {
    const go = () =>
      runExclusive(async () => {
        const needsGps = !(activeModeRef.current === "WFH" || exemptRef.current || isOdActiveNow());
        if (!(await ensureLocationPermission(needsGps)) && needsGps) return;
        noPhotoRef.current = true;
        setCapturedPhotoUri(NO_PHOTO);
        await continueWithPhoto(NO_PHOTO);
      });
    const msg =
      "Your camera is not working, so this " +
      (attendanceStateRef.current === "NOT_CHECKED_IN" ? "check-in" : "check-out") +
      " will be saved without a photo. Your location is still checked. HR can see punches made without a photo.";
    if (Platform.OS === "web") {
      if (window.confirm(msg)) go();
    } else {
      Alert.alert("Continue without photo", msg, [
        { text: "Cancel", style: "cancel" },
        { text: "Continue", onPress: go },
      ]);
    }
  };

  const handleCheckOut = () =>
    runExclusive(async () => {
      if (!capturedPhotoUri) {
        notify("Selfie Required", "Please take a verification selfie before checking out.");
        return;
      }

      const needsGps = !(activeModeRef.current === "WFH" || exemptRef.current || isOdActiveNow());
      const fix = await refreshLocation({ interactive: needsGps, maxAgeMs: LOCATION_MAX_AGE_MS });

      if (fix?.isMock) {
        notify("Security Alert", "Mock GPS detected. Check-out rejected.");
        return;
      }
      if (needsGps) {
        if (!fix) {
          notify("Location Error", "Could not verify your GPS location for checkout. Try again.");
          return;
        }
        if (fix.accuracy != null && fix.accuracy > MAX_PUNCH_ACCURACY_M) {
          lastFixRef.current = null;
          notify(
            "Weak GPS Signal",
            `Your location is only accurate to about ${Math.round(fix.accuracy)} m, too weak to verify the office perimeter. ` +
              `${PRECISE_LOCATION_HINT} Then move near a window or outdoors and try again.`
          );
          return;
        }
        const geo = computeGeofence(
          fix.latitude,
          fix.longitude,
          geofenceRulesRef.current,
          activeModeRef.current,
          exemptRef.current
        );
        if (!geo.eligible) {
          notify(
            "Location Error",
            `Geofence violation: You are ${geo.distance ?? "--"}m away from ${
              geo.branch?.branch_name || activeBranchName
            }. Must be within ${geo.branch?.radius_meters || allowedRadiusMeters}m.`
          );
          return;
        }
      }

      if (attendanceStateRef.current !== "WORKING") return;
      const result = await executePunch("CHECK_OUT", fix);
      if (result?.status === "SUCCESS") {
        try {
          await stopShiftTracking();
        } catch (e) {
          console.warn("Could not stop tracking:", e);
        }
      }
    });

  // Undo an accidental checkout (also enforced server-side)
  const handleRestartShift = () => {
    confirmAction(
      "Restart Shift?",
      "This will undo your check-out and resume your working hours. Use this only if you checked out by mistake.",
      "Restart Shift",
      () =>
            runExclusive(async () => {
              setIsRestarting(true);
              try {
                const res = await fetchWithTimeout(
                  `${API_BASE_URL}/restart-shift`,
                  {
                    method: "POST",
                    headers: { "Content-Type": "application/json" },
                    body: JSON.stringify({ empId: EMP_ID }),
                  },
                  NETWORK_TIMEOUT_MS
                );
                const data = await res.json();
                if (!res.ok || data.status !== "SUCCESS") throw new Error(data.message || "Could not restart your shift.");

                stateReq.current++;
                setCheckOutTime(null);
                setLastCheckoutRaw(null);
                setCapturedPhotoUri(null);
                const fetched = await fetchTodayAttendanceState();
                trackingResumeTried.current = true;
                await startTrackingIfNeeded(fetched?.requiresTracking);
                notify("Shift Restarted", "Your shift has been restarted. Working hours have resumed.");
              } catch (error: any) {
                const fetched = await fetchTodayAttendanceState();
                if (fetched && fetched.state !== "CHECKED_OUT") {
                  notify("Shift Restarted", "Your shift is running again.");
                } else {
                  notify(
                    "Restart Failed",
                    error?.name === "AbortError"
                      ? "The request took too long. Please check your connection and try again."
                      : error?.message || "Could not restart your shift. Please contact admin."
                  );
                }
              } finally {
                setIsRestarting(false);
              }
            })
    );
  };

  // ----------------------------- breaks -----------------------------
  const handleStartBreak = (breakName: string) => {
    setIsBreakModalVisible(false);
    return runExclusive(async () => {
      if (attendanceStateRef.current !== "WORKING") return;
      const startMs = getSyncedNowMs();
      const bType = breakName.toLowerCase().includes("lunch") ? "LUNCH" : "TEA";

      try {
        const res = await fetchWithTimeout(
          `${API_BASE_URL}/break/start`,
          {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ empId: EMP_ID, breakType: bType, breakTitle: breakName, source: "PHONE" }),
          },
          NETWORK_TIMEOUT_MS
        );
        if (!res.ok) {
          let msg = "Could not start the break.";
          try {
            msg = (await res.json())?.message || msg;
          } catch {
            /* not JSON */
          }
          throw new Error(msg);
        }

        // The server confirmed: now (and only now) switch the screen
        stateReq.current++;
        // freeze worked time at this moment
        const frozen = workedBaseRef.current + Math.max(0, Math.floor((startMs - workedAnchorRef.current) / 1000));
        setWork(frozen, startMs);
        setActiveBreakType(breakName);
        setActiveBreakStartTime(formatToIST(startMs));
        setBreakAnchor(startMs);
        attendanceStateRef.current = "ON_BREAK";
        setAttendanceState("ON_BREAK");
        AsyncStorage.multiSet([
          ["active_break_timestamp", String(startMs)],
          ["active_break_type", breakName],
        ]).catch(() => {});
        fetchTodayAttendanceState(); // background: picks up "end by" for fixed-time breaks
      } catch (error: any) {
        // the answer may have been lost although the server saved the break: ask the server
        const fetched = await fetchTodayAttendanceState();
        if (!fetched || fetched.state !== "ON_BREAK") {
          notify(
            "Break Not Started",
            error?.name === "AbortError"
              ? "The request took too long. Please check your connection and try again."
              : error?.message || "Could not start the break."
          );
        }
      }
    });
  };

  const handleEndBreak = () =>
    runExclusive(async () => {
      if (attendanceStateRef.current !== "ON_BREAK") return;

      try {
        const res = await fetchWithTimeout(
          `${API_BASE_URL}/break/end`,
          {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              empId: EMP_ID,
              breakType: activeBreakType?.toLowerCase().includes("lunch") ? "LUNCH" : "TEA",
              breakTitle: activeBreakType || "Personal Break",
              source: "PHONE",
            }),
          },
          NETWORK_TIMEOUT_MS
        );
        const resData = await res.json();
        if (!res.ok) throw new Error(resData.message || "Could not sync the break session with the server.");

        // Server confirmed: switch immediately, no loading flash
        stateReq.current++;
        const endedTitle = activeBreakType || "Break";
        const endedStart = activeBreakStartTime;
        setWork(workedBaseRef.current, getSyncedNowMs()); // worked time resumes from here
        attendanceStateRef.current = "WORKING";
        setAttendanceState("WORKING");
        setActiveBreakType(null);
        setActiveBreakStartTime(null);
        setBreakAnchor(null);
        AsyncStorage.multiRemove(["active_break_timestamp", "active_break_type"]).catch(() => {});

        const durSec = resData.durationSeconds ?? (resData.durationMinutes ? resData.durationMinutes * 60 : 0);
        const durMin = resData.durationMinutes ?? Math.floor(durSec / 60);
        if (resData.totalBreakMinutes !== undefined) setUsedBreakMinutes(resData.totalBreakMinutes);
        // fixed-time break ended after its deadline: capped at the deadline + penalty
        if (resData.autoEnded && resData.message) notify("Break Not Ended In Time", resData.message);
        // over the free break minutes: warning only (no penalty), shows the extra minutes
        else if (resData.excessWarning && resData.message) notify("Break Time Exceeded", resData.message);
        setBreakHistory((prev) => [
          ...prev,
          {
            id: resData.breakId || Date.now().toString(),
            title: endedTitle,
            startTime: endedStart || formatToIST(resData.startTime),
            endTime: formatToIST(resData.endTime || getSyncedNowMs()),
            durationMinutes: durMin,
            durationSeconds: durSec,
            type: (endedTitle.toLowerCase().includes("lunch") ? "LUNCH" : "TEA") as "LUNCH" | "TEA",
          },
        ]);

        fetchTodayAttendanceState(); // refresh totals in the background (not awaited: no page reload)
      } catch (error: any) {
        // "already ended", a lost answer, a timeout: the server is the source of truth
        const fetched = await fetchTodayAttendanceState();
        if (fetched?.state === "ON_BREAK") {
          notify(
            "Break Sync Failed",
            error?.name === "AbortError"
              ? "The request took too long. Please check your connection and try again."
              : error?.message || "Network issue."
          );
        }
        // if the server says the break already ended, the screen simply follows it
      }
    });

  // Fixed-time break: the server ends it at the deadline (+ penalty). Refresh just after that so the screen follows.
  const activeDeadline = attendanceState === "ON_BREAK" ? breakRules?.activeDeadlineEpochMs : undefined;
  useEffect(() => {
    if (!activeDeadline) return;
    const wait = activeDeadline - getSyncedNowMs() + 70_000; // the server job runs once a minute
    const t = setTimeout(() => {
      fetchTodayAttendanceState();
    }, Math.max(5_000, wait));
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeDeadline]);

  const fixedBreaks = !!breakRules?.applies;
  const openBreakModal = () => {
    setIsBreakModalVisible(true);
    if (fixedBreaks) fetchTodayAttendanceState(); // windows change with the time of day
  };

  // ----------------------------- derived values -----------------------------
  const remainingBreakMinutes = Math.max(0, TOTAL_BREAK_LIMIT_MINS - usedBreakMinutes);
  // Field roles (sales / dispatch) see a fixed mode badge instead of the Office / WFH switch
  const isFieldRole = isGeofenceExempt && (role === "SALES" || workMode === "SALES" || workMode === "DISPATCH");

  const minutesSinceCheckout = lastCheckoutRaw ? (getSyncedNowMs() - lastCheckoutRaw.getTime()) / 60000 : null;
  const canRestartShift =
    attendanceState === "CHECKED_OUT" &&
    minutesSinceCheckout !== null &&
    minutesSinceCheckout >= 0 &&
    minutesSinceCheckout <= RESTART_WINDOW_MINUTES;
  const restartMinutesLeft = canRestartShift
    ? Math.max(0, Math.ceil(RESTART_WINDOW_MINUTES - (minutesSinceCheckout as number)))
    : 0;


  // ---------------------------------------------------------------- look (TL finish, company theme)
  const t = useBrand();
  const f = finish(t);
  const { contentPadding } = useTabBarSpace();

  const goBack = () => (navigation.canGoBack?.() ? navigation.goBack() : navigation.navigate("Home"));
  const headerSubtitle = isGeofenceExempt
    ? `Field ${workMode} · GPS & selfie (location unrestricted)`
    : activeMode === "WFH"
    ? "Remote presence · GPS & selfie"
    : "Geofenced GPS & live camera";

  // status colours stay fixed (same in every company theme)
  const GOOD = { bg: "#E4F6EC", fg: "#1B7A4A", mid: "#1F9D55" };
  const WAIT = { bg: "#FEF2D9", fg: "#9A6200", mid: "#D48A00" };
  const BAD = { bg: "#FDE9E8", fg: "#C2352C", mid: "#D93025" };
  const TINT = { bg: t.cardTint, fg: t.primaryDark, mid: t.primary };

  const card = [{ backgroundColor: t.card, borderRadius: RADIUS.card }, f.card];
  const eyebrow = { fontSize: 11, fontWeight: "700" as const, letterSpacing: 1.1, textTransform: "uppercase" as const, color: t.low };
  const targetText = `Target ${Math.floor(schedule.requiredMinutes / 60)}h${schedule.requiredMinutes % 60 ? ` ${schedule.requiredMinutes % 60}m` : ""}${schedule.isFlexi ? " · Flexi" : ""}`;

  // card header: icon tile + title + small line + optional right side
  const sectionHead = (icon: React.ReactNode, tileBg: string, title: string, sub?: string | null, right?: React.ReactNode) => (
    <View style={{ flexDirection: "row", alignItems: "center", gap: 12, width: "100%" }}>
      <View style={{ width: 42, height: 42, borderRadius: 13, backgroundColor: tileBg, alignItems: "center", justifyContent: "center" }}>{icon}</View>
      <View style={{ flex: 1, minWidth: 0 }}>
        <Text style={{ fontSize: 15.5, fontWeight: "800", letterSpacing: -0.2, color: t.dark }} numberOfLines={1}>{title}</Text>
        {sub ? <Text style={{ fontSize: 12, fontWeight: "600", color: t.low, marginTop: 2 }} numberOfLines={2}>{sub}</Text> : null}
      </View>
      {right}
    </View>
  );
  const softChip = (label: string, fg: string, bg: string) => (
    <View style={{ height: 28, paddingHorizontal: 11, borderRadius: 999, backgroundColor: bg, alignItems: "center", justifyContent: "center" }}>
      <Text style={{ fontSize: 11.5, fontWeight: "800", color: fg }} numberOfLines={1}>{label}</Text>
    </View>
  );
  // white-on-gradient chip for the header
  const glassChip = (label: string, dot?: string | null, Icon?: any) => (
    <View style={{ flexDirection: "row", alignItems: "center", gap: 7, height: 32, paddingHorizontal: 12, borderRadius: 11, borderWidth: 1, borderColor: "rgba(255,255,255,0.2)", backgroundColor: "rgba(255,255,255,0.10)" }}>
      {dot ? <View style={{ width: 7, height: 7, borderRadius: 4, backgroundColor: dot }} /> : null}
      {Icon ? <Icon size={13} color="#FFFFFF" /> : null}
      <Text style={{ fontSize: 12, fontWeight: "700", color: "#FFFFFF" }} numberOfLines={1}>{label}</Text>
    </View>
  );
  const shortTime = (v: string | null) => (v ? v.replace(/:\d\d(?=\s|$)/, "") : "--");
  const statusChip =
    attendanceState === "NOT_CHECKED_IN"
      ? glassChip(stateStatus === "loading" ? "Loading..." : "Not checked in", "#FFD166")
      : attendanceState === "WORKING"
      ? glassChip(`Working since ${shortTime(checkInTime)}`, "#5BE49B")
      : attendanceState === "ON_BREAK"
      ? glassChip(`On ${activeBreakType || "break"}`, "#FFB547")
      : glassChip(`Shift completed · ${shortTime(checkOutTime)}`, "#5BE49B");

  const chip = (label: string, tone: { bg: string; fg: string }) => (
    <View className="flex-row items-center" style={{ alignSelf: "flex-start", gap: 6, backgroundColor: tone.bg, borderRadius: 999, paddingLeft: 8, paddingRight: 9, paddingVertical: 4, marginTop: 8 }}>
      <View style={{ width: 6, height: 6, borderRadius: 3, backgroundColor: tone.fg }} />
      <Text style={{ fontSize: 11, fontWeight: "700", color: tone.fg }}>{label}</Text>
    </View>
  );

  const notice = (Icon: any, tone: { bg: string; fg: string }, content: React.ReactNode, onPress?: () => void) => {
    const body = (
      <View className="flex-row items-start" style={{ gap: 10, backgroundColor: tone.bg, borderRadius: 18, paddingVertical: 13, paddingHorizontal: 14 }}>
        <Icon size={17} color={tone.fg} style={{ marginTop: 1 }} />
        <View style={{ flex: 1 }}>{content}</View>
      </View>
    );
    return onPress ? <TouchableOpacity onPress={onPress} activeOpacity={0.85}>{body}</TouchableOpacity> : body;
  };

  // ---------------- checked in / checked out boxes (phone card and website strip)
  const timeBox = (kind: "in" | "out", size = 19) => {
    const isIn = kind === "in";
    const time = isIn ? checkInTime : checkOutTime;
    const source = isIn ? checkInSource : checkOutSource;
    return (
      <View style={{ flex: 1, minWidth: 0, backgroundColor: t.canvas, borderRadius: RADIUS.inner, borderWidth: 1, borderColor: f.hairline, padding: 12 }}>
        <Text style={{ fontSize: 11, fontWeight: "700", letterSpacing: 0.8, textTransform: "uppercase", color: t.low }} numberOfLines={1}>
          {isIn ? "Checked in" : "Checked out"}
        </Text>
        <View style={{ marginTop: 4 }}><TimeText value={time || "--:--"} size={size} dim={!time} /></View>
        {time && source ? (
          <Text style={{ fontSize: 11, fontWeight: "600", color: t.low, marginTop: 3 }} numberOfLines={1}>via {sourceLabel(source)}</Text>
        ) : null}
        {isIn
          ? chip(checkInTime ? (attendanceState === "ON_BREAK" ? "Paused" : "Active shift") : "Awaiting photo", checkInTime ? (attendanceState === "ON_BREAK" ? WAIT : GOOD) : TINT)
          : chip(checkOutTime ? "Completed" : "In progress", checkOutTime ? GOOD : WAIT)}
      </View>
    );
  };

  // ---------------- today's timings (floats over the header on phones)
  const timingCard = (
    <View style={[{ padding: 6, borderRadius: 32, backgroundColor: "rgba(255,255,255,0.55)", borderWidth: 1, borderColor: "rgba(255,255,255,0.75)" }, f.float]}>
      <View style={{ backgroundColor: t.card, borderRadius: 26, borderWidth: 1, borderColor: f.hairline, paddingTop: 18, paddingHorizontal: 18, paddingBottom: 16 }}>
        <View className="flex-row items-center justify-between" style={{ gap: 8 }}>
          <Text style={[eyebrow, { flexShrink: 1 }]} numberOfLines={1}>{currentDateIST || "Today's timings"}</Text>
          <View style={{ backgroundColor: t.cardTint, borderRadius: 999, paddingHorizontal: 10, paddingVertical: 5 }}>
            <Text style={{ fontSize: 11, fontWeight: "700", color: t.primaryDark }}>{targetText}</Text>
          </View>
        </View>

        {attendanceState !== "NOT_CHECKED_IN" ? (
          <View style={{ alignItems: "center", marginTop: 14, marginBottom: 2 }}>
            <View className="flex-row items-center" style={{ gap: 6 }}>
              <View
                style={{
                  width: 7, height: 7, borderRadius: 4,
                  backgroundColor: attendanceState === "ON_BREAK" ? WAIT.mid : attendanceState === "WORKING" ? GOOD.mid : t.low,
                }}
              />
              <Text style={eyebrow}>
                {attendanceState === "ON_BREAK" ? "Shift paused (on break)" : attendanceState === "CHECKED_OUT" ? "Worked today" : "Active working hours"}
              </Text>
            </View>
            <LiveTimer
              baseSeconds={workedBase}
              anchorMs={workedAnchorMs}
              running={attendanceState === "WORKING"}
              offsetMs={serverOffsetMs.current}
              style={{ fontSize: 40, lineHeight: 48, fontWeight: "800", letterSpacing: -0.5, color: t.dark, fontVariant: ["tabular-nums"], marginTop: 4 }}
            />
            <Text style={{ fontSize: 12, fontWeight: "600", color: t.low, marginTop: 2 }}>Grace 5 min · Break bank 80 min</Text>
          </View>
        ) : null}

        <View className="flex-row" style={{ gap: 10, marginTop: 14 }}>
          {timeBox("in")}
          {timeBox("out")}
        </View>
      </View>
    </View>
  );

  // ---------------- Office / WFH (fixed badge for field roles)
  const locked = attendanceState !== "NOT_CHECKED_IN";
  // field roles: just the work mode name, in the same selected pill as Office / WFH
  const workModeLabel = (() => {
    const m = String(workMode || "").toUpperCase();
    if (m === "IN_OFFICE" || m === "OFFICE") return "Office";
    if (m === "WFH") return "Work from home";
    return m
      .split("_")
      .filter(Boolean)
      .map((w) => w.charAt(0) + w.slice(1).toLowerCase())
      .join(" ") || "Field";
  })();
  const modeSwitch = isFieldRole ? (
    glassChip(workModeLabel, null, Briefcase)
  ) : (
    <View
      accessibilityRole="tablist"
      style={{ flexDirection: "row", padding: 4, gap: 4, borderRadius: 14, borderWidth: 1, borderColor: "rgba(255,255,255,0.2)", backgroundColor: "rgba(255,255,255,0.10)", alignSelf: isWebDesktop ? "flex-start" : "stretch" }}
    >
      {[
        { key: "OFFICE" as const, label: "Office", Icon: Building2, show: true },
        { key: "WFH" as const, label: "Work from home", Icon: Home, show: schedule.wfhAllowedToday !== false },
      ]
        .filter((m) => m.show)
        .map((m) => {
          const on = activeMode === m.key;
          return (
            <TouchableOpacity
              key={m.key}
              onPress={() => setActiveMode(m.key)}
              disabled={locked}
              activeOpacity={0.85}
              accessibilityRole="tab"
              accessibilityState={{ selected: on, disabled: locked }}
              accessibilityHint={locked ? "Mode is locked after check-in" : undefined}
              style={{
                flex: isWebDesktop ? undefined : 1, height: 38, paddingHorizontal: isWebDesktop ? 16 : 10, borderRadius: 11,
                flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 7,
                backgroundColor: on ? "#FFFFFF" : "transparent", opacity: locked && !on ? 0.6 : 1,
              }}
            >
              <m.Icon size={15} color={on ? t.primary : "#FFFFFF"} />
              <Text style={{ fontSize: 13, fontWeight: "800", color: on ? t.primary : "#FFFFFF" }} numberOfLines={1}>{m.label}</Text>
              {locked && !on && isWebDesktop ? <Lock size={12} color="#FFFFFF" /> : null}
            </TouchableOpacity>
          );
        })}
    </View>
  );

  // ---------------- weekly off / approved on-duty
  const notices = (
    <>
      {schedule.isWeeklyOff && attendanceState === "NOT_CHECKED_IN"
        ? notice(AlertTriangle, WAIT, <Text style={{ fontSize: 12.5, lineHeight: 18, fontWeight: "600", color: WAIT.fg }}>Today is your weekly off. Check-in may be rejected by the server.</Text>)
        : null}
      {isOdActiveNow() && !isGeofenceExempt
        ? notice(
            Briefcase,
            TINT,
            <Text style={{ fontSize: 12.5, lineHeight: 18, fontWeight: "600", color: TINT.fg }}>
              {schedule.odFullDay
                ? "Approved On-Duty today: you can punch from any location."
                : `Approved On-Duty ${schedule.odWindows.map((w) => `${w.from}-${w.to}`).join(", ")}: no location check during these hours.`}
            </Text>
          )
        : null}
    </>
  );

  // ---------------- location
  const remote = activeMode === "WFH" || isGeofenceExempt;
  const geoTone = remote ? TINT : isWithinGeofence ? GOOD : BAD;
  const showMeter = !remote && userDistance !== null && allowedRadiusMeters > 0;
  const meterPct = showMeter ? Math.min(100, Math.max(3, ((userDistance as number) / allowedRadiusMeters) * 100)) : 0;
  const geofenceCard = (
    <View style={[card, { padding: 18 }]}>
      <View className="flex-row items-center" style={{ gap: 12 }}>
        <View style={{ width: 42, height: 42, borderRadius: 13, backgroundColor: geoTone.bg, alignItems: "center", justifyContent: "center" }}>
          {activeMode === "WFH" ? (
            <Home size={22} color={t.primary} />
          ) : isGeofenceExempt ? (
            <Briefcase size={22} color={t.primary} />
          ) : (
            <MapPin size={22} color={isWithinGeofence ? GOOD.mid : BAD.fg} />
          )}
        </View>
        <View style={{ flex: 1, minWidth: 0 }}>
          <Text style={{ fontSize: 15.5, fontWeight: "800", letterSpacing: -0.2, color: t.dark }} numberOfLines={1}>
            {activeMode === "WFH" ? "Work-from-home status" : isGeofenceExempt ? `${workModeLabel} status` : `${activeBranchName} · ${allowedRadiusMeters}m zone`}
          </Text>
          <Text style={{ fontSize: 12, fontWeight: "600", color: t.low, marginTop: 2 }}>
            {activeMode === "WFH"
              ? "Geofence exempt · Remote GPS breadcrumb logged"
              : isGeofenceExempt
              ? `Geofence exempt · Location logged for record${userDistance !== null ? ` (${userDistance}m from nearest branch)` : ""}`
              : isVerifying && !hasInitialFix
              ? "Verifying GPS fix..."
              : `Current distance: ${userDistance !== null ? userDistance : "--"}m${userAccuracy != null ? ` (GPS ±${Math.round(userAccuracy)}m)` : ""}`}
          </Text>
        </View>
        <TouchableOpacity
          onPress={() => refreshLocation({ interactive: true })}
          accessibilityLabel="Refresh location"
          style={{ width: 38, height: 38, borderRadius: 13, backgroundColor: t.canvas, borderWidth: 1, borderColor: f.hairline, alignItems: "center", justifyContent: "center" }}
        >
          {isVerifying ? <ActivityIndicator size="small" color={t.primary} /> : <RefreshCw size={16} color={t.primary} />}
        </TouchableOpacity>
      </View>

      {showMeter ? (
        <View style={{ height: 8, borderRadius: 999, backgroundColor: t.canvas, borderWidth: 1, borderColor: f.hairline, marginTop: 16, overflow: "hidden" }}>
          <View style={{ width: `${meterPct}%`, height: "100%", borderRadius: 999, backgroundColor: isWithinGeofence ? GOOD.mid : BAD.fg }} />
        </View>
      ) : null}

      <View className="flex-row items-center" style={{ gap: 8, marginTop: 14, paddingVertical: 11, paddingHorizontal: 12, borderRadius: 14, backgroundColor: geoTone.bg }}>
        {remote || isWithinGeofence ? <CheckCircle2 size={15} color={remote ? t.primary : GOOD.fg} /> : <AlertTriangle size={15} color={BAD.fg} />}
        <Text style={{ flex: 1, fontSize: 12.5, fontWeight: "700", color: remote ? t.primary : isWithinGeofence ? GOOD.fg : BAD.fg }}>
          {activeMode === "WFH"
            ? "WFH active: a remote selfie registers your presence."
            : isGeofenceExempt
            ? "Field role: Punch allowed from any location."
            : isWithinGeofence
            ? `Inside ${activeBranchName} (${userDistance}m away)`
            : `Outside the zone. Move inside ${allowedRadiusMeters}m to punch.`}
        </Text>
      </View>
    </View>
  );

  // ---------------- camera
  const LENS = 256;
  const ring = (children: React.ReactNode, tone: "green" | "idle" | "bad" = "green") => (
    <LinearGradient
      colors={tone === "green" ? ["#5BE49B", GOOD.mid] : tone === "bad" ? ["#F4A19B", BAD.fg] : [t.primaryLight, t.primary]}
      start={{ x: 0, y: 0 }}
      end={{ x: 1, y: 1 }}
      style={[
        { width: LENS, height: LENS, borderRadius: LENS / 2, padding: 6 },
        { boxShadow: `0 18px 36px -18px ${alpha(tone === "green" ? GOOD.fg : tone === "bad" ? BAD.fg : t.primary, 0.7)}` } as any,
      ]}
    >
      <View style={{ flex: 1, borderRadius: LENS / 2, overflow: "hidden", borderWidth: 4, borderColor: "#FFFFFF", backgroundColor: "#1A2036" }}>{children}</View>
    </LinearGradient>
  );

  const placeholder = (children: React.ReactNode, tone: "idle" | "bad" = "idle") => (
    <View
      style={{
        width: LENS, height: LENS, borderRadius: LENS / 2, borderWidth: 2, borderStyle: "dashed",
        borderColor: tone === "bad" ? "#F4A19B" : t.primaryLight, backgroundColor: tone === "bad" ? BAD.bg : t.canvas,
        alignItems: "center", justifyContent: "center", padding: 22,
      }}
    >
      {children}
    </View>
  );

  const smallPill = (label: string, onPress: () => void) => (
    <TouchableOpacity onPress={onPress} activeOpacity={0.85} style={{ marginTop: 12, backgroundColor: t.primary, borderRadius: 999, paddingHorizontal: 16, paddingVertical: 9 }}>
      <Text style={{ fontSize: 12.5, fontWeight: "800", color: "#FFFFFF" }}>{label}</Text>
    </TouchableOpacity>
  );

  const cameraTitle =
    attendanceState === "NOT_CHECKED_IN" ? "Selfie to check in" : attendanceState === "WORKING" ? "Selfie to check out" : "Biometric verification";

  const cameraCard = (
    <View style={[card, { padding: 18, paddingBottom: 22, alignItems: "center" }]}>
      <View style={{ width: "100%", paddingBottom: 16, marginBottom: 20, borderBottomWidth: 1, borderBottomColor: f.hairline }}>
        {sectionHead(
          <CameraIcon size={19} color={t.primary} />,
          t.cardTint,
          cameraTitle,
          attendanceState === "CHECKED_OUT" ? "Today's punches are saved" : "Photo + location are saved with the punch",
          isWebDesktop ? softChip("Front camera", t.primary, t.cardTint) : null
        )}
      </View>

      {stateStatus === "loading" ? (
        placeholder(
          <>
            <ActivityIndicator color={t.primary} />
            <Text style={{ fontSize: 12.5, fontWeight: "700", color: t.muted, marginTop: 10, textAlign: "center" }}>Loading today's attendance...</Text>
          </>
        )
      ) : stateStatus === "error" ? (
        placeholder(
          <>
            <AlertTriangle size={26} color={BAD.fg} />
            <Text style={{ fontSize: 13, fontWeight: "800", color: t.dark, marginTop: 8, textAlign: "center" }}>Could not load attendance</Text>
            {smallPill("Retry", () => {
              setStateStatus("loading");
              fetchTodayAttendanceState();
            })}
          </>,
          "bad"
        )
      ) : permission == null ? (
        <View style={{ width: LENS, height: LENS, alignItems: "center", justifyContent: "center" }}>
          <ActivityIndicator color={t.primary} />
        </View>
      ) : !permission.granted ? (
        placeholder(
          <>
            <CameraIcon size={28} color={t.primary} />
            <Text style={{ fontSize: 13, fontWeight: "800", color: t.dark, marginTop: 8, textAlign: "center" }}>Camera access required</Text>
            {smallPill(permission.canAskAgain === false ? "Open Settings" : "Grant Access", () =>
              permission.canAskAgain === false
                ? Platform.OS === "web"
                  ? notify("Camera Blocked", "Allow the camera for this site: tap the AA icon in Safari's address bar, then Website Settings, then Camera: Allow.")
                  : Linking.openSettings()
                : requestPermission()
            )}
          </>
        )
      ) : attendanceState === "CHECKED_OUT" ? (
        <View style={{ alignItems: "center", width: "100%" }}>
          <LinearGradient colors={[GOOD.mid, "#5BE49B"]} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={{ width: 160, height: 160, borderRadius: 80, padding: 6 }}>
            <View style={{ flex: 1, borderRadius: 80, borderWidth: 4, borderColor: "#FFFFFF", backgroundColor: GOOD.bg, alignItems: "center", justifyContent: "center" }}>
              <CheckCircle2 size={56} color={GOOD.mid} />
            </View>
          </LinearGradient>
          <Text style={{ fontSize: 18, fontWeight: "800", color: t.dark, marginTop: 14 }}>Shift completed</Text>
          <Text style={{ fontSize: 12.5, fontWeight: "600", color: t.low, marginTop: 3 }}>See you tomorrow!</Text>

          {canRestartShift ? (
            <View style={{ alignItems: "center", width: "100%", marginTop: 16 }}>
              <TouchableOpacity
                onPress={handleRestartShift}
                disabled={isSyncing}
                activeOpacity={0.85}
                className="flex-row items-center justify-center"
                style={{ width: "100%", height: 50, gap: 8, borderRadius: 999, backgroundColor: WAIT.bg, opacity: isSyncing ? 0.6 : 1 }}
              >
                {isRestarting ? <ActivityIndicator color={WAIT.fg} size="small" /> : <Undo2 size={16} color={WAIT.fg} />}
                <Text style={{ fontSize: 13.5, fontWeight: "800", color: WAIT.fg }}>Checked out by mistake? Restart shift</Text>
              </TouchableOpacity>
              <Text style={{ fontSize: 11.5, fontWeight: "600", color: t.low, marginTop: 7 }}>
                Available for {restartMinutesLeft} more min{restartMinutesLeft === 1 ? "" : "s"}
              </Text>
            </View>
          ) : null}
        </View>
      ) : !capturedPhotoUri ? (
        <View style={{ alignItems: "center", width: "100%" }}>
          <View style={{ width: LENS, height: LENS + 30, alignItems: "center" }}>
            {ring(
              <CameraErrorBoundary onReset={resetCamera}>
                {isFocused && appActive && !cameraError && (
                  <CameraView
                    key={cameraKey}
                    ref={cameraRef}
                    facing="front"
                    style={StyleSheet.absoluteFill}
                    enableTorch={false}
                    animateShutter={false}
                    onCameraReady={() => setCameraReady(true)}
                    onMountError={(error: any) => {
                      console.warn("Camera mount error:", error);
                      setCameraError("Camera failed to start. Please retry.");
                    }}
                  />
                )}

                {/* face guide (does not block taps) */}
                {cameraReady && !cameraError ? (
                  <View pointerEvents="none" style={{ position: "absolute", top: 0, left: 0, right: 0, bottom: 0, alignItems: "center" }}>
                    <View style={{ marginTop: 18, backgroundColor: "rgba(0,0,0,0.35)", borderRadius: 999, paddingHorizontal: 10, paddingVertical: 4 }}>
                      <Text style={{ fontSize: 11, fontWeight: "700", color: "#FFFFFF" }}>Face inside the oval</Text>
                    </View>
                    <View style={{ marginTop: 10, width: 120, height: 150, borderRadius: 70, borderWidth: 2, borderStyle: "dashed", borderColor: "rgba(255,255,255,0.6)" }} />
                  </View>
                ) : null}

                {cameraError && (
                  <View style={{ position: "absolute", top: 0, left: 0, right: 0, bottom: 0, alignItems: "center", justifyContent: "center", backgroundColor: "rgba(0,0,0,0.8)", paddingHorizontal: 24 }}>
                    <AlertTriangle size={26} color="#FFFFFF" />
                    <Text style={{ fontSize: 12.5, fontWeight: "700", color: "#FFFFFF", marginTop: 8, textAlign: "center" }}>{cameraError}</Text>
                    <TouchableOpacity onPress={retryCamera} style={{ marginTop: 12, backgroundColor: "rgba(255,255,255,0.2)", borderRadius: 999, paddingHorizontal: 16, paddingVertical: 8 }}>
                      <Text style={{ fontSize: 12.5, fontWeight: "800", color: "#FFFFFF" }}>Retry camera</Text>
                    </TouchableOpacity>
                  </View>
                )}

                {/* camera never said "ready" (even after one restart): it stays live, the shutter may still work */}
                {cameraSlow && !cameraReady && !cameraError && (
                  <View style={{ position: "absolute", top: 0, left: 0, right: 0, alignItems: "center", paddingTop: 40, paddingHorizontal: 30 }}>
                    <View style={{ backgroundColor: "rgba(0,0,0,0.7)", borderRadius: 18, paddingHorizontal: 12, paddingVertical: 10, alignItems: "center" }}>
                      <Text style={{ fontSize: 11.5, fontWeight: "700", color: "#FFFFFF", textAlign: "center" }}>Camera is slow to start on this phone.</Text>
                      <TouchableOpacity onPress={() => handleTakeSelfie(true)} disabled={isSyncing} style={{ marginTop: 8, backgroundColor: GOOD.mid, borderRadius: 999, paddingHorizontal: 16, paddingVertical: 7 }}>
                        <Text style={{ fontSize: 11.5, fontWeight: "800", color: "#FFFFFF" }}>Take photo anyway</Text>
                      </TouchableOpacity>
                      <TouchableOpacity onPress={retryCamera} style={{ marginTop: 6, paddingHorizontal: 12, paddingVertical: 4 }}>
                        <Text style={{ fontSize: 11, fontWeight: "700", color: "rgba(255,255,255,0.8)", textDecorationLine: "underline" }}>Retry camera</Text>
                      </TouchableOpacity>
                    </View>
                  </View>
                )}

                {!cameraReady && !cameraError && !cameraSlow && (
                  <View style={{ position: "absolute", top: 0, left: 0, right: 0, bottom: 0, alignItems: "center", justifyContent: "center", backgroundColor: "rgba(0,0,0,0.4)" }}>
                    <ActivityIndicator color="#FFFFFF" size="small" />
                  </View>
                )}
              </CameraErrorBoundary>
            )}

            {/* shutter: white ring + accent button, half outside the lens */}
            <TouchableOpacity
              testID="punch-shutter"
              accessibilityLabel="Take selfie"
              onPress={() => handleTakeSelfie(cameraSlow)}
              disabled={isSyncing || (!cameraReady && !cameraSlow) || !!cameraError}
              activeOpacity={0.85}
              style={[
                { position: "absolute", bottom: 0, width: 68, height: 68, borderRadius: 34, padding: 5, backgroundColor: "#FFFFFF", opacity: cameraReady || cameraSlow ? 1 : 0.5 },
                { boxShadow: `0 12px 24px -10px ${alpha(t.heroDeep, 0.45)}` } as any,
              ]}
            >
              <LinearGradient
                colors={f.accentGradient}
                start={{ x: 0, y: 0 }}
                end={{ x: 0, y: 1 }}
                style={[{ flex: 1, borderRadius: 29, alignItems: "center", justifyContent: "center" }, f.accentGlow]}
              >
                {isSyncing ? <ActivityIndicator color={t.onAccent} size="small" /> : <CameraIcon size={24} color={t.onAccent} />}
              </LinearGradient>
            </TouchableOpacity>
          </View>

          <Text style={{ fontSize: 12.5, fontWeight: "600", color: t.muted, marginTop: 12, textAlign: "center" }}>
            {attendanceState === "NOT_CHECKED_IN"
              ? "Tap the shutter: you're checked in with your photo and location"
              : attendanceState === "WORKING"
              ? "Take the selfie, then tap Final check-out"
              : "End your break before checking out"}
          </Text>

          {/* fallbacks when the in-app camera is slow or broken */}
          {(cameraSlow || !!cameraError) && (
            <View style={{ width: "100%", marginTop: 16 }}>
              {PHONE_CAMERA_AVAILABLE && (
                <PillButton label="Use phone camera" Icon={CameraIcon} variant="deep" height={52} disabled={isSyncing} onPress={handlePhoneCamera} />
              )}
              <TouchableOpacity
                onPress={handleNoPhoto}
                disabled={isSyncing}
                activeOpacity={0.85}
                style={{ marginTop: 10, height: 48, borderRadius: 999, borderWidth: 1.5, borderColor: "rgba(212,138,0,0.45)", alignItems: "center", justifyContent: "center" }}
              >
                <Text style={{ fontSize: 13, fontWeight: "700", color: WAIT.fg }}>Camera not working? Continue without photo</Text>
              </TouchableOpacity>
              <Text style={{ fontSize: 11.5, fontWeight: "600", color: t.low, marginTop: 7, textAlign: "center" }}>
                Your location is still checked. Tip: close other apps using the camera (WhatsApp, video calls).
              </Text>
            </View>
          )}
        </View>
      ) : (
        <View style={{ alignItems: "center" }}>
          <View>
            {ring(
              capturedPhotoUri === NO_PHOTO ? (
                <View style={{ flex: 1, backgroundColor: WAIT.bg, alignItems: "center", justifyContent: "center", paddingHorizontal: 30 }}>
                  <CameraIcon size={30} color="#B45309" />
                  <Text style={{ fontSize: 13, fontWeight: "800", color: "#92400E", marginTop: 8, textAlign: "center" }}>Continuing without photo</Text>
                  <Text style={{ fontSize: 11.5, fontWeight: "600", color: "#B45309", marginTop: 3, textAlign: "center" }}>Camera not working · location verified</Text>
                </View>
              ) : (
                <Image source={{ uri: capturedPhotoUri }} style={{ width: "100%", height: "100%" }} resizeMode="cover" />
              )
            )}
            <View style={{ position: "absolute", right: 14, bottom: 14, width: 42, height: 42, borderRadius: 21, backgroundColor: GOOD.mid, borderWidth: 4, borderColor: "#FFFFFF", alignItems: "center", justifyContent: "center" }}>
              <Check size={18} color="#FFFFFF" strokeWidth={3.5} />
            </View>
          </View>

          <TouchableOpacity
            onPress={() => setCapturedPhotoUri(null)}
            disabled={isSyncing}
            activeOpacity={0.85}
            className="flex-row items-center"
            style={{ marginTop: 18, gap: 6, backgroundColor: t.cardTint, borderRadius: 999, paddingHorizontal: 16, paddingVertical: 9 }}
          >
            <RefreshCw size={14} color={t.primary} />
            <Text style={{ fontSize: 12.5, fontWeight: "700", color: t.primary }}>Retake photo</Text>
          </TouchableOpacity>
        </View>
      )}
    </View>
  );

  // ---------------- earlier day left without check-out
  const openCheckoutNotice = openCheckoutDate
    ? notice(
        AlertTriangle,
        WAIT,
        <Text style={{ fontSize: 12.5, lineHeight: 18, fontWeight: "600", color: WAIT.fg }}>
          <Text style={{ fontWeight: "800" }}>You did not check out on {openCheckoutDate}. </Text>
          Tap here and raise a missed check-out request so that day is counted.
        </Text>,
        () => navigation.navigate("Attendance")
      )
    : null;

  // ---------------- breaks
  const breakCard =
    attendanceState !== "NOT_CHECKED_IN" && attendanceState !== "CHECKED_OUT" ? (
      <View style={[card, { padding: 18 }]}>
        {fixedBreaks ? (
          <View>
            {sectionHead(<Coffee size={19} color={t.primary} />, t.cardTint, "Fixed break times", "Each break once a day")}
            <View style={{ marginTop: 14 }}>
              {(breakRules?.slots || []).map((s, i) => (
                <View key={s.slot} className="flex-row items-center justify-between" style={{ paddingVertical: 10, borderTopWidth: i ? 1 : 0, borderTopColor: f.hairline }}>
                  <Text style={{ fontSize: 13, fontWeight: "700", color: t.dark }}>{s.title}</Text>
                  <Text style={{ fontSize: 12.5, fontWeight: "700", color: s.state === "OPEN" ? GOOD.fg : s.state === "ACTIVE" ? WAIT.fg : t.muted }}>
                    {s.state === "TAKEN" ? "Taken ✓" : s.window}
                  </Text>
                </View>
              ))}
            </View>
            <Text style={{ fontSize: 11.5, fontWeight: "600", color: t.low, marginTop: 8 }}>Not ended in time = closed automatically, {penaltyText(breakRules)}.</Text>
          </View>
        ) : (
          <View>
            {sectionHead(
              <Coffee size={19} color={t.primary} />,
              t.cardTint,
              "Break allowance",
              "80 minutes a day, any time",
              usedBreakMinutes > 80
                ? softChip(`Over by ${usedBreakMinutes - 80}m`, BAD.fg, BAD.bg)
                : softChip(`${remainingBreakMinutes}m left`, t.primary, t.cardTint)
            )}
            <View style={{ height: 10, borderRadius: 999, backgroundColor: t.canvas, borderWidth: 1, borderColor: f.hairline, marginTop: 16, overflow: "hidden" }}>
              <View
                style={{
                  width: `${Math.min(100, (usedBreakMinutes / TOTAL_BREAK_LIMIT_MINS) * 100)}%`,
                  height: "100%",
                  borderRadius: 999,
                  backgroundColor: usedBreakMinutes > 80 ? BAD.fg : t.primary,
                }}
              />
            </View>
            <View className="flex-row justify-between" style={{ marginTop: 7 }}>
              <Text style={{ fontSize: 11.5, fontWeight: "600", color: t.low }}>
                {usedBreakMinutes}m used · {breakHistory.length} break{breakHistory.length === 1 ? "" : "s"}
              </Text>
              <Text style={{ fontSize: 11.5, fontWeight: "600", color: t.low }}>80m a day</Text>
            </View>
          </View>
        )}

        {attendanceState === "WORKING" && (
          <TouchableOpacity
            onPress={openBreakModal}
            disabled={isSyncing}
            activeOpacity={0.85}
            className="flex-row items-center justify-center"
            style={{ marginTop: 16, height: 50, gap: 8, borderRadius: 999, backgroundColor: t.cardTint, borderWidth: 1, borderColor: alpha(t.primary, 0.18), opacity: isSyncing ? 0.6 : 1 }}
          >
            <Pause size={17} color={t.primary} />
            <Text style={{ fontSize: 14, fontWeight: "800", color: t.primary }}>Take a break</Text>
          </TouchableOpacity>
        )}

        {attendanceState === "ON_BREAK" && (
          <View style={{ marginTop: 14 }}>
            {/* live break timer, shown only while a break is running */}
            <LinearGradient colors={["#FFF8EA", "#FFFFFF"]} start={{ x: 0, y: 0 }} end={{ x: 0, y: 1 }} style={{ borderRadius: 20, paddingVertical: 16, paddingHorizontal: 12, alignItems: "center", borderWidth: 1, borderColor: "rgba(212,138,0,0.25)" }}>
              <Text style={{ fontSize: 11, fontWeight: "700", letterSpacing: 1.1, textTransform: "uppercase", color: WAIT.fg, textAlign: "center" }}>
                {activeBreakType || "Break"} · started {activeBreakStartTime || "--:--"}
              </Text>
              <LiveTimer
                baseSeconds={0}
                anchorMs={breakAnchorMs ?? getSyncedNowMs()}
                running={attendanceState === "ON_BREAK"}
                offsetMs={serverOffsetMs.current}
                style={{ fontSize: 36, lineHeight: 44, fontWeight: "800", color: WAIT.fg, fontVariant: ["tabular-nums"], marginTop: 4 }}
              />
              <Text style={{ fontSize: 12, fontWeight: "600", color: t.muted }}>Working time is paused</Text>
              {fixedBreaks && breakRules?.activeEndBy ? (
                <Text style={{ fontSize: 12, fontWeight: "800", color: BAD.fg, marginTop: 6, textAlign: "center" }}>
                  End before {breakRules.activeEndBy} · else closed automatically, {penaltyText(breakRules)}
                </Text>
              ) : null}
            </LinearGradient>

            <TouchableOpacity
              onPress={handleEndBreak}
              disabled={isSyncing}
              activeOpacity={0.88}
              style={[{ marginTop: 14, borderRadius: 999, opacity: isSyncing ? 0.7 : 1 }, { boxShadow: `0 14px 26px -12px ${alpha(GOOD.fg, 0.7)}` } as any]}
            >
              <LinearGradient
                colors={["#27B566", GOOD.fg]}
                start={{ x: 0, y: 0 }}
                end={{ x: 0, y: 1 }}
                style={{ height: 56, borderRadius: 999, flexDirection: "row", alignItems: "center", justifyContent: "space-between", paddingLeft: 22, paddingRight: 8 }}
              >
                <View className="flex-row items-center" style={{ gap: 10, flexShrink: 1 }}>
                  {isSyncing ? <ActivityIndicator color="#FFFFFF" size="small" /> : <Play size={18} color="#FFFFFF" />}
                  <Text style={{ fontSize: 15, fontWeight: "800", color: "#FFFFFF", flexShrink: 1 }} numberOfLines={1}>
                    {isSyncing ? "Ending break..." : "End break & resume work"}
                  </Text>
                </View>
                <View style={{ width: 40, height: 40, borderRadius: 20, backgroundColor: "rgba(255,255,255,0.2)", alignItems: "center", justifyContent: "center" }}>
                  <ChevronRight size={18} color="#FFFFFF" />
                </View>
              </LinearGradient>
            </TouchableOpacity>
          </View>
        )}
      </View>
    ) : null;

  // ---------------- final check-out
  const checkoutButton =
    attendanceState === "WORKING" ? (
      <View>
        <PillButton
          label="Final check-out"
          sub={activeMode === "WFH" ? "Work from home" : "Office"}
          Icon={LogOut}
          variant="accent"
          disabled={!capturedPhotoUri}
          busy={isSyncing}
          onPress={handleCheckOut}
        />
        {!capturedPhotoUri ? (
          <Text style={{ fontSize: 11.5, fontWeight: "600", color: t.low, marginTop: 7, textAlign: "center" }}>Take the check-out selfie first</Text>
        ) : null}
      </View>
    ) : null;

  // ---------------- today's breaks
  const breakList =
    breakHistory.length > 0 ? (
      <View style={[card, { padding: 18 }]}>
        {sectionHead(
          <History size={19} color={t.primary} />,
          t.cardTint,
          "Today's breaks",
          `${breakHistory.length} break${breakHistory.length === 1 ? "" : "s"} taken`,
          softChip(`Total ${usedBreakMinutes} min`, t.dark, t.canvas)
        )}
        <View style={{ marginTop: 10 }}>
          {breakHistory.map((item, index) => {
            const lunch = item.type === "LUNCH";
            return (
              <View
                key={`${item.id || "brk"}-${index}`}
                className="flex-row items-center"
                style={{ gap: 12, paddingVertical: 12, borderTopWidth: index ? 1 : 0, borderTopColor: f.hairline }}
              >
                <View style={{ width: 38, height: 38, borderRadius: 12, backgroundColor: lunch ? WAIT.bg : t.canvas, alignItems: "center", justifyContent: "center" }}>
                  {lunch ? <Utensils size={17} color="#B7790B" /> : <Coffee size={17} color={t.primary} />}
                </View>
                <View style={{ flex: 1, minWidth: 0 }}>
                  <Text style={{ fontSize: 14, fontWeight: "700", color: t.dark }} numberOfLines={1}>{item.title}</Text>
                  <Text style={{ fontSize: 12, fontWeight: "600", color: t.low, marginTop: 1 }}>{item.startTime} – {item.endTime}</Text>
                </View>
                {softChip(formatBreakDuration(item.durationSeconds, item.durationMinutes), t.dark, t.canvas)}
              </View>
            );
          })}
        </View>
      </View>
    ) : null;

  // ---------------- break chooser (bottom sheet on phones, centred card on the website)
  const breakOption = (key: string, title: string, hint: string, Icon: any, lunch: boolean, onPress: () => void, state: "open" | "off" | "normal") => (
    <TouchableOpacity
      key={key}
      onPress={onPress}
      disabled={state === "off"}
      activeOpacity={0.85}
      className="flex-row items-center"
      style={{
        gap: 12, padding: 14, borderRadius: 18, marginTop: 10, opacity: state === "off" ? 0.5 : 1,
        borderWidth: state === "open" ? 1.5 : 1, borderColor: state === "open" ? "rgba(31,157,85,0.35)" : f.hairline,
        backgroundColor: state === "open" ? "#F6FCF8" : t.card,
      }}
    >
      {lunch ? (
        <View style={{ width: 44, height: 44, borderRadius: 15, backgroundColor: WAIT.bg, alignItems: "center", justifyContent: "center" }}>
          <Icon size={20} color="#B7790B" />
        </View>
      ) : (
        <IconTile Icon={Icon} size={44} />
      )}
      <View style={{ flex: 1, minWidth: 0 }}>
        <Text style={{ fontSize: 14.5, fontWeight: "700", color: t.dark }}>{title}</Text>
        <Text style={{ fontSize: 12, fontWeight: "600", color: state === "open" ? GOOD.fg : t.low, marginTop: 1 }}>{hint}</Text>
      </View>
      {state !== "off" ? (
        <View style={{ width: 30, height: 30, borderRadius: 15, backgroundColor: t.canvas, alignItems: "center", justifyContent: "center" }}>
          <ChevronRight size={15} color={t.muted} />
        </View>
      ) : null}
    </TouchableOpacity>
  );

  const breakSheet = (
    <Modal visible={isBreakModalVisible} transparent animationType={isWebDesktop ? "fade" : "slide"} onRequestClose={() => setIsBreakModalVisible(false)}>
      <View style={{ flex: 1, backgroundColor: "rgba(14,18,44,0.55)", justifyContent: isWebDesktop ? "center" : "flex-end", alignItems: "center", paddingHorizontal: isWebDesktop ? 16 : 0 }}>
        <TouchableOpacity activeOpacity={1} onPress={() => setIsBreakModalVisible(false)} style={{ position: "absolute", top: 0, left: 0, right: 0, bottom: 0 }} accessibilityLabel="Close" />
        <View
          style={{
            width: "100%", maxWidth: isWebDesktop ? 440 : undefined, maxHeight: "88%",
            backgroundColor: t.card, borderRadius: isWebDesktop ? 28 : undefined, borderTopLeftRadius: 30, borderTopRightRadius: 30,
            paddingTop: isWebDesktop ? 22 : 12, paddingHorizontal: 20, paddingBottom: isWebDesktop ? 22 : 30,
          }}
        >
          {!isWebDesktop ? <View style={{ width: 42, height: 5, borderRadius: 999, backgroundColor: t.border, alignSelf: "center", marginBottom: 14 }} /> : null}
          <Text style={{ fontSize: 18, fontWeight: "800", color: t.dark }}>Take a break</Text>
          <Text style={{ fontSize: 12.5, fontWeight: "600", color: t.low, marginTop: 3 }}>
            {fixedBreaks
              ? `Fixed times · each break once a day · ${penaltyText(breakRules)} if not ended in time`
              : "Your working time pauses until you end the break"}
          </Text>

          {!fixedBreaks ? (
            <View className="flex-row items-center" style={{ gap: 10, marginTop: 14, paddingVertical: 12, paddingHorizontal: 14, borderRadius: 16, backgroundColor: t.cardTint }}>
              <Coffee size={17} color={t.primaryDark} />
              <Text style={{ flex: 1, fontSize: 12.5, fontWeight: "700", color: t.primaryDark }}>Break bank left today</Text>
              <Text style={{ fontSize: 15, fontWeight: "800", color: t.primaryDark }}>{remainingBreakMinutes} min</Text>
            </View>
          ) : null}

          <ScrollView showsVerticalScrollIndicator={false} style={{ flexGrow: 0 }}>
            {fixedBreaks
              ? (breakRules?.slots || []).map((s) =>
                  breakOption(
                    s.slot,
                    `${s.title} · ${s.window}`,
                    slotHint(s, breakRules?.penaltyInr ?? 50, !!breakRules?.autoPenalty),
                    s.slot === "LUNCH" ? Utensils : Coffee,
                    s.slot === "LUNCH",
                    () => handleStartBreak(s.title),
                    s.state === "OPEN" ? "open" : "off"
                  )
                )
              : [
                  breakOption("m", "Morning tea break", "Flexible minutes from the 80m pool", Coffee, false, () => handleStartBreak("Morning Tea Break"), "normal"),
                  breakOption("l", "Lunch break", "Flexible minutes from the 80m pool", Utensils, true, () => handleStartBreak("Lunch Break"), "normal"),
                  breakOption("e", "Evening tea break", "Flexible minutes from the 80m pool", Coffee, false, () => handleStartBreak("Evening Tea Break"), "normal"),
                ]}
          </ScrollView>

          <TouchableOpacity
            onPress={() => setIsBreakModalVisible(false)}
            activeOpacity={0.85}
            style={{ marginTop: 14, height: 52, borderRadius: 999, backgroundColor: t.canvas, alignItems: "center", justifyContent: "center" }}
          >
            <Text style={{ fontSize: 14.5, fontWeight: "800", color: t.muted }}>Cancel</Text>
          </TouchableOpacity>
        </View>
      </View>
    </Modal>
  );

  // ---------------- page body (phone and website share it)
  const body = (
    <View style={{ gap: 14 }}>
      {timingCard}
      {notices}
      {geofenceCard}
      {cameraCard}
      {openCheckoutNotice}
      {breakCard}
      {checkoutButton}
      {breakList}
    </View>
  );

  const refresh = (
    <RefreshControl refreshing={isPullRefreshing} onRefresh={handleManualRefresh} colors={[t.primary]} tintColor={isWebDesktop ? t.primary : "#FFFFFF"} />
  );

  // ---------------- laptop / PC website: theme header card, wide timings strip, two columns (same cards as the phone)
  if (isWebDesktop) {
    const glassBtn = { width: 44, height: 44, borderRadius: 15, backgroundColor: "rgba(255,255,255,0.10)", borderWidth: 1, borderColor: "rgba(255,255,255,0.16)", alignItems: "center", justifyContent: "center" } as const;
    const divider = <View style={{ width: 1, alignSelf: "stretch", backgroundColor: f.hairline, marginHorizontal: 20 }} />;
    const webHeader = (
      <LinearGradient
        colors={f.heroGradient}
        locations={[0, 0.55, 1]}
        start={{ x: 0.15, y: 0 }}
        end={{ x: 0.85, y: 1 }}
        style={{ marginTop: 20, marginHorizontal: 28, borderRadius: 28, paddingTop: 24, paddingHorizontal: 26, paddingBottom: 112, overflow: "hidden" }}
      >
        <LinearGradient
          pointerEvents="none"
          colors={[alpha(t.accent, 0.24), alpha(t.accent, 0)]}
          start={{ x: 1, y: 0 }}
          end={{ x: 0.45, y: 0.65 }}
          style={{ position: "absolute", top: 0, left: 0, right: 0, bottom: 0 }}
        />
        <View className="flex-row items-center" style={{ gap: 14 }}>
          <TouchableOpacity onPress={goBack} accessibilityLabel="Back" activeOpacity={0.85} style={glassBtn}>
            <ChevronLeft size={20} color="#FFFFFF" />
          </TouchableOpacity>
          <View style={{ flex: 1, minWidth: 0 }}>
            <Text style={{ fontSize: 25, lineHeight: 31, fontWeight: "800", letterSpacing: -0.5, color: "#FFFFFF" }} numberOfLines={1}>Punch Clock</Text>
            <Text style={{ fontSize: 13, fontWeight: "500", color: "rgba(255,255,255,0.74)", marginTop: 2 }} numberOfLines={1}>{headerSubtitle}</Text>
          </View>
          {modeSwitch}
          <TouchableOpacity onPress={handleManualRefresh} disabled={isPullRefreshing} accessibilityLabel="Refresh" activeOpacity={0.85} style={glassBtn}>
            {isPullRefreshing ? <ActivityIndicator size="small" color="#FFFFFF" /> : <RefreshCw size={18} color="#FFFFFF" />}
          </TouchableOpacity>
        </View>
        <View className="flex-row items-center" style={{ gap: 8, marginTop: 16, marginLeft: 58, flexWrap: "wrap" }}>
          {statusChip}
          {glassChip("Time synced", "#5BE49B")}
        </View>
      </LinearGradient>
    );

    // today's timings as one wide strip over the header (the live timer only once checked in, as on the phone)
    const timingStrip = (
      <View
        style={[
          { marginTop: -88, marginHorizontal: 44, padding: 6, borderRadius: 32, backgroundColor: "rgba(255,255,255,0.55)", borderWidth: 1, borderColor: "rgba(255,255,255,0.75)" },
          f.float,
        ]}
      >
        <View className="flex-row items-center" style={{ backgroundColor: t.card, borderRadius: 26, borderWidth: 1, borderColor: f.hairline, paddingVertical: 20, paddingHorizontal: 22 }}>
          <View style={{ flex: 1, minWidth: 0 }}>
            <Text style={eyebrow}>Today's timings</Text>
            {currentDateIST ? (
              <Text style={{ fontSize: 15, fontWeight: "800", color: t.dark, marginTop: 4 }} numberOfLines={2}>{currentDateIST}</Text>
            ) : null}
            <View style={{ alignSelf: "flex-start", marginTop: 10, backgroundColor: t.cardTint, borderRadius: 999, paddingHorizontal: 11, paddingVertical: 5 }}>
              <Text style={{ fontSize: 11.5, fontWeight: "700", color: t.primaryDark }}>{targetText}</Text>
            </View>
          </View>
          {attendanceState !== "NOT_CHECKED_IN" ? (
            <>
              {divider}
              <View style={{ flex: 1.25, minWidth: 0 }}>
                <View className="flex-row items-center" style={{ gap: 7 }}>
                  <View
                    style={{
                      width: 7, height: 7, borderRadius: 4,
                      backgroundColor: attendanceState === "ON_BREAK" ? WAIT.mid : attendanceState === "WORKING" ? GOOD.mid : t.low,
                    }}
                  />
                  <Text style={eyebrow} numberOfLines={1}>
                    {attendanceState === "ON_BREAK" ? "Shift paused (on break)" : attendanceState === "CHECKED_OUT" ? "Worked today" : "Active working hours"}
                  </Text>
                </View>
                <LiveTimer
                  baseSeconds={workedBase}
                  anchorMs={workedAnchorMs}
                  running={attendanceState === "WORKING"}
                  offsetMs={serverOffsetMs.current}
                  style={{ fontSize: 42, lineHeight: 48, fontWeight: "800", letterSpacing: -1, color: t.dark, fontVariant: ["tabular-nums"], marginTop: 3 }}
                />
                <Text style={{ fontSize: 12, fontWeight: "600", color: t.low, marginTop: 1 }}>Grace 5 min · Break bank 80 min</Text>
              </View>
            </>
          ) : null}
          {divider}
          <View style={{ flex: 1, minWidth: 0, flexDirection: "row", alignSelf: "stretch" }}>{timeBox("in", 20)}</View>
          {divider}
          <View style={{ flex: 1, minWidth: 0, flexDirection: "row", alignSelf: "stretch" }}>{timeBox("out", 20)}</View>
        </View>
      </View>
    );

    return (
      <SafeAreaView style={{ flex: 1, backgroundColor: t.canvas }} edges={["top"]}>
        {/* nativeID: the website's shared stylesheet leaves this page in the company font (webDesktopStyles.web.ts) */}
        <View nativeID="paycore-themed" style={{ flex: 1 }}>
          <ScrollView
            showsVerticalScrollIndicator={false}
            nestedScrollEnabled
            style={{ flex: 1 }}
            contentContainerStyle={{ flexGrow: 1, paddingBottom: 40, backgroundColor: t.canvas }}
            refreshControl={refresh}
          >
            <View style={{ width: "100%", maxWidth: PAGE_MAX_WIDTH, alignSelf: "center" }}>
              {webHeader}
              {timingStrip}
              <View className="flex-row items-start" style={{ gap: 22, paddingHorizontal: 44, marginTop: 24 }}>
                {/* left: the selfie camera, then Final check-out */}
                <View style={{ flex: 1, minWidth: 0, gap: 16 }}>
                  {cameraCard}
                  {checkoutButton ? <View style={{ width: "100%", maxWidth: 460, alignSelf: "center" }}>{checkoutButton}</View> : null}
                </View>
                {/* right: work mode, notices, location, breaks */}
                <View style={{ width: 400, gap: 16 }}>
                  {notices}
                  {openCheckoutNotice}
                  {geofenceCard}
                  {breakCard}
                  {breakList}
                </View>
              </View>
            </View>
          </ScrollView>
        </View>
        {breakSheet}
        {/* sales staff: phone settings that keep the shift route tracking running */}
        <TrackingSetupModal visible={setupVisible} onClose={() => setSetupVisible(false)} />
      </SafeAreaView>
    );
  }

  // ---------------- phone: full-width hero header, the timings card floats over it
  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: t.primaryDark }} edges={["top"]}>
      <ScrollView
        showsVerticalScrollIndicator={false}
        nestedScrollEnabled
        overScrollMode="always"
        alwaysBounceVertical
        style={{ flex: 1 }}
        contentContainerStyle={{ flexGrow: 1, paddingBottom: contentPadding, backgroundColor: t.canvas }}
        refreshControl={refresh}
      >
        <LinearGradient
          colors={f.heroGradient}
          locations={[0, 0.55, 1]}
          start={{ x: 0.15, y: 0 }}
          end={{ x: 0.85, y: 1 }}
          style={{ paddingTop: 16, paddingBottom: 100, paddingHorizontal: 20, borderBottomLeftRadius: 32, borderBottomRightRadius: 32, overflow: "hidden" }}
        >
          <LinearGradient
            pointerEvents="none"
            colors={[alpha(t.accent, 0.24), alpha(t.accent, 0)]}
            start={{ x: 1, y: 0 }}
            end={{ x: 0.45, y: 0.65 }}
            style={{ position: "absolute", top: 0, left: 0, right: 0, bottom: 0 }}
          />
          <View className="flex-row items-center" style={{ gap: 10 }}>
            <TouchableOpacity
              onPress={goBack}
              accessibilityLabel="Back"
              activeOpacity={0.85}
              style={{ width: 42, height: 42, borderRadius: 14, backgroundColor: "rgba(255,255,255,0.10)", borderWidth: 1, borderColor: "rgba(255,255,255,0.16)", alignItems: "center", justifyContent: "center" }}
            >
              <ChevronLeft size={20} color="#FFFFFF" />
            </TouchableOpacity>
            <View style={{ flex: 1, minWidth: 0 }}>
              <Text style={{ fontSize: 21, lineHeight: 27, fontWeight: "800", letterSpacing: -0.4, color: "#FFFFFF" }} numberOfLines={1}>Punch Clock</Text>
              <Text style={{ fontSize: 12.5, fontWeight: "500", color: "rgba(255,255,255,0.72)", marginTop: 1 }} numberOfLines={1}>{headerSubtitle}</Text>
            </View>
            <TouchableOpacity
              onPress={handleManualRefresh}
              disabled={isPullRefreshing}
              accessibilityLabel="Refresh"
              activeOpacity={0.85}
              style={{ width: 42, height: 42, borderRadius: 14, backgroundColor: "rgba(255,255,255,0.10)", borderWidth: 1, borderColor: "rgba(255,255,255,0.16)", alignItems: "center", justifyContent: "center" }}
            >
              {isPullRefreshing ? <ActivityIndicator size="small" color="#FFFFFF" /> : <RefreshCw size={18} color="#FFFFFF" />}
            </TouchableOpacity>
          </View>
          <View className="flex-row items-center" style={{ gap: 8, marginTop: 14, flexWrap: "wrap" }}>
            {statusChip}
            {glassChip("Time synced", "#5BE49B")}
          </View>
          <View style={{ marginTop: 12 }}>{modeSwitch}</View>
          {locked && !isFieldRole ? (
            <Text style={{ fontSize: 11.5, fontWeight: "600", color: "rgba(255,255,255,0.7)", marginTop: 7, textAlign: "center" }}>Mode is locked after check-in</Text>
          ) : null}
        </LinearGradient>

        <View style={{ paddingHorizontal: 16, marginTop: -76 }}>{body}</View>
      </ScrollView>
      {breakSheet}
      {/* sales staff: phone settings that keep the shift route tracking running */}
      <TrackingSetupModal visible={setupVisible} onClose={() => setSetupVisible(false)} />
    </SafeAreaView>
  );
}