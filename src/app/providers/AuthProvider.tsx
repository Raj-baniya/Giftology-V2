import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from 'react';
import type { Session, User } from '@supabase/supabase-js';
import { supabaseClient } from '@/services/supabaseClient';
import {
  fetchUserAuthProfile,
  type StaffOrCustomerRole,
} from '@/services/pincodeService';

export type UserRole = StaffOrCustomerRole;

export interface AuthContextValue {
  session: Session | null;
  user: User | null;
  role: UserRole;
  fullName: string | null;
  isStaff: boolean;
  isLoading: boolean;
  signOut: () => Promise<void>;
}

const AuthContext = createContext<AuthContextValue | null>(null);

const STAFF_ROLES = new Set<UserRole>([
  'super_admin',
  'operations',
  'catalog_manager',
  'support',
]);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [session, setSession] = useState<Session | null>(null);
  const [role, setRole] = useState<UserRole>('customer');
  const [fullName, setFullName] = useState<string | null>(null);
  const [isLoading, setIsLoading] = useState(true);

  const loadProfile = useCallback(async (userId: string | undefined) => {
    if (!userId) {
      setRole('customer');
      setFullName(null);
      return;
    }

    const profile = await fetchUserAuthProfile(userId);
    if (profile) {
      setRole(profile.role);
      setFullName(profile.fullName);
    } else {
      setRole('customer');
      setFullName(null);
    }
  }, []);

  useEffect(() => {
    let isMounted = true;

    async function initializeAuth() {
      try {
        const { data } = await supabaseClient.auth.getSession();
        if (!isMounted) return;
        const activeSession = data.session ?? null;
        setSession(activeSession);
        await loadProfile(activeSession?.user.id);
      } catch {
        if (!isMounted) return;
        setSession(null);
        setRole('customer');
        setFullName(null);
      } finally {
        if (isMounted) {
          setIsLoading(false);
        }
      }
    }

    void initializeAuth();

    const { data: authListener } = supabaseClient.auth.onAuthStateChange(
      (_event, nextSession) => {
        if (!isMounted) return;
        setSession(nextSession);
        void loadProfile(nextSession?.user.id);
      }
    );

    return () => {
      isMounted = false;
      authListener.subscription.unsubscribe();
    };
  }, [loadProfile]);

  const signOut = useCallback(async () => {
    try {
      await supabaseClient.auth.signOut();
    } catch {
      // Ignore offline/unconfigured errors
    } finally {
      setSession(null);
      setRole('customer');
      setFullName(null);
    }
  }, []);

  const value = useMemo<AuthContextValue>(
    () => ({
      session,
      user: session?.user ?? null,
      role,
      fullName,
      isStaff: STAFF_ROLES.has(role),
      isLoading,
      signOut,
    }),
    [session, role, fullName, isLoading, signOut]
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthContextValue {
  const context = useContext(AuthContext);
  if (!context) {
    throw new Error('useAuth must be used within an AuthProvider');
  }
  return context;
}
