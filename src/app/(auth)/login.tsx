import { useState } from "react";
import {
  View,
  Text,
  Pressable,
  KeyboardAvoidingView,
  Platform,
  ScrollView,
  Alert,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { useLocalSearchParams, useRouter } from "expo-router";
import Animated, { FadeInDown } from "react-native-reanimated";
import { ArrowLeft, ArrowRight } from "lucide-react-native";
import { supabase } from "@/lib/supabase";
import { api } from "@/lib/api";
import { useAuthStore } from "@/store/auth.store";
import { Input } from "@/components/ui/Input";
import { Button } from "@/components/ui/Button";

export default function LoginScreen() {
  const router = useRouter();
  const { role = "SENDER" } = useLocalSearchParams<{ role?: "SENDER" | "RIDER" }>();
  const fetchMe = useAuthStore((s) => s.fetchMe);

  const [mode, setMode] = useState<"signin" | "signup">("signin");
  const [fullName, setFullName] = useState("");
  const [phoneNumber, setPhoneNumber] = useState("+234");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [loading, setLoading] = useState(false);

  const handleSubmit = async () => {
    if (!email.trim() || password.length < 6) {
      Alert.alert("Check details", "Enter a valid email and password (min 6 characters).");
      return;
    }

    if (mode === "signup" && (fullName.trim().length < 2 || phoneNumber.trim().length < 10)) {
      Alert.alert("Check details", "Enter your full name and phone number.");
      return;
    }

    setLoading(true);
    try {
      if (mode === "signup") {
        const { data, error } = await supabase.auth.signUp({
          email: email.trim(),
          password,
          options: {
            data: {
              full_name: fullName.trim(),
              phone_number: phoneNumber.trim(),
              role,
            },
          },
        });
        if (error) throw error;

        if (!data.session) {
          Alert.alert(
            "Verify your email",
            "We sent a confirmation link to your email. Confirm it, then sign in."
          );
          setMode("signin");
          return;
        }

        await api.post("/auth/bootstrap", {
          phoneNumber: phoneNumber.trim(),
          fullName: fullName.trim(),
          email: email.trim(),
          role,
        });
      } else {
        const { data, error } = await supabase.auth.signInWithPassword({
          email: email.trim(),
          password,
        });
        if (error) throw error;

        // If user confirmed email before bootstrap ran, auto-bootstrap from user_metadata
        let existingUser = await fetchMe();
        if (!existingUser && data.user) {
          const meta = data.user.user_metadata ?? {};
          const metaName =
            typeof meta.full_name === "string" && meta.full_name.trim().length >= 2
              ? meta.full_name.trim()
              : fullName.trim();
          const metaPhone =
            typeof meta.phone_number === "string" && meta.phone_number.trim().length >= 10
              ? meta.phone_number.trim()
              : phoneNumber.trim();
          const metaRole =
            meta.role === "RIDER" || meta.role === "SENDER" ? meta.role : role;

          if (metaName.length >= 2 && metaPhone.length >= 10) {
            await api.post("/auth/bootstrap", {
              phoneNumber: metaPhone,
              fullName: metaName,
              email: data.user.email ?? email.trim(),
              role: metaRole,
            });
            existingUser = await fetchMe();
          } else {
            Alert.alert(
              "Finish setup",
              "Your email is confirmed. Please switch to Create account details or enter your name and phone number to finish setting up your profile."
            );
            setMode("signup");
            return;
          }
        }

        if (existingUser?.role === "RIDER") {
          router.replace("/(rider)/radar");
        } else {
          router.replace("/(sender)/home");
        }
        return;
      }

      const user = await fetchMe();
      if (user?.role === "RIDER") {
        router.replace("/(rider)/radar");
      } else {
        router.replace("/(sender)/home");
      }
    } catch (err: unknown) {
      const message =
        err instanceof Error ? err.message : "Could not sign you in. Please try again.";
      Alert.alert("Authentication Error", message);
    } finally {
      setLoading(false);
    }
  };

  return (
    <SafeAreaView className="flex-1 bg-surface">
      <KeyboardAvoidingView
        behavior={Platform.OS === "ios" ? "padding" : undefined}
        className="flex-1"
      >
        <ScrollView
          contentContainerStyle={{ flexGrow: 1 }}
          keyboardShouldPersistTaps="handled"
          className="px-6 py-4"
        >
          {/* Back Button */}
          <Pressable
            onPress={() => router.back()}
            className="w-10 h-10 rounded-full bg-surface-subtle border border-surface-border items-center justify-center mb-6"
          >
            <ArrowLeft size={18} color="#0B0F19" />
          </Pressable>

          {/* Animated Heading */}
          <Animated.View entering={FadeInDown.duration(450)} className="gap-2 mb-7">
            <Text className="font-bold text-3xl tracking-tight text-obsidian">
              {mode === "signin" ? "Welcome back" : "Create your account"}
            </Text>
            <Text className="font-sans text-[15px] text-slate-secondary leading-6">
              {mode === "signin"
                ? "Sign in to book deliveries or manage your wallet."
                : role === "RIDER"
                ? "Start delivering across your city with a daily fee cap."
                : "Just your name, phone, and email to get started."}
            </Text>
          </Animated.View>

          {/* Segmented Mode Toggle */}
          <Animated.View
            entering={FadeInDown.duration(450).delay(100)}
            className="flex-row bg-surface-subtle p-1 rounded-xl border border-surface-border mb-6"
          >
            <Pressable
              onPress={() => setMode("signin")}
              className={`flex-1 py-2.5 rounded-lg items-center ${
                mode === "signin" ? "bg-surface border border-surface-border" : ""
              }`}
            >
              <Text
                className={`font-semibold text-sm ${
                  mode === "signin" ? "text-obsidian" : "text-slate-secondary"
                }`}
              >
                Sign in
              </Text>
            </Pressable>
            <Pressable
              onPress={() => setMode("signup")}
              className={`flex-1 py-2.5 rounded-lg items-center ${
                mode === "signup" ? "bg-surface border border-surface-border" : ""
              }`}
            >
              <Text
                className={`font-semibold text-sm ${
                  mode === "signup" ? "text-obsidian" : "text-slate-secondary"
                }`}
              >
                Create account
              </Text>
            </Pressable>
          </Animated.View>

          {/* Form Fields */}
          <Animated.View
            entering={FadeInDown.duration(450).delay(180)}
            className="gap-4 mb-8"
          >
            {mode === "signup" ? (
              <>
                <Input
                  label="Full name"
                  placeholder="e.g. Tunde Adebayo"
                  value={fullName}
                  onChangeText={setFullName}
                  autoCapitalize="words"
                />
                <Input
                  label="Phone number"
                  placeholder="+2348012345678"
                  value={phoneNumber}
                  onChangeText={setPhoneNumber}
                  keyboardType="phone-pad"
                />
              </>
            ) : null}

            <Input
              label="Email address"
              placeholder="you@example.com"
              value={email}
              onChangeText={setEmail}
              keyboardType="email-address"
              autoCapitalize="none"
            />
            <Input
              label="Password"
              placeholder="Enter password"
              value={password}
              onChangeText={setPassword}
              secureTextEntry
            />
          </Animated.View>

          {/* Primary Submit */}
          <Button
            label={mode === "signin" ? "Sign in" : "Create account"}
            loading={loading}
            onPress={handleSubmit}
            rightIcon={<ArrowRight size={18} color="#FFFFFF" strokeWidth={2.2} />}
          />
        </ScrollView>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}