import { useCallback, useEffect, useRef, useState } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { zodResolver } from "@hookform/resolvers/zod";
import { useForm } from "react-hook-form";
import { AlertTriangle, ArrowLeft, Loader2 } from "lucide-react";
import { useAsync } from "../hooks/useAsync";
import { listClients } from "../services/clientService";
import { createEmployee, getEmployee, getEmployeeOptions, updateEmployee } from "../services/employeeService";
import { employeeCreateSchema, employeeUpdateSchema } from "../schemas/employeeSchemas";

const input = "mt-1 w-full min-w-0 rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 placeholder:text-slate-400 focus:border-blue-500 focus:outline-none focus:ring-2 focus:ring-blue-100 disabled:bg-slate-100";
const localToday = () => {
  const today = new Date();
  return [today.getFullYear(), String(today.getMonth() + 1).padStart(2, "0"), String(today.getDate()).padStart(2, "0")].join("-");
};

async function loadClients() {
  const first = await listClients({ page: 1, page_size: 100 });
  const clients = [...first.items];
  for (let page = 2; page <= Math.ceil(first.total / first.page_size); page += 1) {
    const next = await listClients({ page, page_size: 100 });
    clients.push(...next.items);
  }
  return clients;
}

function Field({ name, label, required = false, error, className = "", children, hint }) {
  return <div className={"min-w-0 " + className}>
    <label htmlFor={name} className="block text-sm font-medium text-slate-700">
      {label}{required && <span aria-hidden="true" className="ml-1 text-red-600">*</span>}
    </label>
    {children}
    {hint && <p className="mt-1 text-xs text-slate-500">{hint}</p>}
    {error && <p id={name + "-error"} role="alert" className="mt-1 text-sm text-red-600">{error.message}</p>}
  </div>;
}

function Section({ title, description, children }) {
  return <section className="border-b border-slate-100 px-5 py-5 last:border-b-0 sm:px-6">
    <div className="border-b border-slate-100 pb-4">
      <h2 className="text-lg font-semibold text-slate-900">{title}</h2>
      <p className="mt-1 text-sm text-slate-600">{description}</p>
    </div>
    <div className="mt-5 grid min-w-0 grid-cols-1 gap-x-5 gap-y-4 md:grid-cols-2 xl:grid-cols-3">{children}</div>
  </section>;
}

export default function EmployeeFormPage() {
  const { employeeId } = useParams();
  const isEdit = Boolean(employeeId);
  const navigate = useNavigate();
  const submitLock = useRef(false);
  const [formError, setFormError] = useState(null);
  const employeeFetch = useAsync(useCallback(() => isEdit ? getEmployee(employeeId) : Promise.resolve(null), [isEdit, employeeId]));
  const clientFetch = useAsync(useCallback(loadClients, []));
  const [options, setOptions] = useState({ loading: false, data: null, error: null });
  const [optionsVersion, setOptionsVersion] = useState(0);
  const { register, handleSubmit, watch, reset, setValue, setError, formState: { errors, isSubmitting } } = useForm({
    resolver: zodResolver(isEdit ? employeeUpdateSchema : employeeCreateSchema),
    defaultValues: {
      first_name: "", last_name: "", age: "", designation: "", date_of_joining: "",
      client_id: "", location: "", worker_category: "", supervisor_id: "",
      mobile_number: "", aadhaar_number: "", epfo_number: "", esic_number: "",
      bank_account_number: "", ifsc_code: "", is_active: true,
    },
  });

  const selectedClientId = watch("client_id");
  const clientOptions = clientFetch.data || [];
  const selectedClient = clientOptions.find((client) => String(client.id) === String(selectedClientId));
  const currentEmployee = employeeFetch.data;

  useEffect(() => {
    if (!isEdit || !currentEmployee) return;
    reset({
      first_name: currentEmployee.first_name || "",
      last_name: currentEmployee.last_name || "",
      age: currentEmployee.age == null ? "" : String(currentEmployee.age),
      designation: currentEmployee.designation || "",
      date_of_joining: currentEmployee.date_of_joining || "",
      client_id: currentEmployee.client_id == null ? "" : String(currentEmployee.client_id),
      location: currentEmployee.location || "",
      worker_category: currentEmployee.worker_category || "",
      supervisor_id: currentEmployee.supervisor_id == null ? "" : String(currentEmployee.supervisor_id),
      mobile_number: currentEmployee.mobile_number || "",
      aadhaar_number: "",
      epfo_number: "",
      esic_number: "",
      bank_account_number: "",
      ifsc_code: "",
      is_active: currentEmployee.is_active,
    });
  }, [isEdit, currentEmployee, reset]);

  useEffect(() => {
    let cancelled = false;
    setOptions({ loading: true, data: null, error: null });
    getEmployeeOptions(selectedClientId || undefined).then(
      (data) => { if (!cancelled) setOptions({ loading: false, data, error: null }); },
      (error) => { if (!cancelled) setOptions({ loading: false, data: null, error }); },
    );
    return () => { cancelled = true; };
  }, [selectedClientId, optionsVersion]);

  const clientRegistration = register("client_id");
  const locationRegistration = register("location");
  const supervisorRegistration = register("supervisor_id");

  const onSubmit = async (values) => {
    if (submitLock.current) return;
    submitLock.current = true;
    setFormError(null);
    const payload = {
      ...values,
      age: values.age == null || values.age === "" ? null : Number(values.age),
      client_id: values.client_id ? Number(values.client_id) : null,
      supervisor_id: values.supervisor_id ? Number(values.supervisor_id) : null,
      location: values.location || null,
      worker_category: values.worker_category || null,
    };
    if (isEdit) {
      ["aadhaar_number", "epfo_number", "esic_number", "bank_account_number", "ifsc_code"].forEach((field) => {
        if (!payload[field]) delete payload[field];
      });
    }
    try {
      if (isEdit) {
        const saved = await updateEmployee(employeeId, payload);
        navigate("/employees/" + saved.id, { state: { employeeUpdated: true } });
      } else {
        const saved = await createEmployee(payload);
        navigate("/employees", { state: { employeeCreated: true, employeeId: saved.id, isValid: saved.is_valid } });
      }
    } catch (error) {
      if (error.fields?.length) {
        error.fields.forEach(({ field, message }) => {
          if (field && field in values) setError(field, { message });
        });
        setFormError("Review the highlighted fields and try again.");
      } else {
        setFormError(error.message || "The employee could not be saved. Check your connection and try again.");
      }
    } finally {
      submitLock.current = false;
    }
  };

  if (isEdit && employeeFetch.loading) return <p className="flex items-center gap-2 text-slate-600"><Loader2 className="animate-spin" size={16} />Loading employee…</p>;
  if (isEdit && employeeFetch.error) return <div role="alert" className="rounded-xl border border-red-200 bg-red-50 p-5 text-red-800">
    {employeeFetch.error.message || "Employee details could not be loaded."}
    <button type="button" onClick={employeeFetch.retry} className="ml-2 font-medium underline">Retry</button>
    <Link className="ml-2 underline" to={"/employees/" + employeeId}>Back to details</Link>
  </div>;

  return <section className="mx-auto max-w-6xl min-w-0">
    <div className="flex flex-wrap items-start justify-between gap-3">
      <div className="flex items-start gap-3">
        <Link to="/employees" aria-label="Back to Employees" className="mt-1 rounded-lg border border-slate-300 p-2 text-slate-600 hover:bg-slate-50"><ArrowLeft size={17} /></Link>
        <div>
          <h1 className="text-2xl font-semibold text-slate-900">{isEdit ? "Edit Employee" : "Add Employee"}</h1>
          <p className="mt-1 text-slate-600">{isEdit ? "Update the employee record" : "First Name and Last Name are required. Other details are optional; Employee Code is generated when you save."}</p>
        </div>
      </div>
      <Link to="/employees" className="rounded-lg border border-slate-300 bg-white px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50">Back to Employees</Link>
    </div>

    <form onSubmit={handleSubmit(onSubmit)} noValidate className="mt-6 overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
      {formError && <p role="alert" className="mx-5 mt-5 flex items-center gap-2 rounded-lg bg-red-50 p-3 text-sm text-red-700 sm:mx-6"><AlertTriangle size={16} aria-hidden="true" />{formError}</p>}
      <p className="mx-5 mt-5 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2.5 text-sm text-amber-900 sm:mx-6">
        First Name and Last Name are required to create an employee. Other details can be completed later; missing details will leave the employee marked Invalid.
      </p>

      <Section title="Basic Information" description="Personal and employment details">
        <Field name="employee_code" label="Employee Code" hint={isEdit ? "The generated code is permanent." : "Generated by the server after saving."}>
          <input id="employee_code" value={isEdit ? currentEmployee?.employee_code || "" : "Generated on save"} readOnly aria-readonly="true" className={input + " bg-slate-50 text-slate-500"} />
        </Field>
        <Field name="first_name" label="First Name" required={!isEdit} error={errors.first_name}>
          <input id="first_name" required={!isEdit} autoComplete="given-name" placeholder="Enter first name" aria-invalid={!!errors.first_name} aria-describedby={errors.first_name ? "first_name-error" : undefined} className={input} {...register("first_name")} />
        </Field>
        <Field name="last_name" label="Last Name" required={!isEdit} error={errors.last_name}>
          <input id="last_name" required={!isEdit} autoComplete="family-name" placeholder="Enter last name" aria-invalid={!!errors.last_name} aria-describedby={errors.last_name ? "last_name-error" : undefined} className={input} {...register("last_name")} />
        </Field>
        <Field name="age" label="Age" error={errors.age}>
          <input id="age" type="number" min="18" max="100" step="1" inputMode="numeric" placeholder="Enter age" aria-invalid={!!errors.age} aria-describedby={errors.age ? "age-error" : undefined} className={input} {...register("age")} />
        </Field>
        <Field name="designation" label="Designation" error={errors.designation}>
          <input id="designation" placeholder="e.g. Security Guard, Supervisor" aria-invalid={!!errors.designation} aria-describedby={errors.designation ? "designation-error" : undefined} className={input} {...register("designation")} />
        </Field>
        <Field name="date_of_joining" label="Date of Joining" error={errors.date_of_joining}>
          <input id="date_of_joining" type="date" max={localToday()} aria-invalid={!!errors.date_of_joining} aria-describedby={errors.date_of_joining ? "date_of_joining-error" : undefined} className={input} {...register("date_of_joining")} />
        </Field>
      </Section>

      <Section title="Assignment" description="Client, location, zone role, and supervisor">
        <div className="md:col-span-2 xl:col-span-3">
          <p className="rounded-lg border border-blue-100 bg-blue-50 px-3 py-2.5 text-sm text-blue-900">Complete all four assignment fields for Valid status. You can save now and assign the employee later.</p>
        </div>
        <Field name="client_id" label="Client" error={errors.client_id}>
          <select id="client_id" disabled={clientFetch.loading || !!clientFetch.error} className={input} {...clientRegistration}
            onChange={(event) => {
              if (event.target.value !== selectedClientId) {
                setValue("location", "", { shouldDirty: true });
                setValue("supervisor_id", "", { shouldDirty: true });
              }
              clientRegistration.onChange(event);
            }}>
            <option value="">{clientFetch.loading ? "Loading clients…" : "Select Client (optional)"}</option>
            {clientOptions.filter((client) => client.is_active || String(client.id) === String(currentEmployee?.client_id))
              .map((client) => <option key={client.id} value={client.id}>{client.client_name}{!client.is_active ? " (Inactive)" : ""}</option>)}
          </select>
          {clientFetch.error && <button type="button" onClick={clientFetch.retry} className="mt-1 text-xs font-medium text-blue-700 underline">Retry loading clients</button>}
        </Field>
        <Field name="location" label="Location" error={errors.location} hint={selectedClient?.location || (selectedClientId ? "No location is recorded for this client." : "Select a client first.")}>
          <select id="location" disabled={!selectedClientId || !selectedClient?.location} className={input} {...locationRegistration}>
            <option value="">Select Location (optional)</option>
            {selectedClient?.location && <option value={selectedClient.location}>{selectedClient.location}</option>}
            {!selectedClient && isEdit && currentEmployee?.location && <option value={currentEmployee.location}>{currentEmployee.location}</option>}
          </select>
        </Field>
        <Field name="worker_category" label="Zone Role" error={errors.worker_category} hint="Worker skill category; separate from the client's Zone A, B, or C.">
          <select id="worker_category" className={input} {...register("worker_category")}>
            <option value="">Select Zone Role (optional)</option>
            {(options.data?.worker_categories || ["Skilled", "Semi-Skilled", "Unskilled"]).map((category) => <option key={category} value={category}>{category}</option>)}
          </select>
        </Field>
        <Field name="supervisor_id" label="Supervisor" error={errors.supervisor_id}>
          <select id="supervisor_id" disabled={!selectedClientId || options.loading} className={input} {...supervisorRegistration}>
            <option value="">{!selectedClientId ? "None (optional)" : options.loading ? "Loading supervisors…" : "None (optional)"}</option>
            {currentEmployee?.supervisor_id && !options.data?.supervisors?.some((person) => String(person.id) === String(currentEmployee.supervisor_id)) &&
              <option value={currentEmployee.supervisor_id}>{currentEmployee.supervisor_name} (current)</option>}
            {(options.data?.supervisors || []).map((person) => <option key={person.id} value={person.id}>{person.full_name} ({person.employee_id})</option>)}
          </select>
          {options.error && selectedClientId && <p role="alert" className="mt-1 text-xs text-red-700">
            Could not load Supervisors for this client. <button type="button" onClick={() => setOptionsVersion((version) => version + 1)} className="font-medium underline">Retry</button>
          </p>}
        </Field>
      </Section>

      <Section title="Contact Information" description="Mobile and government ID">
        <Field name="mobile_number" label="Mobile" error={errors.mobile_number}>
          <input id="mobile_number" type="tel" inputMode="numeric" autoComplete="tel-national" maxLength={10} placeholder="10-digit mobile number" aria-invalid={!!errors.mobile_number} aria-describedby={errors.mobile_number ? "mobile_number-error" : undefined} className={input} {...register("mobile_number")} />
        </Field>
        <Field name="aadhaar_number" label="Aadhaar Number" error={errors.aadhaar_number}
          hint={isEdit && currentEmployee?.aadhaar_masked ? "Saved as " + currentEmployee.aadhaar_masked + "; leave blank to keep current." : "Optional. If entered, use 12 digits; spaces or hyphens are okay. Checksum is checked, but this does not verify with UIDAI."}>
          <input id="aadhaar_number" type="text" inputMode="numeric" autoComplete="off" maxLength={14} placeholder={isEdit ? "Enter a new 12-digit Aadhaar number (optional)" : "12-digit Aadhaar number"}
            aria-invalid={!!errors.aadhaar_number} aria-describedby={errors.aadhaar_number ? "aadhaar_number-error" : undefined} className={input} {...register("aadhaar_number")} />
        </Field>
      </Section>

      <Section title="Statutory Information" description="PF and ESIC details">
        <Field name="epfo_number" label="EPFO Number" error={errors.epfo_number}
          hint={isEdit && currentEmployee?.epfo_masked ? "Saved as " + currentEmployee.epfo_masked + "; leave blank to keep current." : undefined}>
          <input id="epfo_number" autoComplete="off" placeholder="E.G. HR/12345/0001" className={input} {...register("epfo_number")} />
        </Field>
        <Field name="esic_number" label="ESIC Number" error={errors.esic_number}
          hint={isEdit && currentEmployee?.esic_masked ? "Saved as " + currentEmployee.esic_masked + "; leave blank to keep current." : undefined}>
          <input id="esic_number" autoComplete="off" placeholder="E.G. 12-3456789-01" className={input} {...register("esic_number")} />
        </Field>
      </Section>

      <Section title="Bank Information" description="For salary transfers">
        <Field name="bank_account_number" label="Account Number" error={errors.bank_account_number}
          hint={isEdit && currentEmployee?.bank_account_masked ? "Saved as " + currentEmployee.bank_account_masked + "; leave blank to keep current." : "Use digits only; leading zeros are preserved."}>
          <input id="bank_account_number" type="text" inputMode="numeric" autoComplete="off" maxLength={18} placeholder="Bank account number" className={input} {...register("bank_account_number")} />
        </Field>
        <Field name="ifsc_code" label="IFSC Code" error={errors.ifsc_code}
          hint={isEdit && currentEmployee?.bank_account_masked ? "Current IFSC: " + (currentEmployee.ifsc_code || "not set") + "; leave blank to keep current." : "Optional. Format check only; the account is not verified."}>
          <input id="ifsc_code" type="text" autoCapitalize="characters" autoComplete="off" maxLength={11} placeholder="E.G. SBIN0001234" className={input} {...register("ifsc_code")} />
        </Field>
      </Section>

      <Section title="Status" description="Operational status is separate from employee validity">
        <div className="flex items-center md:col-span-2 xl:col-span-3">
          <label htmlFor="is_active" className="inline-flex cursor-pointer items-center gap-2 text-sm font-medium text-slate-700">
            <input id="is_active" type="checkbox" className="size-4 rounded border-slate-300 text-blue-600 focus:ring-blue-500" {...register("is_active")} />
            Active
          </label>
        </div>
      </Section>

      <div className="flex flex-col-reverse gap-3 border-t border-slate-200 bg-slate-50 px-5 py-4 sm:flex-row sm:justify-end sm:px-6">
        <Link to="/employees" className="inline-flex items-center justify-center rounded-lg border border-slate-300 bg-white px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50">Cancel</Link>
        <button type="submit" disabled={isSubmitting || (isEdit && employeeFetch.loading)}
          className="inline-flex items-center justify-center gap-2 rounded-lg bg-blue-600 px-4 py-2 text-sm font-medium text-white hover:bg-blue-700 disabled:cursor-not-allowed disabled:opacity-60">
          {isSubmitting && <Loader2 className="animate-spin" size={16} aria-hidden="true" />}
          {isSubmitting ? "Saving…" : isEdit ? "Save Changes" : "Save Employee"}
        </button>
      </div>
    </form>
  </section>;
}
