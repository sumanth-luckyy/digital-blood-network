import React, { createContext, useContext, useState, useEffect } from 'react';
import { UserProfile, UserRole, DonorProfile } from '../types';
import { appStorage, INITIAL_PROFILES } from '../lib/storage';
import { supabase, isSupabaseConfigured } from '../lib/supabase';
import { dataService, subscribeToDataChanges } from '../lib/dataService';

interface AuthContextType {
  user: UserProfile | null;
  donorProfile: DonorProfile | null;
  userOrganizationId: string | null;
  role: UserRole;
  isDemoMode: boolean;
  isLoading: boolean;
  login: (email: string, password?: string, role?: UserRole) => Promise<boolean>;
  register: (
    name: string,
    email: string,
    role: UserRole,
    bloodGroup?: string,
    password?: string,
    extra?: { city?: string; phone?: string; consentAlerts?: boolean; consentLocation?: boolean }
  ) => Promise<boolean>;
  logout: () => void;
  switchDemoRole: (role: UserRole) => void;
  updateDonorAvailability: (isAvailable: boolean) => Promise<void>;
  updateDonorConsent: (alerts: boolean, location: boolean) => Promise<void>;
  refreshDonorProfile: () => void;
}

const AuthContext = createContext<AuthContextType | undefined>(undefined);
const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const isUuid = (v?: string | null) => Boolean(v && UUID_REGEX.test(v));

export const AuthProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [user, setUser] = useState<UserProfile | null>(() => {
    if (isSupabaseConfigured) {
      return null;
    }
    const savedUserId = localStorage.getItem('bloodlink_active_user_id') || 'user-donor';
    const profiles = appStorage.getProfiles();
    return profiles.find((p) => p.id === savedUserId) || profiles[3] || null;
  });

  const [donorProfile, setDonorProfile] = useState<DonorProfile | null>(null);
  const [userOrganizationId, setUserOrganizationId] = useState<string | null>(null);
  const [isLoading, setIsLoading] = useState<boolean>(true);

  // Load donor profile if active user is a donor
  const refreshDonorProfile = () => {
    if (user?.role === 'donor') {
      const donors = appStorage.getDonors();
      const current = donors.find((d) => d.user_id === user.id) || null;
      setDonorProfile(current);
    } else {
      setDonorProfile(null);
    }
  };

  // Initial sync from Supabase if online + Realtime auth listener
  useEffect(() => {
    let active = true;

    async function loadSessionUser(userId: string, accessToken?: string | null) {
      if (accessToken) {
        dataService.setRealtimeAuth(accessToken);
      }

      const { data: dbProfile } = await supabase
        .from('profiles')
        .select('*')
        .eq('id', userId)
        .maybeSingle();

      if (!active || !dbProfile) return;

      const mappedUser: UserProfile = {
        id: dbProfile.id,
        email: dbProfile.email,
        full_name: dbProfile.full_name,
        phone: dbProfile.phone,
        role: dbProfile.role,
        is_active: dbProfile.is_active,
        created_at: dbProfile.created_at,
      };
      setUser(mappedUser);
      localStorage.setItem('bloodlink_active_user_id', mappedUser.id);
      localStorage.setItem('bloodlink_active_user_role', mappedUser.role);

      const { data: membership } = await supabase
        .from('organization_members')
        .select('organization_id')
        .eq('user_id', userId)
        .eq('is_active', true)
        .limit(1)
        .maybeSingle();

      if (active) {
        setUserOrganizationId(membership?.organization_id ?? null);
      }

      await dataService.syncFromSupabase(mappedUser);
    }

    async function initAuth() {
      if (isSupabaseConfigured) {
        try {
          const { data } = await supabase.auth.getSession();
          if (data.session?.user) {
            await loadSessionUser(data.session.user.id, data.session.access_token);
          } else {
            // In local dev without a Supabase session, preserve Dec 25 Sandbox convenience
            if (import.meta.env.DEV) {
              const savedUserId = localStorage.getItem('bloodlink_active_user_id');
              const profiles = appStorage.getProfiles();
              const sandboxUser = savedUserId ? profiles.find((p) => p.id === savedUserId && !isUuid(p.id)) : null;
              if (sandboxUser && active) {
                setUser(sandboxUser);
              }
            }
            await dataService.syncFromSupabase(null);
          }
        } catch (e) {
          console.warn('[Supabase Session Init Warning]:', e);
        }
      }
      if (active) {
        refreshDonorProfile();
        setIsLoading(false);
      }
    }

    initAuth();

    if (!isSupabaseConfigured) return;

    const { data: authSub } = supabase.auth.onAuthStateChange((event, session) => {
      if (!active) return;
      if (event === 'SIGNED_OUT' || !session?.user) {
        dataService.setRealtimeAuth(null);
        setUserOrganizationId(null);
        void dataService.syncFromSupabase(null);
        return;
      }
      if (event === 'SIGNED_IN' || event === 'TOKEN_REFRESHED' || event === 'USER_UPDATED') {
        void loadSessionUser(session.user.id, session.access_token);
      }
    });

    return () => {
      active = false;
      authSub.subscription.unsubscribe();
    };
  }, []);

  useEffect(() => {
    refreshDonorProfile();
    return subscribeToDataChanges(() => {
      refreshDonorProfile();
    });
  }, [user]);

  const switchDemoRole = (targetRole: UserRole) => {
    // Sandbox role switching is strictly restricted to local development; never allowed in production builds.
    if (isSupabaseConfigured && !import.meta.env.DEV) {
      console.warn('Demo role switching is disabled in production when connected to Supabase.');
      return;
    }
    if (isSupabaseConfigured && isUuid(user?.id)) {
      void supabase.auth.signOut();
      dataService.setRealtimeAuth(null);
    }
    const profiles = appStorage.getProfiles();
    const matched = profiles.find((p) => p.role === targetRole) || profiles[0];
    localStorage.setItem('bloodlink_active_user_id', matched.id);
    setUserOrganizationId(null);
    setUser(matched);
  };

  const login = async (email: string, password: string = 'password123', role?: UserRole): Promise<boolean> => {
    setIsLoading(true);
    try {
      // Dev-only Quick Demo Sign-In when clicking @bloodlink.demo buttons
      if (import.meta.env.DEV && email.endsWith('@bloodlink.demo')) {
        if (isSupabaseConfigured && isUuid(user?.id)) {
          await supabase.auth.signOut();
          dataService.setRealtimeAuth(null);
        }
        const profiles = appStorage.getProfiles();
        const matched =
          profiles.find((p) => p.email.toLowerCase() === email.toLowerCase()) ||
          (role ? profiles.find((p) => p.role === role) : undefined) ||
          profiles[3];
        localStorage.setItem('bloodlink_active_user_id', matched.id);
        setUserOrganizationId(null);
        setUser(matched);
        return true;
      }

      if (isSupabaseConfigured) {
        const { data, error } = await supabase.auth.signInWithPassword({
          email,
          password,
        });

        if (error || !data?.user) {
          console.warn('Supabase sign-in failed:', error?.message);
          return false;
        }

        dataService.setRealtimeAuth(data.session?.access_token ?? null);

        const { data: dbProfile } = await supabase
          .from('profiles')
          .select('*')
          .eq('id', data.user.id)
          .maybeSingle();

        if (!dbProfile) {
          return false;
        }

        const mapped: UserProfile = {
          id: dbProfile.id,
          email: dbProfile.email,
          full_name: dbProfile.full_name,
          phone: dbProfile.phone,
          role: dbProfile.role,
          is_active: dbProfile.is_active,
          created_at: dbProfile.created_at,
        };
        localStorage.setItem('bloodlink_active_user_id', mapped.id);
        localStorage.setItem('bloodlink_active_user_role', mapped.role);
        setUser(mapped);

        const { data: membership } = await supabase
          .from('organization_members')
          .select('organization_id')
          .eq('user_id', data.user.id)
          .eq('is_active', true)
          .limit(1)
          .maybeSingle();
        setUserOrganizationId(membership?.organization_id ?? null);

        await dataService.syncFromSupabase(mapped);
        return true;
      }

      // Local / Demo Account Matching Fallback (only when Supabase is NOT configured)
      const profiles = appStorage.getProfiles();
      let matched = profiles.find((p) => p.email.toLowerCase() === email.toLowerCase());

      if (!matched && role) {
        matched = profiles.find((p) => p.role === role);
      }

      if (!matched) {
        matched = profiles[3]; // default demo donor
      }

      localStorage.setItem('bloodlink_active_user_id', matched.id);
      setUser(matched);
      return true;
    } finally {
      setIsLoading(false);
    }
  };

  const register = async (
    name: string,
    email: string,
    role: UserRole,
    bloodGroup?: string,
    password: string = 'password123',
    extra?: { city?: string; phone?: string; consentAlerts?: boolean; consentLocation?: boolean }
  ): Promise<boolean> => {
    setIsLoading(true);
    try {
      let createdUserId = `user-${Date.now()}`;
      const safeSignupRole: UserRole =
        isSupabaseConfigured && role !== 'donor' && role !== 'patient' ? 'donor' : role;
      const city = extra?.city?.trim() || 'Hyderabad';
      const phone = extra?.phone?.trim() || null;
      const consentAlerts = extra?.consentAlerts ?? true;
      const consentLocation = extra?.consentLocation ?? true;

      if (isSupabaseConfigured) {
        const { data, error } = await supabase.auth.signUp({
          email: email.trim().toLowerCase(),
          password,
          options: {
            data: {
              full_name: name.trim(),
              role: safeSignupRole,
              blood_group: bloodGroup,
            },
          },
        });

        if (error || !data.user) {
          console.warn('Supabase sign-up failed:', error?.message);
          localStorage.setItem('bloodlink_auth_error', error?.message || 'Registration failed.');
          return false;
        }

        if (!data.session) {
          console.warn('Supabase sign-up returned no active session (email confirmation enabled).');
          localStorage.setItem(
            'bloodlink_auth_error',
            'Email confirmation is enabled in Supabase Auth. Disable "Confirm email" in Supabase Dashboard → Authentication → Providers → Email for instant login.'
          );
          return false;
        }

        localStorage.removeItem('bloodlink_auth_error');
        dataService.setRealtimeAuth(data.session.access_token);
        createdUserId = data.user.id;

        await supabase.from('profiles').upsert({
          id: createdUserId,
          email: email.trim().toLowerCase(),
          full_name: name.trim(),
          phone,
          role: safeSignupRole,
          is_active: true,
        });

        if (safeSignupRole === 'donor') {
          await supabase.from('donor_profiles').upsert(
            {
              user_id: createdUserId,
              blood_group: bloodGroup || 'O+',
              city,
              travel_radius_km: 25,
              is_available: true,
              consent_emergency_alerts: consentAlerts,
              consent_share_approx_location: consentLocation,
            },
            { onConflict: 'user_id' }
          );
        }
      }

      const newProfile: UserProfile = {
        id: createdUserId,
        email: email.trim().toLowerCase(),
        full_name: name.trim(),
        phone: phone || undefined,
        role: safeSignupRole,
        is_active: true,
        created_at: new Date().toISOString(),
      };

      const profiles = appStorage.getProfiles();
      profiles.push(newProfile);
      appStorage.setProfiles(profiles);

      if (safeSignupRole === 'donor') {
        const donors = appStorage.getDonors();
        const newDonor: DonorProfile = {
          id: `donor-${Date.now()}`,
          user_id: createdUserId,
          donor_name: name.trim(),
          blood_group: (bloodGroup as any) || 'O+',
          city,
          area: '',
          latitude: undefined,
          longitude: undefined,
          travel_radius_km: 25,
          is_available: true,
          consent_emergency_alerts: consentAlerts,
          consent_share_approx_location: consentLocation,
          total_donations: 0,
          reward_points: 100,
          badges: [{ name: 'Welcome Lifesaver', tier: 'bronze', icon: 'heart' }],
        };
        donors.push(newDonor);
        appStorage.setDonors(donors);
      }

      localStorage.setItem('bloodlink_active_user_id', createdUserId);
      localStorage.setItem('bloodlink_active_user_role', safeSignupRole);
      setUserOrganizationId(null);
      setUser(newProfile);
      if (isSupabaseConfigured) {
        await dataService.syncFromSupabase(newProfile);
      }
      return true;
    } finally {
      setIsLoading(false);
    }
  };

  const logout = () => {
    if (isSupabaseConfigured) {
      supabase.auth.signOut().catch(console.error);
      dataService.setRealtimeAuth(null);
    }
    localStorage.removeItem('bloodlink_active_user_id');
    localStorage.removeItem('bloodlink_active_user_role');
    setUserOrganizationId(null);
    setUser(null);
    setDonorProfile(null);
  };

  const updateDonorAvailability = async (isAvailable: boolean) => {
    if (!donorProfile) return;
    const donors = appStorage.getDonors();
    const updated = donors.map((d) => (d.id === donorProfile.id ? { ...d, is_available: isAvailable } : d));
    appStorage.setDonors(updated);
    setDonorProfile({ ...donorProfile, is_available: isAvailable });

    if (isSupabaseConfigured) {
      try {
        await supabase
          .from('donor_profiles')
          .update({ is_available: isAvailable })
          .eq('user_id', user?.id);
      } catch (err) {
        console.warn('Supabase donor availability update notice:', err);
      }
    }
  };

  const updateDonorConsent = async (alerts: boolean, location: boolean) => {
    if (!donorProfile) return;
    const donors = appStorage.getDonors();
    const updated = donors.map((d) =>
      d.id === donorProfile.id
        ? { ...d, consent_emergency_alerts: alerts, consent_share_approx_location: location }
        : d
    );
    appStorage.setDonors(updated);
    setDonorProfile({
      ...donorProfile,
      consent_emergency_alerts: alerts,
      consent_share_approx_location: location,
    });

    if (isSupabaseConfigured) {
      try {
        await supabase
          .from('donor_profiles')
          .update({
            consent_emergency_alerts: alerts,
            consent_share_approx_location: location,
          })
          .eq('user_id', user?.id);
      } catch (err) {
        console.warn('Supabase donor consent update notice:', err);
      }
    }
  };

  return (
    <AuthContext.Provider
      value={{
        user,
        donorProfile,
        userOrganizationId,
        role: user?.role || 'donor',
        isDemoMode: !isSupabaseConfigured || (import.meta.env.DEV && !isUuid(user?.id)),
        isLoading,
        login,
        register,
        logout,
        switchDemoRole,
        updateDonorAvailability,
        updateDonorConsent,
        refreshDonorProfile,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
};

export const useAuth = () => {
  const context = useContext(AuthContext);
  if (!context) {
    throw new Error('useAuth must be used within an AuthProvider');
  }
  return context;
};
