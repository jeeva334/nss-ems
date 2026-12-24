import { useCallback, useEffect, useState } from "react";
import { Link, useLocation, useNavigate, useSearchParams } from "react-router-dom";
import { AlertTriangle, Building2, Loader2, Plus, Search } from "lucide-react";
import { listClients } from "../services/clientService";
import { useAsync } from "../hooks/useAsync";
import StatusBadge from "../components/StatusBadge";
import Pagination from "../components/Pagination";

const PAGE_SIZE = 20;

export default function ClientListPage() {
  const navigate = useNavigate();
  const location = useLocation();
  const [params, setParams] = useSearchParams();
  const [createdNotice] = useState(() => location.state?.clientCreated ? "Client created successfully." : null);
  const q = params.get("q") || "", status = params.get("status") || "";
  const page = Number(params.get("page") || 1);
  const [text, setText] = useState(q);
  const fetcher = useCallback(() => listClients({ q, status, page, page_size: PAGE_SIZE }), [q, status, page]);
  const { loading, data, error, retry } = useAsync(fetcher);

  useEffect(() => {
    if (location.state?.clientCreated) navigate(`${location.pathname}${location.search}`, { replace: true, state: null });
  }, []);

  const update = (patch) => {
    const next = new URLSearchParams(params);
    Object.entries({ page: 1, ...patch }).forEach(([k, v]) => (v ? next.set(k, v) : next.delete(k)));
    setParams(next);
  };

  return (
    <section>
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div><h1 className="text-2xl font-semibold">Client Management</h1>
          <p className="mt-1 text-slate-600">Client companies, their Managers and assigned Supervisors.</p></div>
        <button onClick={() => navigate("/clients/new")} className="flex items-center gap-2 rounded-lg bg-blue-600 px-4 py-2 text-sm font-medium text-white hover:bg-blue-700">
          <Plus size={16} aria-hidden /> Create Client</button>
      </div>
      <form role="search" onSubmit={(e) => { e.preventDefault(); update({ q: text.trim(), status }); }} className="mt-6 flex flex-wrap gap-3">
        <div className="relative min-w-[16rem] flex-1">
          <Search size={16} className="absolute left-3 top-3 text-slate-400" aria-hidden />
          <input aria-label="Search clients" value={text} onChange={(e) => setText(e.target.value)} placeholder="Search by client name or code"
            className="w-full rounded-lg border border-slate-300 py-2 pl-9 pr-3 text-sm" />
        </div>
        <select aria-label="Filter by client status" className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm" value={status}
          onChange={(e) => update({ q, status: e.target.value })}>
          <option value="">All statuses</option><option value="ACTIVE">Active</option><option value="INACTIVE">Inactive</option>
        </select>
        <button type="submit" className="rounded-lg border border-slate-300 bg-white px-4 py-2 text-sm">Search</button>
      </form>
      {createdNotice && <p role="status" className="mt-4 rounded-lg bg-green-50 p-3 text-sm text-green-800">{createdNotice}</p>}
      <div className="mt-4 overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
        {loading && <p className="flex items-center gap-2 p-6 text-slate-600"><Loader2 className="animate-spin" size={16} /> Loading clients…</p>}
        {error && <div role="alert" className="p-6 text-red-700"><p className="flex items-center gap-2"><AlertTriangle size={16} /> {error.message}</p>
          <button onClick={retry} className="mt-3 rounded-lg bg-blue-600 px-3 py-1.5 text-sm text-white">Retry</button></div>}
        {data && data.items.length === 0 && <div className="p-10 text-center text-slate-600"><Building2 className="mx-auto mb-2 text-slate-400" aria-hidden />
          {q || status ? "No clients match these filters." : "No clients yet. Create the first client to get started."}</div>}
        {data && data.items.length > 0 && (<>
          <div className="overflow-x-auto"><table className="w-full text-left text-sm">
            <thead className="bg-slate-50 text-slate-600"><tr>{["Reference No", "Client", "Manager", "Contact", "Status", ""].map((h) => (
              <th key={h} scope="col" className="whitespace-nowrap px-4 py-3 font-medium">{h || <span className="sr-only">Actions</span>}</th>))}</tr></thead>
            <tbody className="divide-y divide-slate-100">{data.items.map((c) => (
              <tr key={c.id} className="hover:bg-slate-50">
                <td className="whitespace-nowrap px-4 py-3 font-medium">{c.reference_no || c.client_code || "—"}</td>
                <td className="px-4 py-3"><Link className="text-blue-700 hover:underline" to={`/clients/${c.id}`}>{c.client_name}</Link></td>
                <td className="px-4 py-3">{c.manager ? c.manager.full_name : <span className="text-amber-700">Unassigned</span>}</td>
                <td className="px-4 py-3"><span>{c.email || c.contact_email || c.contact_name || "—"}</span>
                  {(c.phone || c.contact_phone) && <span className="block text-xs text-slate-500">{c.phone || c.contact_phone}</span>}</td>
                <td className="px-4 py-3"><StatusBadge value={c.status} /></td>
                <td className="px-4 py-3"><Link className="text-blue-700 hover:underline" to={`/clients/${c.id}`} aria-label={`View ${c.client_name}`}>View</Link></td>
              </tr>))}</tbody></table></div>
          <Pagination page={data.page} pageSize={data.page_size} total={data.total} onChange={(p) => update({ q, status, page: p })} />
        </>)}
      </div>
    </section>
  );
}
