import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import type { Operator, OperatorRole } from '@/types';
import { authApi } from '@/services/api';

interface AuthState {
  token: string | null;
  operator: Operator | null;
  isAuthenticated: boolean;
  loading: boolean;
  error: string | null;

  login: (operatorId: string, password: string) => Promise<boolean>;
  loginWithVehicle: (vehicleNo: string, password: string) => Promise<boolean>;
  loginWithHospital: (hospitalName: string, password: string) => Promise<boolean>;
  logout: () => void;
  switchAccount: () => void;
  checkAuth: () => Promise<void>;
}

export const useAuthStore = create<AuthState>()(
  persist(
    (set, get) => ({
      token: null,
      operator: null,
      isAuthenticated: false,
      loading: false,
      error: null,

      login: async (operatorId: string, password: string) => {
        set({ loading: true, error: null });
        try {
          const result = await authApi.login(operatorId, password);
          localStorage.setItem('emerge-ai-token', result.token);
          set({
            token: result.token,
            operator: result.operator,
            isAuthenticated: true,
            loading: false,
            error: null,
          });

          return true;
        } catch (err: any) {
          const message = err?.response?.data?.message || 'Login failed';
          set({ loading: false, error: message });
          return false;
        }
      },

      loginWithVehicle: async (vehicleNo: string, password: string) => {
        set({ loading: true, error: null });
        try {
          const result = await authApi.vehicleLogin(vehicleNo, password);
          localStorage.setItem('emerge-ai-token', result.token);
          set({
            token: result.token,
            operator: result.operator,
            isAuthenticated: true,
            loading: false,
            error: null,
          });

          return true;
        } catch (err: any) {
          const message = err?.response?.data?.message || 'Login failed';
          set({ loading: false, error: message });
          return false;
        }
      },

      loginWithHospital: async (hospitalName: string, password: string) => {
        set({ loading: true, error: null });
        try {
          const result = await authApi.hospitalLogin(hospitalName, password);
          localStorage.setItem('emerge-ai-token', result.token);
          set({
            token: result.token,
            operator: result.operator,
            isAuthenticated: true,
            loading: false,
            error: null,
          });

          return true;
        } catch (err: any) {
          const message = err?.response?.data?.message || 'Login failed';
          set({ loading: false, error: message });
          return false;
        }
      },

      logout: () => {
        localStorage.removeItem('emerge-ai-token');
        localStorage.removeItem('emerge-ai-last-activity');
        set({
          token: null,
          operator: null,
          isAuthenticated: false,
          error: null,
        });

        authApi.logout().catch(() => {});
      },

      switchAccount: () => get().logout(),
      checkAuth: async () => {
        const token = localStorage.getItem('emerge-ai-token');
        if (!token) {
          set({ isAuthenticated: false, operator: null, token: null });
          return;
        }

        try {
          const result = await authApi.me();
          set({
            token,
            operator: result.operator,
            isAuthenticated: true,
          });

        } catch {
          // Token expired or invalid
          localStorage.removeItem('emerge-ai-token');
          set({ token: null, operator: null, isAuthenticated: false });
        }
      },
    }),
    {
      name: 'emerge-ai-auth',
      partialize: (state) => ({
        token: state.token,
        operator: state.operator,
        isAuthenticated: state.isAuthenticated,
      }),
    }
  )
);
