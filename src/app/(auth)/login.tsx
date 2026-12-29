import { useEffect, useRef, useState, type ComponentRef } from "react";
import {
  View,
  Text,
  Pressable,
  KeyboardAvoidingView,
  ScrollView,
  TextInput,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { useLocalSearchParams, useRouter } from "expo-router";
import Animated, { FadeInDown } from "react-native-reanimated";
import {
  ArrowLeft,
  ArrowRight,
  Eye,
  EyeOff,
  Mail,
  RefreshCw,
} from "lucide-react-native";
import { supabase } from "@/lib/supabase";
import { api } from "@/lib/api";
import { useAuthStore, type UserProfile } from "@/store/auth.store";
import { Input } from "@/components/ui/Input";
import { Button } from "@/components/ui/Button";
import { getPostAuthRoute } from "@/lib/auth-routing";
import {
  formatNigerianLocalPhone,
  isValidNigerianPhone,
  toE164Nigeria,
} from "@/lib/phone";
import { toast } from "@/lib/feedback";

const OTP_LENGTH = 6;
const RESEND_COOLDOWN_SECONDS = 60;

type AuthMode = "signin" | "signup" | "verify-otp";
type BootstrapRole = "SENDER" | "MERCHANT" | "RIDER" | "FLEET_OWNER";

interface PendingSignupData {
  phoneNumber: string;
  firstName: string;
  lastName: string;
  fullName: string;
  email: string;
  role: BootstrapRole;
}

function normalizeBootstrapRole(raw: unknown): BootstrapRole {
  const upper = String(raw ?? "").toUpperCase();
  if (upper === "RIDER" || upper === "FLEET_OWNER" || upper === "MERCHANT") {
    return upper;
  }
  return "SENDER";
}

export default function LoginScreen() {
  const router = useRouter();
  const { role = "SENDER" } = useLocalSearchParams<{
    role?: "SENDER" | "RIDER" | "FLEET_OWNER";
  }>();
  const fetchMe = useAuthStore((s) => s.fetchMe);
  const otpInputRef = useRef<ComponentRef<typeof TextInput>>(null);

  const [mode, setMode] = useState<AuthMode>("signin");
  const [firstName, setFirstName] = useState("");
  const [lastName, setLastName] = useState("");
  const [localPhone, setLocalPhone] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [showConfirmPassword, setShowConfirmPassword] = useState(false);
  const [loading, setLoading] = useState(false);

  const [otpCode, setOtpCode] = useState("");
  const [pendingEmail, setPendingEmail] = useState("");
  const [pendingSignup, setPendingSignup] = useState<PendingSignupData | null>(
    null
  );
  const [resendCooldown, setResendCooldown] = useState(0);
  const [resending, setResending] = useState(false);

  useEffect(() => {
    if (resendCooldown <= 0) return;
    const timer = setInterval(() => {
      setResendCooldown((prev) => (prev > 1 ? prev - 1 : 0));
    }, 1000);
    return () => clearInterval(timer);
  }, [resendCooldown]);

  const handlePhoneChange = (text: string) => {
    setLocalPhone(formatNigerianLocalPhone(text));
  };

  const handleOtpChange = (text: string) => {
    setOtpCode(text.replace(/\D/g, "").slice(0, OTP_LENGTH));
  };

  const enterOtpScreen = (
    targetEmail: string,
    signupData: PendingSignupData | null
  ) => {
    setPendingEmail(targetEmail);
    setPendingSignup(signupData);
    setOtpCode("");
    setResendCooldown(RESEND_COOLDOWN_SECONDS);
    setMode("verify-otp");
    setTimeout(() => otpInputRef.current?.focus(), 250);
  };

  const bootstrapAndRoute = async (
    targetEmail: string,
    authMeta?: Record<string, string>,
    signupOverride?: PendingSignupData | null
  ): Promise<boolean> => {
    let user: UserProfile | null = await fetchMe();

    if (!user && signupOverride) {
      await api.post("/auth/bootstrap", signupOverride);
      user = await fetchMe();
    } else if (!user && authMeta?.phone_number) {
      const fallbackParts = (authMeta.full_name ?? "")
        .trim()
        .split(/\s+/)
        .filter(Boolean);
      const metaFirst = authMeta.first_name?.trim() || fallbackParts[0] || "";
      const metaLast =
        authMeta.last_name?.trim() || fallbackParts.slice(1).join(" ") || "";
      const metaFull =
        authMeta.full_name?.trim() ||
        `${metaFirst} ${metaLast}`.trim() ||
        targetEmail.split("@")[0];

      await api.post("/auth/bootstrap", {
        phoneNumber: authMeta.phone_number,
        firstName: metaFirst || undefined,
        lastName: metaLast || undefined,
        fullName: metaFull,
        email: targetEmail,
        role: normalizeBootstrapRole(authMeta.role),
      });
      user = await fetchMe();
    }

    if (!user) {
      toast.error(
        "Could not load profile",
        "Your account authenticated, but we could not fetch your profile. Please check your connection and try again."
      );
      return false;
    }

    const resolvedRole = String(user.role ?? "").toUpperCase();
    if (__DEV__) {
      console.log(
        "[AUTH] Signed in:",
        user.email,
        "role:",
        resolvedRole,
        "kyc_tier:",
        user.kyc_tier
      );
    }

    router.replace(getPostAuthRoute(user));
    return true;
  };

  const handleSubmit = async () => {
    const cleanEmail = email.trim().toLowerCase();
    const cleanFirst = firstName.trim();
    const cleanLast = lastName.trim();
    const combinedFullName = `${cleanFirst} ${cleanLast}`.trim();
    const e164Phone = toE164Nigeria(localPhone);

    if (!cleanEmail || password.length < 6) {
      toast.warning(
        "Check details",
        "Enter a valid email and password (min 6 characters)."
      );
      return;
    }

    if (mode === "signup") {
      if (cleanFirst.length < 2) {
        toast.warning(
          "Check details",
          "Enter your legal first name (at least 2 characters)."
        );
        return;
      }

      if (cleanLast.length < 2) {
        toast.warning(
          "Check details",
          "Enter your legal last name / surname (at least 2 characters)."
        );
        return;
      }

      if (!isValidNigerianPhone(localPhone)) {
        toast.warning(
          "Invalid phone number",
          "Enter a valid 11-digit Nigerian number (or 10 digits after +234)."
        );
        return;
      }

      if (password !== confirmPassword) {
        toast.warning(
          "Passwords do not match",
          "Make sure both password fields are identical."
        );
        return;
      }
    }

    setLoading(true);
    try {
      let authMeta: Record<string, string> | undefined;
      let signupPayload: PendingSignupData | null = null;

      if (mode === "signup") {
        const normalizedRole = normalizeBootstrapRole(role);
        signupPayload = {
          phoneNumber: e164Phone,
          firstName: cleanFirst,
          lastName: cleanLast,
          fullName: combinedFullName,
          email: cleanEmail,
          role: normalizedRole,
        };

        const { data, error } = await supabase.auth.signUp({
          email: cleanEmail,
          password,
          options: {
            data: {
              first_name: cleanFirst,
              last_name: cleanLast,
              full_name: combinedFullName,
              phone_number: e164Phone,
              role: normalizedRole,
            },
          },
        });
        if (error) throw error;

        // Supabase returns empty identities when email confirmation is enabled for an existing account
        if (
          Array.isArray(data.user?.identities) &&
          data.user.identities.length === 0
        ) {
          toast.info(
            "Account already exists",
            "An account with this email may already be registered. Try signing in instead."
          );
          setMode("signin");
          return;
        }

        if (!data.session) {
          toast.success(
            "Code sent",
            `We sent a ${OTP_LENGTH}-digit verification code to ${cleanEmail}.`
          );
          enterOtpScreen(cleanEmail, signupPayload);
          return;
        }

        await api.post("/auth/bootstrap", signupPayload);
      } else {
        const { data, error } = await supabase.auth.signInWithPassword({
          email: cleanEmail,
          password,
        });

        if (error) {
          if (error.message.toLowerCase().includes("email not confirmed")) {
            await supabase.auth.resend({
              type: "signup",
              email: cleanEmail,
            });
            toast.info(
              "Verify your email",
              `We sent a fresh ${OTP_LENGTH}-digit code to ${cleanEmail}.`
            );
            enterOtpScreen(cleanEmail, null);
            return;
          }
          throw error;
        }

        authMeta = data.user?.user_metadata as
          | Record<string, string>
          | undefined;
      }

      await bootstrapAndRoute(cleanEmail, authMeta, signupPayload);
    } catch (err: unknown) {
      const message =
        err instanceof Error
          ? err.message
          : "Could not sign you in. Please try again.";
      toast.error("Authentication Error", message);
    } finally {
      setLoading(false);
    }
  };

  const handleVerifyOtp = async () => {
    const cleanOtp = otpCode.trim();
    const targetEmail = pendingEmail || email.trim().toLowerCase();

    if (cleanOtp.length !== OTP_LENGTH) {
      toast.warning(
        "Enter verification code",
        `Type the ${OTP_LENGTH}-digit code sent to ${targetEmail}.`
      );
      otpInputRef.current?.focus();
      return;
    }

    setLoading(true);
    try {
      const { data, error } = await supabase.auth.verifyOtp({
        email: targetEmail,
        token: cleanOtp,
        type: "signup",
      });

      if (error) throw error;

      if (!data.session) {
        toast.success(
          "Email verified",
          "Your email is confirmed. Sign in with your password to continue."
        );
        setMode("signin");
        return;
      }

      const authMeta = data.user?.user_metadata as
        | Record<string, string>
        | undefined;
      await bootstrapAndRoute(targetEmail, authMeta, pendingSignup);
    } catch (err: unknown) {
      const message =
        err instanceof Error
          ? err.message
          : "Invalid or expired code. Please try again.";
      toast.error("Verification Failed", message);
    } finally {
      setLoading(false);
    }
  };

  const handleResendOtp = async () => {
    if (resendCooldown > 0 || resending) return;
    const targetEmail = pendingEmail || email.trim().toLowerCase();
    if (!targetEmail) return;

    setResending(true);
    try {
      const { error } = await supabase.auth.resend({
        type: "signup",
        email: targetEmail,
      });
      if (error) throw error;

      setOtpCode("");
      setResendCooldown(RESEND_COOLDOWN_SECONDS);
      toast.success(
        "New code sent",
        `Check ${targetEmail} for a fresh ${OTP_LENGTH}-digit code.`
      );
      otpInputRef.current?.focus();
    } catch (err: unknown) {
      const message =
        err instanceof Error
          ? err.message
          : "Could not resend verification code right now.";
      toast.error("Resend Failed", message);
    } finally {
      setResending(false);
    }
  };

  const handleBack = () => {
    if (mode === "verify-otp") {
      setOtpCode("");
      setMode(pendingSignup ? "signup" : "signin");
      return;
    }
    router.back();
  };

  if (mode === "verify-otp") {
    const digits = Array.from({ length: OTP_LENGTH }, (_, i) => otpCode[i] ?? "");
    const activeIndex = Math.min(otpCode.length, OTP_LENGTH - 1);

    return (
      <SafeAreaView className="flex-1 bg-surface">
        <KeyboardAvoidingView behavior="padding" className="flex-1">
          <ScrollView
            contentContainerStyle={{ flexGrow: 1, paddingBottom: 32 }}
            keyboardShouldPersistTaps="handled"
            className="px-6 py-4"
          >
            <Pressable
              onPress={handleBack}
              className="w-10 h-10 rounded-full bg-surface-subtle border border-surface-border items-center justify-center mb-6"
            >
              <ArrowLeft size={18} color="#0B0F19" />
            </Pressable>

            <Animated.View
              entering={FadeInDown.duration(400)}
              className="gap-3 mb-8"
            >
              <View className="w-12 h-12 rounded-2xl bg-surface-subtle border border-surface-border items-center justify-center mb-1">
                <Mail size={22} color="#0B0F19" strokeWidth={1.9} />
              </View>
              <Text className="font-bold text-3xl tracking-tight text-obsidian">
                Check your email
              </Text>
              <Text className="font-sans text-[15px] text-slate-secondary leading-6">
                Enter the {OTP_LENGTH}-digit code we sent to{" "}
                <Text className="font-semibold text-obsidian">
                  {pendingEmail}
                </Text>
                .
              </Text>
            </Animated.View>

            <Animated.View
              entering={FadeInDown.duration(400).delay(80)}
              className="mb-6"
            >
              <Pressable
                onPress={() => otpInputRef.current?.focus()}
                className="relative"
              >
                <View className="flex-row justify-between gap-2">
                  {digits.map((digit, index) => {
                    const isFocused = index === activeIndex && otpCode.length < OTP_LENGTH;
                    const hasValue = digit.length > 0;
                    return (
                      <View
                        key={index}
                        className={`flex-1 h-14 rounded-xl items-center justify-center border ${
                          isFocused
                            ? "bg-surface border-obsidian"
                            : hasValue
                            ? "bg-surface border-surface-border"
                            : "bg-surface-subtle border-surface-border"
                        }`}
                      >
                        <Text className="font-bold text-xl text-obsidian">
                          {digit}
                        </Text>
                      </View>
                    );
                  })}
                </View>

                <TextInput
                  ref={otpInputRef}
                  value={otpCode}
                  onChangeText={handleOtpChange}
                  keyboardType="number-pad"
                  textContentType="oneTimeCode"
                  autoComplete="one-time-code"
                  maxLength={OTP_LENGTH}
                  caretHidden
                  style={{
                    position: "absolute",
                    top: 0,
                    left: 0,
                    right: 0,
                    bottom: 0,
                    opacity: 0.015,
                    color: "transparent",
                    backgroundColor: "transparent",
                  }}
                />
              </Pressable>

              <Text className="font-sans text-xs text-slate-secondary mt-3">
                You can paste the full {OTP_LENGTH}-digit code directly from your email. Check spam if it does not arrive within a minute.
              </Text>
            </Animated.View>

            <Button
              label="Verify email"
              loading={loading}
              onPress={handleVerifyOtp}
              rightIcon={<ArrowRight size={18} color="#FFFFFF" strokeWidth={2.2} />}
            />

            <View className="flex-row items-center justify-between mt-6 pt-4 border-t border-surface-border">
              <Pressable onPress={handleBack} hitSlop={8}>
                <Text className="font-medium text-sm text-slate-secondary">
                  Change email
                </Text>
              </Pressable>

              <Pressable
                onPress={handleResendOtp}
                disabled={resendCooldown > 0 || resending}
                hitSlop={8}
                className="flex-row items-center gap-1.5"
              >
                <RefreshCw
                  size={14}
                  color={resendCooldown > 0 || resending ? "#94A3B8" : "#0B0F19"}
                />
                <Text
                  className={`font-semibold text-sm ${
                    resendCooldown > 0 || resending
                      ? "text-slate-secondary"
                      : "text-obsidian"
                  }`}
                >
                  {resending
                    ? "Sending..."
                    : resendCooldown > 0
                    ? `Resend in ${resendCooldown}s`
                    : "Resend code"}
                </Text>
              </Pressable>
            </View>
          </ScrollView>
        </KeyboardAvoidingView>
      </SafeAreaView>
    );
  }

  return (
    <SafeAreaView className="flex-1 bg-surface">
      <KeyboardAvoidingView behavior="padding" className="flex-1">
        <ScrollView
          contentContainerStyle={{ flexGrow: 1, paddingBottom: 32 }}
          keyboardShouldPersistTaps="handled"
          className="px-6 py-4"
        >
          {/* Back Button */}
          <Pressable
            onPress={handleBack}
            className="w-10 h-10 rounded-full bg-surface-subtle border border-surface-border items-center justify-center mb-6"
          >
            <ArrowLeft size={18} color="#0B0F19" />
          </Pressable>

          {/* Animated Heading */}
          <Animated.View
            entering={FadeInDown.duration(450)}
            className="gap-2 mb-7"
          >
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
                      maxLength={18}
                      className="flex-1 h-full px-4 font-sans text-[15px] text-obsidian tracking-wide"
                    />
                  </View>
                  <Text className="font-sans text-xs text-slate-secondary mt-1.5">
                    You can include the leading 0 or +234 - we format it automatically.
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
