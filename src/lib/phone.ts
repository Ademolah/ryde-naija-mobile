/**
 * Extracts up to 10 local Nigerian mobile digits.
 * Handles 11-digit local ("09056664378"), 10-digit ("9056664378"),
 * and pasted "+234" / "00234" / "234" prefixes.
 */
export function extractNigerianLocalDigits(raw: string): string {
  let digits = raw.replace(/\D/g, "");

  if (digits.startsWith("00234")) {
    digits = digits.slice(5);
  } else if (digits.startsWith("234") && digits.length > 10) {
    digits = digits.slice(3);
  }

  return digits.replace(/^0+/, "").slice(0, 10);
}

/** Formats local input for fields with a separate "+234" prefix box: "905 666 4378". */
export function formatNigerianLocalPhone(raw: string): string {
  const digits = extractNigerianLocalDigits(raw);
  if (digits.length <= 3) return digits;
  if (digits.length <= 6) return `${digits.slice(0, 3)} ${digits.slice(3)}`;
  return `${digits.slice(0, 3)} ${digits.slice(3, 6)} ${digits.slice(6)}`;
}

/** True when input contains 10 local digits after stripping +234 / leading 0. */
export function isValidNigerianPhone(raw: string): boolean {
  return extractNigerianLocalDigits(raw).length === 10;
}

/** Returns E.164 ("+2349056664378"), or "" if empty. */
export function toE164Nigeria(raw: string): string {
  const digits = extractNigerianLocalDigits(raw);
  return digits ? `+234${digits}` : "";
}

/** For single-field inputs that keep "+234" inside the TextInput value. */
export function normalizeNigerianE164Input(raw: string): string {
  const trimmed = raw.trim();
  if (!trimmed || trimmed === "+") return "+234";

  const digits = trimmed.replace(/\D/g, "");
  if (digits === "2" || digits === "23" || digits === "234") {
    return "+234";
  }

  const withoutCountry = digits.startsWith("00234")
    ? digits.slice(5)
    : digits.startsWith("234")
      ? digits.slice(3)
      : digits;

  return `+234${withoutCountry.replace(/^0+/, "").slice(0, 10)}`;
}