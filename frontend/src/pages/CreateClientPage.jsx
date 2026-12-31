import { useEffect, useRef, useState } from "react";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { Link, useNavigate } from "react-router-dom";
import { AlertTriangle, ArrowLeft, Loader2 } from "lucide-react";
import { createClientSchema } from "../schemas/clientSchemas";
import { createClient } from "../services/clientService";
import { INDIAN_STATES_UTS } from "../constants/clientOptions";
import { listZones } from "../services/zoneService";
import { useAsync } from "../hooks/useAsync";

const input = "mt-1 w-full min-w-0 rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 placeholder:text-slate-400 focus:border-blue-500 focus:outline-none focus:ring-2 focus:ring-blue-100";

function Field({ name, label, required = false, error, className = "", children }) {
  return (
    <div className={`min-w-0 ${className}`}>
      <label htmlFor={name} className="block text-sm font-medium text-slate-700">
        {label}{required && <span aria-hidden="true" className="ml-1 text-red-600">*</span>}
      </label>
      {children}
      {error && <p id={`${name}-error`} role="alert" className="mt-1 text-sm text-red-600">{error.message}</p>}
    </div>
  );
}

export default function CreateClientPage() {
  const navigate = useNavigate();
  const [formError, setFormError] = useState(null);
  const submitLock = useRef(false);
  const zones = useAsync(listZones);
  const activeZones = (zones.data?.items ?? []).filter(
  (zone) => zone.is_active
);
  const { register, handleSubmit, setError, formState: { errors, isSubmitting, isDirty, isSubmitSuccessful } } = useForm({
    resolver: zodResolver(createClientSchema),
    defaultValues: {
      client_name: "", legal_name: "", gstin: "", reference_no: "", address_line1: "", address_line2: "",
      location: "", zone: "", state: "", pincode: "", email: "", phone: "", is_active: true, services: "",
    },
  });

  useEffect(() => {
    if (!isDirty || isSubmitSuccessful) return undefined;
    const warnBeforeLeaving = (event) => { event.preventDefault(); event.returnValue = ""; };
    window.addEventListener("beforeunload", warnBeforeLeaving);
    return () => window.removeEventListener("beforeunload", warnBeforeLeaving);
  }, [isDirty, isSubmitSuccessful]);

  const onSubmit = async (values) => {
    if (submitLock.current) return;
    submitLock.current = true;
    setFormError(null);
    try {
      await createClient(values);
      navigate("/clients", { state: { clientCreated: true } });
    } catch (error) {
      if (error.code === "duplicate_client_code") {
        setError("reference_no", { message: "A client with this reference number already exists." });
      } else if (error.fields?.length) {
        error.fields.forEach(({ field, message }) => {
          const formField = field === "client_code" ? "reference_no" : field;
          setError(formField, { message });
        });
      } else {
        setFormError(error.message || "The client could not be saved. Check your connection and try again.");
      }
    } finally {
      submitLock.current = false;
    }
  };

  return (
    <section className="mx-auto max-w-5xl min-w-0">
      <Link to="/clients" className="mb-4 inline-flex items-center gap-2 text-sm font-medium text-slate-600 hover:text-slate-900">
        <ArrowLeft size={16} aria-hidden="true" /> Back to Clients
      </Link>
      <div>
        <h1 className="text-2xl font-semibold text-slate-900">Add Client</h1>
        <p className="mt-1 text-slate-600">Create a new client record</p>
      </div>

      <form onSubmit={handleSubmit(onSubmit)} noValidate className="mt-6 overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
        <div className="p-5 sm:p-6">
          <div className="border-b border-slate-100 pb-5">
            <h2 className="text-lg font-semibold text-slate-900">Client Information</h2>
            <p className="mt-1 text-sm text-slate-600">Enter the details of the client organization</p>
          </div>

          {formError && <p role="alert" className="mt-5 flex items-center gap-2 rounded-lg bg-red-50 p-3 text-sm text-red-700"><AlertTriangle size={16} aria-hidden="true" />{formError}</p>}
          {zones.error && <div role="alert" className="mt-5 rounded-lg bg-red-50 p-3 text-sm text-red-700">
            Could not load the available zones. <button type="button" className="font-medium underline" onClick={zones.retry}>Retry</button>
          </div>}

          <div className="mt-5 grid min-w-0 grid-cols-1 gap-x-5 gap-y-4 md:grid-cols-2 xl:grid-cols-4">
            <Field name="client_name" label="Client Name" required error={errors.client_name} className="xl:col-span-2">
              <input id="client_name" type="text" autoComplete="organization" placeholder="Enter client name" required aria-required="true"
                aria-invalid={!!errors.client_name} aria-describedby={errors.client_name ? "client_name-error" : undefined} className={input} {...register("client_name")} />
            </Field>
            <Field name="gstin" label="GSTIN" error={errors.gstin} className="xl:col-span-2">
              <input id="gstin" type="text" autoCapitalize="characters" placeholder="E.G. 27AAAACR1234A1Z5 (OPTIONAL)"
                aria-invalid={!!errors.gstin} aria-describedby={errors.gstin ? "gstin-error" : undefined} className={input} {...register("gstin")} />
            </Field>

            <Field name="legal_name" label="Legal Name" required error={errors.legal_name} className="xl:col-span-2">
              <input id="legal_name" type="text" autoComplete="organization" placeholder="Registered legal name" required aria-required="true"
                aria-invalid={!!errors.legal_name} aria-describedby={errors.legal_name ? "legal_name-error" : undefined} className={input} {...register("legal_name")} />
            </Field>
            <Field name="reference_no" label="Reference No" error={errors.reference_no} className="xl:col-span-2">
              <input id="reference_no" type="text" placeholder="Internal reference number" aria-invalid={!!errors.reference_no}
                aria-describedby={errors.reference_no ? "reference_no-error" : undefined} className={input} {...register("reference_no")} />
            </Field>

            <Field name="address_line1" label="Address Line 1" error={errors.address_line1} className="md:col-span-2 xl:col-span-4">
              <input id="address_line1" type="text" autoComplete="address-line1" placeholder="Street address, building, landmark"
                aria-invalid={!!errors.address_line1} aria-describedby={errors.address_line1 ? "address_line1-error" : undefined} className={input} {...register("address_line1")} />
            </Field>
            <Field name="address_line2" label="Address Line 2" error={errors.address_line2} className="md:col-span-2 xl:col-span-4">
              <input id="address_line2" type="text" autoComplete="address-line2" placeholder="Area, locality"
                aria-invalid={!!errors.address_line2} aria-describedby={errors.address_line2 ? "address_line2-error" : undefined} className={input} {...register("address_line2")} />
            </Field>

            <Field name="location" label="Location" error={errors.location}>
              <input id="location" type="text" autoComplete="address-level2" placeholder="City / Town" aria-invalid={!!errors.location}
                aria-describedby={errors.location ? "location-error" : undefined} className={input} {...register("location")} />
            </Field>
            <Field name="zone" label="Zone" required error={errors.zone}>
  <select
    id="zone"
    required
    aria-required="true"
    disabled={zones.loading || !zones.data || activeZones.length === 0}
    aria-invalid={!!errors.zone}
    aria-describedby={errors.zone ? "zone-error" : undefined}
    className={input}
    {...register("zone")}
  >
    <option value="">
      {zones.loading
        ? "Loading zones…"
        : activeZones.length === 0
          ? "No active zones available"
          : "Select Zone"}
    </option>

    {activeZones.map((zone) => (
      <option key={zone.id} value={zone.name}>
        {zone.name}
      </option>
    ))}
  </select>
</Field>
            <Field name="state" label="State" error={errors.state}>
              <select id="state" autoComplete="address-level1" aria-invalid={!!errors.state} aria-describedby={errors.state ? "state-error" : undefined} className={input} {...register("state")}>
                <option value="">Select State</option>{INDIAN_STATES_UTS.map((state) => <option key={state} value={state}>{state}</option>)}
              </select>
            </Field>
            <Field name="pincode" label="Pincode" error={errors.pincode}>
              <input id="pincode" type="text" inputMode="numeric" autoComplete="postal-code" maxLength={6} placeholder="6-digit pincode"
                aria-invalid={!!errors.pincode} aria-describedby={errors.pincode ? "pincode-error" : undefined} className={input} {...register("pincode")} />
            </Field>

            <Field name="email" label="Email" error={errors.email} className="xl:col-span-2">
              <input id="email" type="email" autoComplete="email" placeholder="email@example.com" aria-invalid={!!errors.email}
                aria-describedby={errors.email ? "email-error" : undefined} className={input} {...register("email")} />
            </Field>
            <Field name="phone" label="Mobile Number" error={errors.phone} className="xl:col-span-2">
  <input
    id="phone"
    type="tel"
    inputMode="tel"
    autoComplete="tel-national"
    placeholder="10-digit mobile number (optional)"
    aria-invalid={!!errors.phone}
    aria-describedby={errors.phone ? "phone-error" : undefined}
    className={input}
    {...register("phone")}
  />
</Field>

            <div className="flex min-h-10 items-center md:col-span-2 xl:col-span-4">
              <label htmlFor="is_active" className="inline-flex cursor-pointer items-center gap-2 text-sm font-medium text-slate-700">
                <input id="is_active" type="checkbox" className="size-4 rounded border-slate-300 text-blue-600 focus:ring-blue-500" {...register("is_active")} />
                Active
              </label>
            </div>

            <Field name="services" label="Services" error={errors.services} className="md:col-span-2 xl:col-span-4">
              <textarea id="services" rows={4} maxLength={2000} placeholder="Describe services provided (e.g., Security Manpower, Housekeeping, Facility Management)"
                aria-invalid={!!errors.services} aria-describedby={errors.services ? "services-error" : undefined} className={`${input} resize-y`} {...register("services")} />
            </Field>
          </div>
        </div>

        <div className="flex flex-col-reverse gap-3 border-t border-slate-200 bg-slate-50 px-5 py-4 sm:flex-row sm:justify-end sm:px-6">
          <Link to="/clients" className="inline-flex items-center justify-center rounded-lg border border-slate-300 bg-white px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50">Cancel</Link>
          <button type="submit" disabled={isSubmitting} className="inline-flex items-center justify-center gap-2 rounded-lg bg-blue-600 px-4 py-2 text-sm font-medium text-white hover:bg-blue-700 disabled:cursor-not-allowed disabled:opacity-60">
            {isSubmitting && <Loader2 className="animate-spin" size={16} aria-hidden="true" />}
            {isSubmitting ? "Saving…" : "Save Client"}
          </button>
        </div>
      </form>
    </section>
  );
}
