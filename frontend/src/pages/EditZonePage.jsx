import { useCallback, useRef, useState } from "react";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { z } from "zod";
import { Link, useNavigate, useParams } from "react-router-dom";
import { AlertTriangle, ArrowLeft, Loader2 } from "lucide-react";
import { useAsync } from "../hooks/useAsync";
import { getZone, updateZoneWages } from "../services/zoneService";

const CATEGORIES = ["Skilled", "Semi-Skilled", "Unskilled"];
const FIELDS = [
  ["daily_wages", "Daily Wages"],
  ["basic_rate", "Basic Rate"],
  ["da_rate", "DA Rate"],
  ["ot_wage", "OT Wage"],
];
const amount = z.string().trim().min(1, "Enter an amount.")
  .regex(/^\d{1,10}(?:\.\d{1,2})?$/, "Use a non-negative amount with up to two decimal places.");
const rate = z.object({
  worker_category: z.enum(CATEGORIES),
  daily_wages: amount,
  basic_rate: amount,
  da_rate: amount,
  ot_wage: amount,
});
const wageSchema = z.object({ rates: z.array(rate).length(3) });
const input = "w-full min-w-[110px] rounded-lg border border-slate-300 bg-white px-2.5 py-2 text-sm tabular-nums focus:border-blue-500 focus:outline-none focus:ring-2 focus:ring-blue-100 aria-[invalid=true]:border-red-400";

function initialValues(zone) {
  const saved = Object.fromEntries(zone.rates.map((item) => [item.worker_category, item]));
  return { rates: CATEGORIES.map((category) => ({
    worker_category: category,
    ...Object.fromEntries(FIELDS.map(([field]) => [field, saved[category]?.[field] ?? ""])),
  })) };
}

function WageForm({ zone }) {
  const navigate = useNavigate();
  const submitLock = useRef(false);
  const [saveError, setSaveError] = useState(null);
  const { register, handleSubmit, formState: { errors, isSubmitting } } = useForm({
    resolver: zodResolver(wageSchema),
    defaultValues: initialValues(zone),
  });

  const onSubmit = async (values) => {
    if (submitLock.current) return;
    submitLock.current = true;
    setSaveError(null);
    try {
      await updateZoneWages(zone.id, { rates: values.rates });
      navigate(`/zones/${zone.id}`, { replace: true, state: { notice: "Wage rates saved successfully." } });
    } catch (error) {
      setSaveError(error.message || "The wage configuration could not be saved. Check your connection and try again.");
    } finally {
      submitLock.current = false;
    }
  };

  return <form noValidate onSubmit={handleSubmit(onSubmit)}>
    {saveError && <p role="alert" className="mx-5 mt-5 flex items-center gap-2 rounded-lg bg-red-50 p-3 text-sm text-red-700 sm:mx-6"><AlertTriangle size={16} aria-hidden="true" />{saveError}</p>}
    <div className="overflow-x-auto">
      <table className="w-full min-w-[800px] text-sm">
        <thead className="bg-slate-50 text-left text-xs text-slate-600"><tr>
          <th scope="col" className="px-4 py-3 font-semibold">Worker Category</th>
          {FIELDS.map(([, label]) => <th scope="col" key={label} className="min-w-[150px] px-3 py-3 font-semibold">{label} (₹)</th>)}
        </tr></thead>
        <tbody className="divide-y divide-slate-100">
          {CATEGORIES.map((category, index) => <tr key={category}>
            <th scope="row" className="whitespace-nowrap px-4 py-4 text-left font-medium text-slate-900">{category}</th>
            {FIELDS.map(([field, label]) => {
              const name = `rates.${index}.${field}`;
              const error = errors.rates?.[index]?.[field];
              const id = `rate-${index}-${field}`;
              return <td key={field} className="px-3 py-3 align-top">
                <label htmlFor={id} className="sr-only">{category} {label}</label>
                <input id={id} type="number" min="0" step="0.01" inputMode="decimal" placeholder="Enter amount"
                  aria-invalid={Boolean(error)} aria-describedby={error ? `${id}-error` : undefined}
                  className={input} {...register(name)} />
                {error && <p id={`${id}-error`} role="alert" className="mt-1 max-w-[150px] text-xs text-red-600">{error.message}</p>}
              </td>;
            })}
          </tr>)}
        </tbody>
      </table>
    </div>
    <div className="flex flex-col-reverse gap-3 border-t border-slate-200 bg-slate-50 px-5 py-4 sm:flex-row sm:justify-end sm:px-6">
      <Link to={`/zones/${zone.id}`} className="inline-flex items-center justify-center rounded-lg border border-slate-300 bg-white px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50">Cancel</Link>
      <button type="submit" disabled={isSubmitting} className="inline-flex items-center justify-center gap-2 rounded-lg bg-blue-600 px-4 py-2 text-sm font-medium text-white hover:bg-blue-700 disabled:cursor-not-allowed disabled:opacity-60">
        {isSubmitting && <Loader2 className="animate-spin" size={16} aria-hidden="true" />}{isSubmitting ? "Saving…" : "Save Changes"}
      </button>
    </div>
  </form>;
}

export default function EditZonePage() {
  const { zoneId } = useParams();
  const { loading, data: zone, error, retry } = useAsync(useCallback(() => getZone(zoneId), [zoneId]));

  if (loading) return <p className="flex items-center gap-2 text-slate-600"><Loader2 className="animate-spin" size={16} aria-hidden="true" />Loading zone…</p>;
  if (error) return <div role="alert" className="text-red-700"><p className="flex items-center gap-2"><AlertTriangle size={16} aria-hidden="true" />{error.status === 404 ? "This zone does not exist." : error.message || "Could not load the zone."}</p>
    {error.status !== 404 && <button type="button" onClick={retry} className="mt-3 rounded-lg bg-blue-600 px-3 py-1.5 text-sm text-white">Retry</button>}
    <Link to="/zones" className="mt-3 inline-flex items-center gap-1 text-sm text-slate-600 hover:underline"><ArrowLeft size={14} aria-hidden="true" />Back to Zones</Link>
  </div>;

  return <section className="mx-auto min-w-0 max-w-6xl">
    <Link to={`/zones/${zone.id}`} className="mb-4 inline-flex items-center gap-2 text-sm font-medium text-slate-600 hover:text-slate-900"><ArrowLeft size={16} aria-hidden="true" />Back to {zone.name}</Link>
    <div>
      <h1 className="text-2xl font-semibold text-slate-900">Edit Zone - {zone.name}</h1>
      <p className="mt-1 text-slate-600">Update wage rates for this zone</p>
    </div>

    <div className="mt-6 rounded-2xl border border-slate-200 bg-white p-5 shadow-sm sm:p-6">
      <h2 className="text-lg font-semibold text-slate-900">Zone Information</h2>
      <label htmlFor="zone-name" className="mt-4 block text-sm font-medium text-slate-700">Zone Name</label>
      <input id="zone-name" readOnly value={zone.name} className="mt-1 w-full max-w-md rounded-lg border border-slate-300 bg-slate-50 px-3 py-2 text-sm text-slate-700" />
      <p className="mt-2 rounded-lg bg-blue-50 p-3 text-sm text-blue-800">Zone name cannot be changed. Zones are fixed as Zone A, Zone B and Zone C.</p>
    </div>

    <div className="mt-5 overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
      <div className="px-5 py-4 sm:px-6">
        <h2 className="text-lg font-semibold text-slate-900">Wage Configuration</h2>
        <p className="mt-1 text-sm text-slate-600">Enter all four rates for each worker category. Amounts may have up to two decimal places.</p>
      </div>
      <WageForm key={zone.id} zone={zone} />
    </div>
  </section>;
}
