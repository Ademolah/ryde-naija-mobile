import {
  SUPPORT_CONFIG,
  formatRoleLabel,
} from "@/components/settings/SettingsPrimitives";
import type { UserProfile } from "@/store/auth.store";

export type SupportCategoryId =
  | "delivery"
  | "payment"
  | "payout"
  | "account"
  | "safety"
  | "other";

export type SupportFaqAudience = "all" | "sender" | "rider";

export interface SupportCategory {
  id: SupportCategoryId;
  label: string;
  subjectTag: string;
  placeholder: string;
}

export interface SupportFaqItem {
  id: string;
  audience: SupportFaqAudience;
  category: SupportCategoryId;
  question: string;
  answer: string;
}

export const SUPPORT_CATEGORIES: SupportCategory[] = [
  {
    id: "delivery",
    label: "Delivery issue",
    subjectTag: "Delivery Issue",
    placeholder: "Tell us what happened with pickup, transit, or drop-off...",
  },
  {
    id: "payment",
    label: "Payment / Wallet",
    subjectTag: "Payment or Wallet",
    placeholder: "Share the payment issue or approximate amount and time...",
  },
  {
    id: "payout",
    label: "Payout / Bank",
    subjectTag: "Bank Payout",
    placeholder: "Share the withdrawal reference or bank transfer concern...",
  },
  {
    id: "account",
    label: "Account / NIN",
    subjectTag: "Account & Verification",
    placeholder: "Tell us what you need help updating or verifying...",
  },
  {
    id: "safety",
    label: "Safety / Dispute",
    subjectTag: "URGENT Safety or Dispute",
    placeholder: "Describe the urgent issue and current location if relevant...",
  },
  {
    id: "other",
    label: "Other",
    subjectTag: "General Support",
    placeholder: "How can our team help you today?",
  },
];

export const SUPPORT_FAQS: SupportFaqItem[] = [
  {
    id: "sender-modes",
    audience: "sender",
    category: "delivery",
    question: "What is the difference between Express and Shared (Smart Batch)?",
    answer:
      "Express assigns a dedicated rider straight from pickup to drop-off for the fastest delivery. Shared (Smart Batch) pairs compatible trips along a similar route so you pay less when timing is flexible.",
  },
  {
    id: "sender-pins",
    audience: "sender",
    category: "delivery",
    question: "How do the 4-digit Pickup and Drop-off PINs work?",
    answer:
      "Give the Pickup PIN only to the assigned rider when handing over your item. Share the Drop-off PIN with the recipient so they can confirm safe delivery before the trip closes and funds settle.",
  },
  {
    id: "sender-pod",
    audience: "sender",
    category: "payment",
    question: "How does Pay on Delivery (POD) work?",
    answer:
      "On eligible POD trips, payment is collected before drop-off is finalized. Once payment clears and the recipient shares the Drop-off PIN with photo proof, the delivery is completed.",
  },
  {
    id: "sender-receipt",
    audience: "sender",
    category: "delivery",
    question: "When will I receive my delivery receipt?",
    answer:
      "An automated receipt with your tracking code, route summary, total fare, and completion time is emailed to your registered address immediately after drop-off is completed.",
  },
  {
    id: "sender-refunds",
    audience: "sender",
    category: "payment",
    question: "How do cancellations and refunds work?",
    answer:
      "If a delivery is cancelled before pickup, eligible refunds are processed back to your Senddly wallet or original payment method. Reach out with your tracking code if you need us to review a charge.",
  },
  {
    id: "rider-withdraw",
    audience: "rider",
    category: "payout",
    question: "What is the minimum withdrawal and how fast are bank payouts?",
    answer:
      "The minimum bank withdrawal is ₦500. Payouts transfer automatically to your saved verified Nigerian bank account via Paystack. Most banks credit within minutes, though rare interbank clearing delays can occur.",
  },
  {
    id: "rider-reversal",
    audience: "rider",
    category: "payout",
    question: "What happens if my bank transfer fails or reverses?",
    answer:
      "Failed or reversed Paystack transfers are automatically refunded straight back to your Senddly wallet balance once confirmed. You will not lose funds or be charged twice for the same payout.",
  },
  {
    id: "rider-bank",
    audience: "rider",
    category: "payout",
    question: "How do I update my payout bank account?",
    answer:
      "Open Settings or Earnings and update your saved bank account. We verify the account holder name directly with your bank before future automatic withdrawals go to the new account.",
  },
  {
    id: "rider-settlement",
    audience: "rider",
    category: "delivery",
    question: "When are trip earnings added to my wallet?",
    answer:
      "Earnings settle automatically into your available wallet balance right after you verify the recipient's 4-digit Drop-off PIN and upload drop-off photo proof.",
  },
  {
    id: "rider-frozen",
    audience: "rider",
    category: "account",
    question: "Why does my wallet or account say under review or frozen?",
    answer:
      "Temporary holds protect your account during compliance checks, open disputes, or unusual activity. Message us on 24/7 WhatsApp with your Account Ref so our team can resolve it fast.",
  },
  {
    id: "all-safety",
    audience: "all",
    category: "safety",
    question: "What should I do during a live trip dispute or safety concern?",
    answer:
      "Tap Call 24/7 or WhatsApp Now from the urgent banner at the top of this screen and share your tracking code. Live active-delivery and safety cases are handled immediately.",
  },
  {
    id: "all-account-change",
    audience: "all",
    category: "account",
    question: "How do I verify my NIN or update account details?",
    answer:
      "Complete NIN verification directly inside Settings to unlock Tier 2 access and smooth payouts. If you need a locked profile field updated, use the change request option in Settings or contact support.",
  },
  {
    id: "all-privacy",
    audience: "all",
    category: "account",
    question: "What information does Senddly attach when I tap WhatsApp or Email?",
    answer:
      "Only basic triage details are pre-filled: your name, role, phone number, short Account Ref, issue topic, and tracking code if entered. We never include your NIN, BVN, passwords, or bank account number.",
  },
];

export function isValidSupportCategory(value: string): value is SupportCategoryId {
  return SUPPORT_CATEGORIES.some((c) => c.id === value);
}

export function getSupportCategory(id: SupportCategoryId): SupportCategory {
  return (
    SUPPORT_CATEGORIES.find((c) => c.id === id) ??
    SUPPORT_CATEGORIES[SUPPORT_CATEGORIES.length - 1]
  );
}

export function buildAccountRef(userId?: string | null): string {
  if (!userId) return "Guest";
  const compact = userId.replace(/-/g, "").slice(0, 8).toUpperCase();
  return compact ? `SND-${compact}` : "Guest";
}

export interface SupportMessageParams {
  user?: Pick<
    UserProfile,
    "id" | "full_name" | "first_name" | "role" | "phone_number"
  > | null;
  category?: SupportCategoryId;
  trackingCode?: string;
  note?: string;
}

/**
 * Builds a clean, PII-safe pre-filled support message.
 * Never includes NIN, BVN, tokens, passwords, or bank account numbers.
 */
export function buildSupportMessage(params: SupportMessageParams): string {
  const category = getSupportCategory(params.category ?? "other");
  const cleanTracking = (params.trackingCode ?? "").trim().toUpperCase();
  const cleanNote = (params.note ?? "").trim();

  const lines: string[] = [
    "Hi Senddly Support,",
    "",
    `Topic: ${category.subjectTag}`,
  ];

  if (cleanTracking) {
    lines.push(`Tracking code: ${cleanTracking}`);
  }

  if (params.user) {
    const displayName =
      params.user.full_name?.trim() || params.user.first_name?.trim() || "";
    if (displayName) lines.push(`Name: ${displayName}`);
    lines.push(`Role: ${formatRoleLabel(params.user.role)}`);
    if (params.user.phone_number?.trim()) {
      lines.push(`Phone: ${params.user.phone_number.trim()}`);
    }
    lines.push(`Account ref: ${buildAccountRef(params.user.id)}`);
  }

  if (cleanNote) {
    lines.push("", `Details: ${cleanNote}`);
  } else {
    lines.push("", "Details: ");
  }

  return lines.join("\n");
}

export function buildWhatsAppUrl(message?: string): string {
  const digits = SUPPORT_CONFIG.whatsapp.replace(/\D/g, "");
  const base = `https://wa.me/${digits}`;
  if (!message?.trim()) return base;
  return `${base}?text=${encodeURIComponent(message)}`;
}

export function buildSupportMailtoUrl(params: SupportMessageParams): string {
  const category = getSupportCategory(params.category ?? "other");
  const cleanTracking = (params.trackingCode ?? "").trim().toUpperCase();
  const rolePrefix =
    params.user?.role === "RIDER" || params.user?.role === "FLEET_OWNER"
      ? "Senddly Courier"
      : "Senddly";

  const subjectParts = [`${rolePrefix} Support`, category.subjectTag];
  if (cleanTracking) subjectParts.push(cleanTracking);
  const subject = subjectParts.join(" - ");
  const body = buildSupportMessage(params);

  return `mailto:${SUPPORT_CONFIG.email}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}`;
}
