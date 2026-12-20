import { useState } from "react";
import {
  View,
  Text,
  Pressable,
  KeyboardAvoidingView,
  Platform,
  ScrollView,
  Alert,
  TextInput,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { useLocalSearchParams, useRouter } from "expo-router";
import Animated, { FadeInDown } from "react-native-reanimated";
import { ArrowLeft, ArrowRight, Eye, EyeOff } from "lucide-react-native";
import { supabase } from "@/lib/supabase";
import { api } from "@/lib/api";
import { useAuthStore } from "@/store/auth.store";
import { Input } from "@/components/ui/Input";
import { Button } from "@/components/ui/Button";
import { getPostAuthRoute } from "@/lib/auth-routing";

function formatNigerianLocalPhone(raw: string): string {
  const digitsOnly = raw.replace(/\D/g, "");
  const withoutLeadingZeros = digitsOnly.replace(/^0+/, "");
  const capped = withoutLeadingZeros.slice(0, 10);

  if (capped.length <= 3) return capped;
  if (capped.length <= 6) return `${capped.slice(0, 3)} ${capped.slice(3)}`;
  return `${capped.slice(0, 3)} ${capped.slice(3, 6)} ${capped.slice(6)}`;
}

function toE164Nigeria(localFormatted: string): string {
  const digits = localFormatted.replace(/\D/g, "");
  return `+234${digits}`;
}

export default function LoginScreen() {
  const router = useRouter();
  const { role = "SENDER" } = useLocalSearchParams<{
  role?: "SENDER" | "RIDER" | "FLEET_OWNER";
  }>();
  const fetchMe = useAuthStore((s) => s.fetchMe);

  const [mode, setMode] = useState<"signin" | "signup">("signin");
  const [firstName, setFirstName] = useState("");
  const [lastName, setLastName] = useState("");
  const [localPhone, setLocalPhone] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [showConfirmPassword, setShowConfirmPassword] = useState(false);
  const [loading, setLoading] = useState(false);

  const handlePhoneChange = (text: string) => {
    setLocalPhone(formatNigerianLocalPhone(text));
  };

  const handleSubmit = async () => {
    const cleanEmail = email.trim();
    const cleanFirst = firstName.trim();
    const cleanLast = lastName.trim();
    const combinedFullName = `${cleanFirst} ${cleanLast}`.trim();
    const rawLocalDigits = localPhone.replace(/\D/g, "");
    const e164Phone = toE164Nigeria(localPhone);

    if (!cleanEmail || password.length < 6) {
      Alert.alert("Check details", "Enter a valid email and password (min 6 characters).");
      return;
    }

    if (mode === "signup") {
      if (cleanFirst.length < 2) {
        Alert.alert("Check details", "Enter your legal first name (at least 2 characters).");
        return;
      }

      if (cleanLast.length < 2) {
        Alert.alert("Check details", "Enter your legal last name / surname (at least 2 characters).");
        return;
      }

      if (rawLocalDigits.length !== 10 || rawLocalDigits.startsWith("0")) {
        Alert.alert(
          "Invalid phone number",
          "Enter 10 digits after +234 (for example: 801 234 5678). Do not start with 0."
        );
        return;
      }

      if (password !== confirmPassword) {
        Alert.alert("Passwords do not match", "Make sure both password fields are identical.");
        return;
      }
    }

    setLoading(true);
    try {
      let authMeta: Record<string, string> | undefined;

      if (mode === "signup") {
        const { data, error } = await supabase.auth.signUp({
          email: cleanEmail,
          password,
          options: {
            data: {
              first_name: cleanFirst,
              last_name: cleanLast,
              full_name: combinedFullName,
              phone_number: e164Phone,
              role,
            },
          },
        });
        if (error) throw error;

        if (!data.session) {
          Alert.alert(
            "Verify your email",
            "We sent a confirmation link to your email. Confirm it, then sign in to complete your verification."
          );
          setMode("signin");
          return;
        }

        await api.post("/auth/bootstrap", {
          phoneNumber: e164Phone,
          firstName: cleanFirst,
          lastName: cleanLast,
          fullName: combinedFullName,
          email: cleanEmail,
          role,
        });
      } else {
        const { data, error } = await supabase.auth.signInWithPassword({
          email: cleanEmail,
          password,
        });
        if (error) throw error;
        authMeta = data.user?.user_metadata as Record<string, string> | undefined;
      }

      let user = await fetchMe();

      // If signed in after email verification and public.users row wasn't bootstrapped yet
      if (!user && mode === "signin" && authMeta?.phone_number) {
        const fallbackParts = (authMeta.full_name ?? "").trim().split(/\s+/).filter(Boolean);
        const metaFirst = authMeta.first_name?.trim() || fallbackParts[0] || "";
        const metaLast = authMeta.last_name?.trim() || fallbackParts.slice(1).join(" ") || "";
        const metaFull =
          authMeta.full_name?.trim() || `${metaFirst} ${metaLast}`.trim() || cleanEmail.split("@")[0];
        const metaRole = String(authMeta.role ?? "").toUpperCase();
        const bootstrapRole =
          metaRole === "RIDER" || metaRole === "FLEET_OWNER" || metaRole === "MERCHANT"
            ? metaRole
            : "SENDER";

        await api.post("/auth/bootstrap", {
          phoneNumber: authMeta.phone_number,
          firstName: metaFirst || undefined,
          lastName: metaLast || undefined,
          fullName: metaFull,
          email: cleanEmail,
          role: bootstrapRole,
        });
        user = await fetchMe();
      }

      if (!user) {
        Alert.alert(
          "Could not load profile",
          "Your account authenticated, but we could not fetch your profile. Please check your connection and try again."
        );
        return;
      }

      const resolvedRole = String(user.role ?? "").toUpperCase();
      if (__DEV__) {
        console.log("[AUTH] Signed in:", user.email, "role:", resolvedRole, "kyc_tier:", user.kyc_tier);
      }

      router.replace(getPostAuthRoute(user));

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
          contentContainerStyle={{ flexGrow: 1, paddingBottom: 32 }}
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
                ? "Sign in to book deliveries or manage your trips."
                : role === "RIDER" || role === "FLEET_OWNER"
                ? "Use your legal name exactly as it appears on your NIN."
                : "Enter your legal name, phone, and email to get started."}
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
            className="gap-5 mb-8"
          >
            {mode === "signup" ? (
              <>
                <View className="gap-4">
                  <Input
                    label="First name"
                    placeholder="e.g. Tunde"
                    value={firstName}
                    onChangeText={setFirstName}
                    autoCapitalize="words"
                  />

                  <View>
                    <Input
                      label="Last name (surname)"
                      placeholder="e.g. Adebayo"
                      value={lastName}
                      onChangeText={setLastName}
                      autoCapitalize="words"
                    />
                    <Text className="font-sans text-xs text-slate-secondary mt-1.5">
                      Must match your NIN slip exactly for identity verification.
                    </Text>
                  </View>
                </View>

                <View>
                  <Text className="font-medium text-sm text-obsidian mb-2">
                    Phone number
                  </Text>
                  <View className="flex-row items-center h-14 rounded-xl border border-surface-border bg-surface-subtle overflow-hidden">
                    <View className="h-full px-4 border-r border-surface-border items-center justify-center bg-surface">
                      <Text className="font-semibold text-[15px] text-obsidian">
                        +234
                      </Text>
                    </View>
                    <TextInput
                      value={localPhone}
                      onChangeText={handlePhoneChange}
                      placeholder="801 234 5678"
                      placeholderTextColor="#94A3B8"
                      keyboardType="phone-pad"
                      maxLength={12}
                      className="flex-1 h-full px-4 font-sans text-[15px] text-obsidian tracking-wide"
                    />
                  </View>
                  <Text className="font-sans text-xs text-slate-secondary mt-1.5">
                    Enter 10 digits without the leading 0.
                  </Text>
                </View>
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

            <View>
              <Text className="font-medium text-sm text-obsidian mb-2">
                Password
              </Text>
              <View className="flex-row items-center h-14 rounded-xl border border-surface-border bg-surface-subtle px-4">
                <TextInput
                  value={password}
                  onChangeText={setPassword}
                  placeholder="Enter password"
                  placeholderTextColor="#94A3B8"
                  secureTextEntry={!showPassword}
                  autoCapitalize="none"
                  className="flex-1 h-full font-sans text-[15px] text-obsidian"
                />
                <Pressable
                  onPress={() => setShowPassword((prev) => !prev)}
                  hitSlop={10}
                  className="pl-3"
                >
                  {showPassword ? (
                    <EyeOff size={18} color="#64748B" />
                  ) : (
                    <Eye size={18} color="#64748B" />
                  )}
                </Pressable>
              </View>
            </View>

            {mode === "signup" ? (
              <View>
                <Text className="font-medium text-sm text-obsidian mb-2">
                  Confirm password
                </Text>
                <View className="flex-row items-center h-14 rounded-xl border border-surface-border bg-surface-subtle px-4">
                  <TextInput
                    value={confirmPassword}
                    onChangeText={setConfirmPassword}
                    placeholder="Re-enter password"
                    placeholderTextColor="#94A3B8"
                    secureTextEntry={!showConfirmPassword}
                    autoCapitalize="none"
                    className="flex-1 h-full font-sans text-[15px] text-obsidian"
                  />
                  <Pressable
                    onPress={() => setShowConfirmPassword((prev) => !prev)}
                    hitSlop={10}
                    className="pl-3"
                  >
                    {showConfirmPassword ? (
                      <EyeOff size={18} color="#64748B" />
                    ) : (
                      <Eye size={18} color="#64748B" />
                    )}
                  </Pressable>
                </View>
                {confirmPassword.length > 0 && confirmPassword !== password ? (
                  <Text className="font-sans text-xs text-red-600 mt-1.5">
                    Passwords do not match
                  </Text>
                ) : null}
              </View>
            ) : null}
          </Animated.View>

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