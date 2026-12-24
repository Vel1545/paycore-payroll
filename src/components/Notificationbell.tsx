import React, { useEffect } from "react";
import { View, TouchableOpacity } from "react-native";
import { Text } from "./ui/AppText";
import { Bell } from "lucide-react-native";
import { useNotifications } from "../constants/Usenotifications";
import { registerPushTokenWithServer, setupShiftReminderNotifications } from "../constants/Notifications";
import { useHomeTheme } from "../theme/homeTheme";

interface Props {
  navigation: any;
  empId: string;
  isAdmin: boolean;
}

/**
 * Everyone (admins too): shows the unread count and opens the Notifications screen.
 * Admin: requests raised by staff arrive there; tapping one opens Approvals.
 */
export default function NotificationBell({ navigation, empId, isAdmin }: Props) {
  const { unread } = useNotifications(empId, true);
  const t = useHomeTheme();

  // Every role (admins too) hands its phone token to the server once the Home screen opens
  // Android channels must exist before the permission prompt and the token request
  useEffect(() => {
    setupShiftReminderNotifications()
      .catch((e) => console.warn("Could not set up notification channels:", e))
      .finally(() => registerPushTokenWithServer(empId));
  }, [empId]);

  return (
    <TouchableOpacity
      onPress={() => navigation.navigate("Notifications")}
      accessibilityLabel="Notifications"
      style={{ width: 42, height: 42, borderRadius: 14, backgroundColor: "rgba(255,255,255,0.10)", borderWidth: 1, borderColor: "rgba(255,255,255,0.16)" }}
      className="items-center justify-center relative active:opacity-80"
    >
      <Bell size={20} color="#FFFFFF" />

      {unread > 0 ? (
        <View
          style={{ minWidth: 24, height: 20, paddingHorizontal: 5, top: -6, right: -7, backgroundColor: t.accent, borderColor: t.hero, borderWidth: 2 }}
          className="absolute rounded-full items-center justify-center"
        >
          <Text style={{ fontSize: 10, fontWeight: "800", color: t.onAccent }}>{unread > 99 ? "99+" : unread}</Text>
        </View>
      ) : null}
    </TouchableOpacity>
  );
}
