import { Navigate, Route, Routes } from 'react-router-dom';
import { VersionAnalysisPage } from '../features/comparisons/VersionAnalysisPage.jsx';
import { AuditLogsPage } from '../features/analytics/AuditLogsPage.jsx';
import { EmployeeProductivityPage } from '../features/analytics/EmployeeProductivityPage.jsx';
import { ManagerAnalyticsPage } from '../features/analytics/ManagerAnalyticsPage.jsx';
import { FilesExplorerPage } from '../features/documents/FilesExplorerPage.jsx';
import { MessagesPage } from '../features/messages/MessagesPage.jsx';
import { OrgDashboardPage } from '../features/organization/OrgDashboardPage.jsx';
import { RequirementsPage } from '../features/requirements/RequirementsPage.jsx';
import { TaskDetailPage } from '../features/tasks/TaskDetailPage.jsx';
import { TasksPage } from '../features/tasks/TasksPage.jsx';
import { ReviewQueuePage } from '../features/tasks/ReviewQueuePage.jsx';
import { AppShellLayout } from '../layouts/AppShellLayout.jsx';
import { ProtectedRoute } from './ProtectedRoute.jsx';
import { RoleRoute } from './RoleRoute.jsx';

export function AppRouter() {
  return (
    <Routes>
      <Route
        path="/"
        element={
          <ProtectedRoute>
            <AppShellLayout />
          </ProtectedRoute>
        }
      >
        <Route index element={<Navigate to="dashboard" replace />} />
        <Route path="dashboard" element={<OrgDashboardPage />} />
        <Route path="tasks" element={<TasksPage />} />
        <Route path="tasks/:taskId" element={<TaskDetailPage />} />
        <Route path="files" element={<FilesExplorerPage />} />
        <Route path="requirements" element={<RequirementsPage />} />
        <Route path="messages" element={<MessagesPage />} />
        <Route
          path="productivity"
          element={
            <RoleRoute requiredPermissions={['report:employee']}>
              <EmployeeProductivityPage />
            </RoleRoute>
          }
        />
        <Route
          path="analytics"
          element={
            <RoleRoute requiredPermissions={['report:manager']}>
              <ManagerAnalyticsPage />
            </RoleRoute>
          }
        />
        <Route
          path="audit-logs"
          element={
            <RoleRoute requiredPermissions={['audit:read']}>
              <AuditLogsPage />
            </RoleRoute>
          }
        />
        <Route
          path="reviews"
          element={
            <RoleRoute requiredPermissions={['task:create']}>
              <ReviewQueuePage />
            </RoleRoute>
          }
        />
        <Route
          path="tasks/:taskId/analysis/:comparisonId"
          element={
            <RoleRoute requiredPermissions={['task:create']}>
              <VersionAnalysisPage />
            </RoleRoute>
          }
        />
        <Route path="*" element={<Navigate to="/workflow/dashboard" replace />} />
      </Route>
      <Route path="*" element={<Navigate to="/workflow/dashboard" replace />} />
    </Routes>
  );
}
