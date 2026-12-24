import React from "react";
import { View, Text, TouchableOpacity } from "react-native";
import { ChevronLeft } from "lucide-react-native";
import ScreenContainer from "../components/ScreenContainer";
import CheckoutRequestsPanel from "../components/Checkoutrequestspanel";
import { useAuth } from "../context/AuthContext";
import { UserSession } from "../services/UserSession";
import { useResponsive } from "../hooks/useResponsive";
import { WebPageHeader } from "../components/web/webUi";

import { themeColor } from "../theme/brandTheme";
interface Nav {
  goBack?: () => void;
  navigate?: (screen: string, params?: any) => void;
  canGoBack?: () => boolean;
}

/** Stand-alone page (optional). The same list is also a tab inside the Apply screen. */
export default function MyCheckoutRequestsScreen({ navigation }: { navigation?: Nav }) {
  const { isWebDesktop } = useResponsive();
  const { user } = useAuth();
  const empId = String(user?.empId || user?.userId || UserSession.empId || "");

  return (
    <ScreenContainer webHeader={<WebPageHeader title="My Check-Out Requests" subtitle="Missed check-outs sent to admin" onBack={() => (navigation?.canGoBack?.() ? navigation.goBack?.() : navigation?.navigate?.("Home"))} />}>
      {!isWebDesktop && (
      <View className="mb-4 flex-row items-center gap-2.5">
        <TouchableOpacity
          onPress={() => (navigation?.canGoBack?.() ? navigation.goBack?.() : navigation?.navigate?.("Home"))}
          className="w-8 h-8 rounded-xl bg-white border border-brand-border items-center justify-center shadow-xs"
        >
          <ChevronLeft size={18} color={themeColor.dark} />
        </TouchableOpacity>
        <View>
          <Text className="text-2xl font-black text-brand-dark tracking-tight">My Check-Out Requests</Text>
          <Text className="text-xs font-bold text-brand-muted mt-0.5">Missed check-outs sent to admin</Text>
        </View>
      </View>
      )}
      <CheckoutRequestsPanel empId={empId} onOpenAttendance={() => navigation?.navigate?.("Attendance")} />
    </ScreenContainer>
  );
}