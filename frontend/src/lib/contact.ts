/** Contact details from the onboarding form, checked the same way as the backend (voice/base.py, api/companies.py). */

export const EMAIL_ERROR = "Enter a valid email, like name@example.com";
export const MOBILE_ERROR = "Enter a 10-digit Indian mobile number starting with 6, 7, 8 or 9, like 98765 43210.";

/** Trimmed and lowercased; "" means no email. Returns null when it is not a valid address. */
export function cleanEmail(raw: string): string | null {
  const value = raw.trim().toLowerCase();
  if (!value) return "";
  return /^[^\s@]+@[^\s@]+\.[a-z]{2,}$/.test(value) ? value : null;
}

/** 98765 43210, 09876543210, 919876543210 and +91 98765-43210 all give +919876543210. "" means no number.
 *  Returns null for anything that is not a 10-digit Indian mobile starting with 6 to 9. */
export function cleanMobile(raw: string): string | null {
  const text = raw.trim();
  let digits = text.replace(/\D/g, "");
  if (!digits || text === "+91") return "";
  if (text.startsWith("+")) {
    if (!digits.startsWith("91")) return null;
    digits = digits.slice(2);
  } else if (digits.length === 11 && digits.startsWith("0")) digits = digits.slice(1);
  else if (digits.length === 12 && digits.startsWith("91")) digits = digits.slice(2);
  return /^[6-9]\d{9}$/.test(digits) ? `+91${digits}` : null;
}

/** +919876543210 as +91 98765 43210, for showing the number back to the founder. */
export const showMobile = (e164: string) => (e164.length === 13 ? `+91 ${e164.slice(3, 8)} ${e164.slice(8)}` : e164);
