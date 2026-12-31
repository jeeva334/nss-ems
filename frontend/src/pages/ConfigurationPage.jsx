import { useCallback, useState } from "react";
import { Link } from "react-router-dom";
import {
  AlertTriangle,
  CheckCircle2,
  Loader2,
  MapPin,
  Pencil,
  Plus,
  Wallet,
} from "lucide-react";

import { useAsync } from "../hooks/useAsync";
import {
  listZones,
  createZone,
  updateZone,
  updateZoneStatus,
} from "../services/zoneService";

const input =
  "mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm focus:border-blue-500 focus:outline-none focus:ring-2 focus:ring-blue-100";

function StatusBadge({ active }) {
  return (
    <span
      className={`inline-flex rounded-full px-2.5 py-1 text-xs font-medium ${
        active
          ? "bg-green-50 text-green-700"
          : "bg-slate-100 text-slate-600"
      }`}
    >
      {active ? "Active" : "Inactive"}
    </span>
  );
}

function FormError({ message }) {
  if (!message) return null;

  return (
    <p
      role="alert"
      className="flex items-center gap-2 rounded-lg bg-red-50 p-3 text-sm text-red-700"
    >
      <AlertTriangle size={16} />
      {message}
    </p>
  );
}

export default function ConfigurationPage() {
  const [activeTab, setActiveTab] = useState("zones");
  const [formMode, setFormMode] = useState(null);
  const [editingZone, setEditingZone] = useState(null);

  const [draft, setDraft] = useState({
    code: "",
    name: "",
    description: "",
  });

  const [saving, setSaving] = useState(false);
  const [changingStatus, setChangingStatus] = useState(null);
  const [formError, setFormError] = useState(null);
  const [notice, setNotice] = useState(null);

  const {
    loading,
    data,
    error,
    retry,
  } = useAsync(useCallback(listZones, []));

  const zones = data?.items ?? [];

  const activeCount = zones.filter((zone) => zone.is_active).length;
  const inactiveCount = zones.length - activeCount;

  const openCreateForm = () => {
    setEditingZone(null);
    setDraft({
      code: "",
      name: "",
      description: "",
    });
    setFormError(null);
    setNotice(null);
    setFormMode("create");
  };

  const openEditForm = (zone) => {
    setEditingZone(zone);
    setDraft({
      code: zone.code,
      name: zone.name,
      description: zone.description ?? "",
    });
    setFormError(null);
    setNotice(null);
    setFormMode("edit");
  };

  const closeForm = () => {
    setFormMode(null);
    setEditingZone(null);
    setFormError(null);
  };

  const handleDraftChange = (event) => {
    const { name, value } = event.target;

    setDraft((current) => ({
      ...current,
      [name]: value,
    }));
  };

  const handleSave = async (event) => {
    event.preventDefault();

    if (saving) return;

    setSaving(true);
    setFormError(null);
    setNotice(null);

    const payload = {
      code: draft.code.trim().toUpperCase(),
      name: draft.name.trim(),
      description: draft.description.trim() || null,
    };

    try {
      if (formMode === "create") {
        await createZone(payload);
        setNotice("Zone created successfully.");
      } else {
        await updateZone(editingZone.id, payload);
        setNotice("Zone updated successfully.");
      }

      closeForm();
      retry();
    } catch (err) {
      setFormError(
        err.message || "Could not save the zone. Please try again."
      );
    } finally {
      setSaving(false);
    }
  };

  const handleStatusChange = async (zone) => {
    const action = zone.is_active ? "deactivate" : "activate";

    const confirmed = window.confirm(
      `Are you sure you want to ${action} ${zone.name}?`
    );

    if (!confirmed || changingStatus !== null) return;

    setChangingStatus(zone.id);
    setNotice(null);

    try {
      await updateZoneStatus(zone.id, !zone.is_active);
      setNotice(
        `${zone.name} has been ${action}d successfully.`
      );
      retry();
    } catch (err) {
      setNotice(
        err.message || `Could not ${action} this zone.`
      );
    } finally {
      setChangingStatus(null);
    }
  };

  return (
    <section className="min-w-0">
      <div>
        <h1 className="text-2xl font-semibold text-slate-900">
          Configuration
        </h1>
        <p className="mt-1 text-slate-600">
          Configure zones and their wage settings.
        </p>
      </div>

      {/* Summary cards */}
      <div className="mt-6 grid gap-4 sm:grid-cols-3">
        <div className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm">
          <p className="text-sm text-slate-500">Total Zones</p>
          <p className="mt-2 text-2xl font-semibold text-slate-900">
            {loading ? "—" : zones.length}
          </p>
        </div>

        <div className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm">
          <p className="text-sm text-slate-500">Active Zones</p>
          <p className="mt-2 text-2xl font-semibold text-green-700">
            {loading ? "—" : activeCount}
          </p>
        </div>

        <div className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm">
          <p className="text-sm text-slate-500">Inactive Zones</p>
          <p className="mt-2 text-2xl font-semibold text-slate-600">
            {loading ? "—" : inactiveCount}
          </p>
        </div>
      </div>

      {/* Tabs */}
      <div className="mt-6 flex flex-wrap gap-2 border-b border-slate-200">
        <button
          type="button"
          onClick={() => {
            setActiveTab("zones");
            closeForm();
          }}
          aria-pressed={activeTab === "zones"}
          className={`inline-flex items-center gap-2 border-b-2 px-4 py-3 text-sm font-medium ${
            activeTab === "zones"
              ? "border-blue-600 text-blue-700"
              : "border-transparent text-slate-600 hover:text-slate-900"
          }`}
        >
          <MapPin size={17} />
          Zone Selection
        </button>

        <button
          type="button"
          onClick={() => {
            setActiveTab("wages");
            closeForm();
          }}
          aria-pressed={activeTab === "wages"}
          className={`inline-flex items-center gap-2 border-b-2 px-4 py-3 text-sm font-medium ${
            activeTab === "wages"
              ? "border-blue-600 text-blue-700"
              : "border-transparent text-slate-600 hover:text-slate-900"
          }`}
        >
          <Wallet size={17} />
          Wage Configuration
        </button>
      </div>

      {notice && (
        <div
          role="status"
          className="mt-4 flex items-center gap-2 rounded-lg bg-green-50 p-3 text-sm text-green-800"
        >
          <CheckCircle2 size={17} />
          {notice}
        </div>
      )}

      {loading && (
        <p className="mt-6 flex items-center gap-2 text-sm text-slate-600">
          <Loader2 size={17} className="animate-spin" />
          Loading configuration...
        </p>
      )}

      {error && (
        <div className="mt-6 rounded-xl border border-red-200 bg-white p-5">
          <FormError
            message={error.message || "Could not load zones."}
          />
          <button
            type="button"
            onClick={retry}
            className="mt-3 rounded-lg bg-blue-600 px-4 py-2 text-sm font-medium text-white hover:bg-blue-700"
          >
            Retry
          </button>
        </div>
      )}

      {!loading && !error && activeTab === "zones" && (
        <>
          {/* Zone selection header */}
          <div className="mt-6 flex flex-col justify-between gap-3 sm:flex-row sm:items-center">
            <div>
              <h2 className="text-lg font-semibold text-slate-900">
                Zone Selection
              </h2>
              <p className="mt-1 text-sm text-slate-600">
                Add and manage the zones available in the portal.
              </p>
            </div>

            {!formMode && (
              <button
                type="button"
                onClick={openCreateForm}
                className="inline-flex items-center justify-center gap-2 rounded-lg bg-blue-600 px-4 py-2 text-sm font-medium text-white hover:bg-blue-700"
              >
                <Plus size={17} />
                Add New Zone
              </button>
            )}
          </div>

          {/* Create / Edit form */}
          {formMode && (
            <div className="mt-5 rounded-2xl border border-slate-200 bg-white shadow-sm">
              <div className="border-b border-slate-100 px-5 py-4">
                <h3 className="font-semibold text-slate-900">
                  {formMode === "create" ? "Add New Zone" : "Edit Zone"}
                </h3>
                <p className="mt-1 text-sm text-slate-500">
                  Enter the zone information below.
                </p>
              </div>

              <form
                onSubmit={handleSave}
                noValidate
                className="space-y-4 p-5"
              >
                <FormError message={formError} />

                <div className="grid gap-4 sm:grid-cols-2">
                  <div>
                    <label
                      htmlFor="zone-code"
                      className="block text-sm font-medium text-slate-700"
                    >
                      Zone Code <span className="text-red-600">*</span>
                    </label>
                    <input
                      id="zone-code"
                      name="code"
                      value={draft.code}
                      onChange={handleDraftChange}
                      maxLength={12}
                      required
                      placeholder="Example: CHN-N"
                      className={input}
                    />
                    <p className="mt-1 text-xs text-slate-500">
                      Letters, numbers, hyphens and underscores.
                    </p>
                  </div>

                  <div>
                    <label
                      htmlFor="zone-name"
                      className="block text-sm font-medium text-slate-700"
                    >
                      Zone Name <span className="text-red-600">*</span>
                    </label>
                    <input
                      id="zone-name"
                      name="name"
                      value={draft.name}
                      onChange={handleDraftChange}
                      maxLength={100}
                      minLength={2}
                      required
                      placeholder="Example: Chennai North"
                      className={input}
                    />
                  </div>
                </div>

                <div>
                  <label
                    htmlFor="zone-description"
                    className="block text-sm font-medium text-slate-700"
                  >
                    Description
                  </label>
                  <textarea
                    id="zone-description"
                    name="description"
                    value={draft.description}
                    onChange={handleDraftChange}
                    maxLength={500}
                    rows={3}
                    placeholder="Enter a short description (optional)"
                    className={input}
                  />
                </div>

                <div className="flex flex-col-reverse gap-3 border-t border-slate-100 pt-4 sm:flex-row sm:justify-end">
                  <button
                    type="button"
                    onClick={closeForm}
                    disabled={saving}
                    className="rounded-lg border border-slate-300 bg-white px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50"
                  >
                    Cancel
                  </button>

                  <button
                    type="submit"
                    disabled={saving}
                    className="inline-flex items-center justify-center gap-2 rounded-lg bg-blue-600 px-4 py-2 text-sm font-medium text-white hover:bg-blue-700 disabled:cursor-not-allowed disabled:opacity-60"
                  >
                    {saving && (
                      <Loader2 size={16} className="animate-spin" />
                    )}
                    {saving
                      ? "Saving..."
                      : formMode === "create"
                        ? "Create Zone"
                        : "Save Changes"}
                  </button>
                </div>
              </form>
            </div>
          )}

          {/* Zone table */}
          <div className="mt-5 overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
            <div className="border-b border-slate-100 px-5 py-4">
              <h3 className="font-semibold text-slate-900">
                Available Zones
              </h3>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full min-w-[760px] text-left text-sm">
                <thead className="bg-slate-50 text-xs text-slate-600">
                  <tr>
                    <th className="px-5 py-3 font-semibold">Code</th>
                    <th className="px-5 py-3 font-semibold">Zone Name</th>
                    <th className="px-5 py-3 font-semibold">
                      Description
                    </th>
                    <th className="px-5 py-3 font-semibold">Status</th>
                    <th className="px-5 py-3 font-semibold">Actions</th>
                  </tr>
                </thead>

                <tbody className="divide-y divide-slate-100">
                  {zones.map((zone) => (
                    <tr key={zone.id}>
                      <td className="whitespace-nowrap px-5 py-4 font-medium text-slate-900">
                        {zone.code}
                      </td>

                      <td className="whitespace-nowrap px-5 py-4 font-medium text-slate-900">
                        {zone.name}
                      </td>

                      <td className="max-w-xs px-5 py-4 text-slate-600">
                        {zone.description || "—"}
                      </td>

                      <td className="px-5 py-4">
                        <StatusBadge active={zone.is_active} />
                      </td>

                      <td className="px-5 py-4">
                        <div className="flex items-center gap-2">
                          <button
                            type="button"
                            onClick={() => openEditForm(zone)}
                            disabled={changingStatus !== null || saving}
                            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50"
                          >
                            <Pencil size={14} />
                            Edit
                          </button>

                          <button
                            type="button"
                            onClick={() => handleStatusChange(zone)}
                            disabled={
                              changingStatus !== null || saving
                            }
                            className={`rounded-lg px-3 py-1.5 text-xs font-medium disabled:opacity-50 ${
                              zone.is_active
                                ? "border border-red-200 text-red-700 hover:bg-red-50"
                                : "border border-green-200 text-green-700 hover:bg-green-50"
                            }`}
                          >
                            {changingStatus === zone.id ? (
                              <Loader2
                                size={14}
                                className="animate-spin"
                              />
                            ) : zone.is_active ? (
                              "Deactivate"
                            ) : (
                              "Activate"
                            )}
                          </button>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>

              {zones.length === 0 && (
                <p className="p-6 text-center text-sm text-slate-500">
                  No zones are available. Add your first zone.
                </p>
              )}
            </div>
          </div>
        </>
      )}

      {!loading && !error && activeTab === "wages" && (
        <div className="mt-6 overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
          <div className="border-b border-slate-100 px-5 py-4">
            <h2 className="text-lg font-semibold text-slate-900">
              Wage Configuration
            </h2>
            <p className="mt-1 text-sm text-slate-600">
              Select a zone to view or configure its worker wage rates.
            </p>
          </div>

          <div className="divide-y divide-slate-100">
            {zones.map((zone) => (
              <div
                key={zone.id}
                className="flex flex-col justify-between gap-3 px-5 py-4 sm:flex-row sm:items-center"
              >
                <div>
                  <p className="font-medium text-slate-900">
                    {zone.name}
                  </p>
                  <p className="mt-1 text-xs text-slate-500">
                    Code: {zone.code}
                  </p>
                  <div className="mt-2 flex flex-wrap items-center gap-2">
                    <StatusBadge active={zone.is_active} />
                    <span
                      className={`text-xs ${
                        zone.configured
                          ? "text-green-700"
                          : "text-amber-700"
                      }`}
                    >
                      {zone.configured
                        ? "Wages configured"
                        : "Wages not configured"}
                    </span>
                  </div>
                </div>

                <div className="flex flex-wrap gap-2">
                  <Link
                    to={`/zones/${zone.id}`}
                    className="inline-flex items-center justify-center rounded-lg border border-slate-300 px-3 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50"
                  >
                    View Rates
                  </Link>

                  <Link
                    to={`/zones/${zone.id}/edit`}
                    className="inline-flex items-center justify-center rounded-lg bg-blue-600 px-3 py-2 text-xs font-medium text-white hover:bg-blue-700"
                  >
                    Configure Wages
                  </Link>
                </div>
              </div>
            ))}

            {zones.length === 0 && (
              <p className="p-6 text-center text-sm text-slate-500">
                No zones are available.
              </p>
            )}
          </div>
        </div>
      )}
    </section>
  );
}