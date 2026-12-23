import ResponseBoard from './pages/ResponseBoard';
import { getSocket, disconnectSocket } from './services/socket';
import { ThemeProvider } from "next-themes";
import { Toaster } from "@/components/ui/toaster";
import { Toaster as Sonner } from "@/components/ui/sonner";
import { TooltipProvider } from "@/components/ui/tooltip";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { BrowserRouter, Routes, Route, Navigate } from "react-router-dom";
import { useEffect } from "react";
import { useInactivityTimeout } from "@/hooks/useInactivityTimeout";
import AppLayout from "@/components/AppLayout";
import { ErrorBoundary } from "@/components/ErrorBoundary";
import { GlobalAlertProvider } from "@/components/GlobalAlertProvider";
import { useAuthStore } from "@/stores/authStore";
import { useEmergencyStore } from "@/stores/emergencyStore";import { useDemoStore } from '@/stores/demoStore';import LandingPage from "./pages/LandingPage";
import LoginPage from "./pages/LoginPage";
import MapPage from "./pages/MapPage";
import SOSPage from "./pages/SOSPage";
import DispatchPage from "./pages/DispatchPage";
import AdminDashboard from "./pages/AdminDashboard";
import DemoPage from "./pages/DemoPage";
import VehicleCrashPage from "./pages/VehicleCrashPage";
import NotFound from "./pages/NotFound";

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

  const operator = useAuthStore(s=>s.operator);
  useEffect(() => { void checkAuth(); }, [checkAuth]);
  useEffect(() => {
    if (!operator) { queryClient.clear(); return; }
    const socket = getSocket();
    function sync() {
      if (operator?.role === 'ADMIN') {
        fetchAll();
        fetchDemoStatus();
      }
    }
    if (operator.role === 'ADMIN') { initSocket(); initDemoSocket(); }
    socket.on('connect',sync).on('response:sync',sync);
    if (socket.connected) sync();
    else socket.connect();
    return () => { socket.off('connect',sync).off('response:sync',sync); disconnectSocket(); };
  }, [operator,fetchAll,fetchDemoStatus,initSocket,initDemoSocket]);

  return null;
}

export function RoleDashboard() {
  const { isAuthenticated, operator } = useAuthStore();
  if (!isAuthenticated || !operator) return <Navigate to="/login" replace />;
  if (operator.role === 'ADMIN') return <><ResponseBoard /><AdminDashboard /></>;
  return <ResponseBoard />;
}

export function AdminOnly({children}: {children: React.ReactNode}) {
  const {operator,isAuthenticated}=useAuthStore();
  return isAuthenticated && operator?.role==='ADMIN' ? children : <Navigate to="/dashboard" replace />;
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
            <Routes>
              <Route path="/" element={<LandingPageWrapper />} />
              <Route path="/admin/login" element={<LoginGuard />} />
              <Route path="/login" element={<LoginGuard />} />
              <Route path="/dashboard" element={<RoleDashboard />} />
              <Route path="/map" element={<AdminOnly><MapPage /></AdminOnly>} />
              <Route path="/sos" element={<AdminOnly><SOSPage /></AdminOnly>} />
              <Route path="/dispatch" element={<AdminOnly><DispatchPage /></AdminOnly>} />
              <Route path="/demo" element={<AdminOnly><DemoPage /></AdminOnly>} />
              <Route path="/vehicle-crash" element={<AdminOnly><VehicleCrashPage /></AdminOnly>} />
              <Route path="*" element={<NotFound />} />
            </Routes>
          </AppLayout>
        </BrowserRouter>
        </GlobalAlertProvider>
      </ErrorBoundary>
    </TooltipProvider>
  </QueryClientProvider>
  </ThemeProvider>
);

function LandingPageWrapper() {
  return <LandingPage />;
}

/** Redirect to dashboard if already logged in, otherwise show login */
export function LoginGuard() {
  const { isAuthenticated } = useAuthStore();
  if (isAuthenticated) {
    return <Navigate to="/dashboard" replace />;
  }
  return <LoginPage />;
}

export default App;
