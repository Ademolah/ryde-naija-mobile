import { useCallback, useEffect, useRef, useState } from "react";
import {
  ActivityIndicator,
  AppState,
  Linking,
  Modal,
  Pressable,
  StatusBar,
  StyleSheet,
  Text,
  View,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { WebView, type WebViewNavigation } from "react-native-webview";
import {
  AlertTriangle,
  CheckCircle2,
  Clock,
  Lock,
  RefreshCw,
  ShieldCheck,
  X,
} from "lucide-react-native";
import { api } from "@/lib/api";
import { toast } from "@/lib/feedback";
import { getSocket } from "@/lib/socket";

type CheckoutViewState =
  | "initializing"
  | "checkout"
  | "verifying"
  | "paid"
  | "warning"
  | "error";

interface CheckoutSession {
  paymentId: string;
  reference: string;
  authorizationUrl: string;
  accessCode: string | null;
  amountNgn: number;
  amountKobo: number;
  itemAmountNgn: number;
  deliveryFeeNgn: number;
  purpose: "POD_ESCROW" | "DELIVERY_PAYMENT";
  trackingCode?: string;
  recipientName?: string;
  callbackUrl: string;
  reused: boolean;
}

export interface PaymentConfirmedPayload {
  reference: string;
  amountNgn: number;
  channel: string | null;
  overpaidRefundQueued?: boolean;
  duplicateRefundQueued?: boolean;
}

interface PaystackCheckoutModalProps {
  visible: boolean;
  deliveryId: string;
  trackingCode?: string;
  onClose: () => void;
  onPaymentConfirmed: (payload: PaymentConfirmedPayload) => void;
  onPaymentStateChanged?: (status: string) => void;
}

const DEFAULT_CLOSE_URL = "https://standard.paystack.co/close";
const VERIFY_COOLDOWN_MS = 3000;

function formatNgn(amount: number): string {
  const safe = Number.isFinite(amount) ? amount : 0;
  return `₦${safe.toLocaleString("en-NG", {
    minimumFractionDigits: safe % 1 === 0 ? 0 : 2,
    maximumFractionDigits: 2,
  })}`;
}

function formatChannel(channel: string | null | undefined): string {
  switch ((channel ?? "").toLowerCase()) {
    case "card":
      return "Card";
    case "bank_transfer":
      return "Bank transfer";
    case "ussd":
      return "USSD";
    case "bank":
      return "Bank";
    default:
      return "Paystack";
  }
}

function parseUrlParts(
  rawUrl: string
): { protocol: string; host: string; path: string } | null {
  const match = rawUrl
    .trim()
    .match(/^([a-z][a-z0-9+.-]*):\/\/([^/?#]+)([^?#]*)/i);
  if (!match) return null;
  return {
    protocol: `${match[1].toLowerCase()}:`,
    host: match[2].toLowerCase(),
    path: (match[3] || "/").replace(/\/+$/, "") || "/",
  };
}

function isTrustedPaystackUrl(rawUrl: string): boolean {
  const parts = parseUrlParts(rawUrl);
  if (!parts || parts.protocol !== "https:") return false;
  return (
    parts.host === "paystack.com" ||
    parts.host.endsWith(".paystack.com") ||
    parts.host === "paystack.co" ||
    parts.host.endsWith(".paystack.co")
  );
}

function isCallbackRedirect(rawUrl: string, callbackUrl: string): boolean {
  const target = parseUrlParts(rawUrl);
  if (!target) return false;

  const configured = parseUrlParts(callbackUrl);
  if (
    configured &&
    target.protocol === configured.protocol &&
    target.host === configured.host &&
    target.path === configured.path
  ) {
    return true;
  }

  const fallback = parseUrlParts(DEFAULT_CLOSE_URL);
  return Boolean(
    fallback &&
      target.protocol === fallback.protocol &&
      target.host === fallback.host &&
      target.path === fallback.path
  );
}

function extractApiError(err: unknown, fallback: string): {
  message: string;
  code?: string;
  status?: number;
} {
  const axiosErr = err as {
    response?: {
      status?: number;
      data?: {
        code?: string;
        message?: string;
        error?: { code?: string; message?: string };
      };
    };
    message?: string;
  };
  const data = axiosErr?.response?.data;
  return {
    status: axiosErr?.response?.status,
    code: data?.code ?? data?.error?.code,
    message:
      data?.message ??
      data?.error?.message ??
      axiosErr?.message ??
      fallback,
  };
}

export function PaystackCheckoutModal({
  visible,
  deliveryId,
  trackingCode,
  onClose,
  onPaymentConfirmed,
  onPaymentStateChanged,
}: PaystackCheckoutModalProps) {
  const [viewState, setViewState] = useState<CheckoutViewState>("initializing");
  const [session, setSession] = useState<CheckoutSession | null>(null);
  const [loadProgress, setLoadProgress] = useState(0);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [warningTitle, setWarningTitle] = useState("Action required");
  const [warningMessage, setWarningMessage] = useState("");
  const [receipt, setReceipt] = useState<PaymentConfirmedPayload | null>(null);
  const [checkingSilent, setCheckingSilent] = useState(false);

  const mountedRef = useRef(true);
  const visibleRef = useRef(visible);
  const initStartedForRef = useRef<string | null>(null);
  const initInFlightRef = useRef(false);
  const verifyInFlightRef = useRef(false);
  const completedRef = useRef(false);
  const lastVerifyAtRef = useRef(0);
  const callbackHandledRef = useRef(false);
  const sessionRef = useRef<CheckoutSession | null>(null);
  const viewStateRef = useRef<CheckoutViewState>("initializing");

  const onCloseRef = useRef(onClose);
  const onPaymentConfirmedRef = useRef(onPaymentConfirmed);
  const onPaymentStateChangedRef = useRef(onPaymentStateChanged);

  useEffect(() => {
    onCloseRef.current = onClose;
    onPaymentConfirmedRef.current = onPaymentConfirmed;
    onPaymentStateChangedRef.current = onPaymentStateChanged;
  }, [onClose, onPaymentConfirmed, onPaymentStateChanged]);

  useEffect(() => {
    sessionRef.current = session;
  }, [session]);

  useEffect(() => {
    viewStateRef.current = viewState;
  }, [viewState]);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  const completePaymentOnce = useCallback((payload: PaymentConfirmedPayload) => {
    if (!mountedRef.current || completedRef.current) return;
    completedRef.current = true;
    callbackHandledRef.current = true;
    if (visibleRef.current) {
      setReceipt(payload);
      setViewState("paid");
    }
    onPaymentConfirmedRef.current(payload);
  }, []);

  const verifyPayment = useCallback(
    async (
      reference: string,
      options?: { silent?: boolean; closeIfUnpaid?: boolean }
    ): Promise<boolean> => {
      if (!reference || completedRef.current) return false;

      if (verifyInFlightRef.current) {
        if (options?.closeIfUnpaid) onCloseRef.current();
        return false;
      }

      const now = Date.now();
      if (options?.silent && now - lastVerifyAtRef.current < VERIFY_COOLDOWN_MS) {
        if (options.closeIfUnpaid) onCloseRef.current();
        return false;
      }

      verifyInFlightRef.current = true;
      lastVerifyAtRef.current = now;

      if (options?.silent) {
        setCheckingSilent(true);
      } else {
        setViewState("verifying");
      }

      try {
        const res = await api.get(
          `/wallet/payments/${encodeURIComponent(reference)}/verify`
        );
        if (!mountedRef.current) return false;
        if (completedRef.current) return true;

        const data = (res.data?.data ?? {}) as {
          outcome?: string;
          status?: string;
          channel?: string | null;
          amountNgn?: number;
          overpaidRefundQueued?: boolean;
        };

        const amountNgn =
          typeof data.amountNgn === "number" && data.amountNgn > 0
            ? data.amountNgn
            : (sessionRef.current?.amountNgn ?? 0);

        if (
          data.outcome === "SETTLED" ||
          data.outcome === "ALREADY_SETTLED" ||
          data.outcome === "DUPLICATE_REFUND_QUEUED"
        ) {
          completePaymentOnce({
            reference,
            amountNgn,
            channel: data.channel ?? null,
            overpaidRefundQueued: Boolean(data.overpaidRefundQueued),
            duplicateRefundQueued: data.outcome === "DUPLICATE_REFUND_QUEUED",
          });
          return true;
        }

        if (!visibleRef.current) return false;

        if (data.outcome === "UNDERPAID_REFUND_QUEUED") {
          setWarningTitle("Underpayment detected");
          setWarningMessage(
            "The amount received was less than the total due. Do not hand over the parcel. An automatic refund has been queued for the sender."
          );
          setViewState("warning");
          onPaymentStateChangedRef.current?.("UNDERPAID");
          return false;
        }

        if (data.outcome === "CANCELLED_REFUND_QUEUED") {
          setWarningTitle("Order cancelled");
          setWarningMessage(
            "This delivery was cancelled before payment completed. The payment has been automatically queued for refund."
          );
          setViewState("warning");
          onPaymentStateChangedRef.current?.("REFUND_PENDING");
          return false;
        }

        if (data.outcome === "STILL_PENDING") {
          if (options?.closeIfUnpaid) {
            onCloseRef.current();
            return false;
          }
          if (options?.silent) {
            toast.info(
              "Awaiting confirmation",
              "Transfer not confirmed yet. If you just paid, wait a moment and check again."
            );
          } else {
            setViewState("checkout");
            toast.info(
              "Payment still pending",
              "We haven't received confirmation from Paystack yet. Tap Verify again in a few seconds."
            );
          }
          return false;
        }

        if (options?.closeIfUnpaid) {
          onCloseRef.current();
          return false;
        }

        callbackHandledRef.current = false;
        setErrorMessage(
          "Payment was not completed. You can retry with a fresh checkout session."
        );
        setViewState("error");
        return false;
      } catch (err) {
        if (!mountedRef.current || completedRef.current) return false;
        if (!visibleRef.current) return false;
        if (options?.closeIfUnpaid) {
          onCloseRef.current();
          return false;
        }
        const parsed = extractApiError(
          err,
          "Could not verify payment status right now."
        );
        if (options?.silent) {
          toast.warning("Verification delayed", parsed.message);
        } else {
          setErrorMessage(parsed.message);
          setViewState("error");
        }
        return false;
      } finally {
        verifyInFlightRef.current = false;
        if (mountedRef.current) {
          setCheckingSilent(false);
        }
      }
    },
    [completePaymentOnce]
  );

  const startCheckout = useCallback(
    async (forceNew = false) => {
      if (!deliveryId || initInFlightRef.current || completedRef.current) return;

      initInFlightRef.current = true;
      callbackHandledRef.current = false;
      setErrorMessage(null);
      setLoadProgress(0);
      setViewState("initializing");

      try {
        const res = await api.post(
          `/wallet/deliveries/${deliveryId}/checkout`,
          forceNew ? { forceNew: true } : undefined
        );
        if (!mountedRef.current || !visibleRef.current || completedRef.current) {
          return;
        }

        const data = res.data?.data as CheckoutSession | undefined;
        if (
          !data?.authorizationUrl ||
          !data?.reference ||
          !isTrustedPaystackUrl(data.authorizationUrl)
        ) {
          throw new Error(
            "Received an invalid checkout URL from the payment server."
          );
        }

        setSession(data);
        setViewState("checkout");
      } catch (err) {
        if (!mountedRef.current || completedRef.current) return;
        const parsed = extractApiError(
          err,
          "Could not start secure Paystack checkout."
        );
        if (parsed.code === "ALREADY_PAID") {
          completePaymentOnce({
            reference: sessionRef.current?.reference ?? "",
            amountNgn: sessionRef.current?.amountNgn ?? 0,
            channel: null,
          });
          return;
        }
        if (!visibleRef.current) return;
        setErrorMessage(parsed.message);
        setViewState("error");
      } finally {
        initInFlightRef.current = false;
      }
    },
    [deliveryId, completePaymentOnce]
  );

  // Initialize checkout strictly once per modal open (or deliveryId switch)
  useEffect(() => {
    visibleRef.current = visible;

    if (!visible) {
      initStartedForRef.current = null;
      initInFlightRef.current = false;
      verifyInFlightRef.current = false;
      completedRef.current = false;
      lastVerifyAtRef.current = 0;
      callbackHandledRef.current = false;
      setSession(null);
      setReceipt(null);
      setErrorMessage(null);
      setWarningTitle("Action required");
      setWarningMessage("");
      setLoadProgress(0);
      setCheckingSilent(false);
      setViewState("initializing");
      return;
    }

    if (!deliveryId || initStartedForRef.current === deliveryId) return;

    if (initStartedForRef.current && initStartedForRef.current !== deliveryId) {
      completedRef.current = false;
      callbackHandledRef.current = false;
      verifyInFlightRef.current = false;
      lastVerifyAtRef.current = 0;
      setSession(null);
      setReceipt(null);
    }

    initStartedForRef.current = deliveryId;
    void startCheckout(false);
  }, [visible, deliveryId, startCheckout]);

  // Listen for instant real-time webhook confirmation via Socket.IO
  useEffect(() => {
    if (!visible || !deliveryId) return;
    let active = true;
    let socketRef: Awaited<ReturnType<typeof getSocket>> | null = null;

    const joinRoom = () => {
      if (socketRef && active) {
        socketRef.emit("delivery:room:join", deliveryId);
      }
    };

    const onConfirmed = (payload: {
      deliveryId: string;
      paymentStatus: string;
      amountNgn: number;
      channel: string | null;
      overpaidRefundQueued: boolean;
    }) => {
      if (!active || completedRef.current || payload.deliveryId !== deliveryId) {
        return;
      }
      completePaymentOnce({
        reference: sessionRef.current?.reference ?? "",
        amountNgn: payload.amountNgn,
        channel: payload.channel,
        overpaidRefundQueued: payload.overpaidRefundQueued,
      });
    };

    const onUpdated = (payload: {
      deliveryId: string;
      status: string;
      refundQueued?: boolean;
    }) => {
      if (!active || completedRef.current || payload.deliveryId !== deliveryId) {
        return;
      }
      if (payload.status === "UNDERPAID") {
        setWarningTitle("Underpayment detected");
        setWarningMessage(
          "Received less than the total due. Do not hand over the parcel — an automatic refund has been queued."
        );
        setViewState("warning");
        onPaymentStateChangedRef.current?.("UNDERPAID");
      }
    };

    const attach = async () => {
      const socket = await getSocket();
      if (!active) return;
      socketRef = socket;
      joinRoom();
      socket.on("connect", joinRoom);
      socket.on("delivery:payment_confirmed", onConfirmed);
      socket.on("delivery:payment_updated", onUpdated);
    };

    void attach();
    return () => {
      active = false;
      if (socketRef) {
        socketRef.off("connect", joinRoom);
        socketRef.off("delivery:payment_confirmed", onConfirmed);
        socketRef.off("delivery:payment_updated", onUpdated);
      }
    };
  }, [visible, deliveryId, completePaymentOnce]);

  // Auto-verify when returning from a banking app (OPay / GTWorld / Kuda / PalmPay)
  useEffect(() => {
    if (!visible) return;
    const subscription = AppState.addEventListener("change", (nextState) => {
      if (
        nextState === "active" &&
        viewStateRef.current === "checkout" &&
        sessionRef.current?.reference &&
        !callbackHandledRef.current &&
        !completedRef.current &&
        !verifyInFlightRef.current
      ) {
        void verifyPayment(sessionRef.current.reference, { silent: true });
      }
    });
    return () => subscription.remove();
  }, [visible, verifyPayment]);

  const handleCloseImmediate = useCallback(() => {
    onCloseRef.current();
  }, []);

  const handleRequestClose = useCallback(() => {
    if (
      viewStateRef.current === "checkout" &&
      sessionRef.current?.reference &&
      !completedRef.current
    ) {
      void verifyPayment(sessionRef.current.reference, {
        silent: true,
        closeIfUnpaid: true,
      });
      return;
    }
    onCloseRef.current();
  }, [verifyPayment]);

  const handleInterceptUrl = useCallback(
    (url: string): boolean => {
      const trimmed = url.trim();
      const lower = trimmed.toLowerCase();

      if (lower.startsWith("about:")) return true;

      if (lower.startsWith("tel:")) {
        void Linking.openURL(trimmed).catch(() => {
          toast.warning(
            "Dialer unavailable",
            "Dial the displayed USSD code manually."
          );
        });
        return false;
      }

      if (
        sessionRef.current &&
        isCallbackRedirect(trimmed, sessionRef.current.callbackUrl)
      ) {
        if (!callbackHandledRef.current && !completedRef.current) {
          callbackHandledRef.current = true;
          void verifyPayment(sessionRef.current.reference);
        }
        return false;
      }

      if (lower.startsWith("https://")) {
        return true;
      }

      return false;
    },
    [verifyPayment]
  );

  const handleNavStateChange = useCallback(
    (navState: WebViewNavigation) => {
      if (
        !callbackHandledRef.current &&
        !completedRef.current &&
        sessionRef.current &&
        navState.url &&
        isCallbackRedirect(navState.url, sessionRef.current.callbackUrl)
      ) {
        callbackHandledRef.current = true;
        void verifyPayment(sessionRef.current.reference);
      }
    },
    [verifyPayment]
  );

  const activeTrackingCode = session?.trackingCode ?? trackingCode;

  return (
    <Modal
      visible={visible}
      animationType="slide"
      presentationStyle="fullScreen"
      onRequestClose={handleRequestClose}
    >
      <SafeAreaView style={styles.root} edges={["top", "bottom"]}>
        <StatusBar barStyle="dark-content" />

        {/* Header */}
        <View style={styles.header}>
          <Pressable
            onPress={handleRequestClose}
            style={styles.closeBtn}
            accessibilityLabel="Close payment window"
          >
            <X size={20} color="#0B0F19" strokeWidth={2.2} />
          </Pressable>

          <View style={styles.headerCenter}>
            <View style={styles.securePill}>
              <Lock size={12} color="#059669" strokeWidth={2.4} />
              <Text style={styles.secureText}>Secure checkout</Text>
            </View>
            {activeTrackingCode ? (
              <Text style={styles.trackingText} numberOfLines={1}>
                Order {activeTrackingCode}
              </Text>
            ) : null}
          </View>

          <View style={{ width: 40 }} />
        </View>

        {/* Amount Breakdown Strip */}
        {session && viewState === "checkout" ? (
          <View style={styles.amountStrip}>
            <View style={{ flex: 1 }}>
              <Text style={styles.amountLabel}>
                {session.purpose === "POD_ESCROW"
                  ? "Total due (Item + Delivery)"
                  : "Delivery fee due"}
              </Text>
              {session.purpose === "POD_ESCROW" && session.itemAmountNgn > 0 ? (
                <Text style={styles.amountSub}>
                  Item {formatNgn(session.itemAmountNgn)} · Fee{" "}
                  {formatNgn(session.deliveryFeeNgn)}
                </Text>
              ) : session.reused ? (
                <Text style={styles.amountSub}>
                  Resumed active checkout session
                </Text>
              ) : null}
            </View>
            <Text style={styles.amountValue}>
              {formatNgn(session.amountNgn)}
            </Text>
          </View>
        ) : null}

        {/* Loading Progress Bar */}
        {viewState === "checkout" && loadProgress > 0 && loadProgress < 1 ? (
          <View style={styles.progressTrack}>
            <View
              style={[
                styles.progressFill,
                { width: `${Math.round(loadProgress * 100)}%` },
              ]}
            />
          </View>
        ) : null}

        {/* Main Content */}
        <View style={styles.body}>
          {viewState === "initializing" ? (
            <View style={styles.centerCard}>
              <ActivityIndicator size="large" color="#059669" />
              <Text style={styles.stateTitle}>Opening Paystack checkout</Text>
              <Text style={styles.stateDesc}>
                Preparing an encrypted payment session for this delivery...
              </Text>
            </View>
          ) : null}

          {viewState === "checkout" && session ? (
            <WebView
              source={{ uri: session.authorizationUrl }}
              style={styles.webview}
              originWhitelist={["https://*", "about:*", "tel:*"]}
              onShouldStartLoadWithRequest={(req) =>
                handleInterceptUrl(req.url)
              }
              onNavigationStateChange={handleNavStateChange}
              onLoadProgress={({ nativeEvent }) =>
                setLoadProgress(nativeEvent.progress)
              }
              onError={() => {
                if (completedRef.current || callbackHandledRef.current) return;
                setErrorMessage(
                  "Could not load Paystack checkout. Check your internet connection and retry."
                );
                setViewState("error");
              }}
              onHttpError={({ nativeEvent }) => {
                if (completedRef.current || callbackHandledRef.current) return;
                if (nativeEvent.statusCode >= 500) {
                  setErrorMessage(
                    "Paystack is temporarily unreachable. Please try again."
                  );
                  setViewState("error");
                }
              }}
              javaScriptEnabled
              domStorageEnabled
              thirdPartyCookiesEnabled
              sharedCookiesEnabled
              mixedContentMode="never"
              setSupportMultipleWindows={false}
              allowFileAccess={false}
              allowFileAccessFromFileURLs={false}
              allowUniversalAccessFromFileURLs={false}
              startInLoadingState
              renderLoading={() => (
                <View style={styles.webviewLoader}>
                  <ActivityIndicator size="small" color="#059669" />
                </View>
              )}
            />
          ) : null}

          {viewState === "verifying" ? (
            <View style={styles.centerCard}>
              <ActivityIndicator size="large" color="#059669" />
              <Text style={styles.stateTitle}>Confirming payment</Text>
              <Text style={styles.stateDesc}>
                Verifying directly with Paystack. Please keep this screen open
                for a moment.
              </Text>
            </View>
          ) : null}

          {viewState === "paid" && receipt ? (
            <View style={styles.centerCard}>
              <View style={styles.successIconWrap}>
                <CheckCircle2 size={38} color="#059669" strokeWidth={2.2} />
              </View>
              <Text style={styles.stateTitle}>Payment verified</Text>
              {receipt.amountNgn > 0 ? (
                <Text style={styles.receiptAmount}>
                  {formatNgn(receipt.amountNgn)}
                </Text>
              ) : (
                <View style={{ height: 16 }} />
              )}
              <View style={styles.receiptBox}>
                <View style={styles.receiptRow}>
                  <Text style={styles.receiptKey}>Method</Text>
                  <Text style={styles.receiptVal}>
                    {formatChannel(receipt.channel)}
                  </Text>
                </View>
                {receipt.reference ? (
                  <View style={styles.receiptRow}>
                    <Text style={styles.receiptKey}>Reference</Text>
                    <Text style={styles.receiptMono} numberOfLines={1}>
                      {receipt.reference}
                    </Text>
                  </View>
                ) : null}
              </View>

              {receipt.overpaidRefundQueued ? (
                <View style={styles.infoNote}>
                  <Clock size={15} color="#B45309" strokeWidth={2.2} />
                  <Text style={styles.infoNoteText}>
                    Overpayment detected — the excess amount has been queued for
                    automatic refund.
                  </Text>
                </View>
              ) : null}

              {receipt.duplicateRefundQueued ? (
                <View style={styles.infoNote}>
                  <Clock size={15} color="#B45309" strokeWidth={2.2} />
                  <Text style={styles.infoNoteText}>
                    This order was already paid — the duplicate charge has been
                    queued for automatic refund.
                  </Text>
                </View>
              ) : null}

              <Pressable onPress={handleCloseImmediate} style={styles.primaryBtn}>
                <Text style={styles.primaryBtnText}>Continue to handover</Text>
              </Pressable>
            </View>
          ) : null}

          {viewState === "warning" ? (
            <View style={styles.centerCard}>
              <View style={styles.warnIconWrap}>
                <AlertTriangle size={34} color="#D97706" strokeWidth={2.2} />
              </View>
              <Text style={styles.stateTitle}>{warningTitle}</Text>
              <Text style={styles.stateDesc}>{warningMessage}</Text>

              <View style={styles.btnStack}>
                <Pressable
                  onPress={() => void startCheckout(true)}
                  style={styles.primaryBtn}
                >
                  <Text style={styles.primaryBtnText}>Start fresh payment</Text>
                </Pressable>
                <Pressable
                  onPress={handleCloseImmediate}
                  style={styles.secondaryBtn}
                >
                  <Text style={styles.secondaryBtnText}>Back to delivery</Text>
                </Pressable>
              </View>
            </View>
          ) : null}

          {viewState === "error" ? (
            <View style={styles.centerCard}>
              <View style={styles.errorIconWrap}>
                <AlertTriangle size={34} color="#DC2626" strokeWidth={2.2} />
              </View>
              <Text style={styles.stateTitle}>Payment not completed</Text>
              <Text style={styles.stateDesc}>
                {errorMessage ??
                  "Something interrupted the payment session. No funds were marked as delivered."}
              </Text>

              <View style={styles.btnStack}>
                {session?.reference ? (
                  <Pressable
                    onPress={() => void verifyPayment(session.reference)}
                    style={styles.secondaryBtn}
                  >
                    <RefreshCw size={15} color="#0B0F19" strokeWidth={2.2} />
                    <Text style={styles.secondaryBtnText}>
                      I already paid — check status
                    </Text>
                  </Pressable>
                ) : null}
                <Pressable
                  onPress={() => void startCheckout(true)}
                  style={styles.primaryBtn}
                >
                  <Text style={styles.primaryBtnText}>Retry payment</Text>
                </Pressable>
              </View>
            </View>
          ) : null}
        </View>

        {/* Bottom Verify Bar */}
        {viewState === "checkout" && session ? (
          <View style={styles.footerBar}>
            <View style={styles.footerInfo}>
              <ShieldCheck size={15} color="#059669" strokeWidth={2.2} />
              <Text style={styles.footerHint} numberOfLines={2}>
                Paid via bank app or USSD? Tap Verify to confirm immediately.
              </Text>
            </View>
            <Pressable
              disabled={checkingSilent || completedRef.current}
              onPress={() =>
                void verifyPayment(session.reference, { silent: true })
              }
              style={[
                styles.verifyBtn,
                checkingSilent && { opacity: 0.65 },
              ]}
            >
              {checkingSilent ? (
                <ActivityIndicator size="small" color="#FFFFFF" />
              ) : (
                <Text style={styles.verifyBtnText}>Verify</Text>
              )}
            </Pressable>
          </View>
        ) : null}
      </SafeAreaView>
    </Modal>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: "#FFFFFF" },
  header: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingHorizontal: 16,
    paddingVertical: 10,
    borderBottomWidth: 1,
    borderBottomColor: "#E5E7EB",
  },
  closeBtn: {
    width: 40,
    height: 40,
    borderRadius: 20,
    backgroundColor: "#F3F4F6",
    alignItems: "center",
    justifyContent: "center",
  },
  headerCenter: { alignItems: "center", gap: 2, flex: 1, paddingHorizontal: 8 },
  securePill: {
    flexDirection: "row",
    alignItems: "center",
    gap: 5,
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 999,
    backgroundColor: "#ECFDF5",
  },
  secureText: { fontSize: 12, fontWeight: "700", color: "#065F46" },
  trackingText: { fontSize: 11, color: "#64748B", fontWeight: "500" },
  amountStrip: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingHorizontal: 16,
    paddingVertical: 10,
    backgroundColor: "#0B0F19",
  },
  amountLabel: { fontSize: 12, fontWeight: "600", color: "#CBD5E1" },
  amountSub: { fontSize: 11, color: "#94A3B8", marginTop: 2 },
  amountValue: {
    fontSize: 20,
    fontWeight: "800",
    color: "#FFFFFF",
    letterSpacing: -0.4,
  },
  progressTrack: { height: 2, backgroundColor: "#E5E7EB", width: "100%" },
  progressFill: { height: 2, backgroundColor: "#059669" },
  body: { flex: 1, backgroundColor: "#F8FAFC" },
  webview: { flex: 1, backgroundColor: "#FFFFFF" },
  webviewLoader: {
    position: "absolute",
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: "#FFFFFF",
  },
  centerCard: {
    flex: 1,
    alignItems: "center",
    justifyContent: "center",
    paddingHorizontal: 28,
  },
  successIconWrap: {
    width: 72,
    height: 72,
    borderRadius: 36,
    backgroundColor: "#ECFDF5",
    alignItems: "center",
    justifyContent: "center",
    marginBottom: 16,
  },
  warnIconWrap: {
    width: 72,
    height: 72,
    borderRadius: 36,
    backgroundColor: "#FEF3C7",
    alignItems: "center",
    justifyContent: "center",
    marginBottom: 16,
  },
  errorIconWrap: {
    width: 72,
    height: 72,
    borderRadius: 36,
    backgroundColor: "#FEE2E2",
    alignItems: "center",
    justifyContent: "center",
    marginBottom: 16,
  },
  stateTitle: {
    fontSize: 20,
    fontWeight: "700",
    color: "#0B0F19",
    marginTop: 14,
    textAlign: "center",
  },
  stateDesc: {
    fontSize: 13,
    lineHeight: 20,
    color: "#64748B",
    textAlign: "center",
    marginTop: 8,
    marginBottom: 24,
  },
  receiptAmount: {
    fontSize: 32,
    fontWeight: "800",
    color: "#059669",
    letterSpacing: -0.6,
    marginTop: 6,
    marginBottom: 20,
  },
  receiptBox: {
    width: "100%",
    backgroundColor: "#FFFFFF",
    borderRadius: 16,
    borderWidth: 1,
    borderColor: "#E5E7EB",
    padding: 16,
    gap: 10,
    marginBottom: 16,
  },
  receiptRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 12,
  },
  receiptKey: { fontSize: 12, color: "#64748B", fontWeight: "500" },
  receiptVal: { fontSize: 13, color: "#0B0F19", fontWeight: "600" },
  receiptMono: {
    fontSize: 11,
    color: "#334155",
    fontWeight: "600",
    maxWidth: "65%",
  },
  infoNote: {
    width: "100%",
    flexDirection: "row",
    alignItems: "flex-start",
    gap: 8,
    padding: 12,
    borderRadius: 12,
    backgroundColor: "#FFFBEB",
    borderWidth: 1,
    borderColor: "#FDE68A",
    marginBottom: 18,
  },
  infoNoteText: { flex: 1, fontSize: 12, lineHeight: 17, color: "#92400E" },
  btnStack: { width: "100%", gap: 10 },
  primaryBtn: {
    width: "100%",
    height: 50,
    borderRadius: 14,
    backgroundColor: "#059669",
    alignItems: "center",
    justifyContent: "center",
  },
  primaryBtnText: { color: "#FFFFFF", fontSize: 15, fontWeight: "700" },
  secondaryBtn: {
    width: "100%",
    height: 48,
    borderRadius: 14,
    backgroundColor: "#FFFFFF",
    borderWidth: 1,
    borderColor: "#CBD5E1",
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 8,
  },
  secondaryBtnText: { color: "#0B0F19", fontSize: 14, fontWeight: "600" },
  footerBar: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 12,
    paddingHorizontal: 16,
    paddingVertical: 10,
    backgroundColor: "#FFFFFF",
    borderTopWidth: 1,
    borderTopColor: "#E5E7EB",
  },
  footerInfo: { flex: 1, flexDirection: "row", alignItems: "center", gap: 8 },
  footerHint: { flex: 1, fontSize: 11, lineHeight: 15, color: "#475569" },
  verifyBtn: {
    minWidth: 82,
    height: 38,
    paddingHorizontal: 14,
    borderRadius: 10,
    backgroundColor: "#0B0F19",
    alignItems: "center",
    justifyContent: "center",
  },
  verifyBtnText: { color: "#FFFFFF", fontSize: 13, fontWeight: "700" },
});