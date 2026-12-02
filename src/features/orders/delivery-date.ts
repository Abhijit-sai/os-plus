const businessDateFormatter = new Intl.DateTimeFormat("en-CA", {
  timeZone: "Asia/Kolkata", year: "numeric", month: "2-digit", day: "2-digit",
});

export function indiaBusinessDate(now = new Date()) {
  const parts = businessDateFormatter.formatToParts(now);
  const part = (name: string) => parts.find(entry => entry.type === name)?.value;
  return `${part("year")}-${part("month")}-${part("day")}`;
}

// Match the India business-day boundary used by the operational listing RPC.
export function deliveryDayOffset(value: string | null, now = new Date()): number | null {
  if (!value || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return null;
  const due = Date.parse(`${value}T00:00:00Z`);
  return Number.isFinite(due) ? (due - Date.parse(`${indiaBusinessDate(now)}T00:00:00Z`)) / 86_400_000 : null;
}
