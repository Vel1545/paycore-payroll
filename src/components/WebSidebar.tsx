import React, { useState } from "react";
import { Pressable, View } from "react-native";
import type { BottomTabBarProps } from "@react-navigation/bottom-tabs";
import { useCompanyName } from "../services/companyName";
import { LinearGradient } from "expo-linear-gradient";
import { CalendarClock, House, MessagesSquare, ShieldCheck, UserRoundCog } from "lucide-react-native";
import { FingerprintIcon } from "phosphor-react-native";
import { SIDEBAR_WIDTH } from "../hooks/useResponsive";
import { alpha, useBrand } from "../theme/brandTheme";
import { finish } from "../theme/finish";
import { Text } from "./ui/AppText";

// The same five destinations as the phone's bottom bar, shown as a left menu on a laptop/PC.
const MENU = [
  { route: "Home", label: "Home", Icon: House },
  { route: "Chat", label: "Chats", Icon: MessagesSquare },
  { route: "PunchClock", label: "Punch Clock", Icon: FingerprintIcon },
  { route: "Attendance", label: "Attendance", Icon: CalendarClock },
  { route: "Profile", label: "Settings", Icon: UserRoundCog },
];


export default function WebSidebar({ state, descriptors, navigation }: BottomTabBarProps) {
  const activeName = state.routes[state.index]?.name;
  const bt = useBrand();
  const f = finish(bt);
  const companyName = useCompanyName();
  const [hover, setHover] = useState<string | null>(null);

  return (
    // nativeID: the website's shared stylesheet leaves this menu in the company font (webDesktopStyles.web.ts)
    <View nativeID="paycore-themed" style={{ width: SIDEBAR_WIDTH, height: "100%" }}>
      <LinearGradient
        colors={[bt.hero, bt.heroDeep]}
        start={{ x: 0.2, y: 0 }}
        end={{ x: 0.8, y: 1 }}
        style={{ flex: 1, paddingTop: 22, paddingHorizontal: 14, overflow: "hidden" }}
      >
        {/* soft coral glow in the top-right corner (decorative) */}
        <LinearGradient
          pointerEvents="none"
          colors={[alpha(bt.accent, 0.22), alpha(bt.accent, 0)]}
          start={{ x: 1, y: 0 }}
          end={{ x: 0.35, y: 0.3 }}
          style={{ position: "absolute", top: 0, left: 0, right: 0, bottom: 0 }}
        />

        <View style={{ flexDirection: "row", alignItems: "center", gap: 10, paddingHorizontal: 8, marginBottom: 30 }}>
          <View
            style={{
              width: 38, height: 38, borderRadius: 13, backgroundColor: "#FFFFFF", alignItems: "center", justifyContent: "center",
              boxShadow: "0 8px 16px -8px rgba(0,0,0,0.5)",
            }}
          >
            <ShieldCheck size={20} color={bt.primary} />
          </View>
          <View style={{ flex: 1, minWidth: 0 }}>
            {/* the signed-in company's name; PayCore Global until the server has sent it */}
            <Text
              style={{ fontSize: companyName.length > 18 ? 14.5 : 16, lineHeight: companyName.length > 18 ? 18 : 20, fontWeight: "800", letterSpacing: -0.2, color: "#FFFFFF" }}
              numberOfLines={2}
            >
              {companyName || "PayCore Global"}
            </Text>
            {companyName ? (
              <Text style={{ fontSize: 11, fontWeight: "600", color: "rgba(255,255,255,0.6)", marginTop: 1 }} numberOfLines={1}>
                on PayCore
              </Text>
            ) : null}
          </View>
        </View>

        {MENU.map(({ route: routeName, label, Icon }) => {
          const route = state.routes.find((r) => r.name === routeName);
          if (!route) return null;
          const active = activeName === routeName;
          const hovered = hover === routeName && !active;
          const badge = descriptors[route.key]?.options.tabBarBadge;

          const open = () => {
            const event = navigation.emit({ type: "tabPress", target: route.key, canPreventDefault: true });
            if (!active && !event.defaultPrevented) navigation.navigate(routeName);
          };

          return (
            <Pressable
              key={routeName}
              onPress={open}
              onHoverIn={() => setHover(routeName)}
              onHoverOut={() => setHover((h) => (h === routeName ? null : h))}
              accessibilityRole="button"
              accessibilityLabel={label}
              accessibilityState={{ selected: active }}
              style={{
                flexDirection: "row", alignItems: "center", gap: 12, height: 46, paddingHorizontal: 10, marginBottom: 4, borderRadius: 15,
                backgroundColor: active ? "rgba(255,255,255,0.10)" : hovered ? "rgba(255,255,255,0.05)" : "transparent",
                borderWidth: 1, borderColor: active ? "rgba(255,255,255,0.14)" : "transparent",
              }}
            >
              {active ? (
                <View style={[{ borderRadius: 11 }, f.accentGlow]}>
                  <LinearGradient
                    colors={f.accentGradient}
                    start={{ x: 0.5, y: 0 }}
                    end={{ x: 0.5, y: 1 }}
                    style={{ width: 32, height: 32, borderRadius: 11, alignItems: "center", justifyContent: "center" }}
                  >
                    <Icon size={19} color={bt.onAccent} />
                  </LinearGradient>
                </View>
              ) : (
                <View style={{ width: 32, height: 32, alignItems: "center", justifyContent: "center" }}>
                  <Icon size={19} color={hovered ? "#FFFFFF" : "rgba(255,255,255,0.72)"} />
                </View>
              )}
              <Text
                numberOfLines={1}
                style={{ flex: 1, fontSize: 14, fontWeight: "700", color: active || hovered ? "#FFFFFF" : "rgba(255,255,255,0.76)" }}
              >
                {label}
              </Text>
              {badge != null && (
                <View
                  style={{ minWidth: 20, height: 20, paddingHorizontal: 6, borderRadius: 10, backgroundColor: bt.accent, alignItems: "center", justifyContent: "center" }}
                >
                  <Text style={{ fontSize: 10, fontWeight: "800", color: bt.onAccent }}>{badge}</Text>
                </View>
              )}
            </Pressable>
          );
        })}
      </LinearGradient>
    </View>
  );
}
