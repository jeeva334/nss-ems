import { useEffect, useRef, useState } from "react";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { Link } from "react-router-dom";
import { AlertTriangle, CheckCircle2, Loader2 } from "lucide-react";
import { createUserSchema } from "../schemas/userSchemas";
import { createUser, sendInvitation } from "../services/userService";
import { ACCEPTED_TEXT, DEV_OUTBOX_TEXT, describeDeliveryError } from "../utils/deliveryErrors";

const input = "mt-1 w-full rounded-lg border border-slate-300 px-3 py-2";
// Declared at module level: a component defined inside render would be re-created (and remounted) on every render.
const Err = ({ errors, name }) => (errors[name] ? <p role="alert" className="mt-1 text-sm text-red-600">{errors[name].message}</p> : null);

export default function CreateUserPage() {
  const [result, setResult] = useState(null);
  const [formError, setFormError] = useState(null);
  const [resending, setResending] = useState(false);
  const [resendError, setResendError] = useState(null);
  const resendLock = useRef(false);  // blocks a second click before React re-renders the disabled button
  const { register, handleSubmit, reset, setError, formState: { errors, isSubmitting, isDirty } } = useForm({
    resolver: zodResolver(createUserSchema), defaultValues: { full_name: "", mobile_number: "", email: "", role: "" },
  });

  useEffect(() => {  // warn before losing unsaved input
    if (!isDirty || result) return;
    const h = (e) => { e.preventDefault(); e.returnValue = ""; };
    window.addEventListener("beforeunload", h);
    return () => window.removeEventListener("beforeunload", h);
  }, [isDirty, result]);

  const onSubmit = async (values) => {
    setFormError(null);
    try {
      setResult(await createUser(values));
    } catch (e) {
      if (e.code === "duplicate_email") setError("email", { message: "A user with this email already exists." });
      else if (e.fields?.length) e.fields.forEach((f) => setError(f.field, { message: f.message }));
      else setFormError(e.message);
    }
  };

  const resend = async () => {
    if (resendLock.current) return;
    resendLock.current = true;
    setResending(true);
    setResendError(null);
    try {
      const r = await sendInvitation(result.user.id);
      setResult((prev) => ({ ...prev, delivery: r.delivery, invitation: r.invitation }));
    } catch (e) {
      setResendError(e.status === 429 ? "Too many resend attempts for this user. Try again later." : e.message);
    } finally {
      resendLock.current = false;
      setResending(false);
    }
  };

  if (result) {
    const { user, delivery, invitation } = result;
    const expires = invitation?.expires_at ? new Date(invitation.expires_at).toLocaleString() : null;
    return (
      <section className="max-w-xl">
        <div className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm">
          <h1 className="flex items-center gap-2 text-xl font-semibold"><CheckCircle2 className="text-green-600" /> Account created</h1>
          <p className="mt-3 text-slate-600">Employee ID: <strong className="text-slate-900">{user.employee_id}</strong> · {user.full_name} · {user.email}</p>
          {delivery.status === "sent" && delivery.provider !== "dev_outbox" && (
            <div role="status" className="mt-3 rounded-lg bg-green-50 p-3 text-sm text-green-800">
              <p className="font-medium">{ACCEPTED_TEXT}</p>
              <p className="mt-1">Sent to {user.email}.{expires && ` The activation link expires ${expires}.`} It may take a few minutes to arrive; if it does not, ask them to check spam, or resend it from the user's page.</p>
            </div>)}
          {delivery.status === "sent" && delivery.provider === "dev_outbox" && (
            <p className="mt-3 rounded-lg bg-amber-50 p-3 text-sm text-amber-800">{DEV_OUTBOX_TEXT}</p>)}
          {delivery.status === "failed" && (
            <div role="alert" className="mt-3 rounded-lg bg-red-50 p-3 text-sm text-red-800">
              <p className="font-medium">The account was created, but the invitation email was not sent.</p>
              <p className="mt-1">{describeDeliveryError(delivery.error)}</p>
              <p className="mt-1 text-xs text-red-700">Reference: {delivery.error}</p>
            </div>)}
          {resendError && <p role="alert" className="mt-3 rounded-lg bg-red-50 p-3 text-sm text-red-700">{resendError}</p>}
          <div className="mt-6 flex flex-wrap gap-3">
            {delivery.status === "failed" && (
              <button onClick={resend} disabled={resending}
                className="flex items-center gap-2 rounded-lg bg-blue-600 px-4 py-2 text-sm text-white hover:bg-blue-700 disabled:opacity-60">
                {resending && <Loader2 className="animate-spin" size={16} />} {resending ? "Sending…" : "Resend invitation"}
              </button>)}
            <Link to={`/users/${user.id}`} className="rounded-lg border border-slate-300 px-4 py-2 text-sm">View user</Link>
            <button onClick={() => { setResult(null); setResendError(null); reset(); }} className="rounded-lg border border-slate-300 px-4 py-2 text-sm">Create another</button>
          </div>
        </div>
      </section>
    );
  }

  return (
    <section className="max-w-xl">
      <h1 className="text-2xl font-semibold">Create User</h1>
      <p className="mt-1 text-slate-600">The Employee ID is generated automatically. The user sets their own password from an emailed link.</p>
      <form onSubmit={handleSubmit(onSubmit)} noValidate className="mt-6 rounded-2xl border border-slate-200 bg-white p-6 shadow-sm">
        {formError && <p role="alert" className="mb-4 flex items-center gap-2 rounded-lg bg-red-50 p-3 text-sm text-red-700"><AlertTriangle size={16} /> {formError}</p>}
        <label htmlFor="full_name" className="block text-sm font-medium">Full name</label>
        <input id="full_name" className={input} {...register("full_name")} aria-invalid={!!errors.full_name} /><Err errors={errors} name="full_name" />
        <label htmlFor="mobile_number" className="mt-4 block text-sm font-medium">Mobile number</label>
        <input id="mobile_number" inputMode="tel" className={input} {...register("mobile_number")} aria-invalid={!!errors.mobile_number} /><Err errors={errors} name="mobile_number" />
        <label htmlFor="email" className="mt-4 block text-sm font-medium">Email address</label>
        <input id="email" type="email" className={input} {...register("email")} aria-invalid={!!errors.email} /><Err errors={errors} name="email" />
        <label htmlFor="role" className="mt-4 block text-sm font-medium">Role</label>
        <select id="role" className={input} {...register("role")} aria-invalid={!!errors.role}>
          <option value="">Select a role</option><option value="ADMIN">Admin</option>
          <option value="MANAGER">Manager</option><option value="SUPERVISOR">Supervisor</option>
        </select><Err errors={errors} name="role" />
        <div className="mt-6 flex items-center gap-3">
          <button type="submit" disabled={isSubmitting}
            className="flex items-center gap-2 rounded-lg bg-blue-600 px-4 py-2 text-sm font-medium text-white hover:bg-blue-700 disabled:opacity-60">
            {isSubmitting && <Loader2 className="animate-spin" size={16} />} CREATE USER &amp; SEND INVITATION
          </button>
          <Link to="/users" className="text-sm text-slate-600 hover:underline">Cancel</Link>
        </div>
      </form>
    </section>
  );
}
