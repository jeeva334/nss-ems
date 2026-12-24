import { useCallback, useEffect, useState } from "react";
import { Link, useLocation, useNavigate, useSearchParams } from "react-router-dom";
import { AlertTriangle, Loader2, Plus, Search, UsersRound } from "lucide-react";
import { listEmployees } from "../services/employeeService";
import { listClients } from "../services/clientService";
import { useAsync } from "../hooks/useAsync";

const PAGE_SIZE = 20;

async function loadClientChoices() {
  const first = await listClients({ page: 1, page_size: 100 });
  const clients = [...first.items];
  for (let page = 2; page <= Math.ceil(first.total / first.page_size); page += 1) {
    const next = await listClients({ page, page_size: 100 });
    clients.push(...next.items);
  }
  return clients;
}

function Badge({ children, tone }) {
  const styles = {
    green: "bg-green-50 text-green-700 ring-green-600/20",
    amber: "bg-amber-50 text-amber-800 ring-amber-600/20",
    red: "bg-red-50 text-red-700 ring-red-600/20",
    slate: "bg-slate-100 text-slate-700 ring-slate-500/20",
  };
  return <span className={"inline-flex whitespace-nowrap rounded-full px-2.5 py-1 text-xs font-medium ring-1 ring-inset " + styles[tone]}>{children}</span>;
}

function EmployeePagination({ page, pageSize, total, onChange }) {
  const lastPage = Math.max(1, Math.ceil(total / pageSize));
  const from = total ? (page - 1) * pageSize + 1 : 0;
  const to = Math.min(page * pageSize, total);
  let first = Math.max(1, page - 2);
  let last = Math.min(lastPage, first + 4);
  first = Math.max(1, last - 4);
  const button = "rounded-lg border px-3 py-1.5 text-sm disabled:opacity-40";
  return <div className="flex flex-col gap-3 border-t border-slate-100 px-4 py-3 text-sm text-slate-600 sm:flex-row sm:items-center sm:justify-between">
    <span>Showing {from} to {to} of {total} employees</span>
    <nav aria-label="Employee pages" className="flex items-center gap-1">
      <button type="button" className={button + " border-slate-300"} disabled={page <= 1} onClick={() => onChange(page - 1)}>Previous</button>
      {Array.from({ length: Math.max(0, last - first + 1) }, (_, index) => first + index).map((number) =>
        <button key={number} type="button" aria-current={number === page ? "page" : undefined}
          onClick={() => onChange(number)}
          className={"min-w-9 rounded-lg border px-3 py-1.5 text-sm " + (number === page ? "border-blue-600 bg-blue-600 font-semibold text-white" : "border-slate-300 bg-white hover:bg-slate-50")}>
          {number}
        </button>)}
      <button type="button" className={button + " border-slate-300"} disabled={page >= lastPage} onClick={() => onChange(page + 1)}>Next</button>
    </nav>
  </div>;
}

export default function EmployeeListPage() {
  const navigate = useNavigate();
  const location = useLocation();
  const [params, setParams] = useSearchParams();
  const q = params.get("q") || "";
  const clientId = params.get("client_id") || "";
  const status = params.get("status") || "";
  const validity = params.get("validity") || "";
  const page = Number(params.get("page") || 1);
  const [search, setSearch] = useState(q);
  const [clientFilter, setClientFilter] = useState(clientId);
  const [statusFilter, setStatusFilter] = useState(status);
  const [validityFilter, setValidityFilter] = useState(validity);
  const [notice] = useState(() => location.state?.employeeCreated ? {
    message: location.state.isValid
      ? "Employee created successfully. Completeness status: Valid."
      : "Employee created successfully. Completeness status: Invalid.",
    employeeId: location.state.employeeId,
    isValid: location.state.isValid === true,
  } : null);

  useEffect(() => {
    setSearch(q);
    setClientFilter(clientId);
    setStatusFilter(status);
    setValidityFilter(validity);
  }, [q, clientId, status, validity]);

  useEffect(() => {
    if (location.state?.employeeCreated) {
      navigate(location.pathname + location.search, { replace: true, state: null });
    }
  }, []);

  const fetchEmployees = useCallback(
    () => listEmployees({ q, client_id: clientId, status, validity, page, page_size: PAGE_SIZE }),
    [q, clientId, status, validity, page],
  );
  const employees = useAsync(fetchEmployees);
  const clients = useAsync(useCallback(loadClientChoices, []));

  const updateUrl = (values) => {
    const next = new URLSearchParams();
    Object.entries(values).forEach(([key, value]) => {
      if (value !== "" && value != null) next.set(key, String(value));
    });
    setParams(next);
  };
  const searchSubmit = (event) => {
    event.preventDefault();
    updateUrl({ q: search.trim(), client_id: clientFilter, status: statusFilter, validity: validityFilter, page: 1 });
  };
  const reset = () => {
    setSearch("");
    setClientFilter("");
    setStatusFilter("");
    setValidityFilter("");
    setParams({});
  };

  return <section className="min-w-0">
    <div className="flex flex-wrap items-start justify-between gap-3">
      <div>
        <h1 className="text-2xl font-semibold text-slate-900">Employees</h1>
        <p className="mt-1 text-slate-600">Manage employee records</p>
      </div>
      <button type="button" onClick={() => navigate("/employees/new")}
        className="inline-flex items-center gap-2 rounded-lg bg-blue-600 px-4 py-2 text-sm font-medium text-white hover:bg-blue-700 focus:outline-none focus:ring-2 focus:ring-blue-500 focus:ring-offset-2">
        <Plus size={16} aria-hidden="true" />Create Employee
      </button>
    </div>

    {notice && <p role="status" className="mt-4 rounded-lg bg-green-50 p-3 text-sm text-green-800">
      {notice.message}{!notice.isValid && notice.employeeId && <> Complete the required fields to mark this record Valid. <Link className="font-medium underline" to={"/employees/" + notice.employeeId}>View missing fields</Link>.</>}
    </p>}

    <form onSubmit={searchSubmit} className="mt-6 rounded-2xl border border-slate-200 bg-white p-5 shadow-sm sm:p-6">
      <h2 className="text-lg font-semibold text-slate-900">Filter &amp; Search</h2>
      <p className="mt-1 text-sm text-slate-600">Search by employee code, name, client or status</p>
      <div className="mt-4 grid gap-3 md:grid-cols-2 xl:grid-cols-4">
        <label className="relative block xl:col-span-2">
          <span className="sr-only">Search employees</span>
          <Search size={16} className="absolute left-3 top-3 text-slate-400" aria-hidden="true" />
          <input value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Search by employee code or name..."
            className="w-full rounded-lg border border-slate-300 py-2 pl-9 pr-3 text-sm focus:border-blue-500 focus:outline-none focus:ring-2 focus:ring-blue-100" />
        </label>
        <label className="block">
          <span className="sr-only">Filter by client</span>
          <select value={clientFilter} onChange={(event) => setClientFilter(event.target.value)} disabled={clients.loading || !!clients.error}
            className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm disabled:bg-slate-100">
            <option value="">All Clients</option>
            {clients.data?.map((client) => <option key={client.id} value={client.id}>{client.client_name}</option>)}
          </select>
        </label>
        <label className="block">
          <span className="sr-only">Filter by status</span>
          <select value={statusFilter} onChange={(event) => setStatusFilter(event.target.value)}
            className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm">
            <option value="">All Status</option><option value="ACTIVE">Active</option><option value="INACTIVE">Inactive</option>
          </select>
        </label>
        <label className="block">
          <span className="sr-only">Filter by validity</span>
          <select value={validityFilter} onChange={(event) => setValidityFilter(event.target.value)}
            className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm">
            <option value="">All Validity</option><option value="VALID">Valid</option><option value="INVALID">Invalid</option>
          </select>
        </label>
      </div>
      {clients.error && <p role="alert" className="mt-3 text-sm text-red-700">
        Client choices could not be loaded. <button type="button" onClick={clients.retry} className="font-medium underline">Retry</button>
      </p>}
      <div className="mt-4 flex flex-wrap gap-2">
        <button type="submit" className="rounded-lg bg-blue-600 px-4 py-2 text-sm font-medium text-white hover:bg-blue-700">Search</button>
        <button type="button" onClick={reset} className="rounded-lg border border-slate-300 bg-white px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50">Reset</button>
      </div>
    </form>

    <div className="mt-5 overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
      <div className="border-b border-slate-100 px-5 py-4 sm:px-6">
        <h2 className="text-lg font-semibold text-slate-900">Employee List</h2>
      </div>
      {employees.loading && <p className="flex items-center gap-2 p-6 text-slate-600"><Loader2 className="animate-spin" size={16} aria-hidden="true" />Loading employees…</p>}
      {employees.error && <div role="alert" className="p-6 text-red-700">
        <p className="flex items-center gap-2"><AlertTriangle size={16} aria-hidden="true" />{employees.error.message || "Employees could not be loaded."}</p>
        <button type="button" onClick={employees.retry} className="mt-3 rounded-lg bg-blue-600 px-3 py-1.5 text-sm text-white">Retry</button>
      </div>}
      {employees.data && employees.data.items.length === 0 && <div className="p-10 text-center text-slate-600">
        <UsersRound className="mx-auto mb-2 text-slate-400" aria-hidden="true" />
        {q || clientId || status || validity ? "No employees match these filters." : "No employees yet. Create the first employee to get started."}
      </div>}
      {employees.data && employees.data.items.length > 0 && <>
        <div className="overflow-x-auto">
          <table className="w-full min-w-[1260px] text-left text-sm">
            <thead className="bg-slate-50 text-xs text-slate-600"><tr>
              {["Employee Code", "Employee Name", "Designation", "Client", "Location", "Zone Role", "Supervisor", "Mobile", "Validity", "Status", "Actions"].map((heading) =>
                <th key={heading} scope="col" className="whitespace-nowrap px-4 py-3 font-semibold">{heading}</th>)}
            </tr></thead>
            <tbody className="divide-y divide-slate-100">
              {employees.data.items.map((employee) => <tr key={employee.id} className="hover:bg-slate-50">
                <td className="whitespace-nowrap px-4 py-3 font-semibold"><Link className="text-blue-700 hover:underline" to={"/employees/" + employee.id}>{employee.employee_code}</Link></td>
                <td className="px-4 py-3 font-medium text-slate-900">{employee.full_name || "—"}</td>
                <td className="px-4 py-3">{employee.designation || "—"}</td>
                <td className="px-4 py-3">{employee.client_name || <span className="text-slate-500">Unassigned</span>}</td>
                <td className="px-4 py-3">{employee.location || "—"}</td>
                <td className="px-4 py-3">{employee.worker_category || "—"}</td>
                <td className="px-4 py-3">{employee.supervisor_name || "—"}</td>
                <td className="whitespace-nowrap px-4 py-3">{employee.mobile_masked || "—"}</td>
                <td className="px-4 py-3"><Badge tone={employee.is_valid ? "green" : "red"}>{employee.is_valid ? "Valid" : "Invalid"}</Badge></td>
                <td className="px-4 py-3"><Badge tone={employee.is_active ? "green" : "red"}>{employee.is_active ? "Active" : "Inactive"}</Badge></td>
                <td className="px-4 py-3"><Link to={"/employees/" + employee.id} aria-label={"View " + (employee.full_name || employee.employee_code)}
                  className="rounded-lg border border-slate-300 px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50">View</Link></td>
              </tr>)}
            </tbody>
          </table>
        </div>
        <EmployeePagination page={employees.data.page} pageSize={employees.data.page_size} total={employees.data.total}
          onChange={(nextPage) => updateUrl({ q, client_id: clientId, status, validity, page: nextPage })} />
      </>}
    </div>
  </section>;
}
