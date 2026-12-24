// Turns the backend's sanitized delivery error code into advice an Admin can act on.
// Codes contain no secrets and no provider message text, so they are safe to display.
const RULES = [
  [/^email_not_configured/, "Email sending is not configured correctly on the server. Ask the system administrator to check the email settings."],
  [/^provider_timeout/, "The email provider did not respond in time. Wait a moment and resend the invitation."],
  [/^provider_unreachable/, "The server could not reach the email provider. Check the server's internet connection, then resend."],
  [/^provider_http_401|invalid_api_key|missing_api_key/, "The email provider rejected the server's credentials. Ask the system administrator to check the API key."],
  [/^provider_http_403/, "The email provider refused to send this message. The sender domain or address is probably not verified, or the account can only send test emails to its owner."],
  [/^provider_http_422|invalid_from_address/, "The email provider rejected the message. Check the recipient's email address and the configured sender address."],
  [/^provider_http_429|rate_limit/, "The email provider's sending limit was reached. Wait a few minutes, then resend."],
  [/^provider_http_5/, "The email provider had a temporary problem. Try resending in a few minutes."],
  [/^provider_unexpected_response/, "The email provider's reply was not understood, so delivery could not be confirmed. Try resending."],
];

export function describeDeliveryError(code) {
  const hit = RULES.find(([re]) => re.test(code || ""));
  return hit ? hit[1] : "The invitation email could not be sent. Try resending it.";
}

// Honest wording: the provider ACCEPTED the message; arrival in the inbox is not something we can know.
export const ACCEPTED_TEXT = "Invitation email accepted by the email provider.";
export const DEV_OUTBOX_TEXT = "Development mode: the invitation was saved to the local outbox, not emailed.";
