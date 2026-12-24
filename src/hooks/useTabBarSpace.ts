// Size of the floating bottom tab bar (App.tsx), shared so pages leave enough room under their last card.
// The bar floats above the phone's own navigation area: on Android 50px up (3-button / gesture bar),
// elsewhere above the safe-area inset. The round Punch button sticks out above the bar.
import { Platform } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

export const TAB_BAR_HEIGHT = 72;
const CENTER_BUTTON_OVERHANG = 20; // how far the round Punch button rises above the bar
const GAP = 16;                    // space between the last card and the bar

export function useTabBarSpace() {
  const insets = useSafeAreaInsets();
  const bottomOffset = Math.max(insets.bottom, Platform.OS === "android" ? 50 : 16);
  return {
    /** tabBarStyle.bottom */
    bottomOffset,
    /** paddingBottom for a page's ScrollView so nothing hides behind the bar */
    contentPadding: bottomOffset + TAB_BAR_HEIGHT + CENTER_BUTTON_OVERHANG + GAP,
  };
}
