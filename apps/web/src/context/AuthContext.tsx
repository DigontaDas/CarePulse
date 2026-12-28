'use client';

import React, { createContext, useCallback, useContext, useEffect, useState } from 'react';
import { apiRequest, setAccessToken } from '@/lib/api';
import { connectSocket, disconnectSocket } from '@/lib/socket';
import type { AuthUser, Branch, NotificationItem } from '@/lib/types';

interface LiveAlert {
  id: string;
  title: string;
  message: string;
  tone: 'teal' | 'amber' | 'crimson';
}

interface AuthContextValue {
  user: AuthUser | null;
  loading: boolean;
  branches: Branch[];
  socketConnected: boolean;
  notifications: NotificationItem[];
  unreadCount: number;
  liveAlert: LiveAlert | null;
  dismissLiveAlert: () => void;
  login: (email: string, password: string) => Promise<AuthUser>;
  register: (payload: Record<string, unknown>) => Promise<AuthUser>;
  logout: () => Promise<void>;
  refreshNotifications: () => Promise<void>;
  markAllNotificationsRead: () => Promise<void>;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [user, setUser] = useState<AuthUser | null>(null);
  const [loading, setLoading] = useState(true);
  const [branches, setBranches] = useState<Branch[]>([]);
  const [socketConnected, setSocketConnected] = useState(false);
  const [notifications, setNotifications] = useState<NotificationItem[]>([]);
  const [unreadCount, setUnreadCount] = useState(0);
  const [liveAlert, setLiveAlert] = useState<LiveAlert | null>(null);

  const loadBranches = useCallback(async () => {
    try {
      const res = await apiRequest<{ data: Branch[] }>('/branches', { skipAuthRetry: true });
      setBranches(res.data);
    } catch {
      // Ignore during initial offline state
    }
  }, []);

  const refreshNotifications = useCallback(async () => {
    try {
      const res = await apiRequest<{ data: NotificationItem[]; meta: { unreadCount: number } }>('/notifications');
      setNotifications(res.data);
      setUnreadCount(res.meta?.unreadCount ?? 0);
    } catch {
      // Ignore when unauthenticated
    }
  }, []);

  const setupLiveSocket = useCallback(
    (activeUser: AuthUser | null) => {
      if (!activeUser) {
        disconnectSocket();
        setSocketConnected(false);
        return;
      }
      const s = connectSocket();
      s.off('connect');
      s.off('disconnect');
      s.off('notification:new');
      s.off('queue:called');
      s.off('schedule:override');
      s.off('lab:report-ready');

      s.on('connect', () => setSocketConnected(true));
      s.on('disconnect', () => setSocketConnected(false));

      s.on('notification:new', (payload: { id: string; title: string; message: string }) => {
        refreshNotifications();
        setLiveAlert({
          id: payload.id ?? String(Date.now()),
          title: payload.title,
          message: payload.message,
          tone: 'teal',
        });
      });

      s.on('queue:called', (payload: { tokenNumber: number; doctorName: string; roomNumber?: string }) => {
        setLiveAlert({
          id: `call-${Date.now()}`,
          title: `NOW CALLING SERIAL #${payload.tokenNumber}`,
          message: `${payload.doctorName} is ready for you at ${payload.roomNumber ?? 'Consultation Room'}.`,
          tone: 'amber',
        });
      });

      s.on('schedule:override', (payload: { doctorName: string; reason: string; affectedCount: number }) => {
        refreshNotifications();
        setLiveAlert({
          id: `ov-${Date.now()}`,
          title: `Schedule Override — ${payload.doctorName}`,
          message: `${payload.affectedCount} appointment(s) flagged for rebooking (${payload.reason}).`,
          tone: 'crimson',
        });
      });

      s.on('lab:report-ready', (payload: { orderNumber: string; testName: string }) => {
        refreshNotifications();
        setLiveAlert({
          id: `lab-${Date.now()}`,
          title: `Diagnostic Report Published`,
          message: `${payload.testName} (${payload.orderNumber}) has been approved and is ready to view.`,
          tone: 'teal',
        });
      });
    },
    [refreshNotifications]
  );

  // Silent session restore on boot via httpOnly refresh cookie
  useEffect(() => {
    let active = true;
    loadBranches();

    apiRequest<{ data: { accessToken: string; user: AuthUser } }>('/auth/refresh', {
      method: 'POST',
      skipAuthRetry: true,
    })
      .then((res) => {
        if (!active) return;
        setAccessToken(res.data.accessToken);
        setUser(res.data.user);
        setupLiveSocket(res.data.user);
        refreshNotifications();
      })
      .catch(() => {
        if (!active) return;
        setAccessToken(null);
        setUser(null);
      })
      .finally(() => {
        if (active) setLoading(false);
      });

    return () => {
      active = false;
    };
  }, [loadBranches, refreshNotifications, setupLiveSocket]);

  const login = useCallback(
    async (email: string, password: string) => {
      const res = await apiRequest<{ data: { accessToken: string; user: AuthUser } }>('/auth/login', {
        method: 'POST',
        body: { email, password },
        skipAuthRetry: true,
      });
      setAccessToken(res.data.accessToken);
      setUser(res.data.user);
      setupLiveSocket(res.data.user);
      refreshNotifications();
      return res.data.user;
    },
    [refreshNotifications, setupLiveSocket]
  );

  const register = useCallback(
    async (payload: Record<string, unknown>) => {
      const res = await apiRequest<{ data: { accessToken: string; user: AuthUser } }>('/auth/register', {
        method: 'POST',
        body: payload,
        skipAuthRetry: true,
      });
      setAccessToken(res.data.accessToken);
      setUser(res.data.user);
      setupLiveSocket(res.data.user);
      refreshNotifications();
      return res.data.user;
    },
    [refreshNotifications, setupLiveSocket]
  );

  const logout = useCallback(async () => {
    try {
      await apiRequest('/auth/logout', { method: 'POST', skipAuthRetry: true });
    } catch {
      // Ignore network errors on logout
    }
    setAccessToken(null);
    setUser(null);
    setNotifications([]);
    setUnreadCount(0);
    disconnectSocket();
    setSocketConnected(false);
  }, []);

  const markAllNotificationsRead = useCallback(async () => {
    await apiRequest('/notifications/read-all', { method: 'PATCH' });
    await refreshNotifications();
  }, [refreshNotifications]);

  return (
    <AuthContext.Provider
      value={{
        user,
        loading,
        branches,
        socketConnected,
        notifications,
        unreadCount,
        liveAlert,
        dismissLiveAlert: () => setLiveAlert(null),
        login,
        register,
        logout,
        refreshNotifications,
        markAllNotificationsRead,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used inside AuthProvider');
  return ctx;
}
