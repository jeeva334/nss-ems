import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Link } from "react-router-dom";
import {
  AlertTriangle,
  ArrowRight,
  CalendarDays,
  CheckCircle2,
  Download,
  Loader2,
  RefreshCw,
  Search,
  UsersRound,
  X,
} from "lucide-react";
import { useAsync } from "../hooks/useAsync";
import {
  applyAttendanceBulk,
  getAttendanceReport,
  listAttendanceClients,
  updateAttendanceRecord,
} from "../services/attendanceService";

const TIME_ZONE = "Asia/Kolkata";
const STATUS_OPTIONS = [
  { value: "P", label: "Present", color: "green" },
  { value: "A", label: "Absent", color: "red" },
  { value: "WO", label: "Weekly Off", color: "blue" },
  { value: "L", label: "Leave", color: "orange" },
  { value: "H", label: "Holiday", color: "purple" },
];
const STATUS_STYLES = {
  P: "border-green-200 bg-green-50 text-green-800 focus:ring-green-200",
  A: "border-red-200 bg-red-50 text-red-800 focus:ring-red-200",
  WO: "border-blue-200 bg-blue-50 text-blue-800 focus:ring-blue-200",
  L: "border-orange-200 bg-orange-50 text-orange-800 focus:ring-orange-200",
  H: "border-purple-200 bg-purple-50 text-purple-800 focus:ring-purple-200",
  "": "border-slate-200 bg-slate-50 text-slate-500 focus:ring-slate-200",
};

function todayInPortalTimeZone() {
  const parts = new Intl.DateTimeFormat("en-GB", {
    timeZone: TIME_ZONE,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(new Date());
  const value = Object.fromEntries(parts.map(({ type, value }) => [type, value]));
  return `${value.year}-${value.month}-${value.day}`;
}

function formatDate(value, options = { day: "2-digit", month: "short", year: "numeric" }) {
  if (!value) return "—";
  const [year, month, day] = value.split("-").map(Number);
  return new Date(Date.UTC(year, month - 1, day)).toLocaleDateString("en-IN", { ...options, timeZone: "UTC" });
}

function dateInMonth(year, month, day) {
  return `${year}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
}

function isEligibleOn(employee, value, today) {
  return employee.is_active && value <= today
    && (!employee.date_of_joining || employee.date_of_joining <= value);
}

function labelForStatus(status) {
  return status ? STATUS_OPTIONS.find((item) => item.value === status)?.label || status : "Not Marked (-)";
}

function StatCard({ title, value, color, footnote }) {
  return <div className="min-w-0 rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
    <p className="truncate text-xs font-medium text-slate-500">{title}</p>
    <p className={`mt-2 text-2xl font-semibold ${color}`}>{value ?? 0}</p>
    {footnote && <p className="mt-1 text-[11px] text-purple-700">{footnote}</p>}
  </div>;
}

function BulkConfirmDialog({ details, busy, onCancel, onConfirm }) {
  const overwritten = details.existingCount;
  return <div className="fixed inset-0 z-50 grid place-items-center bg-slate-950/55 p-4" role="presentation">
    <div role="dialog" aria-modal="true" aria-labelledby="attendance-confirm-title"
      className="w-full max-w-lg rounded-2xl border border-slate-200 bg-white p-6 shadow-2xl sm:p-7">
      <div className="flex items-start justify-between gap-3">
        <div>
          <p className="text-xs font-semibold uppercase tracking-wide text-indigo-700">Confirm bulk action</p>
          <h2 id="attendance-confirm-title" className="mt-1 text-xl font-semibold text-slate-900">Apply Attendance to All Employees</h2>
        </div>
        <button type="button" onClick={onCancel} disabled={busy} aria-label="Close confirmation"
          className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-100 disabled:opacity-50"><X size={18} /></button>
      </div>
      <p className="mt-4 rounded-xl border border-indigo-100 bg-indigo-50 p-4 text-sm leading-6 text-indigo-950">
        This will mark <strong>{details.count} {details.count === 1 ? "employee" : "employees"}</strong> as <strong>{details.statusLabel}</strong> for <strong>{formatDate(details.date)}</strong>.
      </p>
      <dl className="mt-4 grid grid-cols-[auto_1fr] gap-x-4 gap-y-2 text-sm">
        <dt className="text-slate-500">Client</dt><dd className="font-medium text-slate-900">{details.clientName}</dd>
        <dt className="text-slate-500">Employees</dt><dd className="font-medium text-slate-900">{details.count} {details.scope === "all_eligible_employees" ? "eligible for the selected date" : "selected"}</dd>
        <dt className="text-slate-500">Status</dt><dd className="font-medium text-slate-900">{details.statusLabel}</dd>
        <dt className="text-slate-500">Date</dt><dd className="font-medium text-slate-900">{formatDate(details.date)}</dd>
      </dl>
      {overwritten > 0 && <p role="note" className="mt-4 rounded-lg border border-amber-200 bg-amber-50 p-3 text-sm text-amber-900">
        {details.status == null
          ? `${overwritten} existing attendance ${overwritten === 1 ? "record will" : "records will"} be cleared.`
          : `${overwritten} existing attendance ${overwritten === 1 ? "record will" : "records will"} be overwritten.`}
      </p>}
      {details.scope === "all_eligible_employees" && <p className="mt-3 text-xs leading-5 text-slate-500">This action covers the full eligible employee list for this client, regardless of the current search or table selection.</p>}
      <div className="mt-6 flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
        <button type="button" onClick={onCancel} disabled={busy}
          className="rounded-lg border border-slate-300 bg-white px-4 py-2.5 text-sm font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50">Cancel</button>
        <button type="button" onClick={onConfirm} disabled={busy}
          className="inline-flex items-center justify-center gap-2 rounded-lg bg-indigo-600 px-4 py-2.5 text-sm font-semibold text-white hover:bg-indigo-700 disabled:cursor-wait disabled:opacity-60">
          {busy ? <Loader2 className="animate-spin" size={16} /> : <CheckCircle2 size={16} />}
          {busy ? "Applying…" : "Confirm & Apply"}
        </button>
      </div>
    </div>
  </div>;
}

function ChangeCellDialog({ employee, date, currentStatus, nextStatus, busy, onCancel, onConfirm }) {
  return <div className="fixed inset-0 z-50 grid place-items-center bg-slate-950/55 p-4" role="presentation">
    <div role="dialog" aria-modal="true" aria-labelledby="cell-confirm-title"
      className="w-full max-w-md rounded-2xl border border-slate-200 bg-white p-6 shadow-2xl">
      <h2 id="cell-confirm-title" className="text-lg font-semibold text-slate-900">Change saved attendance?</h2>
      <p className="mt-2 text-sm leading-6 text-slate-600">
        {currentStatus ? `Replace ${labelForStatus(currentStatus)} with ${labelForStatus(nextStatus)} for ` : "Clear attendance for "}
        <strong className="text-slate-900">{employee.full_name}</strong> on <strong className="text-slate-900">{formatDate(date)}</strong>?
      </p>
      <div className="mt-6 flex justify-end gap-2">
        <button type="button" onClick={onCancel} disabled={busy} className="rounded-lg border border-slate-300 px-4 py-2 text-sm font-medium">Cancel</button>
        <button type="button" onClick={onConfirm} disabled={busy} className="rounded-lg bg-indigo-600 px-4 py-2 text-sm font-semibold text-white disabled:opacity-60">
          {busy ? "Saving…" : "Confirm Change"}
        </button>
      </div>
    </div>
  </div>;
}

function HoursDialog({ employee, date, record, busy, onCancel, onSave }) {
  const [status, setStatus] = useState(record?.status || "");
  const [dutyHours, setDutyHours] = useState(record ? String(record.duty_hours) : "0");
  const [overtimeHours, setOvertimeHours] = useState(record ? String(record.overtime_hours) : "0");
  const [error, setError] = useState("");
  const submit = (event) => {
    event.preventDefault();
    if (!status) {
      setError("Choose an attendance status before saving hours.");
      return;
    }
    setError("");
    onSave({ status, dutyHours, overtimeHours });
  };
  return <div className="fixed inset-0 z-50 grid place-items-center bg-slate-950/55 p-4" role="presentation">
    <form role="dialog" aria-modal="true" aria-labelledby="hours-title" onSubmit={submit}
      className="w-full max-w-md rounded-2xl border border-slate-200 bg-white p-6 shadow-2xl">
      <h2 id="hours-title" className="text-lg font-semibold text-slate-900">Edit duty and overtime</h2>
      <p className="mt-1 text-sm text-slate-600">{employee.full_name} · {employee.employee_code} · {formatDate(date)}</p>
      <label className="mt-5 block text-sm font-medium text-slate-700" htmlFor="hours-status">Attendance status</label>
      <select id="hours-status" required value={status} onChange={(event) => setStatus(event.target.value)}
        className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm">
        <option value="">Select status</option>
        {STATUS_OPTIONS.map((option) => <option key={option.value} value={option.value}>{option.label} ({option.value})</option>)}
      </select>
      {record && status && status !== record.status && <p className="mt-2 rounded-lg border border-amber-200 bg-amber-50 p-2.5 text-xs text-amber-900">This will replace the saved {labelForStatus(record.status)} status with {labelForStatus(status)}.</p>}
      <div className="mt-4 grid grid-cols-2 gap-3">
        <label className="text-sm font-medium text-slate-700" htmlFor="duty-hours">Duty hours
          <input id="duty-hours" type="number" min="0" max="24" step="0.25" value={dutyHours} onChange={(event) => setDutyHours(event.target.value)}
            className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 font-normal" />
        </label>
        <label className="text-sm font-medium text-slate-700" htmlFor="overtime-hours">Overtime hours
          <input id="overtime-hours" type="number" min="0" max="24" step="0.25" value={overtimeHours} onChange={(event) => setOvertimeHours(event.target.value)}
            className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 font-normal" />
        </label>
      </div>
      {error && <p role="alert" className="mt-3 text-sm text-red-700">{error}</p>}
      <div className="mt-6 flex justify-end gap-2">
        <button type="button" onClick={onCancel} disabled={busy} className="rounded-lg border border-slate-300 px-4 py-2 text-sm font-medium">Cancel</button>
        <button type="submit" disabled={busy} className="inline-flex items-center gap-2 rounded-lg bg-indigo-600 px-4 py-2 text-sm font-semibold text-white disabled:opacity-60">
          {busy && <Loader2 className="animate-spin" size={15} />} Save hours
        </button>
      </div>
    </form>
  </div>;
}

function csvEscape(value) {
  return `"${String(value ?? "").replaceAll('"', '""')}"`;
}

function downloadCsv(report) {
  const recordsByEmployee = new Map();
  for (const record of report.records) {
    const entries = recordsByEmployee.get(record.employee_id) || new Map();
    entries.set(record.attendance_date, record);
    recordsByEmployee.set(record.employee_id, entries);
  }
  const dates = Array.from({ length: report.days_in_month }, (_, index) => dateInMonth(report.year, report.month, index + 1));
  const rows = [["Employee Code", "Employee Name", "Skill", ...dates, "OT Hours", "Duty Hours", "Present", "Absent"]];
  for (const employee of report.employees) {
    const byDate = recordsByEmployee.get(employee.id) || new Map();
    const employeeRecords = report.records.filter((record) => record.employee_id === employee.id);
    const present = employeeRecords.filter((record) => record.status === "P").length;
    const absent = employeeRecords.filter((record) => record.status === "A").length;
    const overtime = employeeRecords.reduce((sum, record) => sum + Number(record.overtime_hours || 0), 0);
    const duty = employeeRecords.reduce((sum, record) => sum + Number(record.duty_hours || 0), 0);
    rows.push([
      employee.employee_code,
      employee.full_name,
      employee.worker_category || "",
      ...dates.map((day) => {
        if (day > report.today || (employee.date_of_joining && day < employee.date_of_joining)) return "";
        return byDate.get(day)?.status || "-";
      }),
      overtime.toFixed(2), duty.toFixed(2), present, absent,
    ]);
  }
  const content = `\uFEFF${rows.map((row) => row.map(csvEscape).join(",")).join("\r\n")}`;
  const url = URL.createObjectURL(new Blob([content], { type: "text/csv;charset=utf-8" }));
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = `attendance-${report.year}-${String(report.month).padStart(2, "0")}.csv`;
  anchor.click();
  URL.revokeObjectURL(url);
}

export default function AttendancePage() {
  const today = useMemo(todayInPortalTimeZone, []);
  const currentMonth = Number(today.slice(5, 7));
  const currentYear = Number(today.slice(0, 4));
  const [clientId, setClientId] = useState("");
  const [monthFilter, setMonthFilter] = useState(currentMonth);
  const [yearFilter, setYearFilter] = useState(currentYear);
  const [appliedMonth, setAppliedMonth] = useState(currentMonth);
  const [appliedYear, setAppliedYear] = useState(currentYear);
  const [selectedDate, setSelectedDate] = useState(today);
  const [status, setStatus] = useState("P");
  const [scope, setScope] = useState("all_eligible_employees");
  const [selectedIds, setSelectedIds] = useState(() => new Set());
  const [search, setSearch] = useState("");
  const [view, setView] = useState("month");
  const [pendingBulk, setPendingBulk] = useState(false);
  const [pendingCell, setPendingCell] = useState(null);
  const [savingBulk, setSavingBulk] = useState(false);
  const [savingRecord, setSavingRecord] = useState(false);
  const [hoursEmployee, setHoursEmployee] = useState(null);
  const [notice, setNotice] = useState(null);
  const bulkLock = useRef(false);
  const recordLock = useRef(false);

  const clientChoices = useAsync(listAttendanceClients);
  useEffect(() => {
    if (!clientId && clientChoices.data?.length) setClientId(String(clientChoices.data[0].id));
  }, [clientId, clientChoices.data]);

  const fetchReport = useCallback(() => clientId
    ? getAttendanceReport({
      client_id: Number(clientId), month: appliedMonth, year: appliedYear, selected_date: selectedDate,
    })
    : Promise.resolve(null), [clientId, appliedMonth, appliedYear, selectedDate]);
  const reportState = useAsync(fetchReport);
  const report = reportState.data;
  const selectedClient = clientChoices.data?.find((client) => String(client.id) === clientId);

  useEffect(() => setSelectedIds(new Set()), [clientId, selectedDate]);

  const recordMap = useMemo(() => {
    const map = new Map();
    for (const record of report?.records || []) map.set(`${record.employee_id}:${record.attendance_date}`, record);
    return map;
  }, [report?.records]);

  const filteredEmployees = useMemo(() => (report?.employees || []).filter((employee) => {
    const term = search.trim().toLowerCase();
    return !term || employee.employee_code.toLowerCase().includes(term) || employee.full_name.toLowerCase().includes(term);
  }), [report?.employees, search]);
  const eligibleVisible = filteredEmployees.filter((employee) => employee.eligible_on_selected_date);
  const selectedEligibleIds = [...selectedIds].filter((id) => report?.employees.some(
    (employee) => employee.id === id && employee.eligible_on_selected_date));
  const targetIds = scope === "all_eligible_employees"
    ? (report?.employees || []).filter((employee) => employee.eligible_on_selected_date).map((employee) => employee.id)
    : selectedEligibleIds;
  const targetIdSet = useMemo(() => new Set(targetIds), [targetIds.join(",")]);
  const overwrittenCount = (report?.records || []).filter((record) =>
    record.attendance_date === selectedDate && targetIdSet.has(record.employee_id)).length;
  const selectedStatus = STATUS_OPTIONS.find((option) => option.value === status);

  const visibleDates = useMemo(() => {
    if (!report) return [];
    if (view === "day") return [selectedDate];
    return Array.from({ length: report.days_in_month }, (_, index) => dateInMonth(report.year, report.month, index + 1));
  }, [report, selectedDate, view]);

  const updateDateAndPeriod = (value) => {
    if (!value) return;
    setSelectedDate(value);
    const [year, month] = value.split("-").map(Number);
    setYearFilter(year);
    setMonthFilter(month);
    setAppliedYear(year);
    setAppliedMonth(month);
  };

  const applyFilters = () => {
    setAppliedMonth(Number(monthFilter));
    setAppliedYear(Number(yearFilter));
    const [dateYear, dateMonth, dateDay] = selectedDate.split("-").map(Number);
    if (dateYear !== Number(yearFilter) || dateMonth !== Number(monthFilter)) {
      const candidate = dateInMonth(yearFilter, monthFilter, 1);
      const nextDate = candidate > today ? today : candidate;
      setSelectedDate(nextDate);
    }
    setSelectedIds(new Set());
    setNotice(null);
  };

  const toggleEmployee = (id) => setSelectedIds((current) => {
    const next = new Set(current);
    if (next.has(id)) next.delete(id); else next.add(id);
    return next;
  });

  const toggleVisible = () => setSelectedIds((current) => {
    const next = new Set(current);
    const allSelected = eligibleVisible.length > 0 && eligibleVisible.every((employee) => next.has(employee.id));
    for (const employee of eligibleVisible) {
      if (allSelected) next.delete(employee.id); else next.add(employee.id);
    }
    return next;
  });

  const saveCell = async (employee, attendanceDate, nextStatus) => {
    const oldRecord = recordMap.get(`${employee.id}:${attendanceDate}`);
    const normalizedStatus = nextStatus || null;
    if ((oldRecord?.status || null) === normalizedStatus || recordLock.current) {
      setPendingCell(null);
      return;
    }
    recordLock.current = true;
    setSavingRecord(true);
    setNotice(null);
    try {
      const result = await updateAttendanceRecord({
        client_id: Number(clientId),
        employee_id: employee.id,
        attendance_date: attendanceDate,
        status: normalizedStatus,
        expected_snapshot: report.snapshot_tokens?.[attendanceDate] || report.snapshot_token,
      });
      setNotice({ tone: "success", message: normalizedStatus
        ? `${employee.full_name} marked ${labelForStatus(normalizedStatus)} for ${formatDate(attendanceDate)}.`
        : `Attendance cleared for ${employee.full_name} on ${formatDate(attendanceDate)}.` });
      setPendingCell(null);
      if (result) reportState.retry();
    } catch (error) {
      setNotice({ tone: "error", message: error.message || "Attendance could not be updated." });
      setPendingCell(null);
      if (error.status === 409) reportState.retry();
    } finally {
      recordLock.current = false;
      setSavingRecord(false);
    }
  };

  const onCellChange = (employee, attendanceDate, nextStatus) => {
    const current = recordMap.get(`${employee.id}:${attendanceDate}`);
    const normalized = nextStatus || null;
    if ((current?.status || null) === normalized || savingRecord) return;
    if (current) {
      setPendingCell({ employee, date: attendanceDate, currentStatus: current.status, nextStatus: normalized });
      return;
    }
    saveCell(employee, attendanceDate, normalized);
  };

  const confirmBulk = async () => {
    if (!report || !targetIds.length || bulkLock.current) return;
    bulkLock.current = true;
    setSavingBulk(true);
    setNotice(null);
    try {
      const result = await applyAttendanceBulk({
        client_id: Number(clientId),
        attendance_date: selectedDate,
        status: status || null,
        scope,
        ...(scope === "selected_employees" ? { employee_ids: targetIds } : {}),
        expected_snapshot: report.snapshot_token,
      });
      const appliedStatus = status ? labelForStatus(status) : "Not Marked";
      setPendingBulk(false);
      setSelectedIds(new Set());
      setNotice({ tone: "success", message: `${result.affected} employee${result.affected === 1 ? "" : "s"} updated for ${formatDate(selectedDate)} as ${appliedStatus}. ${result.created} created, ${result.updated} overwritten, ${result.cleared} cleared.` });
      reportState.retry();
    } catch (error) {
      setNotice({ tone: "error", message: error.message || "Bulk attendance could not be applied." });
      if (error.status === 409) reportState.retry();
      setPendingBulk(false);
    } finally {
      bulkLock.current = false;
      setSavingBulk(false);
    }
  };

  const saveHours = async ({ status: nextStatus, dutyHours, overtimeHours }) => {
    if (!hoursEmployee || !report || recordLock.current) return;
    recordLock.current = true;
    setSavingRecord(true);
    setNotice(null);
    try {
      await updateAttendanceRecord({
        client_id: Number(clientId),
        employee_id: hoursEmployee.id,
        attendance_date: selectedDate,
        status: nextStatus,
        duty_hours: Number(dutyHours),
        overtime_hours: Number(overtimeHours),
        expected_snapshot: report.snapshot_tokens?.[selectedDate] || report.snapshot_token,
      });
      setHoursEmployee(null);
      setNotice({ tone: "success", message: `Attendance, duty hours, and overtime saved for ${hoursEmployee.full_name}.` });
      reportState.retry();
    } catch (error) {
      setNotice({ tone: "error", message: error.message || "Duty hours could not be saved." });
      if (error.status === 409) reportState.retry();
    } finally {
      recordLock.current = false;
      setSavingRecord(false);
    }
  };

  const targetExistingCount = overwrittenCount;
  const bulkDialogDetails = {
    clientName: report?.client_name || selectedClient?.client_name || "Selected client",
    count: targetIds.length,
    status: status || null,
    statusLabel: status ? `${selectedStatus?.label} (${status})` : "Not Marked (-), clear existing status",
    date: selectedDate,
    existingCount: targetExistingCount,
    scope,
  };

  const yearOptions = Array.from({ length: Math.max(currentYear - 2000 + 1, 1) }, (_, index) => currentYear - index);

  return <section className="mx-auto min-w-0 max-w-[1700px]">
    <header className="mb-5">
      <div>
        <div className="mb-2 flex items-center gap-2 text-xs text-slate-500">
          <Link to="/" className="hover:text-indigo-700">Dashboard</Link><ArrowRight size={12} aria-hidden="true" /><span className="font-medium text-slate-700">Attendance</span>
        </div>
        <h1 className="text-2xl font-semibold tracking-tight text-slate-950">Attendance Management</h1>
        <p className="mt-1 text-sm text-slate-600">View and update daily attendance by client.</p>
      </div>
    </header>

    {notice && <div role={notice.tone === "error" ? "alert" : "status"}
      className={`mb-4 flex items-start gap-2 rounded-lg border px-3.5 py-3 text-sm ${notice.tone === "error" ? "border-red-200 bg-red-50 text-red-800" : "border-green-200 bg-green-50 text-green-800"}`}>
      {notice.tone === "error" ? <AlertTriangle size={17} className="mt-0.5 shrink-0" /> : <CheckCircle2 size={17} className="mt-0.5 shrink-0" />}{notice.message}
    </div>}

    <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm sm:p-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div><h2 className="font-semibold text-slate-900">Filters</h2><p className="mt-0.5 text-xs text-slate-500">Choose an authorized client and reporting period.</p></div>
        <span className="inline-flex items-center gap-1.5 text-xs text-slate-500"><CalendarDays size={14} /> Dates use {TIME_ZONE}</span>
      </div>
      <div className="mt-4 grid gap-3 sm:grid-cols-2 xl:grid-cols-[minmax(220px,1.5fr)_minmax(150px,0.8fr)_minmax(120px,0.7fr)_auto_auto]">
        <label className="block text-xs font-medium text-slate-600">Client
          <select value={clientId} onChange={(event) => { setClientId(event.target.value); setSelectedIds(new Set()); setNotice(null); }}
            disabled={clientChoices.loading || !!clientChoices.error || !clientChoices.data?.length}
            className="mt-1.5 w-full rounded-lg border border-slate-300 bg-white px-3 py-2.5 text-sm font-normal text-slate-900 focus:border-indigo-500 focus:outline-none focus:ring-2 focus:ring-indigo-100 disabled:bg-slate-100">
            {!clientChoices.data?.length && <option value="">{clientChoices.loading ? "Loading clients…" : "No authorized clients"}</option>}
            {clientChoices.data?.map((client) => <option key={client.id} value={client.id}>{client.client_name}{!client.is_active ? " (Inactive)" : ""}</option>)}
          </select>
        </label>
        <label className="block text-xs font-medium text-slate-600">Month
          <select value={monthFilter} onChange={(event) => setMonthFilter(Number(event.target.value))}
            className="mt-1.5 w-full rounded-lg border border-slate-300 bg-white px-3 py-2.5 text-sm font-normal text-slate-900">
            {Array.from({ length: 12 }, (_, index) => <option key={index + 1} value={index + 1}>{new Date(2000, index, 1).toLocaleString("en", { month: "long" })}</option>)}
          </select>
        </label>
        <label className="block text-xs font-medium text-slate-600">Year
          <select value={yearFilter} onChange={(event) => setYearFilter(Number(event.target.value))}
            className="mt-1.5 w-full rounded-lg border border-slate-300 bg-white px-3 py-2.5 text-sm font-normal text-slate-900">
            {yearOptions.map((year) => <option key={year} value={year}>{year}</option>)}
          </select>
        </label>
        <button type="button" onClick={() => { setMonthFilter(currentMonth); setYearFilter(currentYear); setAppliedMonth(currentMonth); setAppliedYear(currentYear); setSelectedDate(today); setSelectedIds(new Set()); setNotice(null); }}
          className="self-end rounded-lg border border-slate-300 bg-white px-4 py-2.5 text-sm font-medium text-slate-700 hover:bg-slate-50">Today</button>
        <button type="button" onClick={applyFilters}
          className="self-end rounded-lg bg-indigo-600 px-4 py-2.5 text-sm font-semibold text-white hover:bg-indigo-700">Apply Filters</button>
      </div>
      {clientChoices.error && <p role="alert" className="mt-3 text-sm text-red-700">Authorized clients could not be loaded. <button type="button" onClick={clientChoices.retry} className="font-medium underline">Retry</button></p>}
      {!clientChoices.loading && !clientChoices.error && clientChoices.data?.length === 0 && <p className="mt-3 text-sm text-slate-600">No clients are currently assigned to your account.</p>}
    </div>

    {clientId && <>
      {reportState.loading && <div className="mt-5 flex items-center gap-2 rounded-xl border border-slate-200 bg-white p-5 text-sm text-slate-600"><Loader2 size={17} className="animate-spin" />Loading attendance records…</div>}
      {reportState.error && <div role="alert" className="mt-5 rounded-xl border border-red-200 bg-red-50 p-5 text-sm text-red-800">
        <p className="flex items-center gap-2"><AlertTriangle size={16} />{reportState.error.message || "Attendance could not be loaded."}</p>
        <button type="button" onClick={reportState.retry} className="mt-3 rounded-lg bg-indigo-600 px-3 py-1.5 font-medium text-white">Retry</button>
      </div>}

      {report && <>
        <div className="mt-5 flex flex-wrap items-end justify-between gap-3">
          <div><h2 className="text-lg font-semibold text-slate-900">Daily Summary</h2><p className="mt-0.5 text-xs text-slate-500">Employee counts for {formatDate(selectedDate)}; monthly figures below use employee-days.</p></div>
          <span className="text-xs text-slate-500">{report.client_name} · {report.employees.length} employees on record</span>
        </div>
        <div className="mt-3 grid grid-cols-2 gap-3 sm:grid-cols-3 xl:grid-cols-6">
          <StatCard title="Total Employees" value={report.daily_summary.total_employees} color="text-slate-900" />
          <StatCard title="Present" value={report.daily_summary.present} color="text-green-700" />
          <StatCard title="Absent" value={report.daily_summary.absent} color="text-red-700" />
          <StatCard title="Weekly Off" value={report.daily_summary.weekly_off} color="text-blue-700" />
          <StatCard title="Leave" value={report.daily_summary.leave} color="text-orange-700" />
          <StatCard title="Not Marked" value={report.daily_summary.not_marked} color="text-slate-700" footnote={`Holiday: ${report.daily_summary.holiday}`} />
        </div>
        <div className="mt-3 flex flex-wrap items-center gap-x-5 gap-y-1 rounded-xl border border-slate-200 bg-white px-4 py-3 text-xs text-slate-600">
          <strong className="text-slate-800">Month to date employee-days ({formatDate(`${report.year}-${String(report.month).padStart(2, "0")}-01`, { month: "long", year: "numeric" })}, through today):</strong>
          <span>Total {report.monthly_summary.total_employee_days}</span><span className="text-green-700">Present {report.monthly_summary.present}</span>
          <span className="text-red-700">Absent {report.monthly_summary.absent}</span><span className="text-blue-700">Weekly Off {report.monthly_summary.weekly_off}</span>
          <span className="text-orange-700">Leave {report.monthly_summary.leave}</span><span className="text-purple-700">Holiday {report.monthly_summary.holiday}</span>
          <span>Not Marked {report.monthly_summary.not_marked}</span>
        </div>

        <section className="mt-5 rounded-2xl border border-slate-200 bg-white p-4 shadow-sm sm:p-5">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div><h2 className="font-semibold text-slate-900">Bulk Actions</h2><p className="mt-1 text-xs text-slate-500">Mark all eligible employees for this client or only the rows you select.</p></div>
            <div className="inline-flex rounded-lg border border-slate-200 bg-slate-50 p-1 text-xs">
              <button type="button" aria-pressed={scope === "all_eligible_employees"} onClick={() => setScope("all_eligible_employees")}
                className={`rounded-md px-3 py-1.5 font-medium ${scope === "all_eligible_employees" ? "bg-white text-indigo-700 shadow-sm" : "text-slate-600"}`}>All eligible</button>
              <button type="button" aria-pressed={scope === "selected_employees"} onClick={() => setScope("selected_employees")}
                className={`rounded-md px-3 py-1.5 font-medium ${scope === "selected_employees" ? "bg-white text-indigo-700 shadow-sm" : "text-slate-600"}`}>Selected ({selectedEligibleIds.length})</button>
            </div>
          </div>
          <div className="mt-4 grid gap-3 sm:grid-cols-2 xl:grid-cols-[minmax(210px,1fr)_minmax(175px,0.8fr)_minmax(220px,1.5fr)_auto]">
            <label className="block text-xs font-medium text-slate-600">Attendance status
              <select value={status} onChange={(event) => setStatus(event.target.value)}
                className={`mt-1.5 w-full rounded-lg border px-3 py-2.5 text-sm font-medium ${STATUS_STYLES[status]}`}>
                {STATUS_OPTIONS.map((option) => <option key={option.value} value={option.value}>{option.label} ({option.value})</option>)}
                <option value="">Not Marked (-) · clear saved status</option>
              </select>
            </label>
            <label className="block text-xs font-medium text-slate-600">Attendance date
              <input type="date" max={report.today} value={selectedDate} onChange={(event) => updateDateAndPeriod(event.target.value)}
                className="mt-1.5 w-full rounded-lg border border-slate-300 bg-white px-3 py-2.5 text-sm text-slate-900" />
            </label>
            <p className="self-end rounded-lg bg-slate-50 px-3 py-2.5 text-xs leading-5 text-slate-600">
              This will mark <strong className="text-slate-900">{scope === "all_eligible_employees" ? report.daily_summary.total_employees : selectedEligibleIds.length}</strong> employees as <strong className="text-slate-900">{selectedStatus?.label || "Not Marked"}</strong> for <strong className="text-slate-900">{formatDate(selectedDate)}</strong>.
            </p>
            <button type="button" onClick={() => setPendingBulk(true)}
              disabled={!targetIds.length || selectedDate > report.today || savingBulk || !report.daily_summary.total_employees || !selectedClient?.is_active}
              className="inline-flex items-center justify-center gap-2 self-end rounded-lg bg-indigo-600 px-4 py-2.5 text-sm font-semibold text-white hover:bg-indigo-700 disabled:cursor-not-allowed disabled:bg-slate-300">
              <UsersRound size={16} />{scope === "all_eligible_employees" ? "Apply to All Employees" : "Apply to Selected"}
            </button>
          </div>
          {!selectedClient?.is_active && <p className="mt-3 text-xs text-amber-800">Attendance changes are disabled because this client is inactive.</p>}
          {selectedDate > report.today && <p className="mt-3 text-xs text-red-700">Attendance cannot be marked for a future date.</p>}
          {scope === "all_eligible_employees" && <p className="mt-3 text-xs text-slate-500">The all-employees action uses the full eligible client list, including employees outside the current search or visible table rows.</p>}
        </section>

        <section className="mt-5 overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 px-4 py-4 sm:px-5">
            <div><h2 className="font-semibold text-slate-900">Attendance Grid</h2><p className="mt-0.5 text-xs text-slate-500">{report.client_name} · {report.employees.length} employee rows</p></div>
            <div className="flex flex-wrap items-center gap-2">
              <label className="relative block">
                <span className="sr-only">Search employee name or code</span><Search size={15} className="absolute left-3 top-2.5 text-slate-400" aria-hidden="true" />
                <input value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Search name or code"
                  className="w-48 rounded-lg border border-slate-300 py-2 pl-9 pr-3 text-xs focus:border-indigo-500 focus:outline-none focus:ring-2 focus:ring-indigo-100" />
              </label>
              <label className="sr-only" htmlFor="attendance-view">View</label>
              <select id="attendance-view" value={view} onChange={(event) => setView(event.target.value)}
                className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-medium text-slate-700">
                <option value="month">By Month</option><option value="day">By Day</option>
              </select>
              <button type="button" onClick={() => downloadCsv(report)} disabled={reportState.loading}
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50"><Download size={14} />Export</button>
              <button type="button" onClick={reportState.retry} disabled={reportState.loading || pendingBulk || !!pendingCell || !!hoursEmployee}
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50"><RefreshCw size={14} className={reportState.loading ? "animate-spin" : ""} />Refresh</button>
            </div>
          </div>
          {report.employees.length === 0 ? <div className="p-12 text-center text-sm text-slate-600">
            <UsersRound size={26} className="mx-auto mb-2 text-slate-400" />No employees are currently assigned to this client.
          </div> : filteredEmployees.length === 0 ? <div className="p-10 text-center text-sm text-slate-600">No employees match this search.</div> : <div className="max-h-[68vh] overflow-auto">
            <table className="min-w-max border-separate border-spacing-0 text-left text-xs">
              <thead className="sticky top-0 z-30 bg-slate-50 text-slate-600 shadow-sm">
                <tr>
                  <th scope="col" className="sticky left-0 z-40 w-10 border-b border-r border-slate-200 bg-slate-50 px-3 py-3">
                    <input aria-label="Select all eligible visible employees" type="checkbox"
                      checked={eligibleVisible.length > 0 && eligibleVisible.every((employee) => selectedIds.has(employee.id))}
                      onChange={toggleVisible} className="size-4 rounded border-slate-300 text-indigo-600 focus:ring-indigo-500" />
                  </th>
                  <th scope="col" className="sticky left-10 z-40 min-w-28 border-b border-r border-slate-200 bg-slate-50 px-3 py-3 font-semibold">Employee Code</th>
                  <th scope="col" className="sticky left-[9rem] z-40 min-w-40 border-b border-r border-slate-200 bg-slate-50 px-3 py-3 font-semibold">Employee Name</th>
                  <th scope="col" className="border-b border-r border-slate-200 bg-slate-50 px-3 py-3 font-semibold">Skill</th>
                  {visibleDates.map((day) => <th key={day} scope="col" className="min-w-14 border-b border-r border-slate-200 bg-slate-50 px-2 py-3 text-center font-semibold" title={formatDate(day, { weekday: "long", day: "2-digit", month: "short" })}>
                    {view === "day" ? formatDate(day, { weekday: "short", day: "2-digit" }) : <><span className="block">{Number(day.slice(-2))}</span><span className="mt-0.5 block text-[10px] font-normal">{new Date(`${day}T00:00:00Z`).toLocaleDateString("en", { weekday: "short", timeZone: "UTC" })}</span></>}
                  </th>)}
                  <th scope="col" className="border-b border-r border-slate-200 bg-slate-50 px-3 py-3 text-right font-semibold">OT</th>
                  <th scope="col" className="border-b border-r border-slate-200 bg-slate-50 px-3 py-3 text-right font-semibold">Duty</th>
                  <th scope="col" className="border-b border-r border-slate-200 bg-slate-50 px-3 py-3 text-right font-semibold">Present</th>
                  <th scope="col" className="border-b border-slate-200 bg-slate-50 px-3 py-3 text-right font-semibold">Absent</th>
                </tr>
              </thead>
              <tbody>
                {filteredEmployees.map((employee) => {
                  const employeeRecords = report.records.filter((record) => record.employee_id === employee.id);
                  const visibleRecords = view === "day" ? employeeRecords.filter((record) => record.attendance_date === selectedDate) : employeeRecords;
                  const dutyTotal = employeeRecords.reduce((sum, record) => sum + Number(record.duty_hours || 0), 0);
                  const overtimeTotal = employeeRecords.reduce((sum, record) => sum + Number(record.overtime_hours || 0), 0);
                  return <tr key={employee.id} className="group">
                    <td className="sticky left-0 z-20 border-b border-r border-slate-100 bg-white px-3 py-2.5 group-hover:bg-indigo-50">
                      <input aria-label={`Select ${employee.full_name}`} type="checkbox" checked={selectedIds.has(employee.id)} disabled={!employee.eligible_on_selected_date}
                        onChange={() => toggleEmployee(employee.id)} className="size-4 rounded border-slate-300 text-indigo-600 focus:ring-indigo-500 disabled:opacity-40" />
                    </td>
                    <td className="sticky left-10 z-20 whitespace-nowrap border-b border-r border-slate-100 bg-white px-3 py-2.5 font-semibold text-indigo-700 group-hover:bg-indigo-50">{employee.employee_code}</td>
                    <td className="sticky left-[9rem] z-20 max-w-48 truncate border-b border-r border-slate-100 bg-white px-3 py-2.5 font-medium text-slate-900 group-hover:bg-indigo-50" title={employee.full_name}>{employee.full_name}</td>
                    <td className="whitespace-nowrap border-b border-r border-slate-100 px-3 py-2.5 text-slate-600">{employee.worker_category || "—"}</td>
                    {visibleDates.map((day) => {
                      const record = recordMap.get(`${employee.id}:${day}`);
                      const activeForDay = isEligibleOn(employee, day, report.today);
                      return <td key={day} className="border-b border-r border-slate-100 px-1.5 py-1.5 text-center">
                        {activeForDay ? <select value={record?.status || ""} onChange={(event) => onCellChange(employee, day, event.target.value)} disabled={savingRecord || reportState.loading}
                          aria-label={`Attendance status for ${employee.full_name} on ${formatDate(day)}`}
                          className={`w-12 rounded-md border px-1 py-1.5 text-center text-[11px] font-bold outline-none focus:ring-2 disabled:opacity-50 ${STATUS_STYLES[record?.status || ""]}`}>
                          <option value="">-</option>{STATUS_OPTIONS.map((option) => <option key={option.value} value={option.value}>{option.value}</option>)}
                        </select> : <span title={day > report.today ? "Future date" : !employee.is_active ? "Inactive employee" : "Before date of joining"}
                          className={`inline-block min-w-8 rounded px-1 py-1.5 text-[11px] font-semibold ${record ? STATUS_STYLES[record.status] : "text-slate-300"}`}>
                          {record?.status || (day > report.today ? "·" : "—")}
                        </span>}
                      </td>;
                    })}
                    <td className="border-b border-r border-slate-100 px-2 py-2 text-right">
                      <button type="button" disabled={!employee.eligible_on_selected_date} onClick={() => setHoursEmployee(employee)}
                        className="rounded px-1.5 py-1 text-right tabular-nums text-slate-700 hover:bg-indigo-50 hover:text-indigo-700 disabled:cursor-not-allowed disabled:text-slate-400" aria-label={`Edit overtime hours for ${employee.full_name}`}>
                        {overtimeTotal.toFixed(2)}
                      </button>
                    </td>
                    <td className="border-b border-r border-slate-100 px-2 py-2 text-right">
                      <button type="button" disabled={!employee.eligible_on_selected_date} onClick={() => setHoursEmployee(employee)}
                        className="rounded px-1.5 py-1 text-right tabular-nums text-slate-700 hover:bg-indigo-50 hover:text-indigo-700 disabled:cursor-not-allowed disabled:text-slate-400" aria-label={`Edit duty hours for ${employee.full_name}`}>
                        {dutyTotal.toFixed(2)}
                      </button>
                    </td>
                    <td className="border-b border-r border-slate-100 px-3 py-2.5 text-right tabular-nums text-green-700">{visibleRecords.filter((record) => record.status === "P").length}</td>
                    <td className="border-b border-slate-100 px-3 py-2.5 text-right tabular-nums text-red-700">{visibleRecords.filter((record) => record.status === "A").length}</td>
                  </tr>;
                })}
              </tbody>
            </table>
          </div>}
          <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-100 px-4 py-3 text-[11px] text-slate-500 sm:px-5">
            <span>Showing {filteredEmployees.length} of {report.employees.length} employees. Use the horizontal and vertical scroll areas to navigate the grid.</span>
            <span className="flex flex-wrap items-center gap-3">
              {STATUS_OPTIONS.map((option) => <span key={option.value} className="inline-flex items-center gap-1"><i className={`size-2 rounded-full ${option.color === "green" ? "bg-green-500" : option.color === "red" ? "bg-red-500" : option.color === "blue" ? "bg-blue-500" : option.color === "orange" ? "bg-orange-500" : "bg-purple-500"}`} />{option.label} ({option.value})</span>)}
              <span>— Not marked</span>
            </span>
          </div>
        </section>
      </>}
    </>}

    {pendingCell && report && <ChangeCellDialog {...pendingCell} busy={savingRecord}
      onCancel={() => { if (!savingRecord) setPendingCell(null); }} onConfirm={() => saveCell(pendingCell.employee, pendingCell.date, pendingCell.nextStatus)} />}
    {pendingBulk && report && <BulkConfirmDialog details={bulkDialogDetails} busy={savingBulk}
      onCancel={() => { if (!savingBulk) setPendingBulk(false); }} onConfirm={confirmBulk} />}
    {hoursEmployee && report && <HoursDialog key={`${hoursEmployee.id}:${selectedDate}`} employee={hoursEmployee} date={selectedDate}
      record={recordMap.get(`${hoursEmployee.id}:${selectedDate}`)} busy={savingRecord} onCancel={() => { if (!savingRecord) setHoursEmployee(null); }} onSave={saveHours} />}
  </section>;
}
