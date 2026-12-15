const IST_TIMEZONE = "Asia/Kolkata";

function toValidDate(value: Date | string | number | null | undefined): Date | null {
  if (value === null || value === undefined || value === "") return null;
  const date = value instanceof Date ? value : new Date(value);
  return Number.isNaN(date.getTime()) ? null : date;
}

/**
 * Formats a date in IST ("Dec 14, 2026").
 */
export function formatISTDate(value: Date | string | number | null | undefined, fallback = "-"): string {
  const date = toValidDate(value);
  if (!date) return fallback;
  return new Intl.DateTimeFormat("en-US", {
    timeZone: IST_TIMEZONE,
    month: "short",
    day: "2-digit",
    year: "numeric",
  }).format(date);
}

/**
 * Formats a date in IST ("14 Dec, 2026").
 */
export function formatISTDayMonthYear(value: Date | string | number | null | undefined, fallback = "-"): string {
  const date = toValidDate(value);
  if (!date) return fallback;
  const parts = new Intl.DateTimeFormat("en-GB", {
    timeZone: IST_TIMEZONE,
    day: "2-digit",
    month: "short",
    year: "numeric",
  }).formatToParts(date);
  const day = parts.find((p) => p.type === "day")?.value ?? "";
  const month = parts.find((p) => p.type === "month")?.value ?? "";
  const year = parts.find((p) => p.type === "year")?.value ?? "";
  return `${day} ${month}, ${year}`;
}

/**
 * Formats time in IST ("10:56 PM").
 */
export function formatISTTime(value: Date | string | number | null | undefined, fallback = ""): string {
  const date = toValidDate(value);
  if (!date) return fallback;
  return new Intl.DateTimeFormat("en-US", {
    timeZone: IST_TIMEZONE,
    hour: "2-digit",
    minute: "2-digit",
    hour12: true,
  }).format(date);
}

/**
 * Formats full date and time in IST ("December 14, 2026 at 10:56 PM").
 */
export function formatISTDateTime(value: Date | string | number | null | undefined, fallback = "Recently"): string {
  const date = toValidDate(value);
  if (!date) return fallback;
  const datePart = new Intl.DateTimeFormat("en-US", {
    timeZone: IST_TIMEZONE,
    month: "long",
    day: "2-digit",
    year: "numeric",
  }).format(date);
  return `${datePart} at ${formatISTTime(date)}`;
}

/**
 * Formats compact date and time in IST ("Dec 14, 10:56 PM").
 */
export function formatISTShortDateTime(value: Date | string | number | null | undefined, fallback = "-"): string {
  const date = toValidDate(value);
  if (!date) return fallback;
  const datePart = new Intl.DateTimeFormat("en-US", {
    timeZone: IST_TIMEZONE,
    month: "short",
    day: "2-digit",
  }).format(date);
  return `${datePart}, ${formatISTTime(date)}`;
}

/**
 * Formats day, month, and time in IST ("14 Dec, 10:56 PM").
 */
export function formatISTDayMonthTime(value: Date | string | number | null | undefined, fallback = "-"): string {
  const date = toValidDate(value);
  if (!date) return fallback;
  const parts = new Intl.DateTimeFormat("en-GB", {
    timeZone: IST_TIMEZONE,
    day: "2-digit",
    month: "short",
  }).formatToParts(date);
  const day = parts.find((p) => p.type === "day")?.value ?? "";
  const month = parts.find((p) => p.type === "month")?.value ?? "";
  return `${day} ${month}, ${formatISTTime(date)}`;
}
