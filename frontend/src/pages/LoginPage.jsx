import { useState } from "react";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { Navigate, useLocation, useNavigate } from "react-router-dom";
import {
  AlertTriangle,
  ArrowRight,
  Eye,
  EyeOff,
  Loader2,
  LockKeyhole,
  ShieldCheck,
  UserRound,
} from "lucide-react";
import { loginSchema } from "../schemas/authSchemas";
import { useAuth } from "../hooks/AuthContext";

export default function LoginPage() {
  const { user, login, sessionExpired } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const [serverError, setServerError] = useState(null);
  const [showPassword, setShowPassword] = useState(false);
  const { register, handleSubmit, formState: { errors, isSubmitting } } = useForm({
    resolver: zodResolver(loginSchema),
  });

  if (user) return <Navigate to="/" replace />;

  const onSubmit = async ({ identifier, password }) => {
    setServerError(null);
    try {
      await login(identifier, password);
      navigate(location.state?.from || "/", { replace: true });
    } catch (e) {
      setServerError(e.status === 429 ? e.message : e.status === 401 ? "Employee ID, email or password is incorrect." : e.message);
    }
  };

  const inputClass = "w-full rounded-lg border border-slate-300 bg-white py-3 pl-11 pr-3 text-sm text-slate-900 shadow-sm transition placeholder:text-slate-400 hover:border-slate-400 focus:border-indigo-600 focus:outline-none focus:ring-4 focus:ring-indigo-100";

  return (
    <main className="min-h-screen bg-[#edf2f8] text-slate-900 lg:grid lg:grid-cols-[minmax(340px,0.82fr)_1.18fr]">
      <section className="relative flex min-h-[240px] flex-col justify-between overflow-hidden bg-[#102238] px-7 py-7 text-white sm:px-10 lg:min-h-screen lg:px-14 lg:py-11">
        <div aria-hidden="true" className="pointer-events-none absolute -right-24 -top-28 h-80 w-80 rounded-full border border-white/10" />
        <div aria-hidden="true" className="pointer-events-none absolute -right-10 -top-14 h-52 w-52 rounded-full border border-white/10" />

        <div className="relative z-10 flex items-center gap-3">
          <div className="grid h-12 w-12 place-items-center rounded-xl border border-white/20 bg-white/10 text-amber-300 shadow-inner">
            <ShieldCheck size={29} strokeWidth={1.8} aria-hidden="true" />
          </div>
          <div className="leading-tight">
            <div className="text-lg font-extrabold tracking-wide text-amber-300">NSS</div>
            <div className="text-xs font-medium tracking-wide text-slate-200">Manpower Portal</div>
          </div>
        </div>

        <div className="relative z-10 mt-9 max-w-xl pb-2 lg:mt-0 lg:pb-12">
          <p className="mb-4 text-xs font-semibold uppercase tracking-[0.2em] text-slate-400">Workforce management</p>
          <h2 className="max-w-lg text-3xl font-semibold leading-tight tracking-tight sm:text-4xl">
            Your people. Your operations. In one place.
          </h2>
          <p className="mt-4 max-w-md text-sm leading-6 text-slate-300 sm:text-base">
            Sign in to manage employee records, client assignments, and workforce operations.
          </p>
          <div className="mt-8 hidden items-center gap-3 text-xs text-slate-400 sm:flex">
            <span className="h-px w-10 bg-amber-400" />
            <span>Secure access for authorized users</span>
          </div>
        </div>

        <div className="relative z-10 hidden text-xs text-slate-500 lg:block">NSS Manpower Portal</div>
      </section>

      <section className="flex min-h-[calc(100vh-240px)] items-center justify-center px-5 py-10 sm:px-8 lg:min-h-screen lg:px-12">
        <div className="w-full max-w-md">
          <div className="mb-6 lg:hidden">
            <span className="text-xs font-semibold uppercase tracking-[0.18em] text-slate-500">NSS Manpower Portal</span>
          </div>
          <div className="rounded-2xl border border-slate-200 bg-white p-6 shadow-[0_18px_55px_-30px_rgba(15,35,58,0.35)] sm:p-9">
            <div className="mb-7">
              <div className="mb-2 inline-flex h-10 w-10 items-center justify-center rounded-xl bg-indigo-50 text-indigo-700">
                <LockKeyhole size={19} aria-hidden="true" />
              </div>
              <p className="text-sm font-semibold text-indigo-700">Welcome back</p>
              <h1 className="mt-1 text-2xl font-bold tracking-tight text-[#102238]">Sign in</h1>
              <p className="mt-2 text-sm text-slate-500">Use your Employee ID or email to continue.</p>
            </div>

            {sessionExpired && (
              <p role="status" className="mb-5 rounded-lg border border-amber-200 bg-amber-50 px-3.5 py-3 text-sm text-amber-900">
                Your session expired. Sign in again to continue.
              </p>
            )}
            {serverError && (
              <p role="alert" className="mb-5 flex items-start gap-2 rounded-lg border border-red-200 bg-red-50 px-3.5 py-3 text-sm text-red-700">
                <AlertTriangle size={17} className="mt-0.5 shrink-0" aria-hidden="true" />
                <span>{serverError}</span>
              </p>
            )}

            <form onSubmit={handleSubmit(onSubmit)} noValidate className="space-y-5">
              <div>
                <label className="block text-sm font-medium text-slate-700" htmlFor="identifier">Employee ID or email</label>
                <div className="relative mt-2">
                  <UserRound size={17} className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-slate-400" aria-hidden="true" />
                  <input id="identifier" autoComplete="username" className={inputClass} placeholder="Enter your Employee ID or email"
                    {...register("identifier")} aria-invalid={!!errors.identifier} aria-describedby={errors.identifier ? "identifier-error" : undefined} />
                </div>
                {errors.identifier && <p id="identifier-error" className="mt-1.5 text-sm text-red-600">{errors.identifier.message}</p>}
              </div>

              <div>
                <div className="flex items-center justify-between gap-3">
                  <label className="block text-sm font-medium text-slate-700" htmlFor="password">Password</label>
                </div>
                <div className="relative mt-2">
                  <LockKeyhole size={17} className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-slate-400" aria-hidden="true" />
                  <input id="password" type={showPassword ? "text" : "password"} autoComplete="current-password"
                    className={`${inputClass} pr-12`} placeholder="Enter your password" {...register("password")}
                    aria-invalid={!!errors.password} aria-describedby={errors.password ? "password-error" : undefined} />
                  <button type="button" onClick={() => setShowPassword((value) => !value)}
                    className="absolute right-2.5 top-1/2 -translate-y-1/2 rounded-md p-1.5 text-slate-500 transition hover:bg-slate-100 hover:text-slate-800 focus-visible:outline-indigo-600"
                    aria-label={showPassword ? "Hide password" : "Show password"}>
                    {showPassword ? <EyeOff size={17} aria-hidden="true" /> : <Eye size={17} aria-hidden="true" />}
                  </button>
                </div>
                {errors.password && <p id="password-error" className="mt-1.5 text-sm text-red-600">{errors.password.message}</p>}
              </div>

              <button type="submit" disabled={isSubmitting}
                className="mt-2 flex w-full items-center justify-center gap-2 rounded-lg bg-[#3038f5] px-4 py-3 text-sm font-semibold text-white shadow-sm transition hover:bg-[#242bd6] focus-visible:outline-indigo-700 disabled:cursor-wait disabled:opacity-65">
                {isSubmitting ? <><Loader2 className="animate-spin" size={17} aria-hidden="true" /> Signing in…</> : <>Sign in <ArrowRight size={17} aria-hidden="true" /></>}
              </button>
            </form>
          </div>
          <p className="mt-5 text-center text-xs text-slate-500">NSS Manpower Portal</p>
        </div>
      </section>
    </main>
  );
}
