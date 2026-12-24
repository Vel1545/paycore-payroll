import React, { useState, useRef, useEffect } from "react";
import {
  View,
  TextInput,
  TouchableOpacity,
  KeyboardAvoidingView,
  Platform,
  ScrollView,
  ImageBackground,
  useWindowDimensions,
  ActivityIndicator,
  Alert,
  AppState,
  Modal,
  Keyboard,
  Dimensions,
} from "react-native";
import { SafeAreaView, useSafeAreaInsets } from "react-native-safe-area-context";
import { StatusBar } from "expo-status-bar";
import AsyncStorage from "@react-native-async-storage/async-storage";
import { getClientInfo } from "../services/clientInfo";
import { setAuthToken } from "../services/apiAuth";
import {
  User,
  ShieldCheck,
  ArrowRight,
  RefreshCw,
  KeyRound,
  Check,
  Key,
  Lock,
  Eye,
  EyeOff,
  Wifi,
  Info,
  AlertCircle,
} from "lucide-react-native";
import { LinearGradient } from "expo-linear-gradient";

import { UserSession } from "../services/UserSession";
import { setCompanyName as saveCompanyName } from "../services/companyName";
import { applyCompanyTheme, alpha, useBrand } from "../theme/brandTheme";
import { finish } from "../theme/finish";
import { fontFamilyFor } from "../theme/fonts";
import { Text } from "../components/ui/AppText";
import { useAuth, UserDetails } from "../context/AuthContext";
import { BASE_HOST } from "../constants/config";
import BiometricWatermark from "../components/BiometricWatermark";
import LoginHero, { HeroChips } from "../components/LoginHero";

// company name from the last login on this device, shown in the mobile header before sign-in
const COMPANY_NAME_KEY = "paycore_last_company_name";

interface LoginScreenProps {
  onLoginSuccess: (userData: { empId: string; isAdmin: boolean }) => void;
}

const API_BASE_URL = `${BASE_HOST}/api/auth`;

type UserStatus =
  | "NO_RECORD"
  | "NEW_DEVICE"
  | "ALREADY_VERIFIED"
  | "OTP_PENDING"
  | "OTP_REQUIRED"
  | "ACCOUNT_LOCKED"
  | "ACCOUNT_INACTIVE"
  | "ERROR";

const INACTIVE_MESSAGE = "Your account is inactive. Login and OTP are disabled. Please contact HR.";

// Company refusals (no company data / company inactive / trial ended / setup incomplete) all start with
// "Your company" (backend CompanyStatusService). They block exactly like an inactive account.
const isCompanyMessage = (msg?: string) => !!msg && /^your company/i.test(msg.trim());

const isInactiveMessage = (msg?: string) =>
  !!msg && (/inactive|deactivated/i.test(msg) || isCompanyMessage(msg));

/** Alert / banner title for a blocked login. */
const blockedTitle = (msg?: string) => (isCompanyMessage(msg) ? "Company Access Disabled" : "Account Inactive");

// Shown when the server cannot be reached (no internet, server down, proxy error page)
const OFFLINE_MESSAGE = "Can't reach the server. Check your internet connection.";
const OFFLINE_RETRY_MS = 5000;

// A reply we can trust as the server's answer: anything else (5xx, HTML error page) counts as "not reachable"
const readServerJson = async (res: Response): Promise<any> => {
  if (res.status >= 500) throw new Error(`server ${res.status}`);
  return res.json();
};

const clearRememberedEmpId = async () => {
  try {
    if (Platform.OS === "web") {
      if (typeof window !== "undefined") window.localStorage.removeItem("paycore_remembered_emp_id");
    } else {
      await AsyncStorage.removeItem("paycore_remembered_emp_id");
    }
  } catch {}
};

const showUniversalAlert = (title: string, message: string) => {
  if (Platform.OS === "web") {
    try {
      window.alert(`${title}\n\n${message}`);
    } catch (e) {
      console.log(`[ALERT] ${title}: ${message}`);
    }
  } else {
    Alert.alert(title, message, [{ text: "OK" }]);
  }
};


export default function LoginScreen({ onLoginSuccess }: LoginScreenProps) {
  const { width } = useWindowDimensions();
  const isDesktop = width >= 860;
  const { saveUserSession } = useAuth();
  const insets = useSafeAreaInsets();
  const bt = useBrand();
  const f = finish(bt);
  const [focusKey, setFocusKey] = useState<string | null>(null); // which text box has the focus ring

  // ---- mobile layout: dark header on top, sign-in sheet below ----
  // Header height is measured ONCE: if it followed the window size, the keyboard (mobile browsers resize the
  // window) would shrink it and the screen would jump.
  const [heroHeight] = useState(() => Math.min(340, Math.max(230, Math.round(Dimensions.get("window").height * 0.36))));
  const [companyName, setCompanyName] = useState("");
  const scrollRef = useRef<ScrollView>(null);
  const cardY = useRef(0);

  useEffect(() => {
    AsyncStorage.getItem(COMPANY_NAME_KEY)
      .then((v) => v && setCompanyName(v))
      .catch(() => {});
  }, []);

  // Keyboard open on a phone: scroll the sign-in sheet to the top of the visible area, so the field being
  // typed in is never hidden behind the keyboard. A smooth scroll only - nothing changes size, nothing jumps.
  useEffect(() => {
    if (isDesktop || Platform.OS === "web") return; // mobile browsers scroll the focused field in by themselves
    const sub = Keyboard.addListener("keyboardDidShow", () => {
      scrollRef.current?.scrollTo({ y: Math.max(0, cardY.current - 8), animated: true });
    });
    return () => sub.remove();
  }, [isDesktop]);

  const [empId, setEmpId] = useState("");
  const [status, setStatus] = useState<UserStatus>("NO_RECORD");
  const [isFirstTime, setIsFirstTime] = useState(false);
  const [otpSent, setOtpSent] = useState(false);
  const [loading, setLoading] = useState(false);
  const [serverNotice, setServerNotice] = useState("");
  const [activeDevOtp, setActiveDevOtp] = useState<string | null>(null);
  // true = the last call could not reach the server: show the "check your internet" message + Retry, never the OTP button
  const [offline, setOffline] = useState(false);
  const rememberedIdRef = useRef<string | null>(null);
  const checkBusy = useRef(false);

  const [otp, setOtp] = useState(["", "", "", "", "", ""]);
  const otpInputs = useRef<Array<TextInput | null>>([]);
  const debounceTimer = useRef<any>(null);

  // ---- Password login (server auth.password-mode OPTIONAL / REQUIRED). "OFF" = the old OTP-only login below.
  const [pwMode, setPwMode] = useState<string>("OFF");
  const [pwSet, setPwSet] = useState(false);
  const [minPwLen, setMinPwLen] = useState(8);
  const [pwRules, setPwRules] = useState("At least 8 characters with letters and numbers. Not 123456 / password / your Employee ID, mobile, date of birth or name.");
  // correct but weak password (e.g. 123456): a new password must be set before going in
  const [forceChange, setForceChange] = useState<{ user: any; token?: string; reason?: string } | null>(null);
  const [fcNew, setFcNew] = useState("");
  const [fcAgain, setFcAgain] = useState("");
  const [fcBusy, setFcBusy] = useState(false);
  const [fcMsg, setFcMsg] = useState<string | null>(null);
  const [statusReady, setStatusReady] = useState(false); // the server answered for the typed ID
  const [password, setPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [showPw, setShowPw] = useState(false);
  // what the OTP is for: LEGACY = old OTP login, DEVICE = new device after the password, SET = first login / forgot password
  const [otpPurpose, setOtpPurpose] = useState<"LEGACY" | "DEVICE" | "SET">("LEGACY");
  const [otpValidMin, setOtpValidMin] = useState(10);
  const pwFlow = pwMode === "OPTIONAL" || pwMode === "REQUIRED";
  const debounceIdRef = useRef<string | null>(null); // the ID whose status check is the latest

  const applyPasswordInfo = (data: any) => {
    if (data && typeof data.passwordMode === "string") {
      setPwMode(data.passwordMode);
      setPwSet(!!data.passwordSet);
      if (Number(data.minPasswordLength) > 0) setMinPwLen(Number(data.minPasswordLength));
      if (typeof data.passwordRules === "string" && data.passwordRules) setPwRules(data.passwordRules);
    }
    setStatusReady(true);
  };

  const resetPasswordFields = () => {
    setPassword("");
    setNewPassword("");
    setConfirmPassword("");
    setOtp(["", "", "", "", "", ""]);
    setOtpPurpose("LEGACY");
  };

  // Helper to structure and save user payload to both Context and UserSession
  const handleSuccessfulAuthentication = async (backendUser: any, token?: string) => {
    const resolvedEmpId = backendUser.empId || empId.trim().toUpperCase();
    const resolvedName = backendUser.fullName || backendUser.name || "";
    const resolvedEmail = backendUser.email || "";
    const resolvedRole = backendUser.role || "EMPLOYEE";
    const resolvedDesignation = backendUser.designation || "Employee";

    // 1. Persist the employee ID so future launches auto-login silently
    if (Platform.OS === "web") {
      if (typeof window !== "undefined") {
        window.localStorage.setItem("paycore_remembered_emp_id", resolvedEmpId);
      }
    } else {
      await AsyncStorage.setItem("paycore_remembered_emp_id", resolvedEmpId);
    }

    // 1b. The login token: sent with every API call from now on (services/apiAuth)
    await setAuthToken(token || null);

    // 2. Store in the UserSession singleton
    UserSession.setUser({
      empId: resolvedEmpId,
      name: resolvedName,
      email: resolvedEmail,
      role: resolvedRole,
      designation: resolvedDesignation,
      roles: backendUser.roles,         // company-based roles (user_roles); missing on an old server
      features: backendUser.features,   // pages this person may open (services/Access.ts)
      access: backendUser.access,       // feature -> NONE / VIEW / EDIT (Company Settings > Modules & Access)
      modules: backendUser.modules,     // company module switches
    });

    // 2b. The company's colours (company_details.theme_config_json); no theme -> PayCore default, so the
    //     previous company's colours never stay on after logging in to another company
    await applyCompanyTheme(backendUser.theme, { resetWhenMissing: true });
    // 2c. The company's name for the login header next time (sent only by a server that has it)
    if (typeof backendUser.companyName === "string" && backendUser.companyName.trim()) {
      saveCompanyName(backendUser.companyName).catch(() => {});
    }

    // 3. Save globally into AuthContext
    const formattedUser: UserDetails = {
      userId: resolvedEmpId,
      empId: resolvedEmpId,
      name: resolvedName,
      email: resolvedEmail,
      isAdmin: !!backendUser.isAdmin,
      token: token,
      role: resolvedRole,
      designation: resolvedDesignation,
    };

    await saveUserSession(formattedUser);

    // 4. Route to dashboard
    onLoginSuccess({
      empId: formattedUser.empId,
      isAdmin: formattedUser.isAdmin,
    });
  };

  // Silent auto-login with the remembered Employee ID: on mount, and again (automatically) while the
  // server is not reachable - every 5 s and when the app comes back to the front.
  const attemptSilentAutoLogin = async (savedEmpId: string) => {
    if (checkBusy.current) return;
    checkBusy.current = true;
    try {
        setLoading(true);

        const client = await getClientInfo(savedEmpId);

        const statusRes = await fetch(`${API_BASE_URL}/check-status`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            empId: savedEmpId,
            deviceId: client.deviceId,
            platform: client.platform,
          }),
        });

        const statusData = await readServerJson(statusRes);
        // the server answered: whatever it says below is a real answer, not a network problem
        setOffline(false);

        // Inactive account: never auto-login, forget the remembered ID
        if (statusData.status === "ACCOUNT_INACTIVE" || statusData.status === "COMPANY_BLOCKED" || isInactiveMessage(statusData.message)) {
          await clearRememberedEmpId();
          setStatus("ACCOUNT_INACTIVE");
          setOtpSent(false);
          setIsFirstTime(false);
          setActiveDevOtp(null);
          setServerNotice(statusData.message || INACTIVE_MESSAGE);
          return;
        }

        if (statusData.status === "ALREADY_VERIFIED") {
          const loginRes = await fetch(`${API_BASE_URL}/direct-login`, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              empId: savedEmpId,
              deviceId: client.deviceId,
              platform: client.platform,
            }),
          });

          const loginData = await readServerJson(loginRes);
          if (loginData.success && loginData.user) {
            await handleSuccessfulAuthentication(loginData.user, loginData.token);
            return;
          }
        }

        // If revoked or new device detected, stop silent login and prompt user
        applyPasswordInfo(statusData);
        const pwOn = statusData.passwordMode === "OPTIONAL" || statusData.passwordMode === "REQUIRED";
        if (pwOn && statusData.status === "OTP_PENDING") {
          // password login: a waiting OTP is only used for the first-login / forgot-password screen
          setStatus("NEW_DEVICE");
          if (!statusData.passwordSet) {
            setOtpPurpose("SET");
            setOtpSent(true);
            if (statusData.devOtp) setActiveDevOtp(statusData.devOtp);
          }
        } else {
          setStatus(statusData.status || "NO_RECORD");
        }
        setServerNotice(statusData.message || "");
      } catch (err) {
        // No network / server down: say so (and keep retrying) instead of looking like a new device
        console.warn("Silent auto-login: server not reachable", err);
        setOffline(true);
        setOtpSent(false);
        setActiveDevOtp(null);
        setServerNotice(OFFLINE_MESSAGE);
      } finally {
        checkBusy.current = false;
        setLoading(false);
      }
  };

  // On mount: auto-login with the remembered Employee ID
  useEffect(() => {
    (async () => {
      let savedEmpId: string | null = null;
      try {
        savedEmpId = Platform.OS === "web"
          ? (typeof window !== "undefined" ? window.localStorage.getItem("paycore_remembered_emp_id") : null)
          : await AsyncStorage.getItem("paycore_remembered_emp_id");
      } catch {
        savedEmpId = null;
      }
      if (!savedEmpId) return;
      rememberedIdRef.current = savedEmpId;
      setEmpId(savedEmpId);
      attemptSilentAutoLogin(savedEmpId);
    })();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Retry: the remembered ID signs in by itself once the server answers; a typed ID is checked again
  const retryAfterOffline = () => {
    const id = empId.trim().toUpperCase();
    const remembered = (rememberedIdRef.current || "").trim().toUpperCase();
    if (remembered && (!id || id === remembered)) attemptSilentAutoLogin(rememberedIdRef.current as string);
    else if (id.length >= 3) checkUserStatusInDb(id);
  };
  const retryRef = useRef(retryAfterOffline);
  retryRef.current = retryAfterOffline;

  // While the server is not reachable: retry every 5 s and when the app comes back to the front
  useEffect(() => {
    if (!offline) return;
    const timer = setInterval(() => {
      if (AppState.currentState === "active") retryRef.current();
    }, OFFLINE_RETRY_MS);
    const sub = AppState.addEventListener("change", (s) => {
      if (s === "active") retryRef.current();
    });
    return () => {
      clearInterval(timer);
      sub.remove();
    };
  }, [offline]);

  const handleEmpIdChange = (text: string) => {
    const cleanId = text.trim().toUpperCase();
    setEmpId(cleanId);
    setActiveDevOtp(null);
    setStatusReady(false);
    setPwSet(false);
    setOtpSent(false);
    resetPasswordFields();
    debounceIdRef.current = cleanId;

    if (debounceTimer.current) clearTimeout(debounceTimer.current);

    if (cleanId.length >= 3) {
      debounceTimer.current = setTimeout(() => {
        checkUserStatusInDb(cleanId);
      }, 400);
    } else {
      setStatus("NO_RECORD");
      setServerNotice("");
      setOtpSent(false);
      setIsFirstTime(false);
      setOffline(false);
    }
  };

  const checkUserStatusInDb = async (id: string) => {
    try {
      const client = await getClientInfo(id);

      const res = await fetch(`${API_BASE_URL}/check-status`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          empId: id,
          deviceId: client.deviceId,
          platform: client.platform,
        }),
      });

      const data = await readServerJson(res);
      setOffline(false);
      if (id !== (debounceIdRef.current || id)) return; // the user typed another ID meanwhile
      applyPasswordInfo(data);
      const pwOn = data.passwordMode === "OPTIONAL" || data.passwordMode === "REQUIRED";

      if (pwOn && data.status === "OTP_PENDING") {
        // password login: show the password (or, with no password yet, the OTP + new password screen)
        setStatus("NEW_DEVICE");
        if (data.passwordSet) {
          setOtpSent(false);
          setActiveDevOtp(null);
          setServerNotice("");
        } else {
          setOtpPurpose("SET");
          setOtpSent(true);
          setServerNotice(data.message || "Enter the OTP and choose your password.");
          if (data.devOtp) setActiveDevOtp(data.devOtp);
        }
        return;
      }
      if (pwOn && data.status !== "ALREADY_VERIFIED" && data.status !== "ACCOUNT_INACTIVE"
          && data.status !== "ACCOUNT_LOCKED" && data.status !== "COMPANY_BLOCKED" && !isInactiveMessage(data.message)) {
        setStatus(data.status === "OTP_REQUIRED" || data.status === "NEW_DEVICE" ? data.status : "NO_RECORD");
        setOtpSent(false);
        setIsFirstTime(false);
        setActiveDevOtp(null);
        setServerNotice(
          data.passwordSet
            ? "Enter your password to sign in."
            : "First login: we will send an OTP to your e-mail (also shown here), then you choose your password."
        );
        return;
      }

      if (data.status === "ACCOUNT_INACTIVE" || data.status === "COMPANY_BLOCKED" || isInactiveMessage(data.message)) {
        setStatus("ACCOUNT_INACTIVE");
        setOtpSent(false);
        setIsFirstTime(false);
        setActiveDevOtp(null);
        setServerNotice(data.message || INACTIVE_MESSAGE);
      } else if (data.status === "ALREADY_VERIFIED") {
        setStatus("ALREADY_VERIFIED");
        setOtpSent(false);
        setIsFirstTime(false);
        setActiveDevOtp(null);
        setServerNotice(data.message || "Device Verified • Direct Access Enabled");
            } else if (data.status === "NEW_DEVICE") {
        setStatus("NEW_DEVICE");
        setOtpSent(false);
        setIsFirstTime(true);
        setActiveDevOtp(null);
        setServerNotice(data.message || "New device detected. OTP verification required.");
      } else if (data.status === "OTP_REQUIRED") {
        // Device matches, but no verified OTP record exists on file — treat
        // like a device that needs (re-)verification, not a first-time login.
        setStatus("OTP_REQUIRED");
        setOtpSent(false);
        setIsFirstTime(true);
        setActiveDevOtp(null);
        setServerNotice(data.message || "Security re-verification required for this device.");
      } else if (data.status === "ACCOUNT_LOCKED") {
        setStatus("ACCOUNT_LOCKED");
        setServerNotice(data.message);
        setActiveDevOtp(null);
        showUniversalAlert("Account Locked", data.message);
      } else if (data.status === "OTP_PENDING") {
        setStatus("OTP_PENDING");
        setOtpSent(true);
        setServerNotice(data.message || `Enter 6-digit code for ${id}`);

        if (data.devOtp) { // shown only while the server has app.security.otp.expose-dev-otp=true
          setActiveDevOtp(data.devOtp);
          showUniversalAlert("Pending Security OTP", `Your verification code is: ${data.devOtp}`);
        }
      } else {
        setStatus("NO_RECORD");
        setOtpSent(false);
        setActiveDevOtp(null);
        setServerNotice("First time login for this device. Please verify with OTP.");
      }
    } catch (e) {
      // not reachable: show it (and retry), never pretend this is a new device
      setOffline(true);
      setOtpSent(false);
      setActiveDevOtp(null);
      setServerNotice(OFFLINE_MESSAGE);
    }
  };

  const handleDirectLogin = async () => {
    setLoading(true);
    try {
      const client = await getClientInfo(empId);

      const res = await fetch(`${API_BASE_URL}/direct-login`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          empId: empId.trim().toUpperCase(),
          deviceId: client.deviceId,
          platform: client.platform,
        }),
      });

      const data = await readServerJson(res);
      if (data.success && data.user) {
        await handleSuccessfulAuthentication(data.user, data.token);
      } else if (isInactiveMessage(data.message)) {
        await clearRememberedEmpId();
        setStatus("ACCOUNT_INACTIVE");
        setServerNotice(data.message);
        showUniversalAlert(blockedTitle(data.message), data.message);
      } else {
        showUniversalAlert(
          "Verification Required",
          data.message || "No verification record found. Please verify with OTP."
        );
        setStatus("NEW_DEVICE");
        setOtpSent(false);
        setIsFirstTime(false);
        setActiveDevOtp(null);
      }
    } catch (err) {
      setOffline(true);
      setServerNotice(OFFLINE_MESSAGE);
      showUniversalAlert("No connection", OFFLINE_MESSAGE);
    } finally {
      setLoading(false);
    }
  };

  const handleRequestOtp = async (purpose?: "LEGACY" | "DEVICE" | "SET") => {
    const usePurpose = purpose ?? otpPurpose;
    setOtpPurpose(usePurpose);
    const cleanId = empId.trim().toUpperCase();
    if (!cleanId) {
      showUniversalAlert("Missing ID", "Please enter your Employee ID.");
      return;
    }
    if (status === "ACCOUNT_INACTIVE") {
      showUniversalAlert(blockedTitle(serverNotice), serverNotice || INACTIVE_MESSAGE);
      return;
    }

    setLoading(true);
    try {
      const res = await fetch(`${API_BASE_URL}/request-otp`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ empId: cleanId }),
      });

      const data = await readServerJson(res);

      if (data.success) {
        setServerNotice(data.message);
        setOtpSent(true);
        setOtp(["", "", "", "", "", ""]);
        if (Number(data.validityMinutes) > 0) setOtpValidMin(Number(data.validityMinutes));
        // password login keeps its own screens; the old login switches to its OTP screen
        if (!pwFlow) setStatus("OTP_PENDING");

        if (data.devOtp) { // shown only while the server has app.security.otp.expose-dev-otp=true
          setActiveDevOtp(data.devOtp);
          if (!pwFlow) showUniversalAlert("One-Time Password", `Your verification OTP is: ${data.devOtp}`);
        }
      } else if (isInactiveMessage(data.message)) {
        setStatus("ACCOUNT_INACTIVE");
        setOtpSent(false);
        setActiveDevOtp(null);
        setServerNotice(data.message);
        showUniversalAlert(blockedTitle(data.message), data.message);
      } else {
        showUniversalAlert("Failed", data.message || "Failed to generate OTP.");
      }
    } catch (err) {
      showUniversalAlert("No connection", OFFLINE_MESSAGE);
    } finally {
      setLoading(false);
    }
  };

  const handleVerifyOtp = async () => {
    const fullOtp = otp.join("");
    if (fullOtp.length !== 6) {
      showUniversalAlert("Incomplete Code", "Please enter all 6 digits.");
      return;
    }

    setLoading(true);
    try {
      const client = await getClientInfo(empId);

      const res = await fetch(`${API_BASE_URL}/verify-otp`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          empId: empId.trim().toUpperCase(),
          otp: fullOtp,
          deviceId: client.deviceId,
          deviceModel: client.deviceModel,
          platform: client.platform,
        }),
      });

      const data = await readServerJson(res);
      if (data.success && data.user) {
        await handleSuccessfulAuthentication(data.user, data.token);
      } else {
        showUniversalAlert("Invalid OTP", data.message || "OTP is wrong. Enter the correct OTP.");

        setOtp(["", "", "", "", "", ""]);
        otpInputs.current[0]?.focus();

        if (data.message && data.message.includes("limit exceeded")) {
          setStatus("ACCOUNT_LOCKED");
          setActiveDevOtp(null);
        }
      }
    } catch (err) {
      // the OTP stays on screen: the user can tap again once the connection is back
      showUniversalAlert("No connection", `${OFFLINE_MESSAGE} Your OTP was not checked - try again.`);
    } finally {
      setLoading(false);
    }
  };

  // ---- Password login handlers -----------------------------------------------------------------

  /** Login answer: go in, or first ask for a stronger password when the server flags the typed one as weak. */
  const finishLogin = async (data: any) => {
    if (data?.mustChangePassword) {
      if (Number(data.minPasswordLength) > 0) setMinPwLen(Number(data.minPasswordLength));
      if (typeof data.passwordRules === "string" && data.passwordRules) setPwRules(data.passwordRules);
      setFcNew("");
      setFcAgain("");
      setFcMsg(null);
      setForceChange({ user: data.user, token: data.token, reason: data.passwordWeakReason });
      return;
    }
    await handleSuccessfulAuthentication(data.user, data.token);
  };

  const submitForcedChange = async () => {
    if (!forceChange) return;
    setFcMsg(null);
    if (fcNew.length < minPwLen) return setFcMsg(`The new password needs at least ${minPwLen} characters.`);
    if (!/[A-Za-z]/.test(fcNew) || !/[0-9]/.test(fcNew)) return setFcMsg("Use both letters and numbers.");
    if (fcNew !== fcAgain) return setFcMsg("The two passwords are not the same.");
    setFcBusy(true);
    try {
      const res = await fetch(`${API_BASE_URL}/change-password`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ empId: empId.trim().toUpperCase(), currentPassword: password, newPassword: fcNew }),
      });
      const j = await readServerJson(res);
      if (!res.ok || !j?.success) {
        setFcMsg(j?.message || "Could not save the new password.");
        return;
      }
      const go = forceChange;
      setForceChange(null);
      setPassword("");
      showUniversalAlert("Password updated", "Use your new password the next time you sign in.");
      await handleSuccessfulAuthentication(go.user, go.token);
    } catch {
      setFcMsg("No connection. Please try again.");
    } finally {
      setFcBusy(false);
    }
  };
  const isLockMessage = (msg?: string) => !!msg && /limit exceeded/i.test(msg);

  const handlePasswordLogin = async () => {
    const cleanId = empId.trim().toUpperCase();
    if (!password) {
      showUniversalAlert("Password needed", "Please enter your password.");
      return;
    }
    setLoading(true);
    try {
      const client = await getClientInfo(cleanId);
      const res = await fetch(`${API_BASE_URL}/password-login`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          empId: cleanId,
          password,
          deviceId: client.deviceId,
          deviceModel: client.deviceModel,
          platform: client.platform,
        }),
      });
      const data = await readServerJson(res);
      if (data.success && data.user) {
        await finishLogin(data);
        return;
      }
      if (data.status === "PASSWORD_NOT_SET") {
        setPwSet(false);
        setPassword("");
        setServerNotice(data.message);
        return;
      }
      if (data.status === "OTP_REQUIRED") {
        setOtpPurpose("DEVICE");
        setOtpSent(true);
        setOtp(["", "", "", "", "", ""]);
        setServerNotice(data.message || "New device: enter the OTP.");
        if (Number(data.validityMinutes) > 0) setOtpValidMin(Number(data.validityMinutes));
        setActiveDevOtp(data.devOtp || null);
        return;
      }
      if (isInactiveMessage(data.message)) {
        await clearRememberedEmpId();
        setStatus("ACCOUNT_INACTIVE");
        setServerNotice(data.message);
        showUniversalAlert(blockedTitle(data.message), data.message);
        return;
      }
      showUniversalAlert("Sign in failed", data.message || "Could not sign in.");
      setPassword("");
    } catch {
      showUniversalAlert("No connection", OFFLINE_MESSAGE);
    } finally {
      setLoading(false);
    }
  };

  // first login / forgot password: OTP + new password
  const handleSetPassword = async () => {
    const fullOtp = otp.join("");
    if (fullOtp.length !== 6) {
      showUniversalAlert("Incomplete Code", "Please enter all 6 digits of the OTP.");
      return;
    }
    if (newPassword.length < minPwLen) {
      showUniversalAlert("Password too short", `Your password needs at least ${minPwLen} characters.`);
      return;
    }
    if (newPassword !== confirmPassword) {
      showUniversalAlert("Passwords differ", "The two passwords are not the same. Please type them again.");
      return;
    }
    setLoading(true);
    try {
      const cleanId = empId.trim().toUpperCase();
      const client = await getClientInfo(cleanId);
      const res = await fetch(`${API_BASE_URL}/otp-set-password`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          empId: cleanId,
          otp: fullOtp,
          newPassword,
          deviceId: client.deviceId,
          deviceModel: client.deviceModel,
          platform: client.platform,
        }),
      });
      const data = await readServerJson(res);
      if (data.success && data.user) {
        await handleSuccessfulAuthentication(data.user, data.token);
        return;
      }
      showUniversalAlert("Could not set the password", data.message || "Please try again.");
      setOtp(["", "", "", "", "", ""]);
      if (isLockMessage(data.message)) {
        setStatus("ACCOUNT_LOCKED");
        setServerNotice(data.message);
        setActiveDevOtp(null);
      }
    } catch {
      showUniversalAlert("No connection", `${OFFLINE_MESSAGE} Nothing was saved - try again.`);
    } finally {
      setLoading(false);
    }
  };

  // new device: the OTP after the correct password
  const handleVerifyDeviceOtp = async () => {
    const fullOtp = otp.join("");
    if (fullOtp.length !== 6) {
      showUniversalAlert("Incomplete Code", "Please enter all 6 digits.");
      return;
    }
    setLoading(true);
    try {
      const cleanId = empId.trim().toUpperCase();
      const client = await getClientInfo(cleanId);
      const res = await fetch(`${API_BASE_URL}/password-otp-verify`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          empId: cleanId,
          otp: fullOtp,
          deviceId: client.deviceId,
          deviceModel: client.deviceModel,
          platform: client.platform,
        }),
      });
      const data = await readServerJson(res);
      if (data.success && data.user) {
        await finishLogin(data);
        return;
      }
      setOtp(["", "", "", "", "", ""]);
      if (data.message && /password again/i.test(data.message)) {
        // too much time since the password: start again from the password
        setOtpSent(false);
        setOtpPurpose("LEGACY");
        setActiveDevOtp(null);
        setPassword("");
      }
      if (isLockMessage(data.message)) {
        setStatus("ACCOUNT_LOCKED");
        setServerNotice(data.message);
        setActiveDevOtp(null);
      }
      showUniversalAlert("Invalid OTP", data.message || "OTP is wrong. Enter the correct OTP.");
    } catch {
      showUniversalAlert("No connection", `${OFFLINE_MESSAGE} Your OTP was not checked - try again.`);
    } finally {
      setLoading(false);
    }
  };

  const backToId = () => {
    setOtpSent(false);
    setStatus("NO_RECORD");
    setActiveDevOtp(null);
    resetPasswordFields();
  };

  const handleOtpChange = (value: string, index: number) => {
    const clean = value.replace(/[^0-9]/g, "");
    const updatedOtp = [...otp];
    updatedOtp[index] = clean ? clean[clean.length - 1] : "";
    setOtp(updatedOtp);

    if (clean && index < 5) {
      otpInputs.current[index + 1]?.focus();
    }
  };

  const handleOtpKeyPress = (e: any, index: number) => {
    if (e.nativeEvent.key === "Backspace" && !otp[index] && index > 0) {
      otpInputs.current[index - 1]?.focus();
    }
  };

  const handleSubmit = () => {
    // Server not reachable: the button is "Retry" - never send an OTP because of a network problem
    if (offline && !otpSent && status !== "OTP_PENDING") {
      retryAfterOffline();
      return;
    }
    if (status === "ACCOUNT_INACTIVE") {
      showUniversalAlert(blockedTitle(serverNotice), serverNotice || INACTIVE_MESSAGE);
      return;
    }
    if (status === "ACCOUNT_LOCKED") {
      showUniversalAlert("Access Locked", serverNotice);
      return;
    }
    if (status === "ALREADY_VERIFIED") {
      handleDirectLogin();
      return;
    }
    if (pwFlow) {
      if (!statusReady && !otpSent) return; // still checking the typed Employee ID
      if (otpSent) {
        if (otpPurpose === "DEVICE") handleVerifyDeviceOtp();
        else handleSetPassword();
        return;
      }
      if (pwSet) handlePasswordLogin();
      else handleRequestOtp("SET");
      return;
    }
    if (otpSent || status === "OTP_PENDING") {
      handleVerifyOtp();
      return;
    }
    if (isFirstTime || status === "NO_RECORD" || status === "NEW_DEVICE"|| status === "OTP_REQUIRED") {
      handleRequestOtp();
    }
  };

  // =====================================================================================================
  // LOOK (UI only). Every step, check, message, rule and handler above is unchanged.
  // Phone: theme header (LoginHero) + sign-in sheet. Laptop/PC: brand panel left + floating card right.
  // Pieces are plain render functions (not inner components) so a text box never loses focus.
  // =====================================================================================================
  const WAIT = { bg: "#FEF2D9", fg: "#9A6200" };
  const BAD = { bg: "#FDE9E8", fg: "#C2352C" };
  const webOutline = Platform.OS === "web" ? ({ outlineStyle: "none" } as any) : null;
  const blocked = status === "ACCOUNT_LOCKED" || status === "ACCOUNT_INACTIVE";
  const otpMode = otpSent || status === "OTP_PENDING";
  const showPwField = pwFlow && statusReady && pwSet && !otpSent && !offline && status !== "ALREADY_VERIFIED"
    && status !== "ACCOUNT_INACTIVE" && status !== "ACCOUNT_LOCKED";

  const titleText = pwFlow && otpSent
    ? otpPurpose === "DEVICE"
      ? "Verify new device"
      : "Set your password"
    : otpMode
    ? "Verify security OTP"
    : "Sign in to workspace";

  const subText = pwFlow && otpSent
    ? otpPurpose === "DEVICE"
      ? `Enter the 6-digit OTP for ${empId.toUpperCase()}`
      : `Enter the OTP for ${empId.toUpperCase()} and choose a password (at least ${minPwLen} characters)`
    : pwFlow && statusReady && !offline && status !== "ALREADY_VERIFIED"
        && status !== "ACCOUNT_INACTIVE" && status !== "ACCOUNT_LOCKED"
    ? pwSet
      ? "Enter your Employee ID and password"
      : "First login • Verify with OTP and set your password"
    : otpMode
    ? `Enter 6-digit code for ${empId.toUpperCase()}`
    : offline
      ? "No connection • Signing you in automatically when you're back online"
    : status === "ACCOUNT_INACTIVE"
      ? isCompanyMessage(serverNotice) ? "Company Access Disabled • Contact your administrator" : "Account Inactive • Access Disabled"
    : status === "ALREADY_VERIFIED"
      ? "Verified Employee Recognized • Direct Access Ready"
      : status === "NEW_DEVICE"
        ? "New Device Detected • Verification Required"
        : status === "OTP_REQUIRED"
          ? "Security Re-Verification Required • Please Confirm OTP"
          : "Enter your Employee ID to continue";

  const submitLabel = offline && !otpMode
    ? "Retry"
    : status === "ACCOUNT_INACTIVE"
    ? isCompanyMessage(serverNotice) ? "Company access disabled" : "Account inactive"
    : status === "ACCOUNT_LOCKED"
    ? "Account locked (24 hrs)"
    : status === "ALREADY_VERIFIED"
      ? "Sign in"
      : pwFlow && otpSent
        ? otpPurpose === "DEVICE" ? "Verify & sign in" : "Set password & sign in"
      : pwFlow && !statusReady
        ? "Enter your Employee ID"
      : pwFlow
        ? pwSet ? "Sign in" : "Send OTP"
      : otpMode
        ? "Authenticate session"
        : status === "NEW_DEVICE"
          ? "Verify new device"
          : status === "OTP_REQUIRED"
            ? "Re-verify device"
            : "Send verification code";

  // ---- small pieces
  const label = (t: string) => (
    <Text style={{ fontSize: 11, fontWeight: "800", letterSpacing: 1, textTransform: "uppercase", color: bt.muted, marginBottom: 8, marginLeft: 2 }}>
      {t}
    </Text>
  );
  const inputStyle = {
    flex: 1, minWidth: 0, height: 52, fontSize: 15, color: bt.dark,
    fontFamily: fontFamilyFor(bt.font, "700"), fontWeight: "normal" as const, ...(webOutline || {}),
  };
  const focusProps = (key: string) => ({
    onFocus: () => setFocusKey(key),
    onBlur: () => setFocusKey((k) => (k === key ? null : k)),
  });
  const ring = (on: boolean) => (on ? { boxShadow: `0 0 0 4px ${alpha(bt.primary, 0.1)}` } : null);
  const fieldBox = (key: string, Icon: React.ComponentType<{ size?: number; color?: string }>, input: React.ReactNode, trailing?: React.ReactNode) => {
    const on = focusKey === key;
    return (
      <View
        style={[
          {
            height: 56, borderRadius: 18, flexDirection: "row", alignItems: "center", gap: 12, paddingLeft: 12, paddingRight: 16,
            backgroundColor: on ? bt.card : bt.canvas, borderWidth: 1.5, borderColor: on ? bt.primary : bt.border,
          },
          ring(on),
        ]}
      >
        <View style={{ width: 32, height: 32, borderRadius: 11, alignItems: "center", justifyContent: "center", backgroundColor: bt.card, borderWidth: 1, borderColor: f.hairline }}>
          <Icon size={16} color={bt.primary} />
        </View>
        {input}
        {trailing}
      </View>
    );
  };
  const eyeBtn = (
    <TouchableOpacity onPress={() => setShowPw(!showPw)} hitSlop={8} accessibilityLabel={showPw ? "Hide password" : "Show password"}>
      {showPw ? <EyeOff size={18} color={bt.muted} /> : <Eye size={18} color={bt.muted} />}
    </TouchableOpacity>
  );
  const notice = (tone: "warn" | "info" | "bad", Icon: React.ComponentType<{ size?: number; color?: string }>, text: string) => {
    const [bg, fg] = tone === "warn" ? [WAIT.bg, WAIT.fg] : tone === "bad" ? [BAD.bg, BAD.fg] : [bt.cardTint, bt.primaryDark];
    return (
      <View style={{ flexDirection: "row", gap: 10, alignItems: "flex-start", backgroundColor: bg, borderRadius: 16, paddingHorizontal: 14, paddingVertical: 12, marginBottom: 18 }}>
        <View style={{ marginTop: 1 }}><Icon size={17} color={fg} /></View>
        <Text style={{ flex: 1, fontSize: 12.5, lineHeight: 18, fontWeight: "600", color: fg }}>{text}</Text>
      </View>
    );
  };
  const noticeIsBad = blocked || isInactiveMessage(serverNotice);

  // ---- the form (same on phone and website)
  const form = (
    <>
      <Text style={{ fontSize: isDesktop ? 26 : 24, lineHeight: isDesktop ? 32 : 30, fontWeight: "800", letterSpacing: -0.5, color: bt.dark }}>
        {titleText}
      </Text>
      <Text style={{ fontSize: 14, lineHeight: 20, fontWeight: "600", color: bt.muted, marginTop: 5, marginBottom: 22 }}>{subText}</Text>

      {offline && !otpMode
        ? notice("warn", Wifi, `${OFFLINE_MESSAGE} Retrying automatically…`)
        : serverNotice
          ? notice(noticeIsBad ? "bad" : "info", noticeIsBad ? AlertCircle : Info, serverNotice)
          : null}

      {activeDevOtp && (
        <View style={{ flexDirection: "row", alignItems: "center", gap: 12, backgroundColor: WAIT.bg, borderRadius: 18, borderWidth: 1.5, borderColor: "rgba(212,138,0,0.35)", paddingHorizontal: 14, paddingVertical: 13, marginBottom: 20 }}>
          <View style={{ width: 38, height: 38, borderRadius: 12, backgroundColor: "#FFFFFF", alignItems: "center", justifyContent: "center" }}>
            <Key size={18} color="#B45309" />
          </View>
          <View style={{ flex: 1 }}>
            <Text style={{ fontSize: 10.5, fontWeight: "800", letterSpacing: 0.9, textTransform: "uppercase", color: WAIT.fg }}>Active Security OTP</Text>
            <Text testID="login-dev-otp" style={{ fontSize: 21, fontWeight: "800", letterSpacing: 4, color: "#5C3B00" }}>{activeDevOtp}</Text>
          </View>
          <View style={{ backgroundColor: "#FFFFFF", paddingHorizontal: 9, paddingVertical: 5, borderRadius: 999 }}>
            <Text style={{ fontSize: 11, fontWeight: "700", color: WAIT.fg }}>Valid {otpValidMin}m</Text>
          </View>
        </View>
      )}

      {!otpMode && (
        <View style={{ marginBottom: 18 }}>
          {label("Employee ID")}
          {fieldBox("id", User,
            <TextInput
              value={empId}
              onChangeText={handleEmpIdChange}
              testID="login-empid"
              placeholder="e.g. EMP-1042"
              placeholderTextColor={bt.low}
              autoCapitalize="characters"
              style={inputStyle}
              {...focusProps("id")}
            />,
          )}
        </View>
      )}

      {/* Password login: the password field (the ID is already recognised and has a password) */}
      {showPwField && (
        <View style={{ marginBottom: 22 }}>
          {label("Password")}
          {fieldBox("pw", Lock,
            <TextInput
              value={password}
              onChangeText={setPassword}
              testID="login-password"
              placeholder="Your password"
              placeholderTextColor={bt.low}
              secureTextEntry={!showPw}
              autoCapitalize="none"
              autoCorrect={false}
              onSubmitEditing={handleSubmit}
              style={inputStyle}
              {...focusProps("pw")}
            />,
            eyeBtn,
          )}
          <TouchableOpacity onPress={() => handleRequestOtp("SET")} disabled={loading} style={{ alignSelf: "flex-end", marginTop: 10, paddingVertical: 2 }}>
            <Text style={{ fontSize: 13, fontWeight: "800", color: bt.primary }}>Forgot password?</Text>
          </TouchableOpacity>
        </View>
      )}

      {!pwFlow && status === "NO_RECORD" && !otpSent && !offline && (
        <TouchableOpacity onPress={() => setIsFirstTime(!isFirstTime)} activeOpacity={0.8} style={{ flexDirection: "row", alignItems: "center", gap: 10, marginBottom: 24, paddingVertical: 2 }}>
          <View style={{ width: 22, height: 22, borderRadius: 7, alignItems: "center", justifyContent: "center", backgroundColor: isFirstTime ? bt.primary : bt.card, borderWidth: isFirstTime ? 0 : 1.6, borderColor: "#C3C8E0" }}>
            {isFirstTime && <Check size={13} color="#FFFFFF" strokeWidth={3} />}
          </View>
          <Text style={{ flex: 1, fontSize: 13.5, fontWeight: "600", color: bt.dark }}>
            First time logging in? <Text style={{ fontSize: 13.5, fontWeight: "800", color: bt.primary }}>Verify with OTP</Text>
          </Text>
        </TouchableOpacity>
      )}

      {otpMode && (
        <View style={{ marginBottom: 24 }}>
          <View style={{ flexDirection: "row", gap: isDesktop ? 9 : 8 }}>
            {otp.map((digit, index) => {
              const on = focusKey === `otp${index}`;
              return (
                <TextInput
                  key={index}
                  testID={`login-otp-${index}`}
                  ref={(ref) => {
                    otpInputs.current[index] = ref;
                  }}
                  value={digit}
                  onChangeText={(val) => handleOtpChange(val, index)}
                  onKeyPress={(e) => handleOtpKeyPress(e, index)}
                  keyboardType="number-pad"
                  maxLength={1}
                  {...focusProps(`otp${index}`)}
                  style={[
                    {
                      flex: 1, minWidth: 0, height: 56, borderRadius: 16, textAlign: "center", fontSize: 22,
                      fontFamily: fontFamilyFor(bt.font, "800"), fontWeight: "normal",
                      color: digit ? bt.primary : bt.dark,
                      backgroundColor: digit || on ? bt.card : bt.canvas,
                      borderWidth: 1.5, borderColor: digit || on ? bt.primary : bt.border,
                    },
                    ring(on),
                    webOutline,
                  ]}
                />
              );
            })}
          </View>

          <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between", marginTop: 12 }}>
            <TouchableOpacity onPress={backToId} style={{ flexDirection: "row", alignItems: "center", gap: 6, paddingVertical: 4 }}>
              <KeyRound size={15} color={bt.muted} />
              <Text style={{ fontSize: 13, fontWeight: "700", color: bt.muted }}>Change ID</Text>
            </TouchableOpacity>
            <TouchableOpacity onPress={() => handleRequestOtp()} style={{ flexDirection: "row", alignItems: "center", gap: 6, paddingVertical: 4 }}>
              <RefreshCw size={15} color={bt.primary} />
              <Text style={{ fontSize: 13, fontWeight: "800", color: bt.primary }}>Resend OTP</Text>
            </TouchableOpacity>
          </View>

          {/* First login / forgot password: the new password under the OTP (side by side on a wide screen) */}
          {pwFlow && otpPurpose === "SET" && (
            <View style={{ marginTop: 18 }}>
              <View style={{ flexDirection: isDesktop ? "row" : "column", gap: isDesktop ? 12 : 14 }}>
                {[
                  { key: "np", label: "New password", value: newPassword, set: setNewPassword, ph: isDesktop ? `${minPwLen}+ characters` : `At least ${minPwLen} characters`, testID: "login-new-password" },
                  { key: "cp", label: "Type it again", value: confirmPassword, set: setConfirmPassword, ph: isDesktop ? "Same again" : "Same password again", testID: "login-confirm-password" },
                ].map((fd) => (
                  <View key={fd.key} style={isDesktop ? { flex: 1, minWidth: 0 } : undefined}>
                    {label(fd.label)}
                    {fieldBox(fd.key, Lock,
                      <TextInput
                        value={fd.value}
                        onChangeText={fd.set}
                        testID={fd.testID}
                        placeholder={fd.ph}
                        placeholderTextColor={bt.low}
                        secureTextEntry={!showPw}
                        autoCapitalize="none"
                        autoCorrect={false}
                        style={inputStyle}
                        {...focusProps(fd.key)}
                      />,
                      eyeBtn,
                    )}
                  </View>
                ))}
              </View>
              {!!confirmPassword && confirmPassword !== newPassword && (
                <Text style={{ fontSize: 12, fontWeight: "700", color: BAD.fg, marginTop: 10 }}>The two passwords are not the same.</Text>
              )}
              <Text style={{ fontSize: 12, lineHeight: 17, fontWeight: "600", color: bt.muted, marginTop: 10 }}>{pwRules}</Text>
            </View>
          )}
        </View>
      )}

      <TouchableOpacity
        testID="login-submit"
        onPress={handleSubmit}
        disabled={loading || blocked}
        activeOpacity={0.9}
        accessibilityRole="button"
        accessibilityLabel={submitLabel}
        style={[{ borderRadius: 999, marginTop: 4 }, blocked ? null : f.accentGlow]}
      >
        <LinearGradient
          colors={blocked ? (["#C9CCDB", "#C9CCDB"] as const) : f.accentGradient}
          start={{ x: 0, y: 0 }}
          end={{ x: 0, y: 1 }}
          style={{ height: 60, borderRadius: 999, flexDirection: "row", alignItems: "center", justifyContent: "space-between", paddingLeft: 24, paddingRight: 8 }}
        >
          {loading ? (
            <View style={{ flex: 1, alignItems: "center" }}><ActivityIndicator color={bt.onAccent} size="small" /></View>
          ) : (
            <>
              <Text style={{ flex: 1, fontSize: 16, fontWeight: "800", color: blocked ? "#FFFFFF" : bt.onAccent }} numberOfLines={1}>{submitLabel}</Text>
              <View style={{ width: 44, height: 44, borderRadius: 22, backgroundColor: "rgba(255,255,255,0.28)", alignItems: "center", justifyContent: "center" }}>
                {blocked ? <Lock size={18} color="#FFFFFF" /> : <ArrowRight size={18} color={bt.onAccent} />}
              </View>
            </>
          )}
        </LinearGradient>
      </TouchableOpacity>
    </>
  );

  // ---- weak password (e.g. 123456): set a stronger one before going in
  const strongerPasswordModal = (
    <Modal visible={!!forceChange} transparent animationType="fade" onRequestClose={() => {}}>
      <View nativeID="paycore-themed" style={{ flex: 1, backgroundColor: alpha(bt.heroDeep, 0.55), justifyContent: "center", alignItems: "center", padding: 16 }}>
        <View style={[{ width: "100%", maxWidth: 460, padding: 7, borderRadius: 34, backgroundColor: "rgba(255,255,255,0.6)" }, f.float]}>
          <View style={{ backgroundColor: bt.card, borderRadius: 28, padding: 24, borderWidth: 1, borderColor: f.hairline }}>
            <Text style={{ fontSize: 19, fontWeight: "800", letterSpacing: -0.3, color: bt.dark }}>Set a stronger password</Text>
            <Text style={{ fontSize: 13, lineHeight: 19, fontWeight: "600", color: bt.muted, marginTop: 4, marginBottom: 16 }}>
              {forceChange?.reason || "Your password is too easy to guess."} Please choose a new one to continue.
            </Text>
            {[
              { key: "fc1", label: "New password", value: fcNew, set: setFcNew, ph: `At least ${minPwLen} characters` },
              { key: "fc2", label: "Type it again", value: fcAgain, set: setFcAgain, ph: "Same password again" },
            ].map((fd) => (
              <View key={fd.key} style={{ marginBottom: 14 }}>
                {label(fd.label)}
                {fieldBox(fd.key, Lock,
                  <TextInput
                    value={fd.value}
                    onChangeText={fd.set}
                    placeholder={fd.ph}
                    placeholderTextColor={bt.low}
                    secureTextEntry={!showPw}
                    autoCapitalize="none"
                    autoCorrect={false}
                    style={inputStyle}
                    {...focusProps(fd.key)}
                  />,
                  eyeBtn,
                )}
              </View>
            ))}
            <Text style={{ fontSize: 12, lineHeight: 17, fontWeight: "600", color: bt.muted, marginBottom: 6 }}>{pwRules}</Text>
            {!!fcMsg && <Text style={{ fontSize: 12, fontWeight: "700", color: BAD.fg, marginBottom: 6 }}>{fcMsg}</Text>}
            <TouchableOpacity onPress={submitForcedChange} disabled={fcBusy} activeOpacity={0.9} style={[{ borderRadius: 999, marginTop: 10, opacity: fcBusy ? 0.6 : 1 }, f.heroGlow]}>
              <LinearGradient colors={f.deepGradient} start={{ x: 0, y: 0 }} end={{ x: 0, y: 1 }} style={{ height: 54, borderRadius: 999, alignItems: "center", justifyContent: "center" }}>
                {fcBusy ? <ActivityIndicator color="#FFFFFF" size="small" /> : (
                  <Text style={{ fontSize: 14.5, fontWeight: "800", color: "#FFFFFF" }}>Save password & continue</Text>
                )}
              </LinearGradient>
            </TouchableOpacity>
            <TouchableOpacity onPress={() => { setForceChange(null); setPassword(""); }} style={{ alignItems: "center", marginTop: 14 }}>
              <Text style={{ fontSize: 13, fontWeight: "700", color: bt.muted }}>Cancel (stay signed out)</Text>
            </TouchableOpacity>
          </View>
        </View>
      </View>
    </Modal>
  );

  // ---------------- PHONE: theme header + sign-in sheet ----------------
  if (!isDesktop) {
    return (
      // the header runs up under the status bar (top edge only); the sheet adds the bottom inset itself
      <SafeAreaView style={{ flex: 1, backgroundColor: bt.primaryDark }} edges={["top", "left", "right"]}>
        <StatusBar style="light" />
        {/* flex-1 gives the ScrollView a fixed height, so with the keyboard open the sheet scrolls instead of
            being cut off. "padding" on both platforms (Expo: Android is edge-to-edge and no longer resizes). */}
        <KeyboardAvoidingView behavior="padding" style={{ flex: 1 }}>
          <ScrollView
            ref={scrollRef}
            contentContainerStyle={{ flexGrow: 1, backgroundColor: bt.card }}
            keyboardShouldPersistTaps="handled"
            showsVerticalScrollIndicator={false}
            // no rubber-band at the top (it would show a white gap above the header)
            bounces={false}
            overScrollMode="never"
          >
            <LoginHero height={heroHeight} companyName={companyName} overlap={32} />
            <View
              onLayout={(e) => {
                cardY.current = e.nativeEvent.layout.y;
              }}
              style={{
                flex: 1, backgroundColor: bt.card, borderTopLeftRadius: 32, borderTopRightRadius: 32, marginTop: -32,
                paddingHorizontal: 24, paddingTop: 30, paddingBottom: 24 + insets.bottom,
                boxShadow: `0 -10px 30px -18px ${alpha(bt.heroDeep, 0.35)}`,
              }}
            >
              {form}
            </View>
          </ScrollView>
        </KeyboardAvoidingView>
        {strongerPasswordModal}
      </SafeAreaView>
    );
  }

  // ---------------- LAPTOP / PC: brand panel + floating card ----------------
  const FILL = { position: "absolute", top: 0, left: 0, right: 0, bottom: 0 } as const;
  const brandPanel = (
    <View style={{ width: "45%", height: "100%", overflow: "hidden" }}>
      <LinearGradient colors={f.heroGradient} locations={[0, 0.55, 1]} start={{ x: 0.15, y: 0 }} end={{ x: 0.85, y: 1 }} style={{ flex: 1, paddingHorizontal: 52, paddingVertical: 48 }}>
        {/* decorative layers: today's office photo (very faint), coral glow, fingerprint */}
        <View pointerEvents="none" style={FILL}>
          <ImageBackground
            source={{ uri: "https://images.unsplash.com/photo-1497366216548-37526070297c?q=80&w=1600&auto=format&fit=crop" }}
            resizeMode="cover"
            style={FILL}
            imageStyle={{ opacity: 0.12 }}
          />
          <LinearGradient colors={[alpha(bt.accent, 0.3), alpha(bt.accent, 0)]} start={{ x: 1, y: 0 }} end={{ x: 0.45, y: 0.55 }} style={FILL} />
          <LinearGradient colors={[alpha(bt.primaryLight, 0), alpha(bt.primaryLight, 0.25)]} start={{ x: 0.6, y: 0.4 }} end={{ x: 0, y: 1 }} style={FILL} />
          <BiometricWatermark tone="dark" opacity={0.08} />
        </View>

        <View style={{ flexDirection: "row", alignItems: "center", gap: 14 }}>
          <View style={{ width: 52, height: 52, borderRadius: 17, backgroundColor: "#FFFFFF", alignItems: "center", justifyContent: "center", boxShadow: "0 16px 30px -12px rgba(0,0,0,0.45)" }}>
            <ShieldCheck size={26} color={bt.primary} strokeWidth={2} />
          </View>
          <View style={{ flexShrink: 1 }}>
            {companyName ? (
              <>
                <Text style={{ fontSize: 12.5, fontWeight: "600", color: "rgba(255,255,255,0.72)" }}>PayCore for</Text>
                <Text numberOfLines={1} style={{ fontSize: 20, fontWeight: "800", letterSpacing: -0.2, color: "#FFFFFF" }}>{companyName}</Text>
              </>
            ) : (
              <Text style={{ fontSize: 20, fontWeight: "800", letterSpacing: -0.2, color: "#FFFFFF" }}>PayCore Global</Text>
            )}
          </View>
        </View>

        <View style={{ flex: 1, justifyContent: "center" }}>
          <Text style={{ fontSize: width >= 1200 ? 38 : 32, lineHeight: width >= 1200 ? 46 : 40, fontWeight: "800", letterSpacing: -0.9, color: "#FFFFFF", maxWidth: 480 }}>
            Streamlined Payroll, Attendance & Culture for{" "}
            <Text style={{ fontSize: width >= 1200 ? 38 : 32, lineHeight: width >= 1200 ? 46 : 40, fontWeight: "800", letterSpacing: -0.9, color: bt.accentLight }}>Modern Teams.</Text>
          </Text>
          <View style={{ flexDirection: "row", alignItems: "center", gap: 10, marginTop: 22 }}>
            <View style={{ width: 26, height: 26, borderRadius: 9, alignItems: "center", justifyContent: "center", backgroundColor: "rgba(52,211,153,0.16)" }}>
              <Check size={15} color="#34D399" strokeWidth={2.6} />
            </View>
            <Text style={{ fontSize: 14, fontWeight: "700", color: "rgba(255,255,255,0.92)" }}>Instant Verified Access</Text>
          </View>
          <HeroChips large />
        </View>

        <Text style={{ fontSize: 12, fontWeight: "600", color: "rgba(255,255,255,0.55)" }}>Attendance, leave and pay in one place.</Text>
      </LinearGradient>
    </View>
  );

  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: bt.canvas }}>
      {/* nativeID: the website's shared stylesheet leaves this page in the company font (webDesktopStyles.web.ts) */}
      <View nativeID="paycore-themed" style={{ flex: 1, flexDirection: "row" }}>
        {brandPanel}
        <View style={{ width: "55%", height: "100%", backgroundColor: bt.canvas, alignItems: "center", paddingHorizontal: 32, paddingVertical: 32, position: "relative", overflow: "hidden" }}>
          {/* faint fingerprint watermark behind the card (decorative, takes no touches) */}
          <BiometricWatermark tone="light" opacity={0.05} />
          <KeyboardAvoidingView behavior="padding" style={{ flex: 1, width: "100%", maxWidth: 500 }}>
            <ScrollView
              ref={scrollRef}
              contentContainerStyle={{ flexGrow: 1, justifyContent: "center", paddingVertical: 12 }}
              keyboardShouldPersistTaps="handled"
              showsVerticalScrollIndicator={false}
            >
              <View
                onLayout={(e) => {
                  cardY.current = e.nativeEvent.layout.y;
                }}
                style={[{ padding: 7, borderRadius: 34, backgroundColor: "rgba(255,255,255,0.6)", borderWidth: 1, borderColor: "rgba(255,255,255,0.8)" }, f.float]}
              >
                <View style={{ backgroundColor: bt.card, borderRadius: 28, paddingHorizontal: 38, paddingTop: 36, paddingBottom: 34, borderWidth: 1, borderColor: f.hairline }}>
                  {form}
                </View>
              </View>
            </ScrollView>
          </KeyboardAvoidingView>
        </View>
      </View>
      {strongerPasswordModal}
    </SafeAreaView>
  );
}
