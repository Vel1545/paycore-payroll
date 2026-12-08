import React, { useState, useEffect } from "react";
import { 
  View, 
  Text, 
  TouchableOpacity, 
  Image, 
  ScrollView, 
  Platform, 
  Alert,
  Modal
} from "react-native";
import { 
  User, 
  Landmark, 
  FileText, 
  Bell, 
  Lock, 
  HelpCircle, 
  LogOut, 
  ChevronRight, 
  X,
  ShieldCheck,
  Building,
  Mail,
  Phone
} from "lucide-react-native";
import { clearActiveSessionOnly } from "../utils/authStorage";
import { UserSession } from "../services/UserSession";
import { BASE_HOST } from "../constants/config";
import WebBackButton from "../components/WebBackButton";
import { useResponsive } from "../hooks/useResponsive";
import { Avatar, WebPageHeader } from "../components/web/webUi";
import ChangePasswordForm from "../components/ChangePasswordForm";

interface ProfileScreenProps {
  navigation: {
    goBack?: () => void;
    navigate: (screen: string) => void;
    replace?: (screen: string) => void;
    reset?: (config: any) => void;
  };
 onLogout?: () => Promise<void> | void;
}

export default function ProfileScreen({ navigation, onLogout }: ProfileScreenProps) {
  const { isWebDesktop } = useResponsive();
  const [activeModal, setActiveModal] = useState<string | null>(null);

  const [photoFailed, setPhotoFailed] = useState(false);
  const [info, setInfo] = useState<any>(null);

  // real records from the server
  useEffect(() => {
    if (!UserSession.empId) return;
    fetch(`${BASE_HOST}/api/profile/${encodeURIComponent(UserSession.empId)}`)
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => setInfo(d))
      .catch(() => {});
  }, []);
  const dash = (v?: string | null) => (v && String(v).trim() ? String(v) : "—");

  const menuItems = [
    { id: "personal", title: "Personal Information", icon: User },
    { id: "bank", title: "Bank Details", icon: Landmark },
    { id: "tax", title: "Tax Information", icon: FileText },
    { id: "notifications", title: "Notification Settings", icon: Bell },
    { id: "password", title: "Change Password", icon: Lock },
    { id: "help", title: "Help & Support", icon: HelpCircle },
  ];

const handleLogoutPress = () => {
  const confirmLogout = async () => {
    if (onLogout) {
      // Calls App.tsx handleLogout -> triggers clean transition to LoginScreen
       onLogout();
    } else {
      await clearActiveSessionOnly();
      navigation?.reset?.({
        index: 0,
        routes: [{ name: "Login" }],
      });
    }
  };

  if (Platform.OS === "web") {
    if (window.confirm("Are you sure you want to log out?")) {
      confirmLogout();
    }
  } else {
    Alert.alert("Confirm Logout", "Are you sure you want to log out of your session?", [
      { text: "Cancel", style: "cancel" },
      { text: "Logout", style: "destructive", onPress: confirmLogout },
    ]);
  }
};

  return (
    <View className="flex-1 bg-brand-primary web:lg:bg-[#F7F7FB]">
      {/* ========================================================================= */}
      {/* 1. TOP PURPLE HERO HEADER (Profile Avatar & Title)                         */}
      {/* ========================================================================= */}
      {isWebDesktop ? <WebPageHeader title={String(info?.name || UserSession.name || "Settings")} subtitle={String(info?.designation || UserSession.designation || UserSession.role || "")} onBack={() => ((navigation as any).canGoBack?.() ? navigation.goBack?.() : navigation.navigate("Home"))} leading={!photoFailed ? <Image source={{ uri: `${BASE_HOST}/api/profile/${encodeURIComponent(UserSession.empId || "")}/photo?v=${(UserSession as any).photoVersion || 0}` }} onError={() => setPhotoFailed(true)} style={{ width: 40, height: 40, borderRadius: 20 }} resizeMode="cover" /> : <Avatar name={String(UserSession.name || "?")} size={40} />} /> : null}
      {!isWebDesktop && (
      <View className="pt-12 web:lg:pt-8 pb-8 px-6 max-w-xl web:lg:max-w-3xl mx-auto w-full">
        <View className="flex-row items-center gap-4">
          <WebBackButton onHero />
          <View className="w-16 h-16 rounded-full border-2 border-white/80 overflow-hidden shadow-sm bg-white items-center justify-center">
            {!photoFailed ? (
              <Image
                source={{ uri: `${BASE_HOST}/api/profile/${encodeURIComponent(UserSession.empId || "")}/photo?v=${(UserSession as any).photoVersion || 0}` }}
                onError={() => setPhotoFailed(true)}
                className="w-full h-full"
                resizeMode="cover"
              />
            ) : (
              <Text className="text-lg font-black text-brand-primary">
                {String(UserSession.name || "").split(/\s+/).filter(Boolean).slice(0, 2).map((w: string) => w[0]).join("").toUpperCase() || "?"}
              </Text>
            )}
          </View>

          <View>
            <Text className="text-xl font-black text-white tracking-tight">
              {info?.name || UserSession.name}
            </Text>
            <Text className="text-xs font-semibold text-purple-200 mt-0.5">
              {info?.designation || UserSession.designation || UserSession.role}
            </Text>
          </View>
        </View>
      </View>
      )}

      {/* ========================================================================= */}
      {/* 2. ROUNDED BODY SHEET & ITEM NAVIGATION                                   */}
      {/* ========================================================================= */}
      <View className="flex-1 bg-white rounded-t-[36px] shadow-lg overflow-hidden web:lg:bg-transparent web:lg:rounded-none web:lg:shadow-none">
        <ScrollView 
          showsVerticalScrollIndicator={false}
          contentContainerStyle={{
            paddingTop: 12,
            paddingBottom: Platform.OS === "web" ? 30 : 110, // Dock clearance
          }}
          className="flex-1 max-w-xl web:lg:max-w-3xl mx-auto w-full"
        >
          {/* Main Action Rows */}
          <View className="px-4 divide-y divide-slate-100 web:lg:mt-6 web:lg:bg-white web:lg:border web:lg:border-[#E4E2F0] web:lg:rounded-xl">
            {menuItems.map((item) => {
              const Icon = item.icon;
              return (
                <TouchableOpacity
                  key={item.id}
                  onPress={() => setActiveModal(item.id)}
                  activeOpacity={0.7}
                  className="py-4 px-2 flex-row items-center justify-between"
                >
                  <View className="flex-row items-center gap-3.5">
                    <Icon size={20} color="#7A76A6" />
                    <Text className="text-sm font-bold text-brand-dark">
                      {item.title}
                    </Text>
                  </View>
                  <ChevronRight size={18} color="#A6A2CE" />
                </TouchableOpacity>
              );
            })}

            {/* Logout Row */}
            <TouchableOpacity
              onPress={handleLogoutPress}
              activeOpacity={0.7}
              className="py-4 px-2 flex-row items-center justify-between"
            >
              <View className="flex-row items-center gap-3.5">
                <LogOut size={20} color="#E4453C" />
                <Text className="text-sm font-bold text-[#E4453C]">
                  Logout
                </Text>
              </View>
            </TouchableOpacity>
          </View>
        </ScrollView>
      </View>

      {/* ========================================================================= */}
      {/* 3. INFORMATION MODAL (Sheet Preview for Tap Actions)                       */}
      {/* ========================================================================= */}
      <Modal visible={!!activeModal} transparent animationType="fade">
        <View className="flex-1 bg-black/50 justify-center items-center p-4">
          <View className="w-full max-w-md bg-white rounded-3xl p-5 border border-brand-border shadow-2xl">
            <View className="flex-row items-center justify-between pb-3 border-b border-slate-100 mb-3">
              <Text className="text-sm font-black text-brand-dark uppercase tracking-wider">
                {activeModal === "personal" && "Personal Information"}
                {activeModal === "bank" && "Verified Bank Account"}
                {activeModal === "tax" && "Tax & Statutory Info"}
                {activeModal === "notifications" && "Notification Preferences"}
                {activeModal === "password" && "Security & Password"}
                {activeModal === "help" && "Help & Support"}
              </Text>
              <TouchableOpacity onPress={() => setActiveModal(null)}>
                <X size={18} color="#7A76A6" />
              </TouchableOpacity>
            </View>

            {activeModal === "password" && <ChangePasswordForm onDone={() => setActiveModal(null)} />}

            {activeModal === "personal" && (
              <View className="space-y-2.5">
                <View className="flex-row justify-between py-1.5 border-b border-slate-50">
                  <Text className="text-xs font-bold text-brand-muted">Employee ID</Text>
                  <Text className="text-xs font-black text-brand-dark">{UserSession.empId}</Text>
                </View>
                <View className="flex-row justify-between py-1.5 border-b border-slate-50">
                  <Text className="text-xs font-bold text-brand-muted">Department</Text>
                  <Text className="text-xs font-black text-brand-dark">{dash(info?.department)}</Text>
                </View>
                <View className="flex-row justify-between py-1.5 border-b border-slate-50">
                  <Text className="text-xs font-bold text-brand-muted">Official Email</Text>
                  <Text className="text-xs font-black text-brand-dark">{dash(info?.officialEmail || UserSession.email)}</Text>
                </View>
                <View className="flex-row justify-between py-1.5">
                  <Text className="text-xs font-bold text-brand-muted">Phone</Text>
                  <Text className="text-xs font-black text-brand-dark">{dash(info?.phone)}</Text>
                </View>
              </View>
            )}

            {activeModal === "bank" && (
              <View className="space-y-2 py-2">
                <Text className="text-xs font-bold text-brand-muted">Salary Credit Account</Text>
                {info?.bankName || info?.bankAccount ? (
                  <Text className="text-sm font-black text-brand-dark">
                    {dash(info?.bankName)}{info?.bankAccount ? ` •••• ${info.bankAccount}` : ""}
                  </Text>
                ) : (
                  <Text className="text-sm font-black text-brand-dark">Not added yet</Text>
                )}
              </View>
            )}

            {activeModal !== "personal" && activeModal !== "bank" && (
              <View className="py-4 items-center">
                <Text className="text-xs font-medium text-brand-muted">
                  Record details are synced with corporate enterprise servers.
                </Text>
              </View>
            )}

            <TouchableOpacity 
              onPress={() => setActiveModal(null)}
              className="mt-4 bg-brand-primary py-3 rounded-xl items-center"
            >
              <Text className="text-white text-xs font-black">Close</Text>
            </TouchableOpacity>
          </View>
        </View>
      </Modal>
    </View>
  );
}