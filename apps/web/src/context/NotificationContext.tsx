import React, { createContext, useContext, useState, useEffect, useCallback, useRef } from 'react';
import { NotificationItem, NotificationType } from '../types';
import { appStorage } from '../lib/storage';
import { subscribeToDataChanges } from '../lib/dataService';
import { useAuth } from './AuthContext';
import { useToast } from './ToastContext';
import { supabase, isSupabaseConfigured } from '../lib/supabase';

interface NotificationContextType {
  notifications: NotificationItem[];
  unreadCount: number;
  markAsRead: (id: string) => void;
  markAllAsRead: () => void;
  dispatchNotification: (
    userId: string,
    type: NotificationType,
    title: string,
    message: string,
    link?: string
  ) => void;
  requestWebPushPermission: () => Promise<boolean>;
}

const NotificationContext = createContext<NotificationContextType | undefined>(undefined);

export const NotificationProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const { user } = useAuth();
  const { showToast } = useToast();
  const [notifications, setNotifications] = useState<NotificationItem[]>([]);
  const seenIdsRef = useRef<Set<string>>(new Set());
  const initializedUserRef = useRef<string | null>(null);

  const refreshNotifications = useCallback(() => {
    const all = appStorage.getNotifications();
    if (user) {
      const userNotifs = all.filter((n) => n.user_id === user.id || user.role === 'admin');
      if (initializedUserRef.current !== user.id) {
        seenIdsRef.current = new Set(userNotifs.map((n) => n.id));
        initializedUserRef.current = user.id;
      } else {
        for (const item of userNotifs) {
          if (!seenIdsRef.current.has(item.id)) {
            seenIdsRef.current.add(item.id);
            if (!item.is_read && item.user_id === user.id) {
              showToast('info', item.title, item.message);
            }
          }
        }
      }
      setNotifications(userNotifs);
    } else {
      initializedUserRef.current = null;
      seenIdsRef.current.clear();
      setNotifications([]);
    }
  }, [user, showToast]);

  useEffect(() => {
    refreshNotifications();
  }, [refreshNotifications]);

  useEffect(() => {
    return subscribeToDataChanges(refreshNotifications);
  }, [refreshNotifications]);

  const unreadCount = notifications.filter((n) => !n.is_read).length;

  const markAsRead = (id: string) => {
    const all = appStorage.getNotifications();
    const updated = all.map((n) => (n.id === id ? { ...n, is_read: true } : n));
    appStorage.setNotifications(updated);
    setNotifications((prev) => prev.map((n) => (n.id === id ? { ...n, is_read: true } : n)));
    if (isSupabaseConfigured && /^[0-9a-f]{8}-/i.test(id)) {
      void supabase.from('notifications').update({ is_read: true, read_at: new Date().toISOString() }).eq('id', id);
    }
  };

  const markAllAsRead = () => {
    const all = appStorage.getNotifications();
    const updated = all.map((n) =>
      user && (n.user_id === user.id || user.role === 'admin') ? { ...n, is_read: true } : n
    );
    appStorage.setNotifications(updated);
    setNotifications((prev) => prev.map((n) => ({ ...n, is_read: true })));
    if (isSupabaseConfigured && user && /^[0-9a-f]{8}-/i.test(user.id)) {
      void supabase
        .from('notifications')
        .update({ is_read: true, read_at: new Date().toISOString() })
        .eq('user_id', user.id)
        .eq('is_read', false);
    }
  };

  const dispatchNotification = (
    userId: string,
    type: NotificationType,
    title: string,
    message: string,
    link?: string
  ) => {
    const all = appStorage.getNotifications();
    const newNotif: NotificationItem = {
      id: `notif-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      user_id: userId,
      type,
      title,
      message,
      link,
      is_read: false,
      created_at: new Date().toISOString(),
    };
    const updated = [newNotif, ...all];
    appStorage.setNotifications(updated);

    if (user && (userId === user.id || user.role === 'admin')) {
      setNotifications((prev) => [newNotif, ...prev]);
    }
  };

  const requestWebPushPermission = async (): Promise<boolean> => {
    if (!('Notification' in window)) {
      return false;
    }
    const permission = await Notification.requestPermission();
    return permission === 'granted';
  };

  return (
    <NotificationContext.Provider
      value={{
        notifications,
        unreadCount,
        markAsRead,
        markAllAsRead,
        dispatchNotification,
        requestWebPushPermission,
      }}
    >
      {children}
    </NotificationContext.Provider>
  );
};

export const useNotifications = () => {
  const context = useContext(NotificationContext);
  if (!context) {
    throw new Error('useNotifications must be used within a NotificationProvider');
  }
  return context;
};
