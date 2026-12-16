import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { lazy, useState, type ComponentType, type ReactNode } from "react";
import { BrowserRouter, Navigate, Route, Routes, useLocation } from "react-router";
import { ApiError } from "./api/client";
import type { Role } from "./api/types";
import { AuthProvider, useAuth } from "./auth/auth";
import { Layout } from "./components/Layout";
import { Spinner } from "./components/ui";
import { hasRole } from "./lib/labels";
import { LoginPage } from "./pages/LoginPage";
import { RealtimeProvider, type SocketFactory } from "./realtime/realtime";
import { ThemeProvider } from "./theme/theme";

// Pages are loaded on demand: the charts and the YAML parser only ship with the pages that use them.
const page = <K extends string>(loader: () => Promise<Record<K, ComponentType>>, name: K) =>
  lazy(async () => ({ default: (await loader())[name] }));
const AdminPage = page(() => import("./pages/AdminPage"), "AdminPage");
const AlertDetailPage = page(() => import("./pages/AlertDetailPage"), "AlertDetailPage");
const IncidentDetailPage = page(() => import("./pages/IncidentDetailPage"), "IncidentDetailPage");
const IncidentsPage = page(() => import("./pages/IncidentsPage"), "IncidentsPage");
const OverviewPage = page(() => import("./pages/OverviewPage"), "OverviewPage");
const RuleEditorPage = page(() => import("./pages/RuleEditorPage"), "RuleEditorPage");
const RulesPage = page(() => import("./pages/RulesPage"), "RulesPage");
const SimulatorPage = page(() => import("./pages/SimulatorPage"), "SimulatorPage");

export function createQueryClient(): QueryClient {
  return new QueryClient({
    defaultOptions: {
      queries: {
        staleTime: 10_000,
        refetchOnWindowFocus: false,
        retry: (count, error) => !(error instanceof ApiError && error.status < 500) && count < 2,
      },
    },
  });
}

function RequireAuth({ children, socketFactory }: { children: ReactNode; socketFactory?: SocketFactory }) {
  const { user, loading } = useAuth();
  const location = useLocation();
  if (loading) return <Spinner label="Vérification de la session…" />;
  if (!user) return <Navigate to="/login" replace state={{ from: location.pathname + location.search }} />;
  return (
    <RealtimeProvider factory={socketFactory}>
      {children}
    </RealtimeProvider>
  );
}

function RequireRole({ role, children }: { role: Role; children: ReactNode }) {
  const { user } = useAuth();
  if (!hasRole(user?.role, role)) {
    return (
      <p role="alert" className="card p-6">
        Cette page est réservée au rôle {role === "admin" ? "Administrateur" : "Analyste"} ou supérieur.
      </p>
    );
  }
  return children;
}

export function AppRoutes({ socketFactory }: { socketFactory?: SocketFactory }) {
  return (
    <Routes>
      <Route path="/login" element={<LoginPage />} />
      <Route
        element={
          <RequireAuth socketFactory={socketFactory}>
            <Layout />
          </RequireAuth>
        }
      >
        <Route index element={<OverviewPage />} />
        <Route path="incidents" element={<IncidentsPage />} />
        <Route path="incidents/:id" element={<IncidentDetailPage />} />
        <Route path="alerts/:id" element={<AlertDetailPage />} />
        <Route
          path="rules"
          element={
            <RequireRole role="analyst">
              <RulesPage />
            </RequireRole>
          }
        />
        <Route
          path="rules/:id"
          element={
            <RequireRole role="analyst">
              <RuleEditorPage />
            </RequireRole>
          }
        />
        <Route
          path="simulator"
          element={
            <RequireRole role="analyst">
              <SimulatorPage />
            </RequireRole>
          }
        />
        <Route
          path="admin"
          element={
            <RequireRole role="admin">
              <AdminPage />
            </RequireRole>
          }
        />
        <Route path="*" element={<p className="card p-6">Page introuvable.</p>} />
      </Route>
    </Routes>
  );
}

export function App({ client }: { client?: QueryClient }) {
  const [queryClient] = useState(() => client ?? createQueryClient());
  return (
    <QueryClientProvider client={queryClient}>
      <ThemeProvider>
        <AuthProvider>
          <BrowserRouter>
            <AppRoutes />
          </BrowserRouter>
        </AuthProvider>
      </ThemeProvider>
    </QueryClientProvider>
  );
}
