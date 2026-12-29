const IST = "Asia/Kolkata";

/** The server writes times in UTC, sometimes without a zone ("2026-12-24T08:40:18"). A browser would read
 * those as local time and show them 5 h 30 min early in India, so a time with no zone is read as UTC. */
export const serverDate = (iso: string) => new Date(/(Z|[+-]\d\d:?\d\d)$/.test(iso) || !iso.includes("T") && !iso.includes(" ") ? iso : `${iso.replace(" ", "T")}Z`);

export const formatDate = (iso: string) =>
  new Intl.DateTimeFormat("en-IN", { day: "numeric", month: "short", year: "numeric", timeZone: IST }).format(serverDate(iso));

export const formatTime = (iso: string) =>
  new Intl.DateTimeFormat("en-IN", { hour: "numeric", minute: "2-digit", timeZone: IST }).format(serverDate(iso));

export const formatInr = (n: number) =>
  new Intl.NumberFormat("en-IN", { style: "currency", currency: "INR", maximumFractionDigits: 0 }).format(n);
