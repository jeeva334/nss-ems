import { lazy, Suspense } from "react";
import { Route, Routes } from "react-router-dom";
import AppLayout from "./layouts/AppLayout";
import ProtectedRoute from "./components/ProtectedRoute";
import DashboardPage from "./pages/DashboardPage";
import LoginPage from "./pages/LoginPage";
import UserListPage from "./pages/UserListPage";
import CreateUserPage from "./pages/CreateUserPage";
import UserDetailPage from "./pages/UserDetailPage";
import ActivatePage from "./pages/ActivatePage";
import AuditLogPage from "./pages/AuditLogPage";
import ClientListPage from "./pages/ClientListPage";
import CreateClientPage from "./pages/CreateClientPage";
import ClientDetailPage from "./pages/ClientDetailPage";
import ZoneManagementPage from "./pages/ZoneManagementPage";
import ConfigurationPage from "./pages/ConfigurationPage";
import ZoneDetailsPage from "./pages/ZoneDetailsPage";
import EditZonePage from "./pages/EditZonePage";
import EmployeeListPage from "./pages/EmployeeListPage";
import EmployeeFormPage from "./pages/EmployeeFormPage";
import EmployeeDetailPage from "./pages/EmployeeDetailPage";
import AttendancePage from "./pages/AttendancePage";
const MessagesPage = lazy(() => import("./pages/MessagesPage"));

export default function App() {
  return (
    <Routes>
      <Route path="login" element={<LoginPage />} />
      <Route path="activate" element={<ActivatePage />} />
      <Route element={<ProtectedRoute />}>
        <Route element={<AppLayout />}>
          <Route index element={<DashboardPage />} />
          <Route element={<ProtectedRoute roles={["ADMIN"]} />}>
            <Route path="users" element={<UserListPage />} />
            <Route path="users/new" element={<CreateUserPage />} />
            <Route path="users/:id" element={<UserDetailPage />} />
            <Route path="audit" element={<AuditLogPage />} />
            <Route path="configuration" element={<ConfigurationPage />} />
            <Route path="clients" element={<ClientListPage />} />
            <Route path="clients/new" element={<CreateClientPage />} />
            <Route path="clients/:id" element={<ClientDetailPage />} />
            <Route path="employees" element={<EmployeeListPage />} />
            <Route path="employees/new" element={<EmployeeFormPage />} />
            <Route path="employees/:employeeId" element={<EmployeeDetailPage />} />
            <Route path="employees/:employeeId/edit" element={<EmployeeFormPage />} />
          </Route>
          <Route element={<ProtectedRoute roles={["ADMIN", "MANAGER", "SUPERVISOR"]} />}>
            <Route path="messages" element={<Suspense fallback={<div role="status" className="rounded-xl border border-slate-200 bg-white p-6 text-sm text-slate-500">Loading messages…</div>}><MessagesPage /></Suspense>} />
            <Route path="zones" element={<ZoneManagementPage />} />
            <Route path="zones/:zoneId" element={<ZoneDetailsPage />} />
            <Route path="attendance" element={<AttendancePage />} />
          </Route>
          <Route element={<ProtectedRoute roles={["ADMIN"]} />}>
            <Route path="zones/:zoneId/edit" element={<EditZonePage />} />
          </Route>
        </Route>
      </Route>
    </Routes>
  );
}
