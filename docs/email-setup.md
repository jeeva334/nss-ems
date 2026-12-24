# Email delivery (Resend) — setup, testing, troubleshooting

The portal sends each new user an **invitation email** with a one-time activation link. Delivery uses the
[Resend](https://resend.com) HTTP API (`https://api.resend.com/emails`). The key and sender live **only** in the
backend `.env` — never in the frontend.

## 1. Create a Resend account
1. Go to https://resend.com and sign up (email + password, or GitHub/Google).
2. Confirm your email address when asked.

## 2. Get an API key
1. In the Resend dashboard open **API Keys → Create API Key**.
2. Name it (e.g. `manpower-portal-local`), permission **Sending access** is enough.
3. **Copy the key now** (it starts with `re_`). Resend shows it only once. Create a *separate* key for production.

## 3. Choose / verify a sender
Resend only delivers mail from senders you have proven you own.

| Goal | What to do |
|---|---|
| **Real use (any recipient)** | Dashboard → **Domains → Add Domain** (use a sub-domain such as `mail.yourcompany.com`). Add the DNS records Resend shows (SPF / DKIM, usually TXT + MX) at your DNS provider, wait, then click **Verify**. Use a sender on that domain, e.g. `invites@mail.yourcompany.com`. |
| **Quick first test, no domain yet** | Resend provides a test sender `onboarding@resend.dev`. Per Resend's documentation it can only deliver to **the email address you registered with**, so create a test user with your own address. Check Resend's current docs for the exact limits. |

`EMAIL_FROM` must use a verified sender or Resend answers HTTP 403 (see troubleshooting).

## 4. Configure the backend `.env`  (Windows CMD)
```bat
cd manpower-portal\backend
copy .env.example .env
notepad .env
```
Set at least these values (keep the quotes around `EMAIL_FROM`):
```ini
APP_ENV=development
EMAIL_PROVIDER=resend
RESEND_API_KEY=re_your_real_key_here
EMAIL_FROM="Manpower Portal <invites@mail.yourcompany.com>"
FRONTEND_BASE_URL=http://localhost:5173
DATABASE_URL=postgresql+psycopg://postgres:YOUR_DB_PASSWORD@localhost:5432/manpower_dev
SECRET_KEY=any-long-random-string
```
* `FRONTEND_BASE_URL` is where activation links point. **Local:** `http://localhost:5173`.
* `.env` is git-ignored. Never commit it, paste it into chat, or put the key in the frontend (`frontend\.env*`).
* The backend **refuses to start** if `EMAIL_PROVIDER=resend` and the key/sender are missing or still placeholders. It never
  quietly falls back to the development outbox. To work offline temporarily, set `EMAIL_PROVIDER=dev_outbox`
  (files appear in `backend\.dev_outbox`; development only, rejected in production).

## 5. Start / restart the backend
Stop the running server with **Ctrl+C**, then start it again — `--reload` watches code, **not** `.env` changes:
```bat
cd manpower-portal\backend
.venv\Scripts\activate
uvicorn app.main:app --reload --port 8000
```
On start the log shows one line such as
`email delivery configured: {'provider': 'resend', 'sender_domain': 'mail.yourcompany.com', ...}` — confirm the provider and
domain are what you expect (the key is never printed).

## 6. Test an invitation from the React app
1. `cd manpower-portal\frontend`, `npm run dev`, open http://localhost:5173 and sign in as an Admin.
2. **User Management → Create User**; use an address you can read (with `onboarding@resend.dev`, your own address).
3. Expect a green box: **"Invitation email accepted by the email provider."** with the link's expiry time.
   *Accepted* means Resend took the message; it can take a few minutes and may land in spam — the portal cannot see your inbox.
4. Open the email → **Set your password** → choose a password (12+ characters, letters and digits) → **Account activated** → sign in.
5. If the box is red, the account still exists as *Pending*. Use **Resend invitation** (on that screen or the user's page).

Each link works once, expires after `INVITATION_TTL_HOURS` (default 24), and is replaced when you resend. Resends are limited
to 5 per user per hour.

## 7. Troubleshooting
The red message includes a **Reference** code. The same code is stored with the invitation and in the audit log (no secrets).

| Reference | Meaning | Fix |
|---|---|---|
| backend will not start: `RESEND_API_KEY is still a placeholder` / `EMAIL_FROM is still a placeholder` | `.env` still has the example values | Put the real key and a verified sender in `.env`, restart |
| `email_not_configured` | Email settings invalid when sending | Check `.env`, restart; see backend log for which setting |
| `provider_http_401_*` (`invalid_api_key`, `missing_api_key`) | Key wrong, revoked, or truncated | Create a new key, update `.env`, restart |
| `provider_http_403_validation_error` | Sender domain/address not verified, **or** using `onboarding@resend.dev` to send to someone other than your own address | Verify the domain in Resend and use it in `EMAIL_FROM`; or send to your own address while testing |
| `provider_http_422_*` | Invalid sender or recipient address | Check `EMAIL_FROM` format and the user's email |
| `provider_http_429_*` | Resend sending limit reached | Wait, resend; check your Resend plan limits |
| `provider_http_5xx` | Resend outage | Retry later; https://resend-status.com |
| `provider_timeout` | No reply within 10 s | Retry; check network/firewall |
| `provider_unreachable` | The server cannot reach `api.resend.com` | Check internet, proxy, firewall/antivirus |
| `provider_unexpected_response` | Resend answered without a message id | Retry; contact Resend support with the time of the attempt |
| Mail "accepted" but not received | Spam folder, wrong address, recipient server rejected it | Check Resend dashboard → **Emails** (shows delivered/bounced) and spam; ask for an allow-list |
| Link says "invalid or has already been used" | Link already used, or a newer invitation replaced it | Admin: **Resend invitation** and use the newest email |
| Link says "expired" | Older than `INVITATION_TTL_HOURS` | Admin: **Resend invitation** |
| Link says "Invitation link incomplete" | The part after `#` was cut off (copied partially, or rewritten by a mail scanner) | Paste the full link; resend if needed |

## 8. Production deployment
* Set variables in the host's dashboard (e.g. Render → Environment), **not** in files: `APP_ENV=production`,
  `EMAIL_PROVIDER=resend`, `RESEND_API_KEY`, `EMAIL_FROM`, and `FRONTEND_BASE_URL=https://portal.yourcompany.com`
  (public **https** URL, no trailing path). In production the app refuses to start with `dev_outbox`, a non-https URL,
  or `localhost`.
* Add your production frontend origin to `CORS_ORIGINS`. Use a different Resend API key than local development.
* Rotate a key immediately if it was ever pasted somewhere public: create a new one, update the environment, delete the old key.

## 9. What is and is not logged
Never logged or returned by the API: the API key, raw invitation tokens, activation links, passwords, provider response
bodies, recipient addresses in error lines. Logged: provider name, sender **domain**, and the sanitized error code.
Audit entries record `invitation.sent` (with Resend's message id, for support lookups) or `invitation.send_failed` (code only).
