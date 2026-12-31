import { useEffect, useRef, useState, type ComponentRef } from "react";
import {
  View,
  Text,
  Pressable,
  KeyboardAvoidingView,
  Linking,
  Modal,
  ScrollView,
  StyleSheet,
  TextInput,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { useLocalSearchParams, useRouter } from "expo-router";
import Animated, { FadeInDown } from "react-native-reanimated";
import {
  ArrowLeft,
  ArrowRight,
  Check,
  Eye,
  EyeOff,
  KeyRound,
  Mail,
  RefreshCw,
  ShieldCheck,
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
const RECOVERY_MIN_PASSWORD_LENGTH = 8;
const TERMS_VERSION = "2026-12";
const TERMS_URL = "https://senddly.com/terms";
const PRIVACY_URL = "https://senddly.com/privacy";

const TERMS_HIGHLIGHTS = [
  {
    title: "1. Eligibility & Account Security",
    body: "You must be at least 18 years old and legally able to contract under Nigerian law. Provide accurate details matching your government ID and keep your credentials secure.",
  },
  {
    title: "2. Platform Role",
    body: "Senddly connects senders, merchants, independent riders, and fleet partners. Riders and fleet partners operate as independent contractors, not employees or agents of Senddly.",
  },
  {
    title: "3. Pricing, Escrow & Handover",
    body: "Upfront offers, escrow payments, wallets, and payouts are managed on the platform. Pickups and deliveries require 4-digit handover PIN verification and photo proof.",
  },
  {
    title: "4. Prohibited Items & Acceptable Use",
    body: "Do not ship illegal, dangerous, or restricted items, bypass verification checks, or misuse the platform.",
  },
  {
    title: "5. Disputes, Suspension & Governing Law",
    body: "Accounts may be suspended for fraud, safety risks, or lapsed verification. These Terms are governed by the laws of the Federal Republic of Nigeria. Legal contact: legal@senddly.com.",
  },
];

type AuthMode =
  | "signin"
  | "signup"
  | "verify-otp"
  | "forgot-email"
  | "forgot-otp"
  | "reset-password";

interface PendingTermsContext {
  email: string;
  authMeta?: Record<string, unknown>;
  signupPayload: PendingSignupData | null;
}

function hasAcceptedTerms(authMeta?: Record<string, unknown>): boolean {
  const raw = authMeta?.terms_accepted_at;
  return typeof raw === "string" && raw.trim().length > 0;
}

function getMetaString(
  meta: Record<string, unknown> | undefined,
  key: string
): string {
  const val = meta?.[key];
  return typeof val === "string" ? val : "";
}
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
  const recoveryOtpInputRef = useRef<ComponentRef<typeof TextInput>>(null);

  const [mode, setMode] = useState<AuthMode>("signin");
  const [recoveryEmail, setRecoveryEmail] = useState("");
  const [recoveryOtp, setRecoveryOtp] = useState("");
  const [recoveryVerified, setRecoveryVerified] = useState(false);
  const [recoveryCooldown, setRecoveryCooldown] = useState(0);
  const [recoveryResending, setRecoveryResending] = useState(false);
  const [newPassword, setNewPassword] = useState("");
  const [confirmNewPassword, setConfirmNewPassword] = useState("");
  const [showNewPassword, setShowNewPassword] = useState(false);
  const [showConfirmNewPassword, setShowConfirmNewPassword] = useState(false);
  const [termsModalOpen, setTermsModalOpen] = useState(false);
  const [termsChecked, setTermsChecked] = useState(false);
  const [termsSaving, setTermsSaving] = useState(false);
  const [pendingTerms, setPendingTerms] = useState<PendingTermsContext | null>(
    null
  );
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

  useEffect(() => {
    if (recoveryCooldown <= 0) return;
    const timer = setInterval(() => {
      setRecoveryCooldown((prev) => (prev > 1 ? prev - 1 : 0));
    }, 1000);
    return () => clearInterval(timer);
  }, [recoveryCooldown]);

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
    authMeta?: Record<string, unknown>,
    signupOverride?: PendingSignupData | null
  ): Promise<boolean> => {
    let user: UserProfile | null = await fetchMe();
    const metaPhone = getMetaString(authMeta, "phone_number");

    if (!user && signupOverride) {
      await api.post("/auth/bootstrap", signupOverride);
      user = await fetchMe();
    } else if (!user && metaPhone) {
      const metaFullRaw = getMetaString(authMeta, "full_name");
      const fallbackParts = metaFullRaw
        .trim()
        .split(/\s+/)
        .filter(Boolean);
      const metaFirst =
        getMetaString(authMeta, "first_name").trim() || fallbackParts[0] || "";
      const metaLast =
        getMetaString(authMeta, "last_name").trim() ||
        fallbackParts.slice(1).join(" ") ||
        "";
      const metaFull =
        metaFullRaw.trim() ||
        `${metaFirst} ${metaLast}`.trim() ||
        targetEmail.split("@")[0];

      await api.post("/auth/bootstrap", {
        phoneNumber: metaPhone,
        firstName: metaFirst || undefined,
        lastName: metaLast || undefined,
        fullName: metaFull,
        email: targetEmail,
        role: normalizeBootstrapRole(authMeta?.role),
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

        const signupMeta = (data.user?.user_metadata ??
          data.session.user?.user_metadata) as
          | Record<string, unknown>
          | undefined;
        if (!hasAcceptedTerms(signupMeta)) {
          setPendingTerms({
            email: cleanEmail,
            authMeta: signupMeta,
            signupPayload,
          });
          setTermsChecked(false);
          setTermsModalOpen(true);
          return;
        }

        await api.post("/auth/bootstrap", signupPayload);
        authMeta = signupMeta as Record<string, string> | undefined;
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

      const authMeta = (data.user?.user_metadata ??
        data.session.user?.user_metadata) as
        | Record<string, unknown>
        | undefined;
      if (!hasAcceptedTerms(authMeta)) {
        setPendingTerms({
          email: targetEmail,
          authMeta,
          signupPayload: pendingSignup,
        });
        setTermsChecked(false);
        setTermsModalOpen(true);
        return;
      }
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

  const openLegalUrl = async (url: string, label: string) => {
    try {
      await Linking.openURL(url);
    } catch {
      toast.info(label, url);
    }
  };

  const handleAcceptTerms = async () => {
    if (!termsChecked || !pendingTerms || termsSaving) return;
    setTermsSaving(true);
    try {
      const acceptedAt = new Date().toISOString();
      const { data, error } = await supabase.auth.updateUser({
        data: {
          terms_accepted_at: acceptedAt,
          terms_version: TERMS_VERSION,
        },
      });
      if (error) throw error;

      const updatedMeta = (data.user?.user_metadata ?? {
        ...(pendingTerms.authMeta ?? {}),
        terms_accepted_at: acceptedAt,
        terms_version: TERMS_VERSION,
      }) as Record<string, unknown>;

      const ok = await bootstrapAndRoute(
        pendingTerms.email,
        updatedMeta,
        pendingTerms.signupPayload
      );
      if (ok) {
        setTermsModalOpen(false);
        setPendingTerms(null);
        setTermsChecked(false);
      }
    } catch (err: unknown) {
      const message =
        err instanceof Error
          ? err.message
          : "Could not save your acceptance. Please try again.";
      toast.error("Please try again", message);
    } finally {
      setTermsSaving(false);
    }
  };

  const handleDeclineTerms = async () => {
    if (termsSaving) return;
    setTermsModalOpen(false);
    setPendingTerms(null);
    setTermsChecked(false);
    await supabase.auth.signOut({ scope: "local" }).catch(() => {});
    setMode("signin");
  };

  const handleOpenForgotPassword = () => {
    setRecoveryEmail(email.trim().toLowerCase());
    setRecoveryOtp("");
    setRecoveryVerified(false);
    setNewPassword("");
    setConfirmNewPassword("");
    setShowNewPassword(false);
    setShowConfirmNewPassword(false);
    setMode("forgot-email");
  };

  const handleRecoveryOtpChange = (text: string) => {
    setRecoveryOtp(text.replace(/\D/g, "").slice(0, OTP_LENGTH));
  };

  const handleRequestRecoveryOtp = async () => {
    const cleanEmail = recoveryEmail.trim().toLowerCase();
    if (!cleanEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
      toast.warning(
        "Check email",
        "Enter the valid email address linked to your account."
      );
      return;
    }

    setLoading(true);
    try {
      const { error } = await supabase.auth.resetPasswordForEmail(cleanEmail);
      if (error) {
        const status = (error as { status?: number }).status;
        const msg = error.message.toLowerCase();
        if (status === 429 || msg.includes("rate limit") || msg.includes("seconds")) {
          toast.warning("Please wait", error.message);
          return;
        }
        toast.error(
          "Could not send code",
          error.message || "Could not send a password reset code right now."
        );
        return;
      }

      setRecoveryEmail(cleanEmail);
      setRecoveryOtp("");
      setRecoveryVerified(false);
      setRecoveryCooldown(RESEND_COOLDOWN_SECONDS);
      setMode("forgot-otp");
      toast.success(
        "Reset code sent",
        `If an account exists for ${cleanEmail}, check your inbox for a ${OTP_LENGTH}-digit code.`
      );
      setTimeout(() => recoveryOtpInputRef.current?.focus(), 250);
    } catch (err: unknown) {
      const message =
        err instanceof Error
          ? err.message
          : "Could not send a password reset code right now.";
      toast.error("Request failed", message);
    } finally {
      setLoading(false);
    }
  };

  const handleVerifyRecoveryOtp = async () => {
    const cleanEmail = recoveryEmail.trim().toLowerCase();
    const cleanOtp = recoveryOtp.trim();
    if (cleanOtp.length !== OTP_LENGTH) {
      toast.warning(
        "Enter reset code",
        `Type the ${OTP_LENGTH}-digit code sent to ${cleanEmail}.`
      );
      recoveryOtpInputRef.current?.focus();
      return;
    }

    setLoading(true);
    try {
      const { data, error } = await supabase.auth.verifyOtp({
        email: cleanEmail,
        token: cleanOtp,
        type: "recovery",
      });
      if (error) throw error;
      if (!data.session) {
        throw new Error(
          "Could not start recovery session. Please request a new code."
        );
      }

      setRecoveryVerified(true);
      setRecoveryOtp("");
      setNewPassword("");
      setConfirmNewPassword("");
      setMode("reset-password");
      toast.success("Code verified", "Choose a new password for your account.");
    } catch (err: unknown) {
      const message =
        err instanceof Error
          ? err.message
          : "That reset code is invalid or expired. Please try again.";
      toast.error("Verification failed", message);
    } finally {
      setLoading(false);
    }
  };

  const handleResendRecoveryOtp = async () => {
    if (recoveryCooldown > 0 || recoveryResending) return;
    const cleanEmail = recoveryEmail.trim().toLowerCase();
    if (!cleanEmail) return;

    setRecoveryResending(true);
    try {
      const { error } = await supabase.auth.resetPasswordForEmail(cleanEmail);
      if (error) {
        const status = (error as { status?: number }).status;
        const msg = error.message.toLowerCase();
        if (status === 429 || msg.includes("rate limit") || msg.includes("seconds")) {
          toast.warning("Please wait", error.message);
          return;
        }
        toast.error(
          "Could not send code",
          error.message || "Could not send a password reset code right now."
        );
        return;
      }

      setRecoveryOtp("");
      setRecoveryCooldown(RESEND_COOLDOWN_SECONDS);
      toast.success(
        "New code sent",
        `If an account exists for ${cleanEmail}, a fresh ${OTP_LENGTH}-digit code is on its way.`
      );
      recoveryOtpInputRef.current?.focus();
    } catch (err: unknown) {
      const message =
        err instanceof Error
          ? err.message
          : "Could not resend reset code right now.";
      toast.error("Resend failed", message);
    } finally {
      setRecoveryResending(false);
    }
  };

  const handleUpdatePassword = async () => {
    if (!recoveryVerified) {
      setMode("forgot-email");
      return;
    }
    if (newPassword.length < RECOVERY_MIN_PASSWORD_LENGTH) {
      toast.warning(
        "Password too short",
        `Use at least ${RECOVERY_MIN_PASSWORD_LENGTH} characters for your new password.`
      );
      return;
    }
    if (newPassword !== confirmNewPassword) {
      toast.warning(
        "Passwords do not match",
        "Make sure both new password fields are identical."
      );
      return;
    }

    setLoading(true);
    try {
      const { data, error } = await supabase.auth.updateUser({
        password: newPassword,
      });
      if (error) throw error;

      await supabase.auth.signOut({ scope: "others" }).catch(() => {});

      const targetEmail =
        recoveryEmail.trim().toLowerCase() || data.user?.email || "";
      const authMeta = data.user?.user_metadata as
        | Record<string, unknown>
        | undefined;

      setEmail(targetEmail);
      setPassword("");
      setNewPassword("");
      setConfirmNewPassword("");
      setRecoveryVerified(false);
      setRecoveryOtp("");

      toast.success("Password updated", "Your account password has been changed.");

      const routed = await bootstrapAndRoute(targetEmail, authMeta, null);
      if (!routed) {
        await supabase.auth.signOut({ scope: "local" }).catch(() => {});
        setMode("signin");
      }
    } catch (err: unknown) {
      const message =
        err instanceof Error
          ? err.message
          : "Could not update your password. Please try again.";
      toast.error("Update failed", message);
    } finally {
      setLoading(false);
    }
  };

  const handleBack = () => {
    if (mode === "verify-otp") {
      setOtpCode("");
      setMode(pendingSignup ? "signup" : "signin");
      return;
    }
    if (mode === "forgot-email") {
      setMode("signin");
      return;
    }
    if (mode === "forgot-otp") {
      setRecoveryOtp("");
      setMode("forgot-email");
      return;
    }
    if (mode === "reset-password") {
      setNewPassword("");
      setConfirmNewPassword("");
      setRecoveryVerified(false);
      void supabase.auth.signOut({ scope: "local" }).catch(() => {});
      setMode("signin");
      return;
    }
    router.back();
  };

  const termsModal = (
    <Modal
      visible={termsModalOpen}
      transparent
      animationType="fade"
      statusBarTranslucent
      onRequestClose={() => {}}
    >
      <View style={styles.modalBackdrop}>
        <View style={styles.modalCard}>
          <View style={styles.modalHeader}>
            <View style={styles.modalIconWrap}>
              <ShieldCheck size={20} color="#059669" strokeWidth={2.2} />
            </View>
            <View style={{ flex: 1 }}>
              <Text style={styles.modalTitle}>Terms & Conditions</Text>
              <Text style={styles.modalSubtitle}>
                Please review and accept before continuing to Senddly.
              </Text>
            </View>
          </View>

          <ScrollView
            style={styles.modalScroll}
            contentContainerStyle={styles.modalScrollContent}
            showsVerticalScrollIndicator
          >
            {TERMS_HIGHLIGHTS.map((section) => (
              <View key={section.title} style={styles.termItem}>
                <Text style={styles.termTitle}>{section.title}</Text>
                <Text style={styles.termBody}>{section.body}</Text>
              </View>
            ))}

            <View style={styles.legalLinksRow}>
              <Pressable
                hitSlop={6}
                onPress={() => void openLegalUrl(TERMS_URL, "Terms of Service")}
              >
                <Text style={styles.legalLink}>Full Terms of Service</Text>
              </Pressable>
              <Text style={styles.legalDot}>·</Text>
              <Pressable
                hitSlop={6}
                onPress={() => void openLegalUrl(PRIVACY_URL, "Privacy Policy")}
              >
                <Text style={styles.legalLink}>Privacy Policy</Text>
              </Pressable>
            </View>
          </ScrollView>

          <Pressable
            accessibilityRole="checkbox"
            accessibilityState={{ checked: termsChecked }}
            onPress={() => setTermsChecked((prev) => !prev)}
            style={styles.checkboxRow}
          >
            <View
              style={[
                styles.checkboxBox,
                termsChecked && styles.checkboxBoxChecked,
              ]}
            >
              {termsChecked ? (
                <Check size={14} color="#FFFFFF" strokeWidth={3} />
              ) : null}
            </View>
            <Text style={styles.checkboxLabel}>
              I have read and agree to Senddly&apos;s Terms of Service and Privacy Policy.
            </Text>
          </Pressable>

          <Button
            label="Accept & continue"
            loading={termsSaving}
            disabled={!termsChecked || termsSaving}
            onPress={() => void handleAcceptTerms()}
            rightIcon={<ArrowRight size={18} color="#FFFFFF" strokeWidth={2.2} />}
          />

          <Pressable
            disabled={termsSaving}
            onPress={() => void handleDeclineTerms()}
            hitSlop={8}
            style={styles.declineBtn}
          >
            <Text style={styles.declineText}>Cancel and sign out</Text>
          </Pressable>
        </View>
      </View>
    </Modal>
  );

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

  if (mode === "forgot-email") {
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
                Reset your password
              </Text>
              <Text className="font-sans text-[15px] text-slate-secondary leading-6">
                Enter the email address linked to your Senddly account and we will send you a {OTP_LENGTH}-digit reset code.
              </Text>
            </Animated.View>

            <Animated.View
              entering={FadeInDown.duration(400).delay(80)}
              className="gap-2 mb-6"
            >
              <Text className="font-medium text-sm text-obsidian">
                Email address
              </Text>
              <TextInput
                value={recoveryEmail}
                onChangeText={setRecoveryEmail}
                placeholder="you@example.com"
                placeholderTextColor="#94A3B8"
                keyboardType="email-address"
                autoCapitalize="none"
                autoCorrect={false}
                autoComplete="email"
                textContentType="emailAddress"
                returnKeyType="send"
                onSubmitEditing={() => void handleRequestRecoveryOtp()}
                className="h-12 px-4 rounded-xl bg-surface-subtle border border-surface-border font-sans text-[15px] text-obsidian"
              />
            </Animated.View>

            <Button
              label="Send reset code"
              loading={loading}
              onPress={() => void handleRequestRecoveryOtp()}
              rightIcon={<ArrowRight size={18} color="#FFFFFF" strokeWidth={2.2} />}
            />

            <Pressable onPress={handleBack} hitSlop={8} className="self-center mt-6">
              <Text className="font-medium text-sm text-slate-secondary">
                Back to sign in
              </Text>
            </Pressable>
          </ScrollView>
        </KeyboardAvoidingView>
      </SafeAreaView>
    );
  }

  if (mode === "forgot-otp") {
    const digits = Array.from({ length: OTP_LENGTH }, (_, i) => recoveryOtp[i] ?? "");
    const activeIndex = Math.min(recoveryOtp.length, OTP_LENGTH - 1);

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
                Enter reset code
              </Text>
              <Text className="font-sans text-[15px] text-slate-secondary leading-6">
                Type the {OTP_LENGTH}-digit code sent to{" "}
                <Text className="font-semibold text-obsidian">
                  {recoveryEmail}
                </Text>
                .
              </Text>
            </Animated.View>

            <Animated.View
              entering={FadeInDown.duration(400).delay(80)}
              className="mb-6"
            >
              <Pressable
                onPress={() => recoveryOtpInputRef.current?.focus()}
                className="relative"
              >
                <View className="flex-row justify-between gap-2">
                  {digits.map((digit, index) => {
                    const isFocused = index === activeIndex && recoveryOtp.length < OTP_LENGTH;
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
                  ref={recoveryOtpInputRef}
                  value={recoveryOtp}
                  onChangeText={handleRecoveryOtpChange}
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
                You can paste the full {OTP_LENGTH}-digit code from your email. Check spam if it does not arrive within a minute.
              </Text>
            </Animated.View>

            <Button
              label="Verify code"
              loading={loading}
              onPress={() => void handleVerifyRecoveryOtp()}
              rightIcon={<ArrowRight size={18} color="#FFFFFF" strokeWidth={2.2} />}
            />

            <View className="flex-row items-center justify-between mt-6 pt-4 border-t border-surface-border">
              <Pressable onPress={handleBack} hitSlop={8}>
                <Text className="font-medium text-sm text-slate-secondary">
                  Change email
                </Text>
              </Pressable>

              <Pressable
                onPress={() => void handleResendRecoveryOtp()}
                disabled={recoveryCooldown > 0 || recoveryResending}
                hitSlop={8}
                className="flex-row items-center gap-1.5"
              >
                <RefreshCw
                  size={14}
                  color={recoveryCooldown > 0 || recoveryResending ? "#94A3B8" : "#0B0F19"}
                />
                <Text
                  className={`font-semibold text-sm ${
                    recoveryCooldown > 0 || recoveryResending
                      ? "text-slate-secondary"
                      : "text-obsidian"
                  }`}
                >
                  {recoveryResending
                    ? "Sending..."
                    : recoveryCooldown > 0
                    ? `Resend in ${recoveryCooldown}s`
                    : "Resend code"}
                </Text>
              </Pressable>
            </View>
          </ScrollView>
        </KeyboardAvoidingView>
      </SafeAreaView>
    );
  }

  if (mode === "reset-password") {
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
              <Text className="font-bold text-3xl tracking-tight text-obsidian">
                Create new password
              </Text>
              <Text className="font-sans text-[15px] text-slate-secondary leading-6">
                Choose a new password with at least {RECOVERY_MIN_PASSWORD_LENGTH} characters.
              </Text>
            </Animated.View>

            <Animated.View
              entering={FadeInDown.duration(400).delay(80)}
              className="gap-4 mb-6"
            >
              <View className="gap-2">
                <Text className="font-medium text-sm text-obsidian">
                  New password
                </Text>
                <View className="flex-row items-center h-12 px-4 rounded-xl bg-surface-subtle border border-surface-border">
                  <TextInput
                    value={newPassword}
                    onChangeText={setNewPassword}
                    placeholder="Enter new password"
                    placeholderTextColor="#94A3B8"
                    secureTextEntry={!showNewPassword}
                    autoCapitalize="none"
                    autoCorrect={false}
                    textContentType="newPassword"
                    className="flex-1 font-sans text-[15px] text-obsidian"
                  />
                  <Pressable
                    onPress={() => setShowNewPassword((prev) => !prev)}
                    hitSlop={8}
                  >
                    <Text className="font-semibold text-xs text-slate-secondary">
                      {showNewPassword ? "Hide" : "Show"}
                    </Text>
                  </Pressable>
                </View>
              </View>

              <View className="gap-2">
                <Text className="font-medium text-sm text-obsidian">
                  Confirm new password
                </Text>
                <View className="flex-row items-center h-12 px-4 rounded-xl bg-surface-subtle border border-surface-border">
                  <TextInput
                    value={confirmNewPassword}
                    onChangeText={setConfirmNewPassword}
                    placeholder="Re-enter new password"
                    placeholderTextColor="#94A3B8"
                    secureTextEntry={!showConfirmNewPassword}
                    autoCapitalize="none"
                    autoCorrect={false}
                    textContentType="newPassword"
                    returnKeyType="done"
                    onSubmitEditing={() => void handleUpdatePassword()}
                    className="flex-1 font-sans text-[15px] text-obsidian"
                  />
                  <Pressable
                    onPress={() => setShowConfirmNewPassword((prev) => !prev)}
                    hitSlop={8}
                  >
                    <Text className="font-semibold text-xs text-slate-secondary">
                      {showConfirmNewPassword ? "Hide" : "Show"}
                    </Text>
                  </Pressable>
                </View>
              </View>
            </Animated.View>

            <Button
              label="Save new password"
              loading={loading}
              onPress={() => void handleUpdatePassword()}
              rightIcon={<ArrowRight size={18} color="#FFFFFF" strokeWidth={2.2} />}
            />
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
              <View className="flex-row items-center justify-between mb-2">
                <Text className="font-medium text-sm text-obsidian">
                  Password
                </Text>
                {mode === "signin" ? (
                  <Pressable onPress={handleOpenForgotPassword} hitSlop={8}>
                    <Text className="font-semibold text-xs text-emerald-700">
                      Forgot password?
                    </Text>
                  </Pressable>
                ) : null}
              </View>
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
      {termsModal}
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  modalBackdrop: {
    flex: 1,
    backgroundColor: "rgba(11, 15, 25, 0.58)",
    justifyContent: "center",
    alignItems: "center",
    paddingHorizontal: 20,
    paddingVertical: 28,
  },
  modalCard: {
    width: "100%",
    maxWidth: 420,
    maxHeight: "84%",
    backgroundColor: "#FFFFFF",
    borderRadius: 22,
    borderWidth: 1,
    borderColor: "#E5E7EB",
    padding: 20,
    elevation: 16,
  },
  modalHeader: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    marginBottom: 14,
  },
  modalIconWrap: {
    width: 40,
    height: 40,
    borderRadius: 12,
    backgroundColor: "#ECFDF5",
    borderWidth: 1,
    borderColor: "#A7F3D0",
    alignItems: "center",
    justifyContent: "center",
  },
  modalTitle: {
    fontSize: 18,
    fontWeight: "700",
    color: "#0B0F19",
    letterSpacing: -0.3,
  },
  modalSubtitle: {
    fontSize: 12.5,
    lineHeight: 17,
    color: "#64748B",
    marginTop: 2,
  },
  modalScroll: {
    maxHeight: 240,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: "#E2E8F0",
    backgroundColor: "#F8FAFC",
    marginBottom: 14,
  },
  modalScrollContent: {
    padding: 14,
    gap: 12,
  },
  termItem: {
    gap: 3,
  },
  termTitle: {
    fontSize: 12.5,
    fontWeight: "700",
    color: "#0B0F19",
  },
  termBody: {
    fontSize: 12,
    lineHeight: 17,
    color: "#475569",
  },
  legalLinksRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    paddingTop: 6,
    borderTopWidth: 1,
    borderTopColor: "#E2E8F0",
  },
  legalLink: {
    fontSize: 12,
    fontWeight: "600",
    color: "#059669",
    textDecorationLine: "underline",
  },
  legalDot: {
    fontSize: 12,
    color: "#94A3B8",
  },
  checkboxRow: {
    flexDirection: "row",
    alignItems: "flex-start",
    gap: 10,
    marginBottom: 16,
  },
  checkboxBox: {
    width: 21,
    height: 21,
    borderRadius: 6,
    borderWidth: 1.8,
    borderColor: "#CBD5E1",
    backgroundColor: "#FFFFFF",
    alignItems: "center",
    justifyContent: "center",
    marginTop: 1,
  },
  checkboxBoxChecked: {
    borderColor: "#0B0F19",
    backgroundColor: "#0B0F19",
  },
  checkboxLabel: {
    flex: 1,
    fontSize: 12.5,
    lineHeight: 18,
    color: "#334155",
    fontWeight: "500",
  },
  declineBtn: {
    alignItems: "center",
    marginTop: 12,
    paddingVertical: 4,
  },
  declineText: {
    fontSize: 12.5,
    fontWeight: "600",
    color: "#64748B",
  },
});
