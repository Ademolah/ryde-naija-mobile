export type ToastVariant = "success" | "error" | "warning" | "info";

export interface ToastItem {
  id: number;
  variant: ToastVariant;
  title: string;
  message?: string;
  durationMs: number;
}

export interface ConfirmOptions {
  title: string;
  message?: string;
  confirmLabel?: string;
  cancelLabel?: string;
  tone?: "default" | "danger";
  choicesTitle?: string;
  choices?: string[];
}

export interface ConfirmResult {
  confirmed: boolean;
  choice?: string;
}

interface ActiveConfirm extends ConfirmOptions {
  id: number;
  resolve: (result: ConfirmResult) => void;
}

interface FeedbackSnapshot {
  toast: ToastItem | null;
  confirm: ActiveConfirm | null;
}

type Listener = () => void;

const listeners = new Set<Listener>();
let nextId = 1;
let snapshot: FeedbackSnapshot = { toast: null, confirm: null };

function emit() {
  for (const listener of listeners) {
    listener();
  }
}

export function subscribeFeedback(listener: Listener): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function getFeedbackSnapshot(): FeedbackSnapshot {
  return snapshot;
}

function showToast(
  variant: ToastVariant,
  title: string,
  message?: string,
  durationMs = 3400
) {
  snapshot = {
    ...snapshot,
    toast: {
      id: nextId++,
      variant,
      title,
      message,
      durationMs,
    },
  };
  emit();
}

export function dismissToast(id?: number) {
  if (!snapshot.toast) return;
  if (id !== undefined && snapshot.toast.id !== id) return;
  snapshot = { ...snapshot, toast: null };
  emit();
}

export const toast = {
  success: (title: string, message?: string, durationMs?: number) =>
    showToast("success", title, message, durationMs),
  error: (title: string, message?: string, durationMs?: number) =>
    showToast("error", title, message, durationMs ?? 4200),
  warning: (title: string, message?: string, durationMs?: number) =>
    showToast("warning", title, message, durationMs ?? 3800),
  info: (title: string, message?: string, durationMs?: number) =>
    showToast("info", title, message, durationMs),
  dismiss: dismissToast,
};

export function confirmAction(options: ConfirmOptions): Promise<ConfirmResult> {
  // Resolve any lingering confirmation safely before replacing it
  if (snapshot.confirm) {
    snapshot.confirm.resolve({ confirmed: false });
  }

  return new Promise<ConfirmResult>((resolve) => {
    snapshot = {
      ...snapshot,
      confirm: {
        ...options,
        id: nextId++,
        resolve,
      },
    };
    emit();
  });
}

export function resolveConfirm(result: ConfirmResult) {
  const current = snapshot.confirm;
  if (!current) return;
  snapshot = { ...snapshot, confirm: null };
  emit();
  current.resolve(result);
}