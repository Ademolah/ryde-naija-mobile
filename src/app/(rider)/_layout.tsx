import { View } from "react-native";
import { Tabs } from "expo-router";
import { Compass, Settings, Wallet } from "lucide-react-native";
import { ActiveTripBanner } from "@/components/rider/ActiveTripBanner";

export default function RiderLayout() {
  return (
    <View style={{ flex: 1 }}>
      <Tabs
        screenOptions={{
          headerShown: false,
          tabBarActiveTintColor: "#0B0F19",
          tabBarInactiveTintColor: "#94A3B8",
          tabBarStyle: {
            backgroundColor: "#FFFFFF",
            borderTopColor: "#E2E8F0",
            borderTopWidth: 1,
            height: 64,
            paddingBottom: 10,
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