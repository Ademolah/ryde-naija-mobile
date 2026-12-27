import { View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { Tabs } from "expo-router";
import { Compass, Settings, Wallet } from "lucide-react-native";
import { ActiveTripBanner } from "@/components/rider/ActiveTripBanner";

export default function RiderLayout() {
  const insets = useSafeAreaInsets();
  const bottomInset = Math.max(insets.bottom, 10);
  return (
    <View style={{ flex: 1 }}>
      <Tabs
        screenOptions={{
          headerShown: false,
          tabBarActiveTintColor: "#0B0F19",
          tabBarInactiveTintColor: "#94A3B8",
          tabBarHideOnKeyboard: true,
          tabBarStyle: {
            backgroundColor: "#FFFFFF",
            borderTopColor: "#E2E8F0",
            borderTopWidth: 1,
            height: 58 + bottomInset,
            paddingBottom: bottomInset,
            paddingTop: 8,
            elevation: 0,
            shadowOpacity: 0,
          },
          tabBarLabelStyle: {
            fontFamily: "PlusJakartaSans_600SemiBold",
            fontSize: 11,
          },
        }}
      >
        <Tabs.Screen
          name="radar"
          options={{
            title: "Jobs",
            tabBarIcon: ({ color, size }) => (
              <Compass size={size - 2} color={color} strokeWidth={2} />
            ),
          }}
        />
        <Tabs.Screen
          name="earnings"
          options={{
            title: "Earnings",
            tabBarIcon: ({ color, size }) => (
              <Wallet size={size - 2} color={color} strokeWidth={2} />
            ),
          }}
        />
        <Tabs.Screen
          name="settings"
          options={{
            title: "Settings",
            tabBarIcon: ({ color, size }) => (
              <Settings size={size - 2} color={color} strokeWidth={2} />
            ),
          }}
        />
        <Tabs.Screen name="active-trip/[id]" options={{ href: null }} />
        <Tabs.Screen
          name="chat/[deliveryId]"
          options={{
            href: null,
            headerShown: false,
            tabBarStyle: { display: "none" },
          }}
        />
      </Tabs>

      <ActiveTripBanner />
    </View>
  );
}