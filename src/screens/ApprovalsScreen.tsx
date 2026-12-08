import React, { useState, useEffect, useMemo } from "react";
import { 
  View, 
  Text, 
  TouchableOpacity, 
  ScrollView, 
  ActivityIndicator, 
  Alert, 
  Platform,
  TextInput,
  Modal,
  KeyboardAvoidingView,
  Pressable,
  RefreshControl
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { 
  CheckCircle2, 
  XCircle, 
  Calendar, 
  FileSpreadsheet, 
  RotateCw,
  ChevronLeft,
  Clock,
  Wallet,
  Receipt,
  FileText,
  Send,
  Search,
  Check,
  Briefcase,
  AlertCircle,
  X,
  SlidersHorizontal,
  ChevronRight
} from "lucide-react-native";
import ScreenContainer from "../components/ScreenContainer";
import CheckoutApprovalsPanel from "../components/Checkoutapprovalspanel";
import CheckinApprovalsPanel from "../utils/Checkinapprovalspanel";
import CheckinRequestsPanel from "../utils/Checkinrequestspanel";
import CheckoutRequestsPanel from "../components/Checkoutrequestspanel";
import Permissionpunchapprovalspanel from "../components/Permissionpunchapprovalspanel";
import Permissionpunchmypanel from "../components/Permissionpunchmypanel";
import CompactDatePicker from "../components/CrossPlatformDatePicker";
import { useAuth } from "../context/AuthContext";
import { UserSession } from "../services/UserSession";
import { BASE_HOST } from "../constants/config";
import { useResponsive } from "../hooks/useResponsive";
import { formatINR } from "../utils/currency";
import * as FileSystem from "expo-file-system/legacy";
import * as Sharing from "expo-sharing";
import { authHeaders } from "../services/apiAuth";

type ClaimBill = { index: number; name: string };

/** Bills of a claim: "bills" from the server; older servers / claims: the single billName. */
function billsOf(item: { hasBill?: boolean; billName?: string | null; bills?: ClaimBill[] }): ClaimBill[] {
  if (item.bills && item.bills.length > 0) return item.bills;
  return item.hasBill ? [{ index: 0, name: item.billName || "" }] : [];
}

// Claim bill: View (opens it) / Download (saves it). Admins open any claim, employees their own (server checks).
// bill = which bill of the claim (a claim can have several); none = the first.
async function openClaimBill(item: { id: string; userId: string; billName?: string | null }, download: boolean, bill?: ClaimBill) {
  const index = bill?.index ?? 0;
  const params = [download ? "download=true" : "", index > 0 ? `index=${index}` : ""].filter(Boolean).join("&");
  const url = `${BASE_HOST}/api/admin/workflow/users/${encodeURIComponent(item.userId)}/claims/${encodeURIComponent(item.id)}/bill`
    + (params ? `?${params}` : "");
  const name = (bill?.name || item.billName || `Bill_${item.id}_${index + 1}`).replace(/[^A-Za-z0-9._-]/g, "_");
  const fail = (m: string) => (Platform.OS === "web" ? window.alert(m) : Alert.alert("Bill", m));
  try {
    if (Platform.OS === "web") {
      const res = await fetch(url);
      if (!res.ok) {
        const j = await res.json().catch(() => ({}));
        return fail(j?.message || `Could not open the bill (HTTP ${res.status}).`);
      }
      const href = window.URL.createObjectURL(await res.blob());
      if (download) {
        const a = document.createElement("a");
        a.href = href;
        a.setAttribute("download", name);
        document.body.appendChild(a);
        a.click();
        a.remove();
      } else {
        window.open(href, "_blank");
      }
      setTimeout(() => window.URL.revokeObjectURL(href), 60000);
      return;
    }
    const out = await FileSystem.downloadAsync(url, `${FileSystem.cacheDirectory}${name}`, { headers: authHeaders() });
    if (out.status !== 200) {
      let msg = `Could not open the bill (HTTP ${out.status}).`;
      try {
        msg = JSON.parse(await FileSystem.readAsStringAsync(out.uri))?.message || msg;
      } catch {
        /* keep */
      }
      await FileSystem.deleteAsync(out.uri, { idempotent: true });
      return fail(msg);
    }
    if (await Sharing.isAvailableAsync()) {
      const lower = name.toLowerCase();
      await Sharing.shareAsync(out.uri, {
        mimeType: lower.endsWith(".pdf") ? "application/pdf" : lower.endsWith(".png") ? "image/png" : "image/jpeg",
        dialogTitle: download ? "Save the bill" : "Open the bill",
      });
    } else {
      fail(`Saved: ${out.uri}`);
    }
  } catch (e: any) {
    fail(e?.message || "Could not open the bill.");
  }
}

/** One row per bill of a claim, each with View / Download. Nothing when the claim has no stored bill. */
function ClaimBillRows({
  item,
  label = "Bill",
  small = false,
}: {
  item: { id: string; userId: string; hasBill?: boolean; billName?: string | null; bills?: ClaimBill[] };
  label?: string;
  small?: boolean;
}) {
  const bills = billsOf(item);
  const text = small ? "text-[10px]" : "text-[11px]";
  const pad = small ? "px-2.5 py-1" : "px-3 py-1.5";
  return (
    <View className="flex-1">
      {bills.map((b, i) => (
        <View key={b.index} className={`flex-row items-center ${i > 0 ? "mt-1.5" : ""}`}>
          <Text numberOfLines={1} className={`${text} font-bold text-brand-dark flex-1 pr-2`}>
            {label}{bills.length > 1 ? ` ${i + 1} of ${bills.length}` : ""}: {b.name}
          </Text>
          <TouchableOpacity onPress={() => openClaimBill(item, false, b)} className={`${pad} rounded-lg bg-white border border-brand-primary/30 mr-1.5`}>
            <Text className={`${text} font-black text-brand-primary`}>View</Text>
          </TouchableOpacity>
          <TouchableOpacity onPress={() => openClaimBill(item, true, b)} className={`${pad} rounded-lg bg-brand-primary`}>
            <Text className={`${text} font-black text-white`}>Download</Text>
          </TouchableOpacity>
        </View>
      ))}
    </View>
  );
}
import { Btn, IconBtn, WebPageHeader, ui } from "../components/web/webUi";

interface InboxRequest {
  id: string;
  canCancel?: boolean; // own permission request that has not started yet (pending or approved)
  userId: string;
  userName: string;
  category: "Leave" | "Permission" | "Expense" | "Advance" | "Shift" | "Overtime" | "OD";
  type: string;
  details: string;
  note: string;
  date: string;
  status: "PENDING" | "APPROVED" | "REJECTED";
  balance?: number;
  amount?: string;              // requested amount text (claim / advance)
  // claim / advance money: the admin's approved amount is the final settlement
  requestedAmount?: number | null;
  approvedAmount?: number | null;
  finalAmount?: number | null;  // approved when APPROVED, else requested
  amountChanged?: boolean;
  hasBill?: boolean; // claim: the bill file is stored (older claims have only a file name)
  billName?: string | null; // the first bill
  bills?: ClaimBill[];      // all bills of the claim (a claim can have several)
  billCount?: number;
  requestedHours?: number;
  requestedDays?: number;
  approvedHours?: number;
  approvedDays?: number;
  actionedBy?: string;
  actionedAt?: string;
  rejectionReason?: string;
}

// claim / advance: the admin enters the approved amount (final settlement)
const isMoney = (r: { category?: string } | null | undefined) => {
  const c = String(r?.category || "").toLowerCase();
  return c === "expense" || c === "claim" || c === "advance";
};
// requested amount as a number (older servers send only the "₹1,250" text)
const requestedOf = (r: InboxRequest): number | null => {
  if (r.requestedAmount != null && !isNaN(Number(r.requestedAmount))) return Number(r.requestedAmount);
  const n = parseFloat(String(r.amount || "").replace(/[^0-9.]/g, ""));
  return isNaN(n) ? null : n;
};

// The 4 admin groups (tabs). A notification opens one of them: route.params = { tab, requestId, kind }
type Group = "leave" | "otod" | "money" | "checkout";
const GROUP_TABS: { id: Group; label: string }[] = [
  { id: "leave", label: "Leave • Permission • Half Day" },
  { id: "otod", label: "OT & OD" },
  { id: "money", label: "Advance & Claim" },
  { id: "checkout", label: "Check-out" },
];
// kind sent by the notification -> group
const KIND_GROUP: Record<string, Group> = {
  LEAVE: "leave",
  PERMISSION: "leave",
  HALF_DAY: "leave",
  OD: "otod",
  OVERTIME: "otod",
  ADVANCE: "money",
  CLAIM: "money",
  CHECKOUT: "checkout",
  CHECKIN: "checkout",
  PERMISSION_PUNCH: "leave", // Opens Leave • Permission • Half Day tab
  OD_PUNCH: "otod",
};
// request category (from the inbox list) -> group
const groupOfCategory = (category?: string): Group => {
  const c = (category || "").toLowerCase();
  if (c === "overtime" || c === "od") return "otod";
  if (c === "expense" || c === "claim" || c === "advance") return "money";
  return "leave"; // leave, permission, half day, shift
};

// ---- phone layout helpers ----
// Phone: chips instead of the 4 big tabs; "All" = every leave / OT & OD / claim request in one list
// (check-out and punched permission / OD keep their own panels on their own chips).
type ViewGroup = Group | "all";
const MOBILE_CHIPS: { id: ViewGroup; label: string }[] = [
  { id: "all", label: "All" },
  { id: "leave", label: "Leave" },
  { id: "otod", label: "OT & OD" },
  { id: "money", label: "Claims" },
  { id: "checkout", label: "Check-out" },
];
// badge + avatar colours per request type
const TYPE_STYLE: Record<string, { label: string; bg: string; fg: string }> = {
  leave: { label: "LEAVE", bg: "#E6F0FF", fg: "#2563EB" },
  permission: { label: "PERMISSION", bg: "#EEF2FF", fg: "#4F46E5" },
  overtime: { label: "OVERTIME", bg: "#EEEAFD", fg: "#5B4FD1" },
  od: { label: "OD", bg: "#E0F2FE", fg: "#0369A1" },
  expense: { label: "CLAIM", bg: "#E3F6EC", fg: "#15803D" },
  claim: { label: "CLAIM", bg: "#E3F6EC", fg: "#15803D" },
  advance: { label: "ADVANCE", bg: "#FCE7F3", fg: "#BE185D" },
  shift: { label: "SHIFT", bg: "#F1F5F9", fg: "#475569" },
};
const typeStyle = (category?: string) =>
  TYPE_STYLE[String(category || "").toLowerCase()] || { label: String(category || "REQUEST").toUpperCase(), bg: "#F1F5F9", fg: "#475569" };
// "2026-12-01" -> "1 Dec" (anything else is shown as it came)
const shortDate = (d?: string) => {
  if (!d) return "";
  const t = new Date(d);
  return isNaN(t.getTime()) ? d : t.toLocaleDateString("en-GB", { day: "numeric", month: "short" });
};
const initialsOf = (name?: string) =>
  name ? name.split(" ").filter(Boolean).map((n) => n[0]).join("").substring(0, 2).toUpperCase() : "EM";

interface ApprovalsScreenProps {
  route?: { params?: { tab?: string; requestId?: string; kind?: string } };
  navigation?: {
    goBack?: () => void;
    navigate?: (screen: string, params?: any) => void;
    canGoBack?: () => boolean;
  };
}

const API_BASE_URL= `${BASE_HOST}/api/admin/workflow`;

export default function ApprovalsScreen({ navigation, route }: ApprovalsScreenProps) {
  const { isWebDesktop } = useResponsive();
  const { user } = useAuth();
  const isAdmin = user?.isAdmin ?? false;
  const currentUserId = user?.empId || user?.userId || UserSession.empId;
  // Who is approving: the person's real name (never the role "Admin"); falls back to the employee id
  const approverName: string =
    String((user as any)?.fullName || (user as any)?.name || (UserSession as any)?.name || user?.userName || currentUserId || "").trim() || "Approver";
  const userRole = user?.role ? user.role.toUpperCase() : (isAdmin ? "ADMIN" : "USER");

  const [activeFilter, setActiveFilter] = useState<"PENDING" | "APPROVED" | "HISTORY" | "REJECTED">("PENDING");
  const [requests, setRequests] = useState<InboxRequest[]>([]);
  const [loading, setLoading] = useState(false);
  const [processingId, setProcessingId] = useState<string | null>(null);

  // Admin: the 4 groups (tabs) with the number of requests waiting in each
  // phone starts on "All"; the laptop/PC website has no "All" tab and keeps starting on Leave
  const [group, setGroup] = useState<ViewGroup>(() => (isWebDesktop ? "leave" : "all"));
  useEffect(() => {
    if (isWebDesktop && group === "all") setGroup("leave");
  }, [isWebDesktop, group]);
  const [counts, setCounts] = useState<Record<Group, number>>({ leave: 0, otod: 0, money: 0, checkout: 0 });
  const [highlightId, setHighlightId] = useState<string | null>(null);

  const loadCounts = async () => {
    try {
      const r = await fetch(`${API_BASE_URL}/pending-counts`, { cache: "no-store" });
      if (r.ok) {
        const d = await r.json();
        // punched permissions / ODs waiting for verification add to the Leave and OT & OD badges
        let pPerm = 0, pOd = 0;
        try {
          const pr = await fetch(`${BASE_HOST}/api/admin/permission-punches?status=PENDING`, { cache: "no-store" });
          if (pr.ok) {
            const list = await pr.json();
            if (Array.isArray(list)) {
              pPerm = list.filter((x: any) => x.kind === "PERMISSION").length;
              pOd = list.filter((x: any) => x.kind === "OD").length;
            }
          }
        } catch { /* badge only */ }
        setCounts({ leave: (d.leave || 0) + pPerm, otod: (d.otod || 0) + pOd, money: d.money || 0, checkout: d.checkout || 0 });
      }
    } catch { /* badges are optional */ }
  };
  const loadCheckoutPending = loadCounts; // the check-out panel calls this after an approval

  useEffect(() => {
    if (userRole === "ADMIN") loadCounts();
  }, [userRole]);

  // Opened from a notification (or the pending banner): go to the right tab and highlight the request
  useEffect(() => {
    const prm = route?.params;
    if (!prm) return;
    if (userRole !== "ADMIN") {
      // employee opened from an "approved / rejected" notification: open its category, show that request (it is decided, so under History)
      const mine = (GROUP_TABS.find((t) => t.id === prm.tab)?.id as Group | undefined) ?? (prm.kind ? KIND_GROUP[prm.kind] : undefined);
      if (mine) setGroup(mine);
      if (prm.requestId) {
        setHighlightId(String(prm.requestId));
        setActiveFilter("HISTORY");
        setSearchQuery("");
      }
      return;
    }
    const g = (GROUP_TABS.find((t) => t.id === prm.tab)?.id as Group | undefined) ?? (prm.kind ? KIND_GROUP[prm.kind] : undefined);
    if (g) setGroup(g);
    if (prm.requestId) {
      setHighlightId(String(prm.requestId));
      setActiveFilter("PENDING");
      setSearchQuery("");
      applyDatePreset("ALL");   // make sure an older request is still inside the window
    } else {
      setHighlightId(null);
    }
    loadCounts();
  }, [route?.params?.tab, route?.params?.requestId, route?.params?.kind, userRole]);

  // Search & Bulk Selection
  const [searchQuery, setSearchQuery] = useState("");
  const [selectedRequestIds, setSelectedRequestIds] = useState<string[]>([]);

  // Admin Decision Modal States
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [activeItem, setActiveItem] = useState<InboxRequest | null>(null);
  const [actionType, setActionType] = useState<"APPROVE" | "REJECT">("APPROVE");
  const [customHours, setCustomHours] = useState("");
  const [customDays, setCustomDays] = useState("");
  const [customAmount, setCustomAmount] = useState("");
  const [adminRemarks, setAdminRemarks] = useState("");

  // Date range states (default: last 30 days)
  const [datePreset, setDatePreset] = useState<"7D" | "30D" | "ALL" | "CUSTOM">("30D");
  const [startDate, setStartDate] = useState(() => {
    const d = new Date();
    d.setDate(d.getDate() - 30);
    return d.toISOString().split("T")[0];
  });
  const [endDate, setEndDate] = useState(() => new Date().toISOString().split("T")[0]);

  // ---- phone layout only ----
  const [selectMode, setSelectMode] = useState(false);   // bulk: checkboxes + bottom action bar
  const [filterOpen, setFilterOpen] = useState(false);   // date window sheet
  const insets = useSafeAreaInsets();
  // The floating tab bar (App.tsx MainTabs) sits at max(inset, Android 50 / else 16) from the bottom, 64 high.
  // ScreenContainer already leaves 100 px; this is what is still needed so nothing hides behind the bar.
  const tabBarTop = Math.max(insets.bottom, Platform.OS === "android" ? 50 : 16) + 64;
  const clearTabBar = Math.max(0, tabBarTop - 100) + 10;
  const exitSelectMode = () => {
    setSelectMode(false);
    setSelectedRequestIds([]);
  };



  // Fetch Requests based on Role & Active Filters
  const fetchInbox = async () => {
    try {
      setLoading(true);
      let endpoint = "";

      if (userRole === "ADMIN") {
        // always load every status once; the tabs (Pending / Approved / History / Rejected) filter on the phone,
        // so all four counts are correct from the start
        endpoint = `${API_BASE_URL}/inbox?status=ALL&fromDate=${startDate}&toDate=${endDate}`;
      } else {
        endpoint = `${API_BASE_URL}/users/${currentUserId}/requests`;
      }

      const res = await fetch(endpoint);
      if (res.ok) {
        const data = await res.json();
        setRequests(Array.isArray(data) ? data : []);
        setSelectedRequestIds([]);
        loadCounts();
      }
    } catch {
      console.log("Could not load request records");
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchInbox();
  }, [userRole, startDate, endDate]);

  // Quick date preset handler
  const applyDatePreset = (preset: "7D" | "30D" | "ALL") => {
    setDatePreset(preset);
    const now = new Date();
    const endStr = now.toISOString().split("T")[0];

    if (preset === "ALL") {
      setStartDate("2020-01-01");
      setEndDate(endStr);
      return;
    }

    const start = new Date();
    start.setDate(now.getDate() - (preset === "7D" ? 7 : 30));
    setStartDate(start.toISOString().split("T")[0]);
    setEndDate(endStr);
  };

  // Employee: cancel an own permission before it starts (an approved one gives the permission balance back)
  const cancelPermission = (item: InboxRequest) => {
    const run = async () => {
      setProcessingId(item.id);
      try {
        const res = await fetch(
          `${API_BASE_URL}/users/${encodeURIComponent(String(currentUserId))}/requests/${encodeURIComponent(item.id)}/cancel`,
          { method: "POST" }
        );
        const j = await res.json().catch(() => ({}));
        const msg = j?.message || (res.ok ? "Permission cancelled." : `Could not cancel (${res.status}).`);
        if (Platform.OS === "web") window.alert(msg);
        else Alert.alert(res.ok ? "Cancelled" : "Not cancelled", msg);
        if (res.ok) await fetchInbox();
      } catch {
        if (Platform.OS === "web") window.alert("Could not reach the server. Please try again.");
        else Alert.alert("No connection", "Could not reach the server. Please try again.");
      } finally {
        setProcessingId(null);
      }
    };
    const ask = `Cancel this permission?\n${item.details || ""}${
      item.status?.toUpperCase() === "APPROVED" ? "\n\nIt is already approved: your permission balance will be given back." : ""
    }`;
    if (Platform.OS === "web") {
      if (window.confirm(ask)) run();
    } else {
      Alert.alert("Cancel permission", ask, [
        { text: "Keep", style: "cancel" },
        { text: "Cancel permission", style: "destructive", onPress: run },
      ]);
    }
  };

  // Open Decision Modal for Admin
  const openDecisionModal = (item: InboxRequest, approve: boolean) => {
    setActiveItem(item);
    setActionType(approve ? "APPROVE" : "REJECT");
    setAdminRemarks("");
    setCustomHours(item.requestedHours ? item.requestedHours.toString() : "");
    setCustomDays(item.requestedDays ? item.requestedDays.toString() : "");
    const rawAmt = item.amount ? item.amount.replace(/[^0-9.]/g, "") : "";
    setCustomAmount(rawAmt);
    setIsModalOpen(true);
  };

  // State update helper
  const handleActionSuccess = (
    targetRequestId: string,
    approve: boolean,
    remarks?: string,
    approvedHours?: number | null,
    approvedDays?: number | null,
    approvedAmount?: number | null
  ) => {
    const formattedActionDate = new Date().toLocaleString("en-US", {
      month: "short",
      day: "2-digit",
      year: "numeric",
      hour: "2-digit",
      minute: "2-digit",
    });

    const newStatus = approve ? "APPROVED" : "REJECTED";

    setRequests((prev) =>
      prev.map((req) => {
        if (req.id === targetRequestId) {
          return {
            ...req,
            status: newStatus,
            actionedBy: approverName,
            actionedAt: formattedActionDate,
            rejectionReason: remarks || (approve ? `Approved by ${approverName}` : `Rejected by ${approverName}`),
            approvedHours: approvedHours !== undefined && approvedHours !== null ? approvedHours : req.approvedHours,
            approvedDays: approvedDays !== undefined && approvedDays !== null ? approvedDays : req.approvedDays,
            ...(approve && approvedAmount != null
              ? {
                  approvedAmount,
                  finalAmount: approvedAmount,
                  amountChanged: requestedOf(req) != null && Number(requestedOf(req)) !== Number(approvedAmount),
                }
              : {}),
          };
        }
        return req;
      })
    );

    setSelectedRequestIds((prev) => prev.filter((id) => id !== targetRequestId));
    if (highlightId === targetRequestId) setHighlightId(null);
    loadCounts();
  };

  // Submit Modal Action
  const submitDecision = async () => {
    if (!activeItem) return;
    try {
      setProcessingId(activeItem.id);
      setIsModalOpen(false);

      const endpointType = activeItem.category.toLowerCase();
      const isApproved = actionType === "APPROVE";

      // claim / advance: the approved amount is the final settlement and must be entered
      if (isApproved && isMoney(activeItem)) {
        const amt = parseFloat(customAmount.replace(/[^0-9.]/g, ""));
        if (!(amt > 0)) {
          setIsModalOpen(true);
          const m = "Enter the approved amount (final settlement), more than 0. To give nothing, reject the request.";
          Platform.OS === "web" ? window.alert(m) : Alert.alert("Approved amount needed", m);
          return;
        }
      }

      const payload = {
        approved: isApproved,
        adminName: approverName,
        remarks: adminRemarks || (isApproved ? `Approved by ${approverName}` : `Rejected by ${approverName}`),
        approvedHours: customHours ? parseFloat(customHours) : null,
        approvedDays: customDays ? parseFloat(customDays) : null,
        approvedAmount: isApproved && isMoney(activeItem) && customAmount
          ? parseFloat(customAmount.replace(/[^0-9.]/g, ""))
          : null
      };

      const res = await fetch(
        `${API_BASE_URL}/users/${activeItem.userId}/${endpointType}/${activeItem.id}/action`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(payload)
        }
      );

      if (res.ok) {
        handleActionSuccess(activeItem.id, isApproved, payload.remarks, payload.approvedHours, payload.approvedDays, payload.approvedAmount);
        const msg = `Request ${activeItem.id} ${isApproved ? "Approved" : "Rejected"} successfully!` +
          (isApproved && payload.approvedAmount != null ? `\nFinal amount: ${formatINR(payload.approvedAmount)}` : "");
        Platform.OS === "web" ? window.alert(msg) : Alert.alert("Success", msg);
      } else {
        const j = await res.json().catch(() => null);
        throw new Error(j?.message || `Server error (${res.status})`);
      }
    } catch (e: any) {
      const m = e?.message || "Could not process review decision.";
      Platform.OS === "web" ? window.alert(m) : Alert.alert("Could not save", m);
    } finally {
      setProcessingId(null);
      setActiveItem(null);
    }
  };

  // Direct Quick Action
  const handleDirectAction = async (item: InboxRequest, approve: boolean) => {
    // claim / advance: approving always opens the box to enter the final amount
    if (approve && isMoney(item)) {
      openDecisionModal(item, true);
      return;
    }
    try {
      setProcessingId(item.id);
      const targetUserId = item.userId || currentUserId;
      const endpointType = item.category?.toLowerCase() || "leave";

      const payload = {
        approved: approve,
        adminName: approverName,
        remarks: approve ? `Approved by ${approverName}` : `Rejected by ${approverName}`,
        approvedHours: item.requestedHours || null,
        approvedDays: item.requestedDays || null
      };

      const res = await fetch(
        `${API_BASE_URL}/users/${targetUserId}/${endpointType}/${item.id}/action`,
        {
          method: "POST",
          headers: { 
            "Content-Type": "application/json",
            "Accept": "application/json"
          },
          body: JSON.stringify(payload)
        }
      );

      if (res.ok) {
        handleActionSuccess(item.id, approve, payload.remarks, payload.approvedHours, payload.approvedDays);
        const msg = `Request ${item.id} ${approve ? "Approved" : "Rejected"} successfully!`;
        Platform.OS === "web" ? window.alert(msg) : Alert.alert("Success", msg);
      } else {
        const errorText = await res.text();
        Alert.alert("Failed", `Server error (${res.status}): ${errorText || "Could not process request"}`);
      }
    } catch (err: any) {
      Alert.alert("Network Error", `Could not connect to ${API_BASE_URL}. Ensure backend is running.`);
    } finally {
      setProcessingId(null);
    }
  };

  // Bulk Approval
  const handleBulkApprove = async (idsIn: string[]) => {
    // claims and advances need the final amount one by one: never bulk-approved
    const skipped = idsIn.filter((id) => {
      const r = requests.find((x) => x.id === id);
      return !!r && isMoney(r);
    });
    const ids = idsIn.filter((id) => !skipped.includes(id));
    if (skipped.length > 0) {
      const m = `${skipped.length} claim / advance request(s) were skipped: open each one and enter the approved amount (final settlement).`;
      Platform.OS === "web" ? window.alert(m) : Alert.alert("Approve one by one", m);
    }
    if (ids.length === 0) return;
    try {
      setLoading(true);
      for (const id of ids) {
        const item = requests.find((r) => r.id === id);
        if (item && item.status?.toUpperCase() === "PENDING") {
          const endpointType = item.category.toLowerCase();
          await fetch(
            `${API_BASE_URL}/users/${item.userId}/${endpointType}/${item.id}/action`,
            {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({
                approved: true,
                adminName: approverName,
                remarks: `Bulk approved by ${approverName}`
              })
            }
          );
        }
      }

      const nowStr = new Date().toLocaleDateString("en-US", {
        month: "short",
        day: "2-digit",
        year: "numeric"
      });

      setRequests((prev) =>
        prev.map((req) =>
          ids.includes(req.id)
            ? { ...req, status: "APPROVED", actionedBy: approverName, actionedAt: nowStr }
            : req
        )
      );

      setSelectedRequestIds([]);
      Alert.alert("Success", "Requests approved successfully!");
    } catch {
      Alert.alert("Error", "Could not process bulk approvals.");
    } finally {
      setLoading(false);
    }
  };

  // Bulk Rejection (phone select mode): asks once, then rejects each selected pending request
  const handleBulkReject = (idsIn: string[]) => {
    const items = idsIn
      .map((id) => requests.find((r) => r.id === id))
      .filter((r): r is InboxRequest => !!r && r.status?.toUpperCase() === "PENDING");
    if (items.length === 0) return;
    const run = async () => {
      setLoading(true);
      let failed = 0;
      for (const item of items) {
        const remarks = `Rejected by ${approverName}`;
        try {
          const res = await fetch(
            `${API_BASE_URL}/users/${item.userId}/${item.category.toLowerCase()}/${item.id}/action`,
            {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({ approved: false, adminName: approverName, remarks }),
            }
          );
          if (res.ok) handleActionSuccess(item.id, false, remarks);
          else failed++;
        } catch {
          failed++;
        }
      }
      setLoading(false);
      exitSelectMode();
      const m = failed > 0
        ? `${items.length - failed} rejected, ${failed} could not be saved. Please try those again.`
        : `${items.length} request(s) rejected.`;
      Platform.OS === "web" ? window.alert(m) : Alert.alert(failed > 0 ? "Partly done" : "Rejected", m);
    };
    const ask = `Reject ${items.length} request(s)?`;
    if (Platform.OS === "web") {
      if (window.confirm(ask)) run();
    } else {
      Alert.alert("Reject requests", ask, [
        { text: "Cancel", style: "cancel" },
        { text: "Reject", style: "destructive", onPress: run },
      ]);
    }
  };

  const toggleSelectRequest = (id: string) => {
    setSelectedRequestIds((prev) =>
      prev.includes(id) ? prev.filter((i) => i !== id) : [...prev, id]
    );
  };

  const handleSelectAllToggle = () => {
    const pendingIds = filteredRequests
      .filter((r) => r.status?.toUpperCase() === "PENDING")
      .map((r) => r.id);

    setSelectedRequestIds(selectedRequestIds.length === pendingIds.length ? [] : pendingIds);
  };

  // Filtering & Sorting
  // Everyone (admin and employee) sees one category at a time
  const groupRequests = useMemo(
    () => (group === "all" ? requests : requests.filter((r) => groupOfCategory(r.category) === group)),
    [requests, group]
  );

  // Employee tabs: how many of my own requests are still pending in each category (check-out has its own lists)
  const myPending = useMemo(() => {
    const c: Record<Group, number> = { leave: 0, otod: 0, money: 0, checkout: 0 };
    requests.forEach((r) => { if (r.status?.toUpperCase() === "PENDING") c[groupOfCategory(r.category)] += 1; });
    return c;
  }, [requests]);

  const filteredRequests = useMemo(() => {
    return groupRequests
      .filter((r) => {
        const status = r.status?.toUpperCase();

        if (activeFilter === "PENDING" && status !== "PENDING") return false;
        if (activeFilter === "APPROVED" && status !== "APPROVED") return false;
        if (activeFilter === "REJECTED" && status !== "REJECTED") return false;
        if (activeFilter === "HISTORY" && status !== "APPROVED" && status !== "REJECTED") return false;

        if (searchQuery.trim()) {
          const query = searchQuery.toLowerCase();
          return (
            (r.userName?.toLowerCase().includes(query) ?? false) ||
            (r.userId?.toLowerCase().includes(query) ?? false) ||
            (r.id?.toLowerCase().includes(query) ?? false)
          );
        }
        return true;
      })
      .sort((a, b) => {
        if (highlightId) {
          if (a.id === highlightId) return -1;   // the request from the notification goes to the top
          if (b.id === highlightId) return 1;
        }
        return new Date(b.date).getTime() - new Date(a.date).getTime();
      });
  }, [groupRequests, activeFilter, searchQuery, highlightId]);

  // If the request from the notification is already decided, show it under History
  useEffect(() => {
    if (!highlightId || loading || activeFilter !== "PENDING") return;
    const hit = requests.find((r) => r.id === highlightId);
    if (hit && hit.status?.toUpperCase() !== "PENDING") setActiveFilter("HISTORY");
  }, [requests, highlightId, loading]);

  // Tab Counters
  const pendingCount = useMemo(() => 
    groupRequests.filter((r) => r.status?.toUpperCase() === "PENDING").length, 
    [groupRequests]
  );
  const rejectCount = useMemo(() => 
    groupRequests.filter((r) => r.status?.toUpperCase() === "REJECTED").length, 
    [groupRequests]
  );
  const approvedCount = useMemo(() => 
    groupRequests.filter((r) => r.status?.toUpperCase() === "APPROVED").length, 
    [groupRequests]
  );
  const historyCount = useMemo(() => 
    groupRequests.filter((r) => {
      const s = r.status?.toUpperCase();
      return s === "APPROVED" || s === "REJECTED";
    }).length, 
    [groupRequests]
  );

  const getCategoryIcon = (category: string) => {
    switch (category) {
      case "Leave":
        return <Calendar size={13} color="#5B4FD1" />;
      case "Permission":
        return <Clock size={13} color="#5B4FD1" />;
      case "Expense":
        return <Receipt size={13} color="#5B4FD1" />;
      case "Advance":
        return <Wallet size={13} color="#5B4FD1" />;
      case "Overtime":
        return <Clock size={13} color="#D97706" />;
      case "OD":
        return <Briefcase size={13} color="#0D9488" />;
      default:
        return <FileText size={13} color="#5B4FD1" />;
    }
  };

  // Approve / reject inputs (amount for claim & advance, hours, days, remarks): the same fields in the
  // laptop/PC pop-up and in the phone bottom sheet
  const decisionBody = (
    <>
            {actionType === "APPROVE" && (
              <View className="gap-3 mb-3">
                {/* Expense / Claim / Advance */}
                {(activeItem?.category?.toLowerCase() === "expense" || 
                  activeItem?.category?.toLowerCase() === "claim" || 
                  activeItem?.category?.toLowerCase() === "advance") && (
                  <View>
                    {activeItem?.category === "Expense" && (
                      activeItem && billsOf(activeItem).length > 0 ? (
                        <View className="flex-row items-center bg-brand-cardTint border border-brand-primary/20 rounded-xl px-3 py-2 mb-2">
                          <ClaimBillRows item={activeItem} label="Verify the bill" small />
                        </View>
                      ) : (
                        <Text className="text-[11px] font-bold text-amber-700 mb-2">
                          No bill stored for this claim (older app version). Ask the employee for the bill before approving.
                        </Text>
                      )
                    )}
                    <View className="flex-row items-center justify-between bg-brand-canvas border border-brand-border rounded-xl px-3 py-2 mb-2">
                      <Text className="text-[11px] font-bold text-brand-muted">Employee requested</Text>
                      <Text className="text-sm font-black text-brand-dark">
                        {activeItem && requestedOf(activeItem) != null ? formatINR(requestedOf(activeItem)) : formatINR(activeItem?.amount)}
                      </Text>
                    </View>
                    <Text className="text-[11px] font-black text-brand-dark mb-1">
                      Approved amount (final settlement) *
                    </Text>
                    <TextInput
                      value={customAmount}
                      onChangeText={setCustomAmount}
                      placeholder="e.g. 5000"
                      keyboardType="numeric"
                      className="bg-white border-2 border-brand-primary/40 rounded-xl px-3 py-2.5 text-sm font-black text-brand-dark"
                    />
                    <Text className="text-[10px] font-semibold text-brand-muted mt-1">
                      {activeItem?.category === "Advance"
                        ? "Only this amount is approved and deducted from the salary. The employee sees this amount."
                        : "Only this amount is approved and paid with the salary. The employee sees this amount."}
                      {(() => {
                        const r = activeItem ? requestedOf(activeItem) : null;
                        const a = parseFloat(customAmount.replace(/[^0-9.]/g, ""));
                        return r != null && a > 0 && a !== r ? `  (${a < r ? "less" : "more"} than requested by ${formatINR(Math.abs(r - a))} - add a remark below)` : "";
                      })()}
                    </Text>
                  </View>
                )}

                {/* Overtime / Permission */}
                {(activeItem?.category?.toLowerCase() === "overtime" || 
                  activeItem?.category?.toLowerCase() === "permission") && (
                  <View>
                    <Text className="text-[11px] font-bold text-brand-dark mb-1">
                      Approved Hours (Requested: {activeItem?.requestedHours || "N/A"})
                    </Text>
                    <TextInput
                      value={customHours}
                      onChangeText={setCustomHours}
                      placeholder="e.g. 1.5"
                      keyboardType="numeric"
                      className="bg-brand-canvas border border-brand-border rounded-xl px-3 py-2 text-xs font-bold text-brand-dark"
                    />
                  </View>
                )}

                {/* Leave / OD */}
                {(activeItem?.category?.toLowerCase() === "leave" || 
                  activeItem?.category?.toLowerCase() === "od") && (
                  <View>
                    <Text className="text-[11px] font-bold text-brand-dark mb-1">
                      Approved Days (Requested: {activeItem?.requestedDays || "N/A"})
                    </Text>
                    <TextInput
                      value={customDays}
                      onChangeText={setCustomDays}
                      placeholder="e.g. 1.0"
                      keyboardType="numeric"
                      className="bg-brand-canvas border border-brand-border rounded-xl px-3 py-2 text-xs font-bold text-brand-dark"
                    />
                  </View>
                )}
              </View>
            )}

            {/* Remarks */}
            <View className="mb-4">
              <Text className="text-[11px] font-bold text-brand-dark mb-1">
                {actionType === "APPROVE" ? "Approval Remarks (Optional)" : "Rejection Reason (Required)"}
              </Text>
              <TextInput
                value={adminRemarks}
                onChangeText={setAdminRemarks}
                placeholder={actionType === "APPROVE" ? "e.g. Verified task completion" : "e.g. Quota exceeded"}
                multiline
                numberOfLines={2}
                className="bg-brand-canvas border border-brand-border rounded-xl px-3 py-2 text-xs font-bold text-brand-dark"
              />
            </View>
    </>
  );

  // =====================================================================================================
  // PHONE LAYOUT: header + pending pill, type chips, search / filter / select, status tabs, request cards,
  // bottom sheets for approve / reject and the date filter, bulk action bar. Same data and actions as below.
  // The laptop/PC website keeps the layout after this block unchanged.
  // =====================================================================================================
  if (!isWebDesktop) {
    const isAdminView = userRole === "ADMIN";
    const isPendingReq = (r: InboxRequest) => r.status?.toUpperCase() === "PENDING";
    const chipCount = (id: ViewGroup) => {
      const c = isAdminView ? counts : myPending;
      return id === "all" ? c.leave + c.otod + c.money : c[id] || 0;
    };
    const totalPending = isAdminView ? chipCount("all") + (counts.checkout || 0) : chipCount("all");
    const pendingVisible = filteredRequests.filter(isPendingReq);
    const nSel = selectedRequestIds.length;
    const allSelected = nSel > 0 && nSel === pendingVisible.length;
    const selectedMoney = selectedRequestIds.some((id) => {
      const r = requests.find((x) => x.id === id);
      return !!r && isMoney(r);
    });
    const canSelect = isAdminView && group !== "checkout" && activeFilter === "PENDING" && pendingVisible.length > 0;
    const filterActive = datePreset !== "30D";
    const dateLabel =
      datePreset === "7D" ? "Last 7 days"
      : datePreset === "30D" ? "Last 30 days"
      : datePreset === "ALL" ? "All time"
      : `${shortDate(startDate)} – ${shortDate(endDate)}`;
    const goBack = () => (navigation?.canGoBack?.() ? navigation.goBack?.() : navigation?.navigate?.("Home"));
    const changeGroup = (g: ViewGroup) => {
      setGroup(g);
      setHighlightId(null);
      exitSelectMode();
      if (isAdminView) loadCounts();
    };
    const changeStatus = (f: "PENDING" | "APPROVED" | "HISTORY" | "REJECTED") => {
      setActiveFilter(f);
      exitSelectMode();
    };

    // requested / approved money (pending: requested; approved: final settlement, requested struck through if different)
    const moneyBlock = (item: InboxRequest) => {
      const st = String(item.status || "").toUpperCase();
      const req = requestedOf(item);
      const fin = st === "APPROVED" && item.approvedAmount != null ? Number(item.approvedAmount) : req;
      const changed = st === "APPROVED" && item.approvedAmount != null && req != null && Number(item.approvedAmount) !== req;
      return (
        <View className="items-end ml-2">
          <Text className={`text-[9px] font-black uppercase ${st === "APPROVED" ? "text-emerald-600" : st === "REJECTED" ? "text-slate-400" : "text-brand-muted"}`}>
            {st === "APPROVED" ? "Approved" : st === "REJECTED" ? "Requested • Rejected" : "Requested"}
          </Text>
          <Text className={`text-sm font-black ${st === "APPROVED" ? "text-emerald-700" : st === "REJECTED" ? "text-slate-400" : "text-brand-primary"}`}>
            {fin != null ? formatINR(fin) : formatINR(item.amount)}
          </Text>
          {changed && (
            <Text className="text-[10px] font-semibold text-slate-400" style={{ textDecorationLine: "line-through" }}>
              {formatINR(req)}
            </Text>
          )}
        </View>
      );
    };

    const avatar = (item: InboxRequest) => {
      const ts = typeStyle(item.category);
      return (
        <View className="w-11 h-11 rounded-[14px] items-center justify-center" style={{ backgroundColor: ts.bg }}>
          {isAdminView ? (
            <Text className="text-[15px] font-black" style={{ color: ts.fg }}>{initialsOf(item.userName)}</Text>
          ) : (
            getCategoryIcon(item.category)   // employee: the request type icon instead of own initials
          )}
        </View>
      );
    };

    const badge = (item: InboxRequest) => {
      const ts = typeStyle(item.category);
      return (
        <View className="px-2 py-1 rounded-lg" style={{ backgroundColor: ts.bg }}>
          <Text className="text-[10.5px] font-black tracking-wide" style={{ color: ts.fg }}>{ts.label}</Text>
        </View>
      );
    };

    const renderCard = (item: InboxRequest) => {
      const st = String(item.status || "").toUpperCase();
      const isPending = st === "PENDING";
      const isApproved = st === "APPROVED";
      const isBusy = processingId === item.id;
      const isSelected = selectedRequestIds.includes(item.id);
      const isHighlight = item.id === highlightId;
      const title = isAdminView ? item.userName : item.type;
      const sub = isAdminView ? `${item.userId} · ${shortDate(item.date)}` : `Submitted ${shortDate(item.date)}`;

      // ---- select mode: compact row, the whole card toggles ----
      if (selectMode) {
        const summary = isMoney(item)
          ? `${item.type} · ${formatINR(requestedOf(item) ?? item.amount)}`
          : item.details || item.type;
        return (
          <TouchableOpacity
            key={item.id}
            activeOpacity={0.85}
            onPress={() => toggleSelectRequest(item.id)}
            className={`rounded-[22px] p-3.5 mb-3 flex-row items-center gap-3 ${
              isSelected ? "bg-brand-cardTint/40 border-2 border-brand-primary" : "bg-white border border-brand-border"
            }`}
          >
            <View
              className={`w-[22px] h-[22px] rounded-[7px] border-2 items-center justify-center ${
                isSelected ? "bg-brand-primary border-brand-primary" : "bg-white border-[#C9C5E3]"
              }`}
            >
              {isSelected && <Check size={13} color="#FFFFFF" strokeWidth={3.5} />}
            </View>
            {avatar(item)}
            <View className="flex-1 min-w-0">
              <Text numberOfLines={1} className="text-[15px] font-bold text-brand-dark">{title}</Text>
              <Text numberOfLines={1} className="text-xs text-brand-muted mt-0.5">{summary}</Text>
            </View>
            {badge(item)}
          </TouchableOpacity>
        );
      }

      // ---- normal card ----
      return (
        <View
          key={item.id}
          className={`rounded-[22px] p-4 mb-3 ${
            isHighlight ? "bg-[#FFFBEB] border-2 border-[#F59E0B]" : "bg-white border border-brand-border"
          }`}
        >
          {isHighlight && (
            <Text className="text-[10px] font-black text-[#B45309] uppercase tracking-wider mb-2">From your notification</Text>
          )}

          <View className="flex-row items-center gap-3">
            {avatar(item)}
            <View className="flex-1 min-w-0">
              <Text numberOfLines={1} className="text-base font-bold text-brand-dark">{title}</Text>
              <Text numberOfLines={1} className="text-xs text-brand-muted mt-0.5">{sub}</Text>
            </View>
            {badge(item)}
          </View>

          {/* details */}
          <View className="bg-brand-canvas rounded-2xl px-3.5 py-3 mt-3">
            <View className="flex-row justify-between items-start">
              <View className="flex-1">
                <Text className="text-[13.5px] font-semibold text-brand-dark leading-5">
                  {isAdminView ? item.type : item.details}
                </Text>
                {isAdminView && !!item.details && (
                  <Text className="text-xs text-brand-muted mt-1 leading-[18px]">{item.details}</Text>
                )}
              </View>
              {isMoney(item)
                ? moneyBlock(item)
                : item.amount
                  ? <Text className="text-sm font-black text-brand-primary ml-2">{formatINR(item.amount)}</Text>
                  : null}
            </View>

            {(item.requestedHours || item.requestedDays || item.balance !== undefined) && (
              <View className="flex-row flex-wrap gap-x-3 gap-y-1 mt-2">
                {!!item.requestedHours && (
                  <Text className="text-[11px] font-bold text-brand-primary">
                    Requested {item.requestedHours} h{item.approvedHours !== undefined ? ` · Approved ${item.approvedHours} h` : ""}
                  </Text>
                )}
                {!!item.requestedDays && (
                  <Text className="text-[11px] font-bold text-brand-primary">
                    {item.requestedDays} day(s){item.approvedDays !== undefined ? ` · Approved ${item.approvedDays}` : ""}
                  </Text>
                )}
                {item.balance !== undefined && (
                  <Text className="text-[11px] font-bold text-emerald-600">Balance {item.balance}d</Text>
                )}
              </View>
            )}

            {item.note ? (
              <Text className="text-xs font-medium text-brand-dark italic mt-2">"{item.note}"</Text>
            ) : null}

            {/* claim bill: view / download */}
            {item.category === "Expense" && (
              <View className="flex-row items-center mt-2.5 pt-2.5 border-t border-slate-200/70">
                {billsOf(item).length > 0 ? (
                  <ClaimBillRows item={item} />
                ) : (
                  <Text className="text-[11px] font-bold text-amber-700">
                    Bill not uploaded (older app version){isAdminView ? " - ask the employee for the bill" : ""}
                  </Text>
                )}
              </View>
            )}
          </View>

          {/* ref + adjust */}
          <View className="flex-row items-center justify-between mt-2.5 mb-3">
            <Text numberOfLines={1} className="text-[10.5px] font-semibold text-brand-muted flex-1 pr-2">Ref {item.id}</Text>
            {isAdminView && isPending && (
              <TouchableOpacity onPress={() => openDecisionModal(item, true)} disabled={isBusy} className="flex-row items-center py-0.5">
                <Text className="text-xs font-black text-brand-primary">
                  {isMoney(item) ? "Set amount" : "Adjust"}
                </Text>
                <ChevronRight size={14} color="#5B4FD1" />
              </TouchableOpacity>
            )}
          </View>

          {isAdminView && isPending ? (
            <View className="flex-row gap-2.5">
              <TouchableOpacity
                onPress={() => handleDirectAction(item, false)}
                disabled={isBusy}
                className="flex-1 h-11 rounded-[14px] bg-white border border-brand-border items-center justify-center"
              >
                <Text className="text-[14.5px] font-bold text-[#B42318]">Reject</Text>
              </TouchableOpacity>
              <TouchableOpacity
                onPress={() => handleDirectAction(item, true)}
                disabled={isBusy}
                className="flex-1 h-11 rounded-[14px] bg-brand-primary items-center justify-center"
              >
                {isBusy ? <ActivityIndicator size="small" color="#FFFFFF" /> : <Text className="text-[14.5px] font-bold text-white">Approve</Text>}
              </TouchableOpacity>
            </View>
          ) : (
            <View className="gap-2">
              <View
                className={`flex-row items-center justify-between rounded-xl px-3 py-2.5 border ${
                  isApproved ? "bg-[#ECFDF3] border-[#C7F0D8]" : isPending ? "bg-[#FEF6E4] border-amber-200" : "bg-[#FEF2F2] border-[#F8D3D3]"
                }`}
              >
                <View className="flex-row items-center gap-1.5">
                  {isApproved ? <CheckCircle2 size={14} color="#15803D" /> : isPending ? <Clock size={14} color="#B45309" /> : <XCircle size={14} color="#B42318" />}
                  <Text className={`text-xs font-black ${isApproved ? "text-[#15803D]" : isPending ? "text-amber-700" : "text-[#B42318]"}`}>
                    {isApproved ? "Approved" : isPending ? "Pending" : st === "CANCELLED" ? "Cancelled" : "Rejected"}
                  </Text>
                </View>
                <Text numberOfLines={1} className="text-[11px] font-semibold text-brand-muted flex-shrink ml-2">
                  {st === "CANCELLED"
                    ? isAdminView ? "by the employee" : "by you"
                    : item.actionedBy && item.actionedAt
                      ? `${item.actionedBy} · ${item.actionedAt}`
                      : "Awaiting review"}
                </Text>
              </View>
              {item.rejectionReason ? (
                <Text className="text-xs text-brand-muted px-1">“{item.rejectionReason}”</Text>
              ) : null}
              {!isAdminView && item.canCancel ? (
                <TouchableOpacity
                  onPress={() => cancelPermission(item)}
                  disabled={isBusy}
                  className="h-11 rounded-[14px] bg-white border border-[#E4453C]/40 items-center justify-center"
                >
                  {isBusy ? <ActivityIndicator size="small" color="#E4453C" /> : <Text className="text-sm font-black text-[#E4453C]">Cancel permission</Text>}
                </TouchableOpacity>
              ) : null}
            </View>
          )}
        </View>
      );
    };

    return (
      <ScreenContainer scrollable={false}>
        {/* ---------- header ---------- */}
        <View className="flex-row items-center gap-3 mt-1 mb-3.5">
          {selectMode ? (
            <>
              <TouchableOpacity onPress={exitSelectMode} className="w-11 h-11 rounded-2xl bg-white border border-brand-border items-center justify-center">
                <X size={20} color="#1F1B3D" />
              </TouchableOpacity>
              <Text numberOfLines={1} className="flex-1 text-2xl font-black text-brand-dark tracking-tight">{nSel} selected</Text>
              <TouchableOpacity onPress={handleSelectAllToggle} className="py-2 pl-2">
                <Text className="text-sm font-black text-brand-primary">{allSelected ? "Deselect all" : "Select all"}</Text>
              </TouchableOpacity>
            </>
          ) : (
            <>
              {navigation && (
                <TouchableOpacity onPress={goBack} className="w-11 h-11 rounded-2xl bg-white border border-brand-border items-center justify-center">
                  <ChevronLeft size={20} color="#1F1B3D" />
                </TouchableOpacity>
              )}
              <Text numberOfLines={1} className="flex-1 text-2xl font-black text-brand-dark tracking-tight">
                {isAdminView ? "Approvals" : "My Requests"}
              </Text>
              {isAdminView && totalPending > 0 && (
                <View className="bg-brand-cardTint px-3 py-1.5 rounded-full">
                  <Text className="text-xs font-black text-brand-primary">{totalPending} pending</Text>
                </View>
              )}
              {!isAdminView && (
                <TouchableOpacity onPress={() => navigation?.navigate?.("Apply")} className="h-11 px-3.5 rounded-2xl bg-brand-primary flex-row items-center gap-1.5">
                  <Send size={14} color="#FFFFFF" />
                  <Text className="text-xs font-black text-white">New</Text>
                </TouchableOpacity>
              )}
              <TouchableOpacity onPress={fetchInbox} className="w-11 h-11 rounded-2xl bg-white border border-brand-border items-center justify-center">
                <RotateCw size={16} color="#5B4FD1" />
              </TouchableOpacity>
            </>
          )}
        </View>

        {/* ---------- type chips ---------- */}
        <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ flexGrow: 0 }} contentContainerStyle={{ gap: 8, paddingRight: 8 }} className="mb-3">
          {MOBILE_CHIPS.map((c) => {
            const on = group === c.id;
            const n = chipCount(c.id);
            return (
              <TouchableOpacity
                key={c.id}
                onPress={() => changeGroup(c.id)}
                className={`px-4 py-2.5 rounded-full border flex-row items-center ${on ? "bg-brand-dark border-brand-dark" : "bg-white border-brand-border"}`}
              >
                <Text className={`text-sm font-semibold ${on ? "text-white" : "text-brand-dark"}`}>{c.label}</Text>
                {n > 0 && <Text className={`text-sm font-black ml-1.5 ${on ? "text-white" : "text-brand-dark"}`}>{n}</Text>}
              </TouchableOpacity>
            );
          })}
        </ScrollView>

        {group !== "checkout" && !selectMode && (
          <>
            {/* ---------- search / filter / select (admin) ---------- */}
            {isAdminView && (
              <View className="flex-row items-center gap-2 mb-2.5">
                <View className="flex-1 h-[42px] flex-row items-center bg-white border border-brand-border rounded-[14px] px-3">
                  <Search size={15} color="#9A96BC" />
                  <TextInput
                    value={searchQuery}
                    onChangeText={setSearchQuery}
                    placeholder="Search name, ID or ref"
                    placeholderTextColor="#9A96BC"
                    className="flex-1 ml-2 text-[13px] font-semibold text-brand-dark"
                  />
                  {searchQuery.length > 0 && (
                    <TouchableOpacity onPress={() => setSearchQuery("")} className="pl-1">
                      <X size={15} color="#7A76A6" />
                    </TouchableOpacity>
                  )}
                </View>
                <TouchableOpacity onPress={() => setFilterOpen(true)} className="w-[42px] h-[42px] rounded-[14px] bg-white border border-brand-border items-center justify-center">
                  <SlidersHorizontal size={16} color="#1F1B3D" />
                  {filterActive && <View className="absolute top-2 right-2 w-2 h-2 rounded-full bg-brand-primary" />}
                </TouchableOpacity>
                {canSelect && (
                  <TouchableOpacity onPress={() => { setSelectedRequestIds([]); setSelectMode(true); }} className="h-[42px] px-3 rounded-[14px] bg-white border border-brand-border items-center justify-center">
                    <Text className="text-[13px] font-bold text-brand-primary">Select</Text>
                  </TouchableOpacity>
                )}
              </View>
            )}

            {/* ---------- status tabs ---------- */}
            <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ flexGrow: 0 }} className="border-b border-brand-border mb-2.5">
              {[
                { id: "PENDING" as const, label: "Pending", n: pendingCount },
                { id: "APPROVED" as const, label: "Approved", n: approvedCount },
                { id: "REJECTED" as const, label: "Rejected", n: rejectCount },
                { id: "HISTORY" as const, label: "History", n: historyCount },
              ].map((t) => {
                const on = activeFilter === t.id;
                return (
                  <TouchableOpacity key={t.id} onPress={() => changeStatus(t.id)} className="mr-5 py-2" style={{ borderBottomWidth: 2.5, borderBottomColor: on ? "#5B4FD1" : "transparent" }}>
                    <Text className={`text-[13px] ${on ? "font-black text-brand-dark" : "font-semibold text-brand-muted"}`}>
                      {t.label} {t.n}
                    </Text>
                  </TouchableOpacity>
                );
              })}
            </ScrollView>

            {isAdminView && (
              <TouchableOpacity onPress={() => setFilterOpen(true)} className="flex-row justify-between mb-2 px-0.5">
                <Text className="text-xs font-semibold text-brand-muted">{dateLabel}</Text>
                <Text className="text-xs font-semibold text-brand-muted">{filteredRequests.length} result{filteredRequests.length === 1 ? "" : "s"}</Text>
              </TouchableOpacity>
            )}
          </>
        )}

        {/* ---------- list ---------- */}
        <ScrollView
          className="flex-1"
          showsVerticalScrollIndicator={false}
          keyboardShouldPersistTaps="handled"
          contentContainerStyle={{ paddingBottom: selectMode ? 12 : clearTabBar + 12 }}
          refreshControl={<RefreshControl refreshing={false} onRefresh={fetchInbox} />}
        >
          {group === "checkout" ? (
            isAdminView ? (
              <>
                <CheckinApprovalsPanel adminId={approverName} onChanged={loadCheckoutPending} highlightId={highlightId} />
                <CheckoutApprovalsPanel adminId={approverName} onChanged={loadCheckoutPending} />
              </>
            ) : (
              <>
                <CheckinRequestsPanel empId={String(currentUserId || "")} />
                <CheckoutRequestsPanel empId={String(currentUserId || "")} onOpenAttendance={() => navigation?.navigate?.("Attendance")} />
              </>
            )
          ) : (
            <>
              {/* punched permission (Leave chip) / OD (OT & OD chip): Start / End system, above the requests */}
              {(group === "leave" || group === "otod") && !selectMode ? (
                isAdminView ? (
                  <Permissionpunchapprovalspanel kind={group === "leave" ? "PERMISSION" : "OD"} adminId={approverName} onChanged={loadCounts} highlightId={highlightId} />
                ) : (
                  <Permissionpunchmypanel empId={String(currentUserId || "")} kind={group === "leave" ? "PERMISSION" : "OD"} />
                )
              ) : null}

              {loading ? (
                <View className="py-16 items-center justify-center">
                  <ActivityIndicator size="small" color="#5B4FD1" />
                  <Text className="text-xs font-bold text-brand-muted mt-2.5">Loading requests...</Text>
                </View>
              ) : filteredRequests.length === 0 ? (
                <View className="bg-white border border-brand-border rounded-[22px] p-8 items-center justify-center">
                  <View className="w-14 h-14 rounded-2xl bg-brand-cardTint items-center justify-center mb-3">
                    <FileSpreadsheet size={26} color="#5B4FD1" />
                  </View>
                  <Text className="text-sm font-black text-brand-dark">
                    {activeFilter === "PENDING" ? "All caught up" : "Nothing here"}
                  </Text>
                  <Text className="text-xs font-semibold text-brand-muted text-center mt-1">
                    {isAdminView
                      ? `No ${activeFilter.toLowerCase()} requests${isAdminView ? ` in ${dateLabel.toLowerCase()}` : ""}.`
                      : `You have no ${activeFilter.toLowerCase()} requests.`}
                  </Text>
                </View>
              ) : (
                filteredRequests.map(renderCard)
              )}
            </>
          )}
        </ScrollView>

        {/* ---------- bulk action bar (select mode), just above the floating tab bar ---------- */}
        {selectMode && (
          <View className="flex-row items-center gap-2.5 bg-white border border-brand-border rounded-2xl px-4 py-3 shadow-sm" style={{ marginBottom: clearTabBar }}>
            <View className="flex-1">
              <Text className="text-sm font-black text-brand-dark">{nSel} selected</Text>
              <Text numberOfLines={2} className="text-[11px] font-semibold text-brand-muted">
                {selectedMoney ? "Claims & advances are skipped: approve them one by one" : "Tap a card to select it"}
              </Text>
            </View>
            <TouchableOpacity
              onPress={() => handleBulkReject(selectedRequestIds)}
              disabled={nSel === 0}
              className={`h-11 px-4 rounded-[14px] bg-white border border-brand-border items-center justify-center ${nSel === 0 ? "opacity-40" : ""}`}
            >
              <Text className="text-sm font-bold text-[#B42318]">Reject</Text>
            </TouchableOpacity>
            <TouchableOpacity
              onPress={async () => { await handleBulkApprove(selectedRequestIds); exitSelectMode(); }}
              disabled={nSel === 0}
              className={`h-11 px-5 rounded-[14px] bg-brand-primary items-center justify-center ${nSel === 0 ? "opacity-40" : ""}`}
            >
              <Text className="text-sm font-black text-white">Approve {nSel}</Text>
            </TouchableOpacity>
          </View>
        )}

        {/* ---------- approve / reject sheet ---------- */}
        <Modal visible={isModalOpen} transparent animationType="slide" onRequestClose={() => setIsModalOpen(false)}>
          <KeyboardAvoidingView behavior="padding" className="flex-1">
            <Pressable className="flex-1 bg-black/45" onPress={() => setIsModalOpen(false)} />
            <View className="bg-white rounded-t-[28px] px-5 pt-2.5" style={{ paddingBottom: 18 + insets.bottom, maxHeight: "88%" }}>
              <View className="w-11 h-[5px] rounded-full bg-[#DCD9EC] self-center mb-3.5" />
              <ScrollView keyboardShouldPersistTaps="handled" showsVerticalScrollIndicator={false}>
                <Text className="text-lg font-black text-brand-dark">
                  {actionType === "APPROVE" ? `Approve ${typeStyle(activeItem?.category).label.toLowerCase()}` : "Reject request"}
                </Text>
                <Text className="text-xs font-semibold text-brand-muted mt-0.5 mb-4">
                  {activeItem?.userName} · {activeItem?.userId} · Ref {activeItem?.id}
                </Text>
                {decisionBody}
                <View className="flex-row gap-2.5 mt-1">
                  <TouchableOpacity onPress={() => setIsModalOpen(false)} className="flex-1 h-12 rounded-2xl bg-white border border-brand-border items-center justify-center">
                    <Text className="text-sm font-bold text-brand-muted">Cancel</Text>
                  </TouchableOpacity>
                  <TouchableOpacity
                    onPress={submitDecision}
                    className={`flex-1 h-12 rounded-2xl items-center justify-center ${actionType === "APPROVE" ? "bg-brand-primary" : "bg-[#E4453C]"}`}
                  >
                    <Text className="text-sm font-black text-white">{actionType === "APPROVE" ? "Approve" : "Reject"}</Text>
                  </TouchableOpacity>
                </View>
              </ScrollView>
            </View>
          </KeyboardAvoidingView>
        </Modal>

        {/* ---------- date filter sheet ---------- */}
        <Modal visible={filterOpen} transparent animationType="slide" onRequestClose={() => setFilterOpen(false)}>
          <Pressable className="flex-1 bg-black/45" onPress={() => setFilterOpen(false)} />
          <View className="bg-white rounded-t-[28px] px-5 pt-2.5" style={{ paddingBottom: 18 + insets.bottom }}>
            <View className="w-11 h-[5px] rounded-full bg-[#DCD9EC] self-center mb-3.5" />
            <Text className="text-lg font-black text-brand-dark">Filter</Text>
            <Text className="text-xs font-semibold text-brand-muted mt-0.5 mb-3">Applies to every tab</Text>

            <Text className="text-[11px] font-black text-brand-dark uppercase tracking-wider mb-2">Date window</Text>
            <View className="flex-row gap-2 mb-3">
              {[
                { id: "7D" as const, label: "Last 7 days" },
                { id: "30D" as const, label: "Last 30 days" },
                { id: "ALL" as const, label: "All time" },
              ].map((p) => {
                const on = datePreset === p.id;
                return (
                  <TouchableOpacity
                    key={p.id}
                    onPress={() => applyDatePreset(p.id)}
                    className={`flex-1 h-10 rounded-xl border items-center justify-center ${on ? "bg-brand-dark border-brand-dark" : "bg-white border-brand-border"}`}
                  >
                    <Text className={`text-[13px] font-bold ${on ? "text-white" : "text-brand-dark"}`}>{p.label}</Text>
                  </TouchableOpacity>
                );
              })}
            </View>

            <View className="flex-row items-center gap-2 mb-5">
              <CompactDatePicker label="From" value={startDate} onChange={(val: string) => { setDatePreset("CUSTOM"); setStartDate(val); }} />
              <Text className="text-xs font-black text-brand-muted">→</Text>
              <CompactDatePicker label="To" value={endDate} onChange={(val: string) => { setDatePreset("CUSTOM"); setEndDate(val); }} />
            </View>

            <View className="flex-row gap-2.5">
              <TouchableOpacity onPress={() => applyDatePreset("30D")} className="flex-1 h-12 rounded-2xl bg-white border border-brand-border items-center justify-center">
                <Text className="text-sm font-bold text-brand-muted">Reset</Text>
              </TouchableOpacity>
              <TouchableOpacity onPress={() => setFilterOpen(false)} className="flex-1 h-12 rounded-2xl bg-brand-primary items-center justify-center">
                <Text className="text-sm font-black text-white">
                  {loading ? "Loading…" : `Show ${filteredRequests.length} result${filteredRequests.length === 1 ? "" : "s"}`}
                </Text>
              </TouchableOpacity>
            </View>
          </View>
        </Modal>
      </ScreenContainer>
    );
  }

  return (
    <ScreenContainer webHeader={<WebPageHeader title={userRole === "ADMIN" ? "Approval Queue" : "My Requests & Tracker"} subtitle={userRole === "ADMIN" ? "Review, allocate hours & action submissions" : "Track status of leaves, claims, permissions & OT"} onBack={() => (navigation?.canGoBack?.() ? navigation.goBack?.() : navigation?.navigate?.("Home"))}>{userRole === "USER" ? <Btn label="New request" onPress={() => navigation?.navigate?.("Apply")} icon={<Send size={14} color="#FFFFFF" />} /> : null}<IconBtn label="Refresh" onPress={fetchInbox}><RotateCw size={16} color={ui.color.ink} /></IconBtn></WebPageHeader>}>
      {/* Top Header */}
      {!isWebDesktop && (
      <View className="mb-4">
        <View className="flex-row items-center justify-between">
          <View className="flex-row items-center gap-2.5">
            {navigation && (
              <TouchableOpacity
                onPress={() => (navigation.canGoBack?.() ? navigation.goBack?.() : navigation.navigate?.("Home"))}
                className="w-8 h-8 rounded-xl bg-white border border-brand-border items-center justify-center shadow-xs"
              >
                <ChevronLeft size={18} color="#1F1B3D" />
              </TouchableOpacity>
            )}
            <View>
              <Text className="text-2xl font-black text-brand-dark tracking-tight">
                {userRole === "ADMIN" ? "Approval Queue" : "My Requests & Tracker"}
              </Text>
              <Text className="text-xs font-bold text-brand-muted mt-0.5">
                {userRole === "ADMIN" 
                  ? "Review, allocate hours & action submissions" 
                  : "Track status of leaves, claims, permissions & OT"}
              </Text>
            </View>
          </View>

          <View className="flex-row items-center gap-2">
            {userRole === "USER" && (
              <TouchableOpacity 
                onPress={() => navigation?.navigate?.("Apply")}
                className="bg-brand-primary px-3.5 py-2 rounded-xl flex-row items-center gap-1.5 shadow-xs"
              >
                <Send size={13} color="#FFFFFF" />
                <Text className="text-white text-[11px] font-black uppercase">New Request</Text>
              </TouchableOpacity>
            )}
            <TouchableOpacity 
              onPress={fetchInbox}
              className="w-9 h-9 rounded-xl bg-white border border-brand-border items-center justify-center shadow-xs"
            >
              <RotateCw size={15} color="#5B4FD1" />
            </TouchableOpacity>
          </View>
        </View>
      </View>
      )}

      {/* Category tabs with pending counts: admin sees all pending, employee sees their own */}
      {(
        <View className="web:lg:self-start web:lg:w-[760px] flex-row bg-white border border-brand-border p-1 rounded-2xl mb-4">
          {GROUP_TABS.map((t) => {
            const active = group === t.id;
            const n = (userRole === "ADMIN" ? counts[t.id] : myPending[t.id]) || 0;
            return (
              <TouchableOpacity
                key={t.id}
                onPress={() => { setGroup(t.id); setHighlightId(null); setSelectedRequestIds([]); if (userRole === "ADMIN") loadCounts(); }}
                className={`flex-1 py-2.5 px-1 rounded-xl items-center justify-center ${active ? "bg-brand-primary" : ""}`}
              >
                <Text numberOfLines={2} style={{ textAlign: "center" }} className={`text-[10px] font-black ${active ? "text-white" : "text-brand-muted"}`}>
                  {t.label}
                </Text>
                {n > 0 && (
                  <View className={`mt-1 min-w-[18px] px-1 h-[18px] rounded-full items-center justify-center ${active ? "bg-white" : "bg-[#E4453C]"}`}>
                    <Text className={`text-[10px] font-black ${active ? "text-brand-primary" : "text-white"}`}>{n}</Text>
                  </View>
                )}
              </TouchableOpacity>
            );
          })}
        </View>
      )}

      {group === "checkout" ? (
        userRole === "ADMIN" ? (
          <>
            <CheckinApprovalsPanel
              adminId={approverName}
              onChanged={loadCheckoutPending}
              highlightId={highlightId}
            />
            <CheckoutApprovalsPanel
              adminId={approverName}
              onChanged={loadCheckoutPending}
            />
          </>
        ) : (
          <>
            {/* Employee: my late punch requests, then my missed check-out requests, each with its own status tabs */}
            <CheckinRequestsPanel empId={String(currentUserId || "")} />
            <CheckoutRequestsPanel
              empId={String(currentUserId || "")}
              onOpenAttendance={() => navigation?.navigate?.("Attendance")}
            />
          </>
        )
      ) : (
      <>
      {/* Punched permission (Leave tab) and OD (OT & OD tab): the new Start / End system, shown above the normal requests */}
      {group === "leave" || group === "otod" ? (
        userRole === "ADMIN" ? (
          <Permissionpunchapprovalspanel
            kind={group === "leave" ? "PERMISSION" : "OD"}
            adminId={approverName}
            onChanged={loadCounts}
            highlightId={highlightId}
          />
        ) : (
          <Permissionpunchmypanel empId={String(currentUserId || "")} kind={group === "leave" ? "PERMISSION" : "OD"} />
        )
      ) : null}

      {/* Admin Search & Toolbar */}
      {userRole === "ADMIN" && (
        <View className="bg-white border border-brand-border rounded-2xl p-4 mb-4 shadow-xs gap-3">
          
          {/* Row 1: Search Bar */}
          <View className="flex-row items-center bg-brand-canvas border border-brand-border rounded-xl px-3.5 py-2.5">
            <Search size={16} color="#7A76A6" />
            <TextInput
              value={searchQuery}
              onChangeText={setSearchQuery}
              placeholder="Search by Employee Name, ID, or Ref..."
              placeholderTextColor="#7A76A6"
              className="flex-1 ml-2 text-xs font-bold text-brand-dark"
            />
            {searchQuery.length > 0 && (
              <TouchableOpacity onPress={() => setSearchQuery("")} className="px-1">
                <Text className="text-[10px] font-bold text-brand-primary">Clear</Text>
              </TouchableOpacity>
            )}
          </View>

          {/* Row 2: Date Range & Native Calendar Pickers */}
          <View className="bg-brand-canvas border border-brand-border rounded-xl p-2.5 gap-2">
            <View className="flex-row items-center justify-between">
              <View className="flex-row items-center gap-1.5">
                <Calendar size={14} color="#5B4FD1" />
                <Text className="text-[11px] font-black text-brand-dark">Window Filter</Text>
              </View>

              {/* Quick Presets */}
              <View className="flex-row items-center gap-1.5">
                {[
                  { id: "7D", label: "Last 7D" },
                  { id: "30D", label: "Last 30D" },
                  { id: "ALL", label: "All Time" },
                ].map((preset) => {
                  const isActive = datePreset === preset.id;
                  return (
                    <TouchableOpacity
                      key={preset.id}
                      onPress={() => applyDatePreset(preset.id as "7D" | "30D" | "ALL")}
                      className={`px-2.5 py-1 rounded-lg border ${
                        isActive
                          ? "bg-brand-primary border-brand-primary"
                          : "bg-white border-brand-border"
                      }`}
                    >
                      <Text
                        className={`text-[10px] font-black ${
                          isActive ? "text-white" : "text-brand-muted"
                        }`}
                      >
                        {preset.label}
                      </Text>
                    </TouchableOpacity>
                  );
                })}
              </View>
            </View>

            {/* Embedded Native Calendar Pickers */}
            <View className="flex-row items-center gap-2 pt-1">
             <CompactDatePicker
  label="From"
  value={startDate}
  onChange={(val: string) => {
    setDatePreset("CUSTOM");
    setStartDate(val);
  }}
/>

              <Text className="text-[11px] font-black text-brand-muted">→</Text>

              <CompactDatePicker
  label="To"
  value={endDate}
  onChange={(val: string) => {
    setDatePreset("CUSTOM");
    setEndDate(val);
  }}
/>
            </View>
          </View>

          {/* Row 3: Select All & Bulk Actions */}
          <View className="flex-col gap-3 pt-1">
            <TouchableOpacity 
              onPress={handleSelectAllToggle}
              className="self-start bg-brand-cardTint border border-brand-primary/30 px-3.5 py-1.5 rounded-xl flex-row items-center gap-1.5"
            >
              <View className={`w-3.5 h-3.5 rounded-md border items-center justify-center ${
                selectedRequestIds.length > 0 && selectedRequestIds.length === filteredRequests.filter(r => r.status?.toUpperCase() === "PENDING").length
                  ? "bg-brand-primary border-brand-primary"
                  : "bg-white border-brand-border"
              }`}>
                {selectedRequestIds.length > 0 && selectedRequestIds.length === filteredRequests.filter(r => r.status?.toUpperCase() === "PENDING").length && (
                  <Check size={10} color="#FFFFFF" strokeWidth={3} />
                )}
              </View>
              <Text className="text-[11px] font-black text-brand-primary">
                {selectedRequestIds.length > 0 && selectedRequestIds.length === filteredRequests.filter(r => r.status?.toUpperCase() === "PENDING").length
                  ? "Deselect All"
                  : "Select All"}
              </Text>
            </TouchableOpacity>

            <View className="flex-row items-center gap-2 w-full">
              <TouchableOpacity
                onPress={() => handleBulkApprove(selectedRequestIds)}
                disabled={selectedRequestIds.length === 0}
                className={`flex-1 py-2.5 px-3 rounded-xl border items-center ${
                  selectedRequestIds.length > 0 ? "bg-brand-primary border-brand-primary" : "bg-brand-canvas border-brand-border opacity-50"
                }`}
              >
                <Text className={`text-xs font-bold ${selectedRequestIds.length > 0 ? "text-white" : "text-brand-muted"}`}>
                  Approve Selected ({selectedRequestIds.length})
                </Text>
              </TouchableOpacity>

              <TouchableOpacity
                onPress={() => handleBulkApprove(filteredRequests.filter((r) => r.status?.toUpperCase() === "PENDING").map((r) => r.id))}
                className="flex-1 bg-brand-dark py-2.5 px-3 rounded-xl items-center"
              >
                <Text className="text-xs font-bold text-white">Approve All</Text>
              </TouchableOpacity>
            </View>
          </View>
        </View>
      )}

      {/* Filter Tabs */}
      <View className="web:lg:self-start web:lg:w-[520px] flex-row bg-brand-cardTint/70 p-1.5 rounded-2xl mb-5 border border-brand-border">
        {[
          { id: "PENDING", label: `Pending (${pendingCount})` },
          { id: "APPROVED", label: `Approved (${approvedCount})` },
          { id: "HISTORY", label: `History (${historyCount})` },
          { id: "REJECTED", label: `Rejected (${rejectCount})` },
        ].map((tab) => {
          const isActive = activeFilter === tab.id;
          return (
            <TouchableOpacity
              key={tab.id}
              onPress={() => setActiveFilter(tab.id as any)}
              className={`flex-1 py-2 rounded-xl items-center justify-center ${isActive ? "bg-brand-primary shadow-xs" : ""}`}
            >
              <Text className={`text-[11px] font-black ${isActive ? "text-white" : "text-brand-muted"}`}>
                {tab.label}
              </Text>
            </TouchableOpacity>
          );
        })}
      </View>

      {/* Request Cards Feed */}
      <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={{ paddingBottom: 80 }} className="flex-1">
        {loading ? (
          <View className="py-20 items-center justify-center">
            <ActivityIndicator size="small" color="#5B4FD1" />
            <Text className="text-xs font-bold text-brand-muted mt-2.5">Loading requests...</Text>
          </View>
        ) : filteredRequests.length === 0 ? (
          <View className="bg-white border border-brand-border rounded-3xl p-8 items-center justify-center shadow-xs">
            <View className="w-14 h-14 rounded-2xl bg-brand-cardTint items-center justify-center mb-3">
              <FileSpreadsheet size={26} color="#5B4FD1" />
            </View>
            <Text className="text-sm font-black text-brand-dark">No Submissions Found</Text>
            <Text className="text-xs font-semibold text-brand-muted text-center mt-1">
              {userRole === "ADMIN" 
                ? `There are no matching ${activeFilter.toLowerCase()} submissions.` 
                : `You haven't submitted any ${activeFilter.toLowerCase()} requests yet.`}
            </Text>
          </View>
        ) : (
          filteredRequests.map((item) => {
            const isPending = item.status?.toUpperCase() === "PENDING";
            const isApproved = item.status?.toUpperCase() === "APPROVED";
            const isBusy = processingId === item.id;
            const isSelected = selectedRequestIds.includes(item.id);

            const initials = item.userName
              ? item.userName.split(" ").map((n) => n[0]).join("").substring(0, 2).toUpperCase()
              : "EM";

            return (
              <View 
                key={item.id} 
                className={`border rounded-2xl p-4 shadow-xs mb-3 ${
                  item.id === highlightId
                    ? "bg-[#FFFBEB] border-[#F59E0B] border-2"
                    : isSelected ? "bg-brand-cardTint/40 border-brand-primary" : "bg-white border-brand-border"
                }`}
              >
                {item.id === highlightId && (
                  <Text className="text-[10px] font-black text-[#B45309] uppercase tracking-wider mb-1.5">From your notification</Text>
                )}
                {/* Header */}
                <View className="flex-row justify-between items-start mb-2.5">
                  <View className="flex-row items-center gap-2.5">
                    {userRole === "ADMIN" && isPending && (
                      <TouchableOpacity
                        onPress={() => toggleSelectRequest(item.id)}
                        className={`w-5 h-5 rounded-lg border items-center justify-center mr-1 ${
                          isSelected ? "bg-brand-primary border-brand-primary" : "bg-white border-brand-border"
                        }`}
                      >
                        {isSelected && <Check size={12} color="#FFFFFF" strokeWidth={3} />}
                      </TouchableOpacity>
                    )}

                    {userRole === "ADMIN" && (
                      <View className="w-9 h-9 rounded-xl bg-brand-primary items-center justify-center">
                        <Text className="text-white text-xs font-black">{initials}</Text>
                      </View>
                    )}
                    <View>
                      <Text className="text-xs font-black text-brand-dark">
                        {userRole === "ADMIN" ? item.userName : item.type}
                      </Text>
                      <Text className="text-[10px] font-bold text-brand-muted mt-0.5">
                        {userRole === "ADMIN" ? `${item.userId} • Ref: ${item.id}` : `Ref: ${item.id}`}
                      </Text>
                    </View>
                  </View>

                  <View className="flex-row items-center gap-1 bg-brand-cardTint px-2.5 py-1 rounded-full border border-brand-primary/20">
                    {getCategoryIcon(item.category)}
                    <Text className="text-[10px] font-black text-brand-primary">{item.category}</Text>
                  </View>
                </View>

                {/* Details Container */}
                <View className="bg-brand-canvas rounded-xl p-3 mb-2.5">
                  <View className="flex-row justify-between items-center mb-1">
                    <Text className="text-xs font-bold text-brand-dark">
                      {userRole === "ADMIN" ? item.type : item.details}
                    </Text>
                    {item.amount && !isMoney(item) && (
                      <Text className="text-xs font-black text-brand-primary">{formatINR(item.amount)}</Text>
                    )}
                    {isMoney(item) && (() => {
                      // pending: requested; approved: the final settlement (requested shown when different); rejected: requested
                      const st = String(item.status || "").toUpperCase();
                      const req = requestedOf(item);
                      const fin = st === "APPROVED" && item.approvedAmount != null ? Number(item.approvedAmount) : req;
                      const changed = st === "APPROVED" && item.approvedAmount != null && req != null && Number(item.approvedAmount) !== req;
                      return (
                        <View className="items-end">
                          <Text className={`text-[9px] font-black uppercase ${st === "APPROVED" ? "text-emerald-600" : st === "REJECTED" ? "text-slate-400" : "text-brand-muted"}`}>
                            {st === "APPROVED" ? "Approved" : st === "REJECTED" ? "Requested • Rejected" : "Requested"}
                          </Text>
                          <Text className={`text-xs font-black ${st === "APPROVED" ? "text-emerald-700" : st === "REJECTED" ? "text-slate-400" : "text-brand-primary"}`}>
                            {fin != null ? formatINR(fin) : formatINR(item.amount)}
                          </Text>
                          {changed && (
                            <Text className="text-[10px] font-semibold text-slate-400" style={{ textDecorationLine: "line-through" }}>
                              {formatINR(req)}
                            </Text>
                          )}
                        </View>
                      );
                    })()}
                    {item.balance !== undefined && (
                      <Text className="text-[10px] font-black text-emerald-600">
                        Quota Bal: {item.balance}d
                      </Text>
                    )}
                  </View>

                  {userRole === "ADMIN" && (
                    <Text className="text-[11px] font-medium text-brand-muted">{item.details}</Text>
                  )}

                  {/* Quantity Breakdown */}
                  {(item.requestedHours || item.requestedDays) && (
                    <View className="flex-row gap-3 mt-1 pt-1 border-t border-slate-200/50">
                      {item.requestedHours && (
                        <Text className="text-[10px] font-bold text-brand-primary">
                          Requested: {item.requestedHours} hr(s)
                          {item.approvedHours !== undefined && ` • Approved: ${item.approvedHours} hr(s)`}
                        </Text>
                      )}
                      {item.requestedDays && (
                        <Text className="text-[10px] font-bold text-brand-primary">
                          Days: {item.requestedDays}d
                          {item.approvedDays !== undefined && ` • Approved: ${item.approvedDays}d`}
                        </Text>
                      )}
                    </View>
                  )}

                  {item.note ? (
                    <Text className="text-[11px] font-semibold text-brand-dark italic mt-1.5 pt-1.5 border-t border-slate-200/60">
                      "{item.note}"
                    </Text>
                  ) : null}

                  {/* Claim bill: view / download (stored in the bucket) */}
                  {item.category === "Expense" && (
                    <View className="flex-row items-center justify-between mt-1.5 pt-1.5 border-t border-slate-200/60">
                      {billsOf(item).length > 0 ? (
                        <ClaimBillRows item={item} small />
                      ) : (
                        <Text className="text-[10.5px] font-bold text-amber-700">
                          Bill not uploaded (submitted from an older app version){userRole === "ADMIN" ? " - ask the employee for the bill" : ""}
                        </Text>
                      )}
                    </View>
                  )}
                </View>

                {/* Submission Date */}
                <View className="flex-row items-center justify-between mb-2">
                  <View className="flex-row items-center gap-1">
                    <Calendar size={12} color="#7A76A6" />
                    <Text className="text-[10px] font-semibold text-brand-muted">
                      Submitted: {item.date}
                    </Text>
                  </View>
                </View>

                {/* Action Section */}
                {userRole === "ADMIN" && isPending ? (
                  <View className="flex-row gap-2 pt-1">
                    <TouchableOpacity 
                      onPress={() => handleDirectAction(item, false)}
                      disabled={isBusy}
                      className="px-3 bg-[#FDE9E8] border border-[#E4453C]/30 py-2.5 rounded-xl items-center justify-center"
                    >
                      <Text className="text-xs font-bold text-[#E4453C]">Reject</Text>
                    </TouchableOpacity>

                    <TouchableOpacity 
                      onPress={() => openDecisionModal(item, true)}
                      disabled={isBusy}
                      className="flex-1 bg-brand-cardTint border border-brand-primary/30 py-2.5 rounded-xl items-center justify-center"
                    >
                      <Text className="text-xs font-bold text-brand-primary">Adjust</Text>
                    </TouchableOpacity>

                    <TouchableOpacity 
                      onPress={() => handleDirectAction(item, true)}
                      disabled={isBusy}
                      className="flex-1 bg-brand-primary py-2.5 rounded-xl items-center justify-center shadow-xs"
                    >
                      {isBusy ? (
                        <ActivityIndicator size="small" color="#FFFFFF" />
                      ) : (
                        <Text className="text-white text-xs font-black">Approve</Text>
                      )}
                    </TouchableOpacity>
                  </View>
                ) : (
                  <View className="gap-1.5 pt-1">
                    <View 
                      className={`p-2.5 rounded-xl border flex-row justify-between items-center ${
                        isApproved 
                          ? "bg-[#E7FAEE] border-[#1FAE5C]/30" 
                          : isPending 
                          ? "bg-[#FEF2D9] border-amber-300" 
                          : "bg-[#FDE9E8] border-[#E4453C]/30"
                      }`}
                    >
                      <View className="flex-row items-center gap-1.5">
                        {isApproved ? (
                          <CheckCircle2 size={13} color="#1FAE5C" />
                        ) : isPending ? (
                          <Clock size={13} color="#D08A0C" />
                        ) : (
                          <XCircle size={13} color="#E4453C" />
                        )}
                        <Text className={`text-[10px] font-black uppercase ${
                          isApproved ? "text-[#1FAE5C]" : isPending ? "text-amber-700" : "text-[#E4453C]"
                        }`}>
                          {item.status}
                        </Text>
                      </View>

                      {item.status?.toUpperCase() === "CANCELLED" ? (
                        <Text className="text-[10px] font-bold text-brand-muted">
                          {userRole === "ADMIN" ? "Cancelled by the employee" : "Cancelled by you"}
                        </Text>
                      ) : item.actionedBy && item.actionedAt ? (
                        <Text className="text-[10px] font-bold text-brand-muted">
                          {isApproved ? "Approved by" : "Rejected by"} {item.actionedBy} • {item.actionedAt}
                        </Text>
                      ) : (
                        <Text className="text-[10px] font-bold text-amber-800">
                          Awaiting Manager Review
                        </Text>
                      )}
                    </View>

                    {item.rejectionReason ? (
                      <View className="bg-slate-50 border border-slate-200 rounded-xl p-2.5 flex-row items-start gap-1.5">
                        <AlertCircle size={13} color="#7A76A6" className="mt-0.5" />
                        <Text className="text-[11px] font-semibold text-brand-dark flex-1">
                          Remarks: {item.rejectionReason}
                        </Text>
                      </View>
                    ) : null}

                    {/* Own permission that has not started yet: cancel (also after approval) */}
                    {userRole !== "ADMIN" && item.canCancel ? (
                      <TouchableOpacity
                        onPress={() => cancelPermission(item)}
                        disabled={isBusy}
                        className="bg-white border border-[#E4453C]/40 py-2.5 rounded-xl items-center justify-center"
                      >
                        {isBusy ? (
                          <ActivityIndicator size="small" color="#E4453C" />
                        ) : (
                          <Text className="text-xs font-black text-[#E4453C]">Cancel permission</Text>
                        )}
                      </TouchableOpacity>
                    ) : null}
                  </View>
                )}
              </View>
            );
          })
        )}
      </ScrollView>
      </>
      )}

      {/* Admin Action Modal */}
      <Modal visible={isModalOpen} transparent animationType="fade">
        <View className="flex-1 bg-black/50 items-center justify-center p-4">
          <View className="bg-white w-full max-w-sm rounded-3xl p-5 border border-brand-border shadow-xl">
            <Text className="text-base font-black text-brand-dark mb-1">
              {actionType === "APPROVE" ? "Approve Request" : "Reject Request"}
            </Text>
            <Text className="text-xs text-brand-muted mb-4">
              Review details for {activeItem?.userName} ({activeItem?.category})
            </Text>

            {decisionBody}

            {/* Modal Buttons */}
            <View className="flex-row gap-2">
              <TouchableOpacity
                onPress={() => setIsModalOpen(false)}
                className="flex-1 bg-slate-100 py-2.5 rounded-xl items-center"
              >
                <Text className="text-xs font-bold text-brand-muted">Cancel</Text>
              </TouchableOpacity>

              <TouchableOpacity
                onPress={submitDecision}
                className={`flex-1 py-2.5 rounded-xl items-center ${
                  actionType === "APPROVE" ? "bg-brand-primary" : "bg-[#E4453C]"
                }`}
              >
                <Text className="text-xs font-black text-white">
                  Confirm {actionType === "APPROVE" ? "Approval" : "Rejection"}
                </Text>
              </TouchableOpacity>
            </View>
          </View>
        </View>
      </Modal>
    </ScreenContainer>
  );
}