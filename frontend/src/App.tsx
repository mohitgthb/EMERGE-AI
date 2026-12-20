import { ThemeProvider } from "next-themes";
import { Toaster } from "@/components/ui/toaster";
import { Toaster as Sonner } from "@/components/ui/sonner";
import { TooltipProvider } from "@/components/ui/tooltip";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { BrowserRouter, Routes, Route, Navigate } from "react-router-dom";
import { useEffect, lazy, Suspense } from "react";
import { useInactivityTimeout } from "@/hooks/useInactivityTimeout";
import AppLayout from "@/components/AppLayout";
import { ErrorBoundary } from "@/components/ErrorBoundary";
import { GlobalAlertProvider } from "@/components/GlobalAlertProvider";
import { getSocket } from "@/services/socket";
import { useAuthStore } from "@/stores/authStore";
import { useEmergencyStore } from "@/stores/emergencyStore";
import { useDemoStore } from '@/stores/demoStore';
const LandingPage = lazy(() => import("./pages/LandingPage"));
import LoginPage from "./pages/LoginPage";
const MapPage = lazy(() => import("./pages/MapPage"));
const SOSPage = lazy(() => import("./pages/SOSPage"));
const DispatchPage = lazy(() => import("./pages/DispatchPage"));
const AmbulanceDashboard = lazy(() => import("./pages/AmbulanceDashboard"));
const HospitalDashboard = lazy(() => import("./pages/HospitalDashboard"));
const FireBrigadeDashboard = lazy(() => import("./pages/FireBrigadeDashboard"));
const PoliceDashboard = lazy(() => import("./pages/PoliceDashboard"));
const AdminDashboard = lazy(() => import("./pages/AdminDashboard"));
const DemoPage = lazy(() => import("./pages/DemoPage"));
const VehicleCrashPage = lazy(() => import("./pages/VehicleCrashPage"));
const NotFound = lazy(() => import("./pages/NotFound"));

const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      retry: 2,
      refetchOnWindowFocus: false,
      staleTime: 10000,
    },
  },
});

function AppInit() {
  const initSocket = useEmergencyStore((s) => s.initSocket);
  const fetchAll = useEmergencyStore((s) => s.fetchAll);
  const checkAuth = useAuthStore((s) => s.checkAuth);

  const initDemoSocket = useDemoStore((s) => s.initDemoSocket);
  const fetchDemoStatus = useDemoStore((s) => s.fetchStatus);

  // Auto-logout on 30 min inactivity
  useInactivityTimeout();

  const token = useAuthStore(s => s.token);
  const role = useAuthStore(s => s.operator?.role);
  useEffect(() => { void checkAuth(); }, [checkAuth]);
  useEffect(() => {
    if (!token) return;
    const socket = getSocket();
    initSocket();
    socket.connect();
    void fetchAll();
    if (role === 'ADMIN') {
      initDemoSocket();
      void fetchDemoStatus();
    }
    return () => { socket.disconnect(); };
  }, [token, role, initSocket, fetchAll, initDemoSocket, fetchDemoStatus]);
  return null;
}

function RoleDashboard() {
  const operator = useAuthStore(s => s.operator);
  switch (operator?.role) {
    case 'AMBULANCE': return <AmbulanceDashboard />;
    case 'HOSPITAL': return <HospitalDashboard />;
    case 'FIRE_BRIGADE': return <FireBrigadeDashboard />;
    case 'POLICE': return <PoliceDashboard />;
    case 'ADMIN': return <AdminDashboard />;
    default: return <Navigate to="/login" replace />;
  }
}

function Protected({ children, admin = false }: { children: React.ReactNode; admin?: boolean }) {
  const { operator, isAuthenticated } = useAuthStore();
  if (!isAuthenticated || !operator) return <Navigate to="/login" replace />;
  if (admin && operator.role !== 'ADMIN') return <Navigate to="/dashboard" replace />;
  return children;
}

const App = () => (
  <ThemeProvider attribute="class" defaultTheme="dark" enableSystem={false} storageKey="emerge-theme">
  <QueryClientProvider client={queryClient}>
    <TooltipProvider>
      <Toaster />
      <Sonner />
      <ErrorBoundary>
        <GlobalAlertProvider>
        <BrowserRouter>
          <AppInit />
          <AppLayout>
            <Suspense fallback={<p role="status">Loading dashboard…</p>}>
            <Routes>
              <Route path="/" element={<LandingPageWrapper />} />
              <Route path="/login" element={<LoginGuard />} />
              <Route path="/dashboard" element={<RoleDashboard />} />
              <Route path="/map" element={<Protected><MapPage /></Protected>} />
              <Route path="/sos" element={<Protected><SOSPage /></Protected>} />
              <Route path="/dispatch" element={<Protected><DispatchPage /></Protected>} />
              <Route path="/demo" element={<Protected admin><DemoPage /></Protected>} />
              <Route path="/vehicle-crash" element={<Protected><VehicleCrashPage /></Protected>} />
              <Route path="*" element={<NotFound />} />
            </Routes>
            </Suspense>
          </AppLayout>
        </BrowserRouter>
        </GlobalAlertProvider>
      </ErrorBoundary>
    </TooltipProvider>
  </QueryClientProvider>
  </ThemeProvider>
);

function LandingPageWrapper() {
  const loggedIn = useAuthStore(s => s.isAuthenticated);
  return loggedIn ? <RoleDashboard /> : <LandingPage />;
}

/** Redirect to dashboard if already logged in, otherwise show login */
function LoginGuard() {
  const { isAuthenticated } = useAuthStore();
  if (isAuthenticated) {
    return <Navigate to="/dashboard" replace />;
  }
  return <LoginPage />;
}

export default App;
