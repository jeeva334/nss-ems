import React from "react";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router-dom";
import { vi, beforeEach } from "vitest";
import ActivatePage from "./pages/ActivatePage";
import * as users from "./services/userService";

vi.mock("./services/userService");

const TOKEN = "t".repeat(43);
const renderStrict = () => render(<React.StrictMode><MemoryRouter><ActivatePage /></MemoryRouter></React.StrictMode>);
const fill = async () => {
  await userEvent.type(await screen.findByLabelText("New password"), "LongPassword123");
  await userEvent.type(screen.getByLabelText("Confirm password"), "LongPassword123");
};

beforeEach(() => { vi.resetAllMocks(); window.history.pushState(null, "", `/activate#token=${TOKEN}`); });

// main.jsx wraps the app in <React.StrictMode>, which runs effects twice in development. The emailed link must work there.
test("the emailed link works under React.StrictMode (development) and the token is not lost", async () => {
  users.activateAccount.mockResolvedValue({});
  renderStrict();
  await fill();
  expect(screen.queryByText("Invitation link incomplete")).toBeNull();
  await userEvent.click(screen.getByRole("button", { name: "Activate account" }));
  await waitFor(() => expect(users.activateAccount).toHaveBeenCalledWith(TOKEN, "LongPassword123", "LongPassword123"));
  expect(await screen.findByText("Account activated")).toBeInTheDocument();
});

test("the token is removed from the address bar once read (it must not linger in history or screenshots)", async () => {
  renderStrict();
  await fill();
  await waitFor(() => expect(window.location.hash).toBe(""));
});

test("a link without a token explains what to do and offers no form", async () => {
  window.history.pushState(null, "", "/activate");
  renderStrict();
  expect(await screen.findByText("Invitation link incomplete")).toBeInTheDocument();
  expect(screen.queryByLabelText("New password")).toBeNull();
});

test("an expired or already-used link shows the server's message", async () => {
  users.activateAccount.mockRejectedValue({ status: 400, code: "invitation_expired", message: "This invitation has expired. Ask an administrator to send a new one." });
  renderStrict();
  await fill();
  await userEvent.click(screen.getByRole("button", { name: "Activate account" }));
  expect(await screen.findByRole("alert")).toHaveTextContent("expired");
});

test("password policy is checked in the browser before anything is sent", async () => {
  renderStrict();
  await userEvent.type(await screen.findByLabelText("New password"), "short1");
  await userEvent.type(screen.getByLabelText("Confirm password"), "short1");
  await userEvent.click(screen.getByRole("button", { name: "Activate account" }));
  expect(await screen.findByText("Use at least 12 characters.")).toBeInTheDocument();
  expect(users.activateAccount).not.toHaveBeenCalled();
});
