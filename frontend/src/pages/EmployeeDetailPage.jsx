import { useCallback } from "react";
import { Link, useLocation, useParams } from "react-router-dom";
import { AlertTriangle, ArrowLeft, Loader2, Pencil } from "lucide-react";
import { useAsync } from "../hooks/useAsync";
import { getEmployee } from "../services/employeeService";

function Badge({ children, tone }) {
  const styles = {
    green: "bg-green-50 text-green-700 ring-green-600/20",
    amber: "bg-amber-50 text-amber-800 ring-amber-600/20",
    red: "bg-red-50 text-red-700 ring-red-600/20",
  };
  return <span className={"inline-flex rounded-full px-2.5 py-1 text-xs font-medium ring-1 ring-inset " + styles[tone]}>{children}</span>;
}

function Row({ label, children }) {
  return <div className="grid gap-1 py-3 sm:grid-cols-[11rem_1fr] sm:gap-4">
    <dt className="text-sm text-slate-500">{label}</dt><dd className="min-w-0 break-words text-sm font-medium text-slate-900">{children || "—"}</dd>
  </div>;
}

function dateLabel(value) {
  if (!value) return "—";
  return new Intl.DateTimeFormat(undefined, { year: "numeric", month: "short", day: "numeric" }).format(new Date(value + "T00:00:00"));
}

function timestampLabel(value) {
  if (!value) return "—";
  return new Intl.DateTimeFormat(undefined, { dateStyle: "medium", timeStyle: "short" }).format(new Date(value));
}

function Card({ title, children }) {
  return <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm sm:p-6">
    <h2 className="border-b border-slate-100 pb-3 text-lg font-semibold text-slate-900">{title}</h2>
    <dl className="divide-y divide-slate-100">{children}</dl>
  </section>;
}

export default function EmployeeDetailPage() {
  const { employeeId } = useParams();
  const location = useLocation();
  const fetcher = useCallback(() => getEmployee(employeeId), [employeeId]);
  const { loading, data, error, retry } = useAsync(fetcher);

  if (loading) return <p className="flex items-center gap-2 text-slate-600"><Loader2 className="animate-spin" size={16} aria-hidden="true" />Loading employee…</p>;
  if (error) return <div role="alert" className="rounded-xl border border-red-200 bg-red-50 p-5 text-red-800">
    <p className="flex items-center gap-2"><AlertTriangle size={16} aria-hidden="true" />{error.message || "Employee details could not be loaded."}</p>
    <button type="button" onClick={retry} className="mt-3 rounded-lg bg-blue-600 px-3 py-1.5 text-sm text-white">Retry</button>
    <Link to="/employees" className="ml-3 text-sm font-medium underline">Back to Employees</Link>
  </div>;

  return <section className="mx-auto max-w-6xl min-w-0">
    <div className="flex flex-wrap items-start justify-between gap-3">
      <div className="flex items-start gap-3">
        <Link to="/employees" aria-label="Back to Employees" className="mt-1 rounded-lg border border-slate-300 p-2 text-slate-600 hover:bg-slate-50"><ArrowLeft size={17} /></Link>
        <div>
          <p className="text-sm font-medium text-slate-500">{data.employee_code}</p>
          <h1 className="text-2xl font-semibold text-slate-900">{data.full_name || "Employee details"}</h1>
          <p className="mt-1 text-slate-600">{data.designation || "No designation recorded"}</p>
        </div>
      </div>
      <Link to={"/employees/" + employeeId + "/edit"} className="inline-flex items-center gap-2 rounded-lg bg-blue-600 px-4 py-2 text-sm font-medium text-white hover:bg-blue-700">
        <Pencil size={15} aria-hidden="true" />Edit Employee
      </Link>
    </div>

    {location.state?.employeeUpdated && <p role="status" className="mt-4 rounded-lg bg-green-50 p-3 text-sm text-green-800">Employee updated successfully.</p>}

    <div className="mt-6 grid gap-4 xl:grid-cols-2">
      <Card title="Basic Information">
        <Row label="Employee Code">{data.employee_code}</Row>
        <Row label="Full Name">{data.full_name}</Row>
        <Row label="Age">{data.age}</Row>
        <Row label="Designation">{data.designation}</Row>
        <Row label="Date of Joining">{dateLabel(data.date_of_joining)}</Row>
      </Card>
      <Card title="Employee Status">
        <div className="flex flex-wrap items-center gap-3 py-4">
          <span className="text-sm font-medium text-slate-600">Validity</span>
          <Badge tone={data.is_valid ? "green" : "red"}>{data.is_valid ? "Valid" : "Invalid"}</Badge>
          <span className="ml-2 text-sm font-medium text-slate-600">Operational status</span>
          <Badge tone={data.is_active ? "green" : "red"}>{data.is_active ? "Active" : "Inactive"}</Badge>
        </div>
        {!data.is_valid && data.missing_fields?.length > 0 &&
          <div className="border-t border-amber-100 py-3">
            <p className="text-sm font-medium text-amber-900">Fields needed for Valid status</p>
            <ul className="mt-2 list-inside list-disc text-sm text-amber-800">{data.missing_fields.map((field) => <li key={field}>{field} missing or invalid</li>)}</ul>
          </div>}
      </Card>

      <Card title="Assignment">
        <Row label="Client">{data.client_name || <span className="text-slate-500">Unassigned</span>}</Row>
        <Row label="Location">{data.location}</Row>
        <Row label="Zone Role">{data.worker_category}</Row>
        <Row label="Supervisor">{data.supervisor_name ? data.supervisor_name + (data.supervisor_employee_id ? " (" + data.supervisor_employee_id + ")" : "") : "—"}</Row>
      </Card>
      <Card title="Contact Information">
        <Row label="Mobile">{data.mobile_number}</Row>
        <Row label="Aadhaar">{data.aadhaar_masked}</Row>
      </Card>
      <Card title="Statutory Information">
        <Row label="EPFO Number">{data.epfo_masked}</Row>
        <Row label="ESIC Number">{data.esic_masked}</Row>
      </Card>
      <Card title="Bank Information">
        <Row label="Account Number">{data.bank_account_masked}</Row>
        <Row label="IFSC Code">{data.ifsc_code}</Row>
      </Card>
      <Card title="Record History">
        <Row label="Created At">{timestampLabel(data.created_at)}</Row>
        <Row label="Last Updated">{timestampLabel(data.updated_at)}</Row>
        <Row label="Created By">{data.created_by}</Row>
        <Row label="Updated By">{data.updated_by}</Row>
      </Card>
    </div>
  </section>;
}
