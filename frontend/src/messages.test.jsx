import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, vi } from "vitest";
import MessagesPage from "./pages/MessagesPage";
import * as messages from "./services/messageService";

vi.mock("./hooks/AuthContext", () => ({
  useAuth: () => ({ user: { id: 2, full_name: "Asha Manager", employee_id: "EMP0002", role: "MANAGER" } }),
}));
vi.mock("./services/messageService");

const peer = { user_id: 5, full_name: "Sam Supervisor", role: "SUPERVISOR", context: "Acme Ltd" };
const contact = { user_id: 1, full_name: "Root Admin", role: "ADMIN", context: null };
const conversation = { id: 31, participant: peer, unread_count: 2, last_message: { content: "Review the report", created_at: "2026-10-24T06:00:00Z", sender_id: 5, attachment_count: 0 } };
const sent = { id: 81, conversation_id: 31, content: "Hello team", created_at: "2026-10-24T06:10:00Z", sender_id: 2, sender_name: "Asha Manager", sender_role: "MANAGER", is_read: false, attachments: [] };

beforeEach(() => {
  vi.resetAllMocks();
  messages.listConversations.mockResolvedValue({ items: [conversation], total: 1, total_unread: 2, unread_conversations: 1 });
  messages.getUnreadMessageCount.mockResolvedValue({ total_unread: 2, unread_conversations: 1 });
  messages.listMessages.mockResolvedValue({ items: [
    { ...sent, id: 80, content: "Review the report", sender_id: 5, sender_name: peer.full_name, sender_role: peer.role, is_read: false },
  ], has_more: false, next_before_id: null });
  messages.listConversationAttachments.mockResolvedValue({ items: [], total: 0 });
  messages.markConversationRead.mockResolvedValue({ read_through_id: 80, unread_count: 0 });
  messages.sendMessage.mockResolvedValue(sent);
  messages.listMessageContacts.mockResolvedValue({ items: [contact, peer] });
  messages.createOrOpenConversation.mockResolvedValue({ ...conversation, unread_count: 0, last_message: null });
  messages.downloadMessageAttachment.mockResolvedValue(new Blob(["pdf"]));
});

test("shows the real conversation list and opens the selected chat", async () => {
  const user = userEvent.setup();
  render(<MessagesPage />);
  expect(await screen.findByRole("heading", { name: "Messages" })).toBeInTheDocument();
  expect((await screen.findAllByText("Review the report")).length).toBeGreaterThan(0);
  await user.click(screen.getByRole("button", { name: /Sam Supervisor/ }));
  expect((await screen.findAllByRole("heading", { name: "Sam Supervisor" })).length).toBeGreaterThan(0);
  expect((await screen.findAllByText("Review the report")).length).toBeGreaterThan(0);
  expect(messages.listMessages).toHaveBeenCalledWith(31, { limit: 50 });
  expect(messages.markConversationRead).toHaveBeenCalledWith(31, 80);
  expect(screen.getByRole("complementary", { name: "Contact information" })).toBeInTheDocument();
});

test("conversation search filters authorized conversations locally", async () => {
  const user = userEvent.setup();
  render(<MessagesPage />);
  await screen.findByText("Review the report");
  await user.type(screen.getByRole("textbox", { name: "Search conversations" }), "nobody");
  expect(screen.getByText("No matches")).toBeInTheDocument();
  expect(messages.listMessageContacts).not.toHaveBeenCalled();
});

test("new conversation workflow searches permitted contacts and opens the selected conversation", async () => {
  const user = userEvent.setup();
  messages.createOrOpenConversation.mockResolvedValueOnce({ ...conversation, participant: contact, unread_count: 0, last_message: null });
  messages.listConversations.mockResolvedValueOnce({ items: [conversation], total: 1, total_unread: 2, unread_conversations: 1 });
  messages.listConversations.mockResolvedValue({ items: [{ ...conversation, participant: contact, unread_count: 0, last_message: null }], total: 1, total_unread: 0, unread_conversations: 0 });
  render(<MessagesPage />);
  await user.click(await screen.findByRole("button", { name: "New" }));
  const dialog = await screen.findByRole("dialog", { name: "New message" });
  await waitFor(() => expect(messages.listMessageContacts).toHaveBeenCalled());
  await user.click(await within(dialog).findByRole("button", { name: /Root Admin/ }));
  await waitFor(() => expect(messages.createOrOpenConversation).toHaveBeenCalledWith(1));
  expect((await screen.findAllByRole("heading", { name: "Root Admin" })).length).toBeGreaterThan(0);
  expect(messages.listConversations).toHaveBeenCalled();
});

test("unread filter shows only unread chats and marks a selected chat as read", async () => {
  const user = userEvent.setup();
  render(<MessagesPage />);
  await screen.findByText("Review the report");
  await user.click(screen.getByRole("tab", { name: /Unread/ }));
  expect(screen.getByRole("button", { name: /Sam Supervisor/ })).toBeInTheDocument();
  await user.click(screen.getByRole("button", { name: /Sam Supervisor/ }));
  await waitFor(() => expect(messages.markConversationRead).toHaveBeenCalledWith(31, 80));
});

test("sending preserves a failed draft and clears it only after a successful retry", async () => {
  const user = userEvent.setup();
  messages.sendMessage.mockRejectedValueOnce({ message: "Network unavailable" });
  render(<MessagesPage />);
  await user.click(await screen.findByRole("button", { name: /Sam Supervisor/ }));
  const input = await screen.findByRole("textbox", { name: "Type a message" });
  await user.type(input, "Hello team");
  await user.click(screen.getByRole("button", { name: "Send" }));
  expect(await screen.findByRole("alert")).toHaveTextContent("Network unavailable");
  expect(input).toHaveValue("Hello team");
  await user.click(screen.getByRole("button", { name: "Send" }));
  await waitFor(() => expect(messages.sendMessage).toHaveBeenCalledTimes(2));
  await waitFor(() => expect(input).toHaveValue(""));
});

test("Enter sends while Shift Enter keeps a newline in the draft", async () => {
  const user = userEvent.setup();
  render(<MessagesPage />);
  await user.click(await screen.findByRole("button", { name: /Sam Supervisor/ }));
  const input = await screen.findByRole("textbox", { name: "Type a message" });
  await user.type(input, "Line one");
  await user.keyboard("{Shift>}{Enter}{/Shift}");
  await user.type(input, "Line two");
  expect(messages.sendMessage).not.toHaveBeenCalled();
  expect(input).toHaveValue("Line one\nLine two");
  await user.keyboard("{Enter}");
  await waitFor(() => expect(messages.sendMessage).toHaveBeenCalledTimes(1));
  expect(messages.sendMessage.mock.calls[0][1].content).toBe("Line one\nLine two");
});

test("attachment chips support removal and files are sent with the message", async () => {
  const user = userEvent.setup();
  render(<MessagesPage />);
  await user.click(await screen.findByRole("button", { name: /Sam Supervisor/ }));
  const picker = screen.getByRole("textbox", { name: "Type a message" });
  const fileInput = screen.getByLabelText("Choose attachments");
  const report = new File(["%PDF-1.7"], "brief.pdf", { type: "application/pdf" });
  await user.upload(fileInput, report);
  expect(screen.getByText("brief.pdf")).toBeInTheDocument();
  await user.click(screen.getByRole("button", { name: "Remove brief.pdf" }));
  expect(screen.queryByText("brief.pdf")).not.toBeInTheDocument();
  await user.upload(fileInput, report);
  await user.click(screen.getByRole("button", { name: "Send" }));
  await waitFor(() => expect(messages.sendMessage).toHaveBeenCalledWith(31, expect.objectContaining({
    content: "", files: [report], client_nonce: expect.any(String),
  })));
  expect(picker).toHaveValue("");
});

test("shows an error when the server rejects an unsupported attachment", async () => {
  const user = userEvent.setup({ applyAccept: false });
  render(<MessagesPage />);
  await user.click(await screen.findByRole("button", { name: /Sam Supervisor/ }));
  const badFile = new File(["binary"], "script.exe", { type: "application/octet-stream" });
  await user.upload(screen.getByLabelText("Choose attachments"), badFile);
  expect(await screen.findByRole("alert")).toHaveTextContent("script.exe is not an allowed file type.");
  expect(messages.sendMessage).not.toHaveBeenCalled();
});
