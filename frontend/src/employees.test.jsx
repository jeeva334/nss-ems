import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router-dom";
import { beforeEach, vi } from "vitest";
import App from "./App";
import { AuthProvider } from "./hooks/AuthContext";
import * as auth from "./services/authService";
import * as employees from "./services/employeeService";
import * as clients from "./services/clientService";
import { employeeCreateSchema, isValidAadhaar } from "./schemas/employeeSchemas";

vi.mock("./services/authService");
vi.mock("./services/employeeService");
vi.mock("./services/clientService");

const admin = { csrf_token: "test", user: { id: 1, full_name: "Root Admin", employee_id: "EMP0001", role: "ADMIN" } };
const page = (items = [], total = items.length, currentPage = 1, pageSize = 20) => ({
  items, total, page: currentPage, page_size: pageSize, total_pages: Math.ceil(total / pageSize),
});
const employee = (overrides = {}) => ({
  id: 12, employee_code: "NSS0012", first_name: "Asha", last_name: "Rao", full_name: "Asha Rao", age: 32,
  designation: "Security Guard", date_of_joining: "2020-01-15", client_id: 2, client_name: "Acme Ltd", location: "Mumbai",
  worker_category: "Skilled", supervisor_id: 8, supervisor_name: "Sam Supervisor", supervisor_employee_id: "EMP0008",
  mobile_number: "9876543210", mobile_masked: "******3210", aadhaar_masked: "******0004", epfo_masked: "******0001",
  esic_masked: null, bank_account_masked: "******5678", ifsc_code: "SBIN0001234", validity: "VALID", is_valid: true,
  missing_fields: [], status: "ACTIVE", is_active: true, created_at: "2026-10-01T10:00:00Z",
  updated_at: "2026-10-02T11:00:00Z", created_by: "Root Admin", updated_by: "Root Admin", ...overrides,
});
const client = { id: 2, client_name: "Acme Ltd", location: "Mumbai", is_active: true };
const renderAt = (path) => render(<MemoryRouter initialEntries={[path]}><AuthProvider><App /></AuthProvider></MemoryRouter>);

beforeEach(() => {
  vi.resetAllMocks();
  auth.getMe.mockResolvedValue(admin);
  clients.listClients.mockResolvedValue({ items: [client], total: 1, page: 1, page_size: 100 });
  employees.listEmployees.mockResolvedValue(page([employee()]));
  employees.getEmployee.mockResolvedValue(employee());
  employees.createEmployee.mockResolvedValue(employee());
  employees.updateEmployee.mockResolvedValue(employee());
  employees.getEmployeeOptions.mockResolvedValue({
    worker_categories: ["Skilled", "Semi-Skilled", "Unskilled"],
    supervisors: [{ id: 8, employee_id: "EMP0008", full_name: "Sam Supervisor" }],
  });
});

test("employee creation schema requires both names and accepts blank optional fields", () => {
  expect(isValidAadhaar("234567800004")).toBe(true);
  expect(isValidAadhaar("234567800005")).toBe(false);
  expect(employeeCreateSchema.safeParse({ is_active: true }).success).toBe(false);
  const parsed = employeeCreateSchema.safeParse({
    first_name: "Asha", last_name: "Rao", age: "", designation: "", date_of_joining: "",
    client_id: "", location: "", worker_category: "", supervisor_id: "", mobile_number: "9876543210",
    aadhaar_number: "234567800004", epfo_number: "", esic_number: "", bank_account_number: "", ifsc_code: "",
    is_active: true,
  });
  expect(parsed.success).toBe(true);
  expect(employeeCreateSchema.safeParse({ ...parsed.data, first_name: "  " }).success).toBe(false);
  expect(employeeCreateSchema.safeParse({ ...parsed.data, last_name: "" }).success).toBe(false);
  expect(employeeCreateSchema.safeParse({ ...parsed.data, aadhaar_number: "234567800005" }).success).toBe(false);
  expect(employeeCreateSchema.safeParse({ ...parsed.data, bank_account_number: "12345678", ifsc_code: null }).success).toBe(true);
});

test("employee listing renders API records, masks mobile and opens the selected details", async () => {
  employees.listEmployees.mockResolvedValue(page([
    { id: 12, employee_code: "NSS0012", full_name: "Asha Rao", designation: "Security Guard", client_id: 2,
      client_name: "Acme Ltd", location: "Mumbai", worker_category: "Skilled", supervisor_name: "Sam Supervisor",
      mobile_masked: "******3210", validity: "VALID", is_valid: true, status: "ACTIVE", is_active: true },
  ]));
  renderAt("/employees");
  expect(await screen.findByRole("heading", { name: "Employees" })).toBeInTheDocument();
  const row = await screen.findByRole("row", { name: /NSS0012 Asha Rao/ });
  expect(within(row).getByText("******3210")).toBeInTheDocument();
  expect(within(row).getByText("Valid")).toBeInTheDocument();
  expect(within(row).getByText("Active")).toBeInTheDocument();
  expect(within(row).getByRole("link", { name: "View Asha Rao" })).toHaveAttribute("href", "/employees/12");
  await userEvent.click(within(row).getByRole("link", { name: "View Asha Rao" }));
  expect(await screen.findByRole("heading", { name: "Asha Rao" })).toBeInTheDocument();
  expect(employees.getEmployee).toHaveBeenCalledWith("12");
});

test("search applies client, status and validity filters; Reset restores the default listing", async () => {
  renderAt("/employees");
  await screen.findByRole("heading", { name: "Employees" });
  await userEvent.type(screen.getByPlaceholderText("Search by employee code or name..."), "Asha Rao");
  await userEvent.selectOptions(screen.getByLabelText("Filter by client"), "2");
  await userEvent.selectOptions(screen.getByLabelText("Filter by status"), "INACTIVE");
  await userEvent.selectOptions(screen.getByLabelText("Filter by validity"), "INVALID");
  await userEvent.click(screen.getByRole("button", { name: "Search" }));
  await waitFor(() => expect(employees.listEmployees).toHaveBeenLastCalledWith({
    q: "Asha Rao", client_id: "2", status: "INACTIVE", validity: "INVALID", page: 1, page_size: 20,
  }));
  await userEvent.click(screen.getByRole("button", { name: "Reset" }));
  await waitFor(() => expect(employees.listEmployees).toHaveBeenLastCalledWith({ q: "", client_id: "", status: "", validity: "", page: 1, page_size: 20 }));
});

test("listing pagination uses numbered page buttons", async () => {
  employees.listEmployees.mockResolvedValue(page([employee()], 42, 1, 20));
  renderAt("/employees");
  expect(await screen.findByText("Showing 1 to 20 of 42 employees")).toBeInTheDocument();
  await userEvent.click(screen.getByRole("button", { name: "2" }));
  await waitFor(() => expect(employees.listEmployees).toHaveBeenLastCalledWith({
    q: "", client_id: "", status: "", validity: "", page: 2, page_size: 20,
  }));
});

async function fillEmployeeDetails() {
  await userEvent.type(screen.getByLabelText(/First Name/), "Asha");
  await userEvent.type(screen.getByLabelText(/Last Name/), "Rao");
  await userEvent.type(screen.getByLabelText(/Age/), "32");
  await userEvent.type(screen.getByLabelText(/Designation/), "Security Guard");
  await userEvent.type(screen.getByLabelText(/Date of Joining/), "2020-01-15");
  await userEvent.type(screen.getByLabelText(/Mobile/), "9876543210");
  await userEvent.type(screen.getByLabelText(/Aadhaar Number/), "234567800004");
}

test("create form marks first and last name required and permits saving without other details", async () => {
  renderAt("/employees/new");
  expect(await screen.findByRole("heading", { name: "Add Employee" })).toBeInTheDocument();
  for (const heading of ["Basic Information", "Assignment", "Contact Information", "Statutory Information", "Bank Information", "Status"]) {
    expect(screen.getByRole("heading", { name: heading })).toBeInTheDocument();
  }
  expect(screen.getByLabelText(/Employee Code/)).toHaveAttribute("readonly");
  expect(screen.getByLabelText("Active")).toBeChecked();
  expect(screen.getByLabelText(/First Name/)).toBeRequired();
  expect(screen.getByLabelText(/Last Name/)).toBeRequired();
  expect(screen.getByLabelText(/First Name/).labels[0]).toHaveTextContent("*");
  expect(screen.getByLabelText(/Aadhaar Number/)).not.toBeRequired();
  await fillEmployeeDetails();
  await userEvent.click(screen.getByRole("button", { name: "Save Employee" }));
  expect(await screen.findByRole("status")).toHaveTextContent("Employee created successfully.");
  expect(employees.createEmployee).toHaveBeenCalledWith(expect.objectContaining({
    first_name: "Asha", last_name: "Rao", age: 32, designation: "Security Guard", client_id: null,
    location: null, supervisor_id: null, is_active: true, aadhaar_number: "234567800004",
  }));
});

test("employee with only required names saves as Invalid and links to missing fields", async () => {
  employees.createEmployee.mockResolvedValueOnce(employee({
    is_valid: false, validity: "INVALID", missing_fields: ["First Name", "Client"], employee_code: "NSS0020",
  }));
  renderAt("/employees/new");
  await screen.findByRole("heading", { name: "Add Employee" });
  await userEvent.type(screen.getByLabelText(/First Name/), "Asha");
  await userEvent.type(screen.getByLabelText(/Last Name/), "Rao");
  await userEvent.click(screen.getByRole("button", { name: "Save Employee" }));

  expect(await screen.findByRole("status")).toHaveTextContent("Employee created successfully. Completeness status: Invalid.");
  expect(screen.getByRole("link", { name: "View missing fields" })).toHaveAttribute("href", "/employees/12");
  expect(employees.createEmployee).toHaveBeenCalledWith(expect.objectContaining({
    first_name: "Asha", last_name: "Rao", age: null, designation: null, date_of_joining: null, mobile_number: null,
    aadhaar_number: null, client_id: null, supervisor_id: null, is_active: true,
  }));
});

test("employee with required names can be saved as Invalid and inactive", async () => {
  employees.createEmployee.mockResolvedValueOnce(employee({ is_valid: false, validity: "INVALID", missing_fields: ["Age"] }));
  renderAt("/employees/new");
  await screen.findByRole("heading", { name: "Add Employee" });
  await userEvent.type(screen.getByLabelText(/First Name/), "Asha");
  await userEvent.type(screen.getByLabelText(/Last Name/), "Rao");
  await userEvent.click(screen.getByLabelText("Active"));
  await userEvent.click(screen.getByRole("button", { name: "Save Employee" }));

  expect(await screen.findByRole("status")).toHaveTextContent("Employee created successfully.");
  expect(employees.createEmployee).toHaveBeenCalledWith(expect.objectContaining({
    first_name: "Asha", last_name: "Rao", is_active: false,
  }));
});

test("invalid Aadhaar is shown inline and the record is not submitted", async () => {
  renderAt("/employees/new");
  await screen.findByRole("heading", { name: "Add Employee" });
  await userEvent.type(screen.getByLabelText(/First Name/), "Asha");
  await userEvent.type(screen.getByLabelText(/Age/), "32");
  await userEvent.type(screen.getByLabelText(/Designation/), "Guard");
  await userEvent.type(screen.getByLabelText(/Date of Joining/), "2020-01-15");
  await userEvent.type(screen.getByLabelText(/Mobile/), "9876543210");
  await userEvent.type(screen.getByLabelText(/Aadhaar Number/), "234567800005");
  await userEvent.click(screen.getByRole("button", { name: "Save Employee" }));
  expect(await screen.findByText("Enter 12 digits with a valid Aadhaar checksum.")).toBeInTheDocument();
  expect(employees.createEmployee).not.toHaveBeenCalled();
});

test("client selection enables only that client's location and supervisor choices", async () => {
  renderAt("/employees/new");
  await screen.findByRole("heading", { name: "Add Employee" });
  const location = screen.getByLabelText(/Location/);
  expect(location).toBeDisabled();
  await userEvent.selectOptions(screen.getByLabelText(/Client/), "2");
  await waitFor(() => expect(employees.getEmployeeOptions).toHaveBeenLastCalledWith("2"));
  expect(location).toBeEnabled();
  expect(within(location).getByRole("option", { name: "Mumbai" })).toBeInTheDocument();
  expect(within(screen.getByLabelText(/Supervisor/)).getByRole("option", { name: "Sam Supervisor (EMP0008)" })).toBeInTheDocument();
});

test("details display masked government and bank identifiers and separate validity from status", async () => {
  employees.getEmployee.mockResolvedValue(employee({ is_valid: false, validity: "INVALID", is_active: false, status: "INACTIVE", missing_fields: ["Mobile Number"] }));
  renderAt("/employees/12");
  expect(await screen.findByRole("heading", { name: "Asha Rao" })).toBeInTheDocument();
  expect(screen.getByText("******0004")).toBeInTheDocument();
  expect(screen.getByText("******5678")).toBeInTheDocument();
  expect(screen.getByText("******0001")).toBeInTheDocument();
  expect(screen.getByText("Mobile Number missing or invalid")).toBeInTheDocument();
  expect(screen.getByText("Invalid")).toBeInTheDocument();
  expect(screen.getByText("Inactive")).toBeInTheDocument();
  expect(screen.getByRole("link", { name: /Edit Employee/ })).toHaveAttribute("href", "/employees/12/edit");
});

test("edit form loads real record and leaves encrypted values unchanged when blank", async () => {
  renderAt("/employees/12/edit");
  expect(await screen.findByRole("heading", { name: "Edit Employee" })).toBeInTheDocument();
  expect(screen.getByText("Saved as ******0004; leave blank to keep current.")).toBeInTheDocument();
  expect(screen.getByLabelText(/Employee Code/)).toHaveValue("NSS0012");
  await userEvent.clear(screen.getByLabelText(/Designation/));
  await userEvent.type(screen.getByLabelText(/Designation/), "Senior Guard");
  await userEvent.click(screen.getByRole("button", { name: "Save Changes" }));
  await waitFor(() => expect(employees.updateEmployee).toHaveBeenCalledWith("12", expect.objectContaining({
    designation: "Senior Guard", client_id: 2, supervisor_id: 8, is_active: true,
  })));
  expect(employees.updateEmployee.mock.calls[0][1]).not.toHaveProperty("aadhaar_number");
  expect(employees.updateEmployee.mock.calls[0][1]).not.toHaveProperty("ifsc_code");
  expect(await screen.findByRole("status")).toHaveTextContent("Employee updated successfully.");
});

test("failed save keeps entered values and displays the API error", async () => {
  employees.createEmployee.mockRejectedValueOnce({ message: "The employee could not be saved.", fields: [] });
  renderAt("/employees/new");
  await screen.findByRole("heading", { name: "Add Employee" });
  await fillEmployeeDetails();
  await userEvent.click(screen.getByRole("button", { name: "Save Employee" }));
  expect(await screen.findByRole("alert")).toHaveTextContent("The employee could not be saved.");
  expect(screen.getByLabelText(/First Name/)).toHaveValue("Asha");
  expect(screen.queryByText("Employee created successfully.")).not.toBeInTheDocument();
});
