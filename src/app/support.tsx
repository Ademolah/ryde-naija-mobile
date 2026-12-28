import { useMemo, useState } from "react";
import {
  KeyboardAvoidingView,
  Platform,
  Pressable,
  ScrollView,
  Share,
  StyleSheet,
  Text,
  TextInput,
  View,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { router, useLocalSearchParams } from "expo-router";
import Constants from "expo-constants";
import * as Haptics from "expo-haptics";
import {
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ChevronUp,
  Clock,
  ExternalLink,
  Mail,
  MessageCircle,
  Phone,
  Search,
  Share2,
  ShieldAlert,
  X,
} from "lucide-react-native";
import {
  SUPPORT_CONFIG,
  openExternalUrl,
} from "@/components/settings/SettingsPrimitives";
import { toast } from "@/lib/feedback";
import {
  SUPPORT_CATEGORIES,
  SUPPORT_FAQS,
  buildAccountRef,
  buildSupportMailtoUrl,
  buildSupportMessage,
  buildWhatsAppUrl,
  getSupportCategory,
  isValidSupportCategory,
  type SupportCategoryId,
  type SupportFaqAudience,
} from "@/lib/support";
import { useAuthStore } from "@/store/auth.store";

function firstParam(val?: string | string[]): string {
  if (Array.isArray(val)) return val[0] ?? "";
  return val ?? "";
}

function triggerHaptic() {
  void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => {});
}

export default function SupportScreen() {
  const user = useAuthStore((s) => s.user);
  const params = useLocalSearchParams<{
    category?: string | string[];
    trackingCode?: string | string[];
    note?: string | string[];
  }>();

  const rawCategory = firstParam(params.category).toLowerCase();
  const initialCategory: SupportCategoryId = isValidSupportCategory(rawCategory)
    ? rawCategory
    : firstParam(params.trackingCode).trim()
      ? "delivery"
      : "other";

  const isSupplyRole =
    user?.role === "RIDER" || user?.role === "FLEET_OWNER";
  const initialAudience: SupportFaqAudience = isSupplyRole ? "rider" : "sender";

  const [selectedCategory, setSelectedCategory] =
    useState<SupportCategoryId>(initialCategory);
  const [trackingCode, setTrackingCode] = useState(
    firstParam(params.trackingCode).trim().toUpperCase()
  );
  const [note, setNote] = useState(firstParam(params.note).trim());
  const [faqQuery, setFaqQuery] = useState("");
  const [faqAudience, setFaqAudience] =
    useState<SupportFaqAudience>(initialAudience);
  const [expandedFaqId, setExpandedFaqId] = useState<string | null>(
    isSupplyRole ? "rider-withdraw" : "sender-pins"
  );

  const accountRef = useMemo(() => buildAccountRef(user?.id), [user?.id]);
  const activeCategoryObj = useMemo(
    () => getSupportCategory(selectedCategory),
    [selectedCategory]
  );
  const appVersion = Constants.expoConfig?.version ?? "1.0.0";

  const filteredFaqs = useMemo(() => {
    const q = faqQuery.trim().toLowerCase();
    return SUPPORT_FAQS.filter((item) => {
      const matchesAudience =
        faqAudience === "all" ||
        item.audience === "all" ||
        item.audience === faqAudience;
      if (!matchesAudience) return false;
      if (!q) return true;
      return (
        item.question.toLowerCase().includes(q) ||
        item.answer.toLowerCase().includes(q)
      );
    });
  }, [faqAudience, faqQuery]);

  const handleBack = () => {
    triggerHaptic();
    if (router.canGoBack()) {
      router.back();
      return;
    }
    router.replace("/");
  };

  const handleShareSupportInfo = async (includeDraft: boolean) => {
    triggerHaptic();
    const message = includeDraft
      ? buildSupportMessage({
          user,
          category: selectedCategory,
          trackingCode,
          note,
        })
      : [
          "Senddly 24/7 Support",
          `Account ref: ${accountRef}`,
          `WhatsApp / Call: ${SUPPORT_CONFIG.displayPhone}`,
          `Email: ${SUPPORT_CONFIG.email}`,
        ].join("\n");

    try {
      await Share.share({ message });
    } catch {
      toast.info("Account ref", `${accountRef} · ${SUPPORT_CONFIG.displayPhone}`);
    }
  };

  const openWhatsApp = (overrideCategory?: SupportCategoryId) => {
    triggerHaptic();
    const text = buildSupportMessage({
      user,
      category: overrideCategory ?? selectedCategory,
      trackingCode,
      note,
    });
    void openExternalUrl(buildWhatsAppUrl(text), () =>
      toast.info(
        "WhatsApp unavailable",
        `Reach us at ${SUPPORT_CONFIG.displayPhone} (24/7).`
      )
    );
  };

  const openEmail = (overrideCategory?: SupportCategoryId) => {
    triggerHaptic();
    const url = buildSupportMailtoUrl({
      user,
      category: overrideCategory ?? selectedCategory,
      trackingCode,
      note,
    });
    void openExternalUrl(url, () =>
      toast.info("Email support", SUPPORT_CONFIG.email)
    );
  };

  const openCall = () => {
    triggerHaptic();
    void openExternalUrl(`tel:${SUPPORT_CONFIG.phone}`, () =>
      toast.info("Call support", SUPPORT_CONFIG.displayPhone)
    );
  };

  const toggleFaq = (id: string) => {
    triggerHaptic();
    setExpandedFaqId((prev) => (prev === id ? null : id));
  };

  return (
    <SafeAreaView style={styles.safeArea} edges={["top", "bottom"]}>
      <KeyboardAvoidingView
        style={styles.flex}
        behavior={Platform.OS === "ios" ? "padding" : undefined}
      >
        {/* Top Bar */}
        <View style={styles.header}>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Go back"
            onPress={handleBack}
            style={({ pressed }) => [
              styles.headerIconBtn,
              pressed && styles.pressed,
            ]}
          >
            <ChevronLeft size={22} color="#0B0F19" strokeWidth={2} />
          </Pressable>
          <Text style={styles.headerTitle}>Help & Support</Text>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Share support reference"
            onPress={() => void handleShareSupportInfo(false)}
            style={({ pressed }) => [
              styles.headerIconBtn,
              pressed && styles.pressed,
            ]}
          >
            <Share2 size={18} color="#0B0F19" strokeWidth={2} />
          </Pressable>
        </View>

        <ScrollView
          style={styles.flex}
          contentContainerStyle={styles.scrollContent}
          keyboardShouldPersistTaps="handled"
          showsVerticalScrollIndicator={false}
        >
          {/* Availability Hero Card */}
          <View style={styles.heroCard}>
            <View style={styles.heroTopRow}>
              <View style={styles.liveBadge}>
                <View style={styles.liveDot} />
                <Text style={styles.liveBadgeText}>24/7 Live Support</Text>
              </View>
              <Pressable
                onPress={() => void handleShareSupportInfo(false)}
                style={({ pressed }) => [
                  styles.refPill,
                  pressed && styles.pressed,
                ]}
              >
                <Text style={styles.refPillLabel}>Ref</Text>
                <Text style={styles.refPillValue}>{accountRef}</Text>
              </Pressable>
            </View>

            <Text style={styles.heroTitle}>How can we help you today?</Text>
            <Text style={styles.heroSubtitle}>
              Real support around the clock. Reach us on WhatsApp for the
              fastest help with deliveries, payments, or payouts.
            </Text>

            <View style={styles.hoursRow}>
              <Clock size={14} color="#6B7280" strokeWidth={2} />
              <Text style={styles.hoursText}>
                {SUPPORT_CONFIG.responseTimeLabel}
              </Text>
            </View>

            {/* Quick Contact Channels */}
            <View style={styles.channelRow}>
              <Pressable
                accessibilityRole="button"
                onPress={() => openWhatsApp()}
                style={({ pressed }) => [
                  styles.channelBtn,
                  styles.channelBtnPrimary,
                  pressed && styles.pressed,
                ]}
              >
                <MessageCircle size={18} color="#FFFFFF" strokeWidth={2} />
                <Text style={styles.channelBtnPrimaryText}>WhatsApp</Text>
              </Pressable>

              <Pressable
                accessibilityRole="button"
                onPress={() => openEmail()}
                style={({ pressed }) => [
                  styles.channelBtn,
                  styles.channelBtnSecondary,
                  pressed && styles.pressed,
                ]}
              >
                <Mail size={18} color="#0B0F19" strokeWidth={1.9} />
                <Text style={styles.channelBtnSecondaryText}>Email</Text>
              </Pressable>

              <Pressable
                accessibilityRole="button"
                onPress={openCall}
                style={({ pressed }) => [
                  styles.channelBtn,
                  styles.channelBtnSecondary,
                  pressed && styles.pressed,
                ]}
              >
                <Phone size={18} color="#0B0F19" strokeWidth={1.9} />
                <Text style={styles.channelBtnSecondaryText}>Call</Text>
              </Pressable>
            </View>
          </View>

          {/* Urgent Safety / Live Trip Callout */}
          <View style={styles.urgentCard}>
            <View style={styles.urgentIconWrap}>
              <ShieldAlert size={19} color="#B45309" strokeWidth={2} />
            </View>
            <View style={styles.urgentBody}>
              <Text style={styles.urgentTitle}>
                Active trip issue or safety concern?
              </Text>
              <Text style={styles.urgentSubtitle}>
                Skip typing and speak with our 24/7 response team right away.
              </Text>
              <View style={styles.urgentActions}>
                <Pressable
                  onPress={openCall}
                  style={({ pressed }) => [
                    styles.urgentActionBtn,
                    styles.urgentActionDark,
                    pressed && styles.pressed,
                  ]}
                >
                  <Text style={styles.urgentActionDarkText}>Call 24/7</Text>
                </Pressable>
                <Pressable
                  onPress={() => {
                    setSelectedCategory("safety");
                    openWhatsApp("safety");
                  }}
                  style={({ pressed }) => [
                    styles.urgentActionBtn,
                    styles.urgentActionLight,
                    pressed && styles.pressed,
                  ]}
                >
                  <Text style={styles.urgentActionLightText}>
                    WhatsApp urgent
                  </Text>
                </Pressable>
              </View>
            </View>
          </View>

          {/* Issue Context Builder */}
          <Text style={styles.sectionLabel}>MESSAGE WITH CONTEXT</Text>
          <View style={styles.card}>
            <Text style={styles.fieldLabel}>What do you need help with?</Text>
            <View style={styles.chipGrid}>
              {SUPPORT_CATEGORIES.map((cat) => {
                const active = cat.id === selectedCategory;
                return (
                  <Pressable
                    key={cat.id}
                    onPress={() => {
                      triggerHaptic();
                      setSelectedCategory(cat.id);
                    }}
                    style={({ pressed }) => [
                      styles.chip,
                      active && styles.chipActive,
                      pressed && styles.pressed,
                    ]}
                  >
                    <Text
                      style={[
                        styles.chipText,
                        active && styles.chipTextActive,
                      ]}
                    >
                      {cat.label}
                    </Text>
                  </Pressable>
                );
              })}
            </View>

            <Text style={[styles.fieldLabel, { marginTop: 14 }]}>
              Tracking code (optional)
            </Text>
            <TextInput
              value={trackingCode}
              onChangeText={(text) => setTrackingCode(text.toUpperCase())}
              placeholder="e.g. SND-48219"
              placeholderTextColor="#9CA3AF"
              autoCapitalize="characters"
              autoCorrect={false}
              style={styles.input}
            />

            <Text style={[styles.fieldLabel, { marginTop: 12 }]}>
              Short description (optional)
            </Text>
            <TextInput
              value={note}
              onChangeText={setNote}
              placeholder={activeCategoryObj.placeholder}
              placeholderTextColor="#9CA3AF"
              multiline
              textAlignVertical="top"
              style={[styles.input, styles.textArea]}
            />

            <Text style={styles.privacyHint}>
              We attach your name, role, phone, Account Ref ({accountRef}), and
              topic automatically. Never your NIN, BVN, or bank account number.
            </Text>

            <View style={styles.composeActions}>
              <Pressable
                onPress={() => openWhatsApp()}
                style={({ pressed }) => [
                  styles.composeBtn,
                  styles.composeBtnPrimary,
                  pressed && styles.pressed,
                ]}
              >
                <MessageCircle size={17} color="#FFFFFF" strokeWidth={2} />
                <Text style={styles.composeBtnPrimaryText}>
                  Send on WhatsApp
                </Text>
              </Pressable>

              <Pressable
                onPress={() => openEmail()}
                style={({ pressed }) => [
                  styles.composeBtn,
                  styles.composeBtnSecondary,
                  pressed && styles.pressed,
                ]}
              >
                <Mail size={17} color="#0B0F19" strokeWidth={1.9} />
                <Text style={styles.composeBtnSecondaryText}>
                  Send via Email
                </Text>
              </Pressable>
            </View>

            <Pressable
              onPress={() => void handleShareSupportInfo(true)}
              style={({ pressed }) => [
                styles.shareDraftLink,
                pressed && styles.pressed,
              ]}
            >
              <Share2 size={14} color="#4B5563" strokeWidth={2} />
              <Text style={styles.shareDraftText}>
                Share / copy pre-filled message
              </Text>
            </Pressable>
          </View>

          {/* Searchable Role-Aware FAQs */}
          <Text style={styles.sectionLabel}>FREQUENTLY ASKED QUESTIONS</Text>
          <View style={styles.card}>
            <View style={styles.searchWrap}>
              <Search size={16} color="#9CA3AF" strokeWidth={2} />
              <TextInput
                value={faqQuery}
                onChangeText={setFaqQuery}
                placeholder="Search payouts, PIN, refunds..."
                placeholderTextColor="#9CA3AF"
                style={styles.searchInput}
                autoCorrect={false}
              />
              {faqQuery.length > 0 ? (
                <Pressable
                  accessibilityLabel="Clear search"
                  onPress={() => setFaqQuery("")}
                  hitSlop={8}
                >
                  <X size={16} color="#6B7280" strokeWidth={2} />
                </Pressable>
              ) : null}
            </View>

            <View style={styles.segmentRow}>
              {(
                [
                  { id: "sender", label: "Senders" },
                  { id: "rider", label: "Riders" },
                  { id: "all", label: "All" },
                ] as const
              ).map((tab) => {
                const active = faqAudience === tab.id;
                return (
                  <Pressable
                    key={tab.id}
                    onPress={() => {
                      triggerHaptic();
                      setFaqAudience(tab.id);
                    }}
                    style={[
                      styles.segmentBtn,
                      active && styles.segmentBtnActive,
                    ]}
                  >
                    <Text
                      style={[
                        styles.segmentText,
                        active && styles.segmentTextActive,
                      ]}
                    >
                      {tab.label}
                    </Text>
                  </Pressable>
                );
              })}
            </View>

            {filteredFaqs.length === 0 ? (
              <View style={styles.emptyFaq}>
                <Text style={styles.emptyFaqText}>
                  No matching answers. Tap WhatsApp above to ask our 24/7 team
                  directly.
                </Text>
              </View>
            ) : (
              filteredFaqs.map((faq, index) => {
                const open = expandedFaqId === faq.id;
                const isLast = index === filteredFaqs.length - 1;
                return (
                  <View
                    key={faq.id}
                    style={[styles.faqItem, isLast && styles.faqItemLast]}
                  >
                    <Pressable
                      accessibilityRole="button"
                      accessibilityState={{ expanded: open }}
                      onPress={() => toggleFaq(faq.id)}
                      style={styles.faqQuestionRow}
                    >
                      <Text style={styles.faqQuestion}>{faq.question}</Text>
                      {open ? (
                        <ChevronUp
                          size={18}
                          color="#0B0F19"
                          strokeWidth={2}
                        />
                      ) : (
                        <ChevronDown
                          size={18}
                          color="#6B7280"
                          strokeWidth={2}
                        />
                      )}
                    </Pressable>
                    {open ? (
                      <Text style={styles.faqAnswer}>{faq.answer}</Text>
                    ) : null}
                  </View>
                );
              })
            )}
          </View>

          {/* Direct Contact & Legal */}
          <Text style={styles.sectionLabel}>DIRECT & POLICIES</Text>
          <View style={styles.cardNoPad}>
            <Pressable
              onPress={openCall}
              style={({ pressed }) => [styles.linkRow, pressed && styles.rowPressed]}
            >
              <View style={styles.linkRowLeft}>
                <Text style={styles.linkRowTitle}>Support phone</Text>
                <Text style={styles.linkRowSub}>
                  {SUPPORT_CONFIG.displayPhone} · 24/7
                </Text>
              </View>
              <ChevronRight size={17} color="#9CA3AF" strokeWidth={2} />
            </Pressable>
            <View style={styles.rowDivider} />
            <Pressable
              onPress={() => openEmail()}
              style={({ pressed }) => [styles.linkRow, pressed && styles.rowPressed]}
            >
              <View style={styles.linkRowLeft}>
                <Text style={styles.linkRowTitle}>Support email</Text>
                <Text style={styles.linkRowSub}>{SUPPORT_CONFIG.email}</Text>
              </View>
              <ChevronRight size={17} color="#9CA3AF" strokeWidth={2} />
            </Pressable>
            <View style={styles.rowDivider} />
            <Pressable
              onPress={() =>
                void openExternalUrl(SUPPORT_CONFIG.termsUrl, () =>
                  toast.info("Terms of Service", SUPPORT_CONFIG.termsUrl)
                )
              }
              style={({ pressed }) => [styles.linkRow, pressed && styles.rowPressed]}
            >
              <Text style={styles.linkRowTitle}>Terms of Service</Text>
              <ExternalLink size={16} color="#9CA3AF" strokeWidth={1.9} />
            </Pressable>
            <View style={styles.rowDivider} />
            <Pressable
              onPress={() =>
                void openExternalUrl(SUPPORT_CONFIG.privacyUrl, () =>
                  toast.info("Privacy Policy", SUPPORT_CONFIG.privacyUrl)
                )
              }
              style={({ pressed }) => [styles.linkRow, pressed && styles.rowPressed]}
            >
              <Text style={styles.linkRowTitle}>Privacy Policy</Text>
              <ExternalLink size={16} color="#9CA3AF" strokeWidth={1.9} />
            </Pressable>
            <View style={styles.rowDivider} />
            <Pressable
              onPress={() =>
                void openExternalUrl(SUPPORT_CONFIG.refundUrl, () =>
                  toast.info("Refund Policy", SUPPORT_CONFIG.refundUrl)
                )
              }
              style={({ pressed }) => [styles.linkRow, pressed && styles.rowPressed]}
            >
              <Text style={styles.linkRowTitle}>Refund Policy</Text>
              <ExternalLink size={16} color="#9CA3AF" strokeWidth={1.9} />
            </Pressable>
          </View>

          <Text style={styles.footerVersion}>
            Senddly v{appVersion} · Lagos, Nigeria
          </Text>
        </ScrollView>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  safeArea: {
    flex: 1,
    backgroundColor: "#F4F5F7",
  },
  header: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingHorizontal: 16,
    paddingVertical: 12,
    backgroundColor: "#FFFFFF",
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: "#E5E7EB",
  },
  headerIconBtn: {
    width: 38,
    height: 38,
    borderRadius: 12,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: "#F4F5F7",
  },
  headerTitle: {
    fontFamily: "PlusJakartaSans_700Bold",
    fontSize: 16,
    color: "#0B0F19",
    letterSpacing: -0.2,
  },
  scrollContent: {
    paddingHorizontal: 16,
    paddingTop: 16,
    paddingBottom: 32,
  },
  heroCard: {
    backgroundColor: "#FFFFFF",
    borderRadius: 18,
    padding: 18,
    borderWidth: 1,
    borderColor: "#E5E7EB",
  },
  heroTopRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 8,
    marginBottom: 14,
  },
  liveBadge: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 999,
    backgroundColor: "#ECFDF5",
    borderWidth: 1,
    borderColor: "#D1FAE5",
  },
  liveDot: {
    width: 7,
    height: 7,
    borderRadius: 999,
    backgroundColor: "#047857",
  },
  liveBadgeText: {
    fontFamily: "PlusJakartaSans_600SemiBold",
    fontSize: 11,
    color: "#047857",
    letterSpacing: 0.3,
    textTransform: "uppercase",
  },
  refPill: {
    flexDirection: "row",
    alignItems: "center",
    gap: 5,
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 999,
    backgroundColor: "#F3F4F6",
    borderWidth: 1,
    borderColor: "#E5E7EB",
  },
  refPillLabel: {
    fontFamily: "PlusJakartaSans_500Medium",
    fontSize: 11,
    color: "#6B7280",
  },
  refPillValue: {
    fontFamily: "PlusJakartaSans_700Bold",
    fontSize: 11,
    color: "#0B0F19",
    letterSpacing: 0.2,
  },
  heroTitle: {
    fontFamily: "PlusJakartaSans_700Bold",
    fontSize: 22,
    lineHeight: 28,
    color: "#0B0F19",
    letterSpacing: -0.4,
    marginBottom: 6,
  },
  heroSubtitle: {
    fontFamily: "PlusJakartaSans_400Regular",
    fontSize: 13.5,
    lineHeight: 20,
    color: "#4B5563",
  },
  hoursRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    marginTop: 12,
    marginBottom: 16,
  },
  hoursText: {
    fontFamily: "PlusJakartaSans_500Medium",
    fontSize: 12,
    color: "#6B7280",
  },
  channelRow: {
    flexDirection: "row",
    gap: 8,
  },
  channelBtn: {
    flex: 1,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 6,
    paddingVertical: 12,
    borderRadius: 12,
  },
  channelBtnPrimary: {
    backgroundColor: "#0B0F19",
  },
  channelBtnSecondary: {
    backgroundColor: "#F4F5F7",
    borderWidth: 1,
    borderColor: "#E5E7EB",
  },
  channelBtnPrimaryText: {
    fontFamily: "PlusJakartaSans_600SemiBold",
    fontSize: 13,
    color: "#FFFFFF",
  },
  channelBtnSecondaryText: {
    fontFamily: "PlusJakartaSans_600SemiBold",
    fontSize: 13,
    color: "#0B0F19",
  },
  urgentCard: {
    flexDirection: "row",
    gap: 12,
    marginTop: 12,
    padding: 15,
    borderRadius: 16,
    backgroundColor: "#FFFBEB",
    borderWidth: 1,
    borderColor: "#FDE68A",
  },
  urgentIconWrap: {
    width: 36,
    height: 36,
    borderRadius: 10,
    backgroundColor: "#FEF3C7",
    alignItems: "center",
    justifyContent: "center",
  },
  urgentBody: { flex: 1 },
  urgentTitle: {
    fontFamily: "PlusJakartaSans_700Bold",
    fontSize: 13.5,
    color: "#78350F",
    marginBottom: 2,
  },
  urgentSubtitle: {
    fontFamily: "PlusJakartaSans_400Regular",
    fontSize: 12.5,
    lineHeight: 18,
    color: "#92400E",
  },
  urgentActions: {
    flexDirection: "row",
    gap: 8,
    marginTop: 10,
  },
  urgentActionBtn: {
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderRadius: 9,
  },
  urgentActionDark: {
    backgroundColor: "#92400E",
  },
  urgentActionDarkText: {
    fontFamily: "PlusJakartaSans_600SemiBold",
    fontSize: 12,
    color: "#FFFFFF",
  },
  urgentActionLight: {
    backgroundColor: "#FFFFFF",
    borderWidth: 1,
    borderColor: "#FCD34D",
  },
  urgentActionLightText: {
    fontFamily: "PlusJakartaSans_600SemiBold",
    fontSize: 12,
    color: "#92400E",
  },
  sectionLabel: {
    fontFamily: "PlusJakartaSans_600SemiBold",
    fontSize: 11,
    color: "#6B7280",
    letterSpacing: 0.9,
    marginTop: 22,
    marginBottom: 8,
    paddingHorizontal: 4,
  },
  card: {
    backgroundColor: "#FFFFFF",
    borderRadius: 16,
    padding: 16,
    borderWidth: 1,
    borderColor: "#E5E7EB",
  },
  cardNoPad: {
    backgroundColor: "#FFFFFF",
    borderRadius: 16,
    borderWidth: 1,
    borderColor: "#E5E7EB",
    overflow: "hidden",
  },
  fieldLabel: {
    fontFamily: "PlusJakartaSans_600SemiBold",
    fontSize: 12.5,
    color: "#111827",
    marginBottom: 8,
  },
  chipGrid: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: 8,
  },
  chip: {
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: 999,
    backgroundColor: "#F4F5F7",
    borderWidth: 1,
    borderColor: "#E5E7EB",
  },
  chipActive: {
    backgroundColor: "#0B0F19",
    borderColor: "#0B0F19",
  },
  chipText: {
    fontFamily: "PlusJakartaSans_500Medium",
    fontSize: 12.5,
    color: "#374151",
  },
  chipTextActive: {
    color: "#FFFFFF",
    fontFamily: "PlusJakartaSans_600SemiBold",
  },
  input: {
    fontFamily: "PlusJakartaSans_400Regular",
    fontSize: 14,
    color: "#111827",
    backgroundColor: "#F9FAFB",
    borderWidth: 1,
    borderColor: "#E5E7EB",
    borderRadius: 12,
    paddingHorizontal: 13,
    paddingVertical: 11,
  },
  textArea: {
    minHeight: 86,
  },
  privacyHint: {
    fontFamily: "PlusJakartaSans_400Regular",
    fontSize: 11.5,
    lineHeight: 16.5,
    color: "#6B7280",
    marginTop: 10,
  },
  composeActions: {
    flexDirection: "row",
    gap: 8,
    marginTop: 14,
  },
  composeBtn: {
    flex: 1,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 7,
    paddingVertical: 13,
    borderRadius: 12,
  },
  composeBtnPrimary: {
    backgroundColor: "#0B0F19",
  },
  composeBtnSecondary: {
    backgroundColor: "#FFFFFF",
    borderWidth: 1,
    borderColor: "#D1D5DB",
  },
  composeBtnPrimaryText: {
    fontFamily: "PlusJakartaSans_600SemiBold",
    fontSize: 13,
    color: "#FFFFFF",
  },
  composeBtnSecondaryText: {
    fontFamily: "PlusJakartaSans_600SemiBold",
    fontSize: 13,
    color: "#0B0F19",
  },
  shareDraftLink: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 6,
    marginTop: 12,
    paddingVertical: 6,
  },
  shareDraftText: {
    fontFamily: "PlusJakartaSans_500Medium",
    fontSize: 12.5,
    color: "#4B5563",
  },
  searchWrap: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    backgroundColor: "#F4F5F7",
    borderWidth: 1,
    borderColor: "#E5E7EB",
    borderRadius: 12,
    paddingHorizontal: 12,
    paddingVertical: Platform.OS === "ios" ? 10 : 6,
  },
  searchInput: {
    flex: 1,
    fontFamily: "PlusJakartaSans_400Regular",
    fontSize: 13.5,
    color: "#111827",
    paddingVertical: 2,
  },
  segmentRow: {
    flexDirection: "row",
    backgroundColor: "#F3F4F6",
    borderRadius: 11,
    padding: 3,
    marginTop: 12,
    marginBottom: 8,
  },
  segmentBtn: {
    flex: 1,
    alignItems: "center",
    paddingVertical: 7,
    borderRadius: 8,
  },
  segmentBtnActive: {
    backgroundColor: "#FFFFFF",
    shadowColor: "#000000",
    shadowOpacity: 0.05,
    shadowRadius: 3,
    shadowOffset: { width: 0, height: 1 },
    elevation: 1,
  },
  segmentText: {
    fontFamily: "PlusJakartaSans_500Medium",
    fontSize: 12.5,
    color: "#6B7280",
  },
  segmentTextActive: {
    fontFamily: "PlusJakartaSans_600SemiBold",
    color: "#0B0F19",
  },
  faqItem: {
    paddingVertical: 13,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: "#E5E7EB",
  },
  faqItemLast: {
    borderBottomWidth: 0,
    paddingBottom: 2,
  },
  faqQuestionRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 12,
  },
  faqQuestion: {
    flex: 1,
    fontFamily: "PlusJakartaSans_600SemiBold",
    fontSize: 13.5,
    lineHeight: 19,
    color: "#111827",
  },
  faqAnswer: {
    fontFamily: "PlusJakartaSans_400Regular",
    fontSize: 13,
    lineHeight: 19.5,
    color: "#4B5563",
    marginTop: 8,
  },
  emptyFaq: {
    paddingVertical: 18,
    alignItems: "center",
  },
  emptyFaqText: {
    fontFamily: "PlusJakartaSans_400Regular",
    fontSize: 13,
    lineHeight: 19,
    color: "#6B7280",
    textAlign: "center",
  },
  linkRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingHorizontal: 16,
    paddingVertical: 14,
  },
  linkRowLeft: { flex: 1, paddingRight: 10 },
  linkRowTitle: {
    fontFamily: "PlusJakartaSans_500Medium",
    fontSize: 14,
    color: "#111827",
  },
  linkRowSub: {
    fontFamily: "PlusJakartaSans_400Regular",
    fontSize: 12,
    color: "#6B7280",
    marginTop: 2,
  },
  rowDivider: {
    height: StyleSheet.hairlineWidth,
    backgroundColor: "#E5E7EB",
    marginLeft: 16,
  },
  rowPressed: {
    backgroundColor: "#F9FAFB",
  },
  pressed: {
    opacity: 0.72,
  },
  footerVersion: {
    fontFamily: "PlusJakartaSans_400Regular",
    fontSize: 12,
    color: "#9CA3AF",
    textAlign: "center",
    marginTop: 20,
  },
});
