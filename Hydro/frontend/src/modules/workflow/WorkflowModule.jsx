import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { AuthProvider } from './contexts/AuthContext.jsx';
import { OrganizationProvider } from './contexts/OrganizationContext.jsx';
import { AppRouter } from './routes/AppRouter.jsx';
import './workflow.css';

const workflowQueryClient = new QueryClient({
  defaultOptions: {
    queries: {
      staleTime: 30 * 1000,
      refetchOnWindowFocus: false,
    },
  },
});

export default function WorkflowModule() {
  return (
    <div className="workflow-root">
      <QueryClientProvider client={workflowQueryClient}>
        <AuthProvider>
          <OrganizationProvider>
            <AppRouter />
          </OrganizationProvider>
        </AuthProvider>
      </QueryClientProvider>
    </div>
  );
}
