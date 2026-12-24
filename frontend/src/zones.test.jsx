import { act, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router-dom";
import { beforeEach, vi } from "vitest";
import App from "./App";
import { AuthProvider } from "./hooks/AuthContext";
import * as auth from "./services/authService";
import * as zones from "./services/zoneService";

vi.mock("./services/authService");
vi.mock("./services/zoneService");

const session = { csrf_token: "test", user: { id: 1, full_name: "Root", employee_id: "EMP0001", role: "ADMIN" } };
const emptyRates = ["Skilled", "Semi-Skilled", "Unskilled"].map((worker_category) => ({
  worker_category, daily_wages: null, basic_rate: null, da_rate: null, ot_wage: null,
}));
const configuredRates = ["Skilled", "Semi-Skilled", "Unskilled"].map((worker_category, index) => ({
  worker_category, daily_wages: `${600 + index}.25`, basic_rate: "400.10", da_rate: "100.05", ot_wage: "120.50",
}));
const zone = (id, name, rates = emptyRates, configured = false) => ({
  id, code: name.slice(-1), name, created_at: "2026-10-01T00:00:00Z",
  updated_at: configured ? "2026-10-24T05:00:00Z" : null, configured, rates,
});
const allZones = { items: [zone(1, "Zone A", configuredRates, true), zone(2, "Zone B"), zone(3, "Zone C")] };
const renderAt = (path) => render(<MemoryRouter initialEntries={[path]}><AuthProvider><App /></AuthProvider></MemoryRouter>);

beforeEach(() => {
  vi.resetAllMocks();
  auth.getMe.mockResolvedValue(session);
  zones.listZones.mockResolvedValue(allZones);
  zones.getZone.mockImplementation(async (id) => allZones.items.find((item) => String(item.id) === String(id)) ?? Promise.reject({ status: 404, message: "Not found" }));
  zones.updateZoneWages.mockResolvedValue(zone(1, "Zone A", configuredRates, true));
});

test("listing shows the three saved zones, actual rates, and View and Edit actions", async () => {
  renderAt("/zones");
  expect(await screen.findByRole("heading", { name: "Zone Management" })).toBeInTheDocument();
  await screen.findByRole("row", { name: /₹600.25/ });
  const rows = screen.getAllByRole("row");
  expect(rows).toHaveLength(4);
  const zoneARow = screen.getByRole("row", { name: /Zone A/ });
  expect(within(zoneARow).getByText("₹600.25 / ₹400.10 / ₹100.05 / ₹120.50")).toBeInTheDocument();
  expect(within(zoneARow).getByText("Configured")).toBeInTheDocument();
  expect(within(zoneARow).getByRole("link", { name: /View/ })).toHaveAttribute("href", "/zones/1");
  expect(within(zoneARow).getByRole("link", { name: /Edit/ })).toHaveAttribute("href", "/zones/1/edit");
  expect(screen.getAllByText("Not Configured").length).toBeGreaterThan(0);
});

test("details page shows all categories and displays missing rates as unconfigured", async () => {
  renderAt("/zones/2");
  expect(await screen.findByRole("heading", { name: "Zone B - Details" })).toBeInTheDocument();
  for (const category of ["Skilled", "Semi-Skilled", "Unskilled"]) {
    const row = screen.getAllByRole("row").find((item) => within(item).queryByRole("rowheader")?.textContent === category);
    expect(row).toHaveTextContent("Not configured");
  }
  expect(screen.getByText("Zone B")).toBeInTheDocument();
});

test("edit page sends all twelve string amounts and reports success", async () => {
  zones.getZone.mockResolvedValue(zone(1, "Zone A"));
  zones.getZone.mockResolvedValueOnce(zone(1, "Zone A"));
  renderAt("/zones/1/edit");
  expect(await screen.findByRole("heading", { name: "Edit Zone - Zone A" })).toBeInTheDocument();
  for (const [categoryIndex, category] of ["Skilled", "Semi-Skilled", "Unskilled"].entries()) {
    for (const [fieldIndex, field] of ["Daily Wages", "Basic Rate", "DA Rate", "OT Wage"].entries()) {
      await userEvent.type(screen.getByRole("spinbutton", { name: `${category} ${field}` }), `${100 + categoryIndex * 10 + fieldIndex}.25`);
    }
  }
  await userEvent.click(screen.getByRole("button", { name: "Save Changes" }));
  await waitFor(() => expect(zones.updateZoneWages).toHaveBeenCalledWith(1, {
    rates: [
      { worker_category: "Skilled", daily_wages: "100.25", basic_rate: "101.25", da_rate: "102.25", ot_wage: "103.25" },
      { worker_category: "Semi-Skilled", daily_wages: "110.25", basic_rate: "111.25", da_rate: "112.25", ot_wage: "113.25" },
      { worker_category: "Unskilled", daily_wages: "120.25", basic_rate: "121.25", da_rate: "122.25", ot_wage: "123.25" },
    ],
  }));
  expect(await screen.findByRole("status")).toHaveTextContent("Wage rates saved successfully.");
});

test("negative values are rejected without saving and preserve the input", async () => {
  zones.getZone.mockResolvedValue(zone(1, "Zone A"));
  renderAt("/zones/1/edit");
  const wages = await screen.findByRole("spinbutton", { name: "Skilled Daily Wages" });
  await userEvent.type(wages, "-1");
  await userEvent.click(screen.getByRole("button", { name: "Save Changes" }));
  expect(await screen.findByText("Use a non-negative amount with up to two decimal places.")).toBeInTheDocument();
  expect(wages).toHaveValue(-1);
  expect(zones.updateZoneWages).not.toHaveBeenCalled();
});

test("Cancel returns to details without calling the update endpoint", async () => {
  renderAt("/zones/3/edit");
  expect(await screen.findByRole("heading", { name: "Edit Zone - Zone C" })).toBeInTheDocument();
  await userEvent.click(screen.getByRole("link", { name: "Cancel" }));
  expect(await screen.findByRole("heading", { name: "Zone C - Details" })).toBeInTheDocument();
  expect(zones.updateZoneWages).not.toHaveBeenCalled();
});

test("zone loading and API error states are visible", async () => {
  let finish;
  zones.listZones.mockImplementationOnce(() => new Promise((resolve) => { finish = resolve; }));
  renderAt("/zones");
  expect(await screen.findByText("Loading zones…")).toBeInTheDocument();
  await act(async () => finish(allZones));
  expect(await screen.findByText("Zone A")).toBeInTheDocument();

  zones.listZones.mockRejectedValueOnce({ message: "Zone service unavailable" });
  renderAt("/zones");
  expect(await screen.findByRole("alert")).toHaveTextContent("Zone service unavailable");
});
