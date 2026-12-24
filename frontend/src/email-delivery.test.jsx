import fs from "node:fs";
import path from "node:path";
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router-dom";
import { vi, beforeEach } from "vitest";
import App from "./App";
import { AuthProvider } from "./hooks/AuthContext";
import * as authService from "./services/authService";
import * as users from "./services/userService";
import { describeDeliveryError } from "./utils/deliveryErrors";

vi.mock("./services/authService");
vi.mock("./services/userService");
vi.mock("./services/clientService");
vi.mock("./services/assignmentService");

const admin = { csrf_token: "t", user: { id: 1, full_name: "Root", employee_id: "EMP0001", role: "ADMIN" } };
const newUser = { id: 9, employee_id: "EMP0009", full_name: "Asha Rao", email: "asha@example.com", mobile_number: "+919876543210",
  role: "SUPERVISOR", status: "PENDING", created_at: "2026-10-01T00:00:00Z", last_login_at: null };
const invitation = { state: "SENT", created_at: "2026-10-23T10:00:00Z", expires_at: "2026-10-24T10:00:00Z", sent_at: "2026-10-23T10:00:01Z", send_error: null };
const sentOk = { user: newUser, invitation, delivery: { status: "sent", provider: "resend", error: null } };
const failed = (error) => ({ user: newUser, invitation: { ...invitation, state: "SEND_FAILED", sent_at: null, send_error: error },
  delivery: { status: "failed", provider: "resend", error } });
const renderAt = (p) => render(<MemoryRouter initialEntries={[p]}><AuthProvider><App /></AuthProvider></MemoryRouter>);

async function submitCreate() {
  await userEvent.type(await screen.findByLabelText("Full name"), "Asha Rao");
  await userEvent.type(screen.getByLabelText("Mobile number"), "9876543210");
  await userEvent.type(screen.getByLabelText("Email address"), "asha@example.com");
  await userEvent.selectOptions(screen.getByLabelText("Role"), "SUPERVISOR");
  await userEvent.click(screen.getByRole("button", { name: /CREATE USER & SEND INVITATION/ }));
}

beforeEach(() => { vi.resetAllMocks(); authService.getMe.mockResolvedValue(admin); });

describe("successful Resend delivery", () => {
  test("says the provider ACCEPTED the invitation, shows the real expiry, and never claims inbox delivery", async () => {
    users.createUser.mockResolvedValue(sentOk);
    renderAt("/users/new");
    await submitCreate();
    const status = await screen.findByRole("status");
    expect(status).toHaveTextContent("Invitation email accepted by the email provider.");
    expect(status).toHaveTextContent("asha@example.com");
    expect(status).toHaveTextContent(new Date(invitation.expires_at).toLocaleString());  // server value, not a hard-coded "24 hours"
    expect(screen.getByText("EMP0009")).toBeInTheDocument();
    const page = document.body.textContent;
    expect(page).not.toMatch(/delivered|reached the inbox|successfully sent|email sent/i);
    expect(screen.queryByText(/Development mode/)).toBeNull();
    expect(screen.queryByRole("button", { name: /resend invitation/i })).toBeNull();
  });

  test("development outbox mode is still labelled as not emailed", async () => {
    users.createUser.mockResolvedValue({ ...sentOk, delivery: { status: "sent", provider: "dev_outbox", error: null } });
    renderAt("/users/new");
    await submitCreate();
    expect(await screen.findByText(/saved to the local outbox, not emailed/)).toBeInTheDocument();
    expect(screen.queryByText(/accepted by the email provider/)).toBeNull();
  });
});

describe("failed delivery", () => {
  test.each([
    ["provider_http_403_validation_error", /sender domain or address is probably not verified/],
    ["provider_http_401_invalid_api_key", /rejected the server's credentials/],
    ["provider_timeout", /did not respond in time/],
    ["provider_unreachable", /could not reach the email provider/],
    ["provider_http_429_rate_limit_exceeded", /sending limit was reached/],
    ["provider_http_500", /temporary problem/],
    ["email_not_configured", /not configured correctly/],
  ])("%s gives actionable, non-sensitive advice and keeps the account visible", async (code, advice) => {
    users.createUser.mockResolvedValue(failed(code));
    renderAt("/users/new");
    await submitCreate();
    const alert = await screen.findByRole("alert");
    expect(alert).toHaveTextContent("The account was created, but the invitation email was not sent.");
    expect(alert).toHaveTextContent(advice);
    expect(alert).toHaveTextContent(`Reference: ${code}`);
    expect(screen.getByText("EMP0009")).toBeInTheDocument();                       // account stays visible
    expect(screen.getByRole("link", { name: "View user" })).toHaveAttribute("href", "/users/9");
    expect(screen.queryByText(/accepted by the email provider/)).toBeNull();      // no fake success
  });

  test("unknown codes fall back to a generic message", () => {
    expect(describeDeliveryError("something_new")).toMatch(/could not be sent/);
    expect(describeDeliveryError(undefined)).toMatch(/could not be sent/);
  });
});

describe("resend from the failure screen", () => {
  test("shows a loading state, ignores double clicks, then confirms acceptance", async () => {
    users.createUser.mockResolvedValue(failed("provider_timeout"));
    let release;
    users.sendInvitation.mockReturnValue(new Promise((r) => { release = r; }));
    renderAt("/users/new");
    await submitCreate();
    const btn = await screen.findByRole("button", { name: "Resend invitation" });
    await userEvent.dblClick(btn);
    expect(users.sendInvitation).toHaveBeenCalledTimes(1);
    expect(users.sendInvitation).toHaveBeenCalledWith(9);
    const busy = screen.getByRole("button", { name: /Sending/ });
    expect(busy).toBeDisabled();
    release({ invitation, delivery: { status: "sent", provider: "resend", error: null } });
    expect(await screen.findByRole("status")).toHaveTextContent("Invitation email accepted by the email provider.");
    expect(screen.queryByRole("button", { name: /resend invitation/i })).toBeNull();
    expect(screen.queryByText(/was not sent/)).toBeNull();
  });

  test("a second failure is shown honestly and the button becomes available again", async () => {
    users.createUser.mockResolvedValue(failed("provider_timeout"));
    users.sendInvitation.mockResolvedValue({ invitation: failed("provider_http_403").invitation, delivery: failed("provider_http_403").delivery });
    renderAt("/users/new");
    await submitCreate();
    await userEvent.click(await screen.findByRole("button", { name: "Resend invitation" }));
    expect(await screen.findByText(/sender domain or address is probably not verified/)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Resend invitation" })).toBeEnabled();
  });

  test("the server's resend limit is explained", async () => {
    users.createUser.mockResolvedValue(failed("provider_timeout"));
    users.sendInvitation.mockRejectedValue({ status: 429, code: "rate_limited", message: "Too many attempts." });
    renderAt("/users/new");
    await submitCreate();
    await userEvent.click(await screen.findByRole("button", { name: "Resend invitation" }));
    expect(await screen.findByText(/Too many resend attempts/)).toBeInTheDocument();
  });
});

describe("resend from the user detail page", () => {
  const detail = () => users.getUser.mockResolvedValue({ user: newUser, invitation: failed("provider_http_403").invitation, assignments: { manager: null, client: null } });

  test("accepted wording on success", async () => {
    detail();
    users.sendInvitation.mockResolvedValue({ invitation, delivery: { status: "sent", provider: "resend", error: null } });
    renderAt("/users/9");
    await userEvent.click(await screen.findByRole("button", { name: "Resend invitation" }));
    const note = await screen.findByRole("status");
    expect(note).toHaveTextContent("Invitation email accepted by the email provider.");
    expect(note.textContent).not.toMatch(/delivered/i);
  });

  test("failure is explained with the reference code", async () => {
    detail();
    users.sendInvitation.mockResolvedValue({ invitation: failed("provider_timeout").invitation, delivery: failed("provider_timeout").delivery });
    renderAt("/users/9");
    await userEvent.click(await screen.findByRole("button", { name: "Resend invitation" }));
    const alert = await screen.findByRole("alert");
    expect(alert).toHaveTextContent("the email was not sent");
    expect(alert).toHaveTextContent("Reference: provider_timeout");
  });
});

describe("no email secrets in the frontend", () => {
  const walk = (dir) => fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) =>
    e.isDirectory() ? (e.name === "node_modules" ? [] : walk(path.join(dir, e.name))) : [path.join(dir, e.name)]);
  const root = path.resolve(__dirname, "..");

  test("source and config contain no Resend key, secret env var or provider URL", () => {
    const files = [...walk(path.join(root, "src")), ...["vite.config.js", "index.html", "package.json"].map((f) => path.join(root, f))]
      .filter((f) => fs.existsSync(f) && !f.endsWith("email-delivery.test.jsx"));
    for (const f of files) {
      const text = fs.readFileSync(f, "utf8");
      expect(text, f).not.toMatch(/RESEND_API_KEY|api\.resend\.com|re_[A-Za-z0-9]{20,}|VITE_[A-Z_]*(KEY|SECRET|TOKEN)/);
    }
  });

  test("no frontend .env file defines secrets", () => {
    for (const f of fs.readdirSync(root).filter((n) => n.startsWith(".env"))) {
      expect(fs.readFileSync(path.join(root, f), "utf8")).not.toMatch(/RESEND|SECRET|API_KEY/i);
    }
  });

  test("the production bundle (if built) does not contain the provider endpoint or key names", () => {
    const dist = path.join(root, "dist");
    if (!fs.existsSync(dist)) return;
    for (const f of walk(dist).filter((n) => /\.(js|css|html)$/.test(n))) {
      expect(fs.readFileSync(f, "utf8"), f).not.toMatch(/RESEND_API_KEY|api\.resend\.com|Bearer re_/);
    }
  });
});
