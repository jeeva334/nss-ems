import { useCallback } from "react";
import { Link } from "react-router-dom";
import { AlertTriangle, Eye, Loader2, Pencil } from "lucide-react";
import { useAuth } from "../hooks/AuthContext";
import { useAsync } from "../hooks/useAsync";
import { listZones } from "../services/zoneService";
import { formatRateSummary, formatTimestamp } from "../utils/zoneFormat";

function StatusBadge({ configured }) {
  return <span className={`inline-flex whitespace-nowrap rounded-full px-2.5 py-1 text-xs font-medium ${configured ? "bg-green-50 text-green-700" : "bg-amber-50 text-amber-800"}`}>
    {configured ? "Configured" : "Not Configured"}
  </span>;
}

function ActionLink({ to, children, icon: Icon, primary = false }) {
  return <Link to={to} className={`inline-flex items-center justify-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-medium focus:outline-none focus:ring-2 focus:ring-blue-500 focus:ring-offset-2 ${primary ? "bg-blue-600 text-white hover:bg-blue-700" : "border border-slate-300 bg-white text-slate-700 hover:bg-slate-50"}`}>
    <Icon size={14} aria-hidden="true" />{children}
  </Link>;
}

export default function ZoneManagementPage() {
  const { user } = useAuth();
  const { loading, data, error, retry } = useAsync(useCallback(listZones, []));
  const isAdmin = user?.role === "ADMIN";

  return <section className="min-w-0">
    <div>
      <h1 className="text-2xl font-semibold text-slate-900">Zone Management</h1>
      <p className="mt-1 text-slate-600">Manage zones and worker wage rates</p>
    </div>

    <div className="mt-6 overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
      <div className="border-b border-slate-100 px-5 py-4 sm:px-6">
        <h2 className="text-lg font-semibold text-slate-900">Zone Configuration</h2>
        <p className="mt-1 text-sm text-slate-600">View and manage wage rates for each zone</p>
      </div>
      {loading && <p className="flex items-center gap-2 p-6 text-slate-600"><Loader2 className="animate-spin" size={16} aria-hidden="true" />Loading zones…</p>}
      {error && <div role="alert" className="p-6 text-red-700"><p className="flex items-center gap-2"><AlertTriangle size={16} aria-hidden="true" />{error.message || "Could not load zones."}</p>
        <button type="button" onClick={retry} className="mt-3 rounded-lg bg-blue-600 px-3 py-1.5 text-sm text-white hover:bg-blue-700">Retry</button>
      </div>}
      {data && <div className="overflow-x-auto">
        <table className="w-full min-w-[1120px] text-left text-sm">
          <thead className="bg-slate-50 text-xs text-slate-600">
            <tr>
              <th scope="col" className="px-4 py-3 font-semibold">Zone</th>
              {["Skilled", "Semi-Skilled", "Unskilled"].map((category) => <th scope="col" key={category} className="px-4 py-3 font-semibold">
                <span className="block">{category}</span><span className="mt-0.5 block font-normal text-slate-500">Daily / Basic / DA / OT</span>
              </th>)}
              <th scope="col" className="px-4 py-3 font-semibold">Last Updated</th>
              <th scope="col" className="px-4 py-3 font-semibold">Status</th>
              <th scope="col" className="px-4 py-3 font-semibold">Actions</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {data.items.map((zone) => {
              const timestamp = formatTimestamp(zone.updated_at);
              const rates = Object.fromEntries(zone.rates.map((rate) => [rate.worker_category, rate]));
              return <tr key={zone.id}>
                <th scope="row" className="whitespace-nowrap px-4 py-4 font-semibold text-slate-900">{zone.name}</th>
                {["Skilled", "Semi-Skilled", "Unskilled"].map((category) => <td key={category} className="whitespace-nowrap px-4 py-4 text-xs text-slate-700">{formatRateSummary(rates[category])}</td>)}
                <td className="whitespace-nowrap px-4 py-4 text-xs text-slate-600">{timestamp ? <><span className="block">{timestamp.date}</span><span>{timestamp.time}</span></> : "Not configured"}</td>
                <td className="px-4 py-4"><StatusBadge configured={zone.configured} /></td>
                <td className="px-4 py-4"><div className="flex items-center gap-2">
                  <ActionLink to={`/zones/${zone.id}`} icon={Eye}>View</ActionLink>
                  {isAdmin ? <ActionLink to={`/zones/${zone.id}/edit`} icon={Pencil} primary>Edit</ActionLink>
                    : <button type="button" disabled title="Only administrators can edit wage rates" className="inline-flex cursor-not-allowed items-center gap-1.5 rounded-lg bg-blue-600 px-3 py-1.5 text-xs font-medium text-white opacity-50"><Pencil size={14} aria-hidden="true" />Edit</button>}
                </div></td>
              </tr>;
            })}
          </tbody>
        </table>
        {data.items.length === 0 && <p className="p-6 text-sm text-slate-600">No zones are available.</p>}
      </div>}
    </div>
  </section>;
}
