export function formatMoney(value) {
  if (value === null || value === undefined || value === "") return null;
  const [whole = "0", fraction = ""] = String(value).split(".");
  return `₹${BigInt(whole || "0").toLocaleString("en-IN")}.${fraction.padEnd(2, "0").slice(0, 2)}`;
}

export function formatTimestamp(value) {
  if (!value) return null;
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return null;
  return {
    date: new Intl.DateTimeFormat("en-IN", { day: "2-digit", month: "short", year: "numeric" }).format(date),
    time: new Intl.DateTimeFormat("en-IN", { hour: "2-digit", minute: "2-digit", hour12: true }).format(date),
  };
}

export function formatRateSummary(rate) {
  const values = [rate?.daily_wages, rate?.basic_rate, rate?.da_rate, rate?.ot_wage];
  if (values.some((value) => value === null || value === undefined)) return "Not Configured";
  return values.map(formatMoney).join(" / ");
}
