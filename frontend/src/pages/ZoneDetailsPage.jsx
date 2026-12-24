import { useCallback } from "react";
import { Link, useLocation, useParams } from "react-router-dom";
import { AlertTriangle, ArrowLeft, Loader2, Pencil } from "lucide-react";
import { useAuth } from "../hooks/AuthContext";
import { useAsync } from "../hooks/useAsync";
import { getZone } from "../services/zoneService";
import { formatMoney, formatTimestamp } from "../utils/zoneFormat";

const card = "rounded-2xl border border-slate-200 bg-white p-5 shadow-sm sm:p-6";

function StatusBadge({ configured }) {
  return <span className={`inline-flex rounded-full px-2.5 py-1 text-xs font-medium ${configured ? "bg-green-50 text-green-700" : "bg-amber-50 text-amber-800"}`}>
    {configured ? "Configured" : "Not Configured"}
  </span>;
}

function RateCell({ value }) {
  return <td className="whitespace-nowrap px-4 py-3 text-right tabular-nums text-slate-700">{formatMoney(value) ?? "—"}</td>;
}

export default function ZoneDetailsPage() {
  const { zoneId } = useParams();
  const location = useLocation();
  const { user } = useAuth();
  const { loading, data: zone, error, retry } = useAsync(useCallback(() => getZone(zoneId), [zoneId]));
  const timestamp = formatTimestamp(zone?.updated_at);

  if (loading) return <p className="flex items-center gap-2 text-slate-600"><Loader2 className="animate-spin" size={16} aria-hidden="true" />Loading zone…</p>;
  if (error) return <div role="alert" className="text-red-700"><p className="flex items-center gap-2"><AlertTriangle size={16} aria-hidden="true" />{error.status === 404 ? "This zone does not exist." : error.message || "Could not load zone details."}</p>
    {error.status !== 404 && <button type="button" onClick={retry} className="mt-3 rounded-lg bg-blue-600 px-3 py-1.5 text-sm text-white">Retry</button>}
    <Link to="/zones" className="mt-3 inline-flex items-center gap-1 text-sm text-slate-600 hover:underline"><ArrowLeft size={14} aria-hidden="true" />Back to Zones</Link>
  </div>;

  const byCategory = Object.fromEntries(zone.rates.map((rate) => [rate.worker_category, rate]));
  const updatedAt = timestamp ? `${timestamp.date} · ${timestamp.time}` : "Not configured";
  const canEdit = user?.role === "ADMIN";
  const savedNotice = location.state?.notice;

  return <section className="mx-auto min-w-0 max-w-6xl">
    <Link to="/zones" className="mb-4 inline-flex items-center gap-2 text-sm font-medium text-slate-600 hover:text-slate-900"><ArrowLeft size={16} aria-hidden="true" />Back to Zones</Link>
    <div>
      <h1 className="text-2xl font-semibold text-slate-900">{zone.name} - Details</h1>
      <p className="mt-1 text-slate-600">View zone wage configuration</p>
    </div>
    {savedNotice && <p role="status" className="mt-4 rounded-lg bg-green-50 p-3 text-sm text-green-800">{savedNotice}</p>}

    <div className="mt-6">
      <div className={card}>
        <h2 className="text-lg font-semibold text-slate-900">Zone Information</h2>
        <dl className="mt-4 grid gap-4 sm:grid-cols-2">
          <div><dt className="text-sm text-slate-500">Zone Name</dt><dd className="mt-1 font-medium text-slate-900">{zone.name}</dd></div>
          <div><dt className="text-sm text-slate-500">Configuration Status</dt><dd className="mt-1"><StatusBadge configured={zone.configured} /></dd></div>
          <div><dt className="text-sm text-slate-500">Created At</dt><dd className="mt-1 text-sm text-slate-900">{formatTimestamp(zone.created_at)?.date ?? "—"}</dd></div>
          <div><dt className="text-sm text-slate-500">Last Updated</dt><dd className="mt-1 text-sm text-slate-900">{updatedAt}</dd></div>
        </dl>
      </div>

    </div>

    <div className={`${card} mt-5 p-0 sm:p-0`}>
      <div className="border-b border-slate-100 px-5 py-4 sm:px-6">
        <h2 className="text-lg font-semibold text-slate-900">Wage Configuration</h2>
        <p className="mt-1 text-sm text-slate-600">All saved amounts are shown with two decimal places.</p>
      </div>
      <div className="overflow-x-auto">
        <table className="w-full min-w-[680px] text-sm">
          <thead className="bg-slate-50 text-left text-xs text-slate-600"><tr>
            <th scope="col" className="px-4 py-3 font-semibold">Worker Category</th>
            <th scope="col" className="px-4 py-3 text-right font-semibold">Daily Wages (₹)</th>
            <th scope="col" className="px-4 py-3 text-right font-semibold">Basic Rate (₹)</th>
            <th scope="col" className="px-4 py-3 text-right font-semibold">DA Rate (₹)</th>
            <th scope="col" className="px-4 py-3 text-right font-semibold">OT Wage (₹)</th>
          </tr></thead>
          <tbody className="divide-y divide-slate-100">
            {["Skilled", "Semi-Skilled", "Unskilled"].map((category) => {
              const rate = byCategory[category];
              const hasRate = rate && [rate.daily_wages, rate.basic_rate, rate.da_rate, rate.ot_wage].every((value) => value !== null && value !== undefined);
              return <tr key={category}>
                <th scope="row" className="whitespace-nowrap px-4 py-3 text-left font-medium text-slate-900">{category}</th>
                {hasRate ? <><RateCell value={rate.daily_wages} /><RateCell value={rate.basic_rate} /><RateCell value={rate.da_rate} /><RateCell value={rate.ot_wage} /></>
                  : <td colSpan={4} className="px-4 py-3 text-center text-sm text-amber-800">Not configured</td>}
              </tr>;
            })}
          </tbody>
        </table>
      </div>
      <div className="flex flex-col-reverse gap-3 border-t border-slate-200 bg-slate-50 px-5 py-4 sm:flex-row sm:justify-end sm:px-6">
        <Link to="/zones" className="inline-flex items-center justify-center rounded-lg border border-slate-300 bg-white px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50">Back to Zones</Link>
        {canEdit ? <Link to={`/zones/${zone.id}/edit`} className="inline-flex items-center justify-center gap-2 rounded-lg bg-blue-600 px-4 py-2 text-sm font-medium text-white hover:bg-blue-700"><Pencil size={15} aria-hidden="true" />Edit Zone</Link>
          : <button type="button" disabled title="Only administrators can edit wage rates" className="inline-flex cursor-not-allowed items-center justify-center gap-2 rounded-lg bg-blue-600 px-4 py-2 text-sm font-medium text-white opacity-50"><Pencil size={15} aria-hidden="true" />Edit Zone</button>}
      </div>
    </div>
  </section>;
}
