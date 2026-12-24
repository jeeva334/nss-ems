import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router-dom";
import { beforeEach, vi } from "vitest";
import AttendancePage from "./pages/AttendancePage";
import * as attendance from "./services/attendanceService";

vi.mock("./services/attendanceService");
vi.mock("./hooks/AuthContext", () => ({
  useAuth: () => ({ user: { id: 1, full_name: "Root Admin", employee_id: "EMP0001", role: "ADMIN" } }),
}));

function portalToday() {
  const parts = new Intl.DateTimeFormat("en-GB", {
    timeZone: "Asia/Kolkata", year: "numeric", month: "2-digit", day: "2-digit",
  }).formatToParts(new Date());
  const values = Object.fromEntries(parts.map(({ type, value }) => [type, value]));
  return `${values.year}-${values.month}-${values.day}`;
}

function makeReport(overrides = {}) {
  const today = portalToday();
  const [year, month] = today.split("-").map(Number);
  const employees = [
    { id: 11, employee_code: "NSS0011", full_name: "Asha Rao", worker_category: "Skilled", is_active: true, date_of_joining: "2020-01-01", eligible_on_selected_date: true },
    { id: 12, employee_code: "NSS0012", full_name: "Bala Kumar", worker_category: "Unskilled", is_active: true, date_of_joining: "2020-01-01", eligible_on_selected_date: true },
  ];
  return {
    client_id: 3,
    client_name: "ABC Manufacturing",
    month,
    year,
    days_in_month: new Date(year, month, 0).getDate(),
    selected_date: today,
    today,
    timezone: "Asia/Kolkata",
    employees,
    records: [],
    daily_summary: { total_employees: 2, present: 0, absent: 0, weekly_off: 0, leave: 0, holiday: 0, not_marked: 2 },
    monthly_summary: { total_employee_days: 2, present: 0, absent: 0, weekly_off: 0, leave: 0, holiday: 0, not_marked: 2 },
    snapshot_token: "a".repeat(64),
    snapshot_tokens: { [today]: "a".repeat(64) },
    ...overrides,
  };
}

const clientOptions = [{ id: 3, client_name: "ABC Manufacturing", is_active: true }];
const renderPage = () => render(<MemoryRouter><AttendancePage /></MemoryRouter>);

beforeEach(() => {
  vi.resetAllMocks();
  attendance.listAttendanceClients.mockResolvedValue(clientOptions);
  attendance.getAttendanceReport.mockImplementation(() => Promise.resolve(makeReport()));
  attendance.applyAttendanceBulk.mockResolvedValue({ created: 2, updated: 0, cleared: 0, skipped: 0, affected: 2, overwritten: 0 });
  attendance.updateAttendanceRecord.mockResolvedValue({ created: 1, updated: 0, cleared: 0, record: { status: "P" } });
});

test("shows role-scoped client attendance and actual summary totals", async () => {
  renderPage();
  expect(await screen.findByRole("heading", { name: "Attendance Management" })).toBeInTheDocument();
  expect(await screen.findByText("ABC Manufacturing · 2 employees on record")).toBeInTheDocument();
  expect(screen.getByText("Total Employees")).toBeInTheDocument();
  expect(screen.getByText("Not Marked")).toBeInTheDocument();
  expect(screen.getByRole("button", { name: "Apply to All Employees" })).toBeEnabled();
  expect(attendance.getAttendanceReport).toHaveBeenCalledWith(expect.objectContaining({ client_id: 3 }));
});

test("all-employees confirmation uses the full client count, independent of search, then refreshes after persistence", async () => {
  const user = userEvent.setup();
  renderPage();
  await screen.findByText("ABC Manufacturing · 2 employees on record");
  await user.type(screen.getByPlaceholderText("Search name or code"), "Asha");
  expect(screen.queryByText("Bala Kumar")).not.toBeInTheDocument();
  await user.click(screen.getByRole("button", { name: "Apply to All Employees" }));
  const dialog = screen.getByRole("dialog", { name: "Apply Attendance to All Employees" });
  expect(within(dialog).getByText((_, element) => element.tagName === "P" && /2 employees as Present/.test(element.textContent))).toBeInTheDocument();
  expect(attendance.applyAttendanceBulk).not.toHaveBeenCalled();
  await user.click(within(dialog).getByRole("button", { name: "Confirm & Apply" }));

  await waitFor(() => expect(attendance.applyAttendanceBulk).toHaveBeenCalledWith(expect.objectContaining({
    client_id: 3, status: "P", scope: "all_eligible_employees", expected_snapshot: "a".repeat(64),
  })));
  expect(attendance.applyAttendanceBulk.mock.calls[0][0]).not.toHaveProperty("employee_ids");
  expect(await screen.findByRole("status")).toHaveTextContent("2 employees updated");
  await waitFor(() => expect(attendance.getAttendanceReport).toHaveBeenCalledTimes(2));
});

test("cancel closes bulk confirmation without sending an update", async () => {
  const user = userEvent.setup();
  renderPage();
  await screen.findByText("ABC Manufacturing · 2 employees on record");
  await user.click(screen.getByRole("button", { name: "Apply to All Employees" }));
  await user.click(within(screen.getByRole("dialog")).getByRole("button", { name: "Cancel" }));
  expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  expect(attendance.applyAttendanceBulk).not.toHaveBeenCalled();
});

test("selected-employee bulk action sends only explicitly checked employee ids", async () => {
  const user = userEvent.setup();
  renderPage();
  await screen.findByText("ABC Manufacturing · 2 employees on record");
  await user.click(screen.getByRole("button", { name: /Selected \(0\)/ }));
  await user.click(screen.getByRole("checkbox", { name: "Select Asha Rao" }));
  await user.click(screen.getByRole("button", { name: "Apply to Selected" }));
  await user.click(within(screen.getByRole("dialog")).getByRole("button", { name: "Confirm & Apply" }));
  await waitFor(() => expect(attendance.applyAttendanceBulk).toHaveBeenCalledWith(expect.objectContaining({
    client_id: 3, scope: "selected_employees", employee_ids: [11], status: "P",
  })));
});

test("clear status is confirmed and submitted as null", async () => {
  const user = userEvent.setup();
  const today = portalToday();
  const report = makeReport({
    records: [{ id: 8, employee_id: 11, attendance_date: today, status: "A", duty_hours: 0, overtime_hours: 0, updated_at: "2026-10-24T12:00:00Z" }],
    daily_summary: { total_employees: 2, present: 0, absent: 1, weekly_off: 0, leave: 0, holiday: 0, not_marked: 1 },
  });
  attendance.getAttendanceReport.mockResolvedValue(report);
  renderPage();
  await screen.findByText("ABC Manufacturing · 2 employees on record");
  await user.selectOptions(screen.getByLabelText("Attendance status"), "");
  await user.click(screen.getByRole("button", { name: "Apply to All Employees" }));
  expect(within(screen.getByRole("dialog")).getByText((_, element) => element.tagName === "P" && /1 existing attendance record will be cleared/.test(element.textContent))).toBeInTheDocument();
  await user.click(within(screen.getByRole("dialog")).getByRole("button", { name: "Confirm & Apply" }));
  await waitFor(() => expect(attendance.applyAttendanceBulk).toHaveBeenCalledWith(expect.objectContaining({ status: null })));
});

test("single new attendance cell saves directly and overwrites require confirmation", async () => {
  const user = userEvent.setup();
  const today = portalToday();
  const firstRender = renderPage();
  await screen.findByText("ABC Manufacturing · 2 employees on record");
  const cell = screen.getByRole("combobox", { name: `Attendance status for Asha Rao on ${new Date(`${today}T00:00:00Z`).toLocaleDateString("en-IN", { day: "2-digit", month: "short", year: "numeric", timeZone: "UTC" })}` });
  await user.selectOptions(cell, "P");
  await waitFor(() => expect(attendance.updateAttendanceRecord).toHaveBeenCalledWith(expect.objectContaining({
    employee_id: 11, status: "P", expected_snapshot: "a".repeat(64),
  })));

  firstRender.unmount();
  const report = makeReport({ records: [{ id: 7, employee_id: 11, attendance_date: today, status: "P", duty_hours: 8, overtime_hours: 0, updated_at: "2026-10-24T12:00:00Z" }] });
  attendance.getAttendanceReport.mockResolvedValue(report);
  attendance.updateAttendanceRecord.mockClear();
  renderPage();
  await screen.findByText("ABC Manufacturing · 2 employees on record");
  const displayDate = new Date(`${today}T00:00:00Z`).toLocaleDateString("en-IN", { day: "2-digit", month: "short", year: "numeric", timeZone: "UTC" });
  const savedCell = screen.getByRole("combobox", { name: `Attendance status for Asha Rao on ${displayDate}` });
  await user.selectOptions(savedCell, "A");
  const dialog = screen.getByRole("dialog", { name: "Change saved attendance?" });
  await user.click(within(dialog).getByRole("button", { name: "Cancel" }));
  expect(attendance.updateAttendanceRecord).not.toHaveBeenCalled();
});

test("duty and overtime editor requires a status and sends numeric hours", async () => {
  const user = userEvent.setup();
  renderPage();
  await screen.findByText("ABC Manufacturing · 2 employees on record");
  await user.click(screen.getByRole("button", { name: "Edit duty hours for Asha Rao" }));
  const dialog = screen.getByRole("dialog", { name: "Edit duty and overtime" });
  await user.selectOptions(within(dialog).getByLabelText("Attendance status"), "P");
  await user.clear(within(dialog).getByLabelText("Duty hours"));
  await user.type(within(dialog).getByLabelText("Duty hours"), "8");
  await user.clear(within(dialog).getByLabelText("Overtime hours"));
  await user.type(within(dialog).getByLabelText("Overtime hours"), "1.5");
  await user.click(within(dialog).getByRole("button", { name: "Save hours" }));
  await waitFor(() => expect(attendance.updateAttendanceRecord).toHaveBeenCalledWith(expect.objectContaining({
    employee_id: 11, status: "P", duty_hours: 8, overtime_hours: 1.5,
  })));
});
