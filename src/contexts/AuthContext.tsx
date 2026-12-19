import React, { createContext, useCallback, useContext, useEffect, useState } from 'react';
import type { Session, User } from '@supabase/supabase-js';
import { isSupabaseConfigured, supabase } from '../lib/supabase';
import { buildAuthRedirectUrl, getSafeRedirectPath } from '../lib/authRedirect';
import type { Profile, UserRole } from '../types/database';

interface AuthResult {
  error: string | null;
}

interface AuthContextValue {
  isConfigured: boolean;
  loading: boolean;
  session: Session | null;
  user: User | null;
  profile: Profile | null;
  role: UserRole;
  signInWithEmail: (email: string, password: string) => Promise<AuthResult>;
  signUpWithEmail: (
    email: string,
    password: string,
    displayName: string,
    redirectPath?: string
  ) => Promise<AuthResult>;
  signInWithGoogle: (redirectPath?: string) => Promise<AuthResult>;
  sendPasswordReset: (email: string) => Promise<AuthResult>;
  updateProfile: (updates: { display_name: string; preferred_language: 'en' | 'bn' }) => Promise<AuthResult>;
  refreshProfile: () => Promise<void>;
  signOut: () => Promise<void>;
}

const AuthContext = createContext<AuthContextValue | undefined>(undefined);

export const AuthProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [loading, setLoading] = useState<boolean>(isSupabaseConfigured);
  const [session, setSession] = useState<Session | null>(null);
  const [profile, setProfile] = useState<Profile | null>(null);

  const loadProfile = useCallback(async (userId: string) => {
    if (!supabase) return;
    const { data, error } = await supabase
      .from('profiles')
      .select('id, display_name, avatar_url, preferred_language, role, is_approved, created_at, updated_at')
      .eq('id', userId)
      .maybeSingle();

    if (!error && data) {
      setProfile(data as Profile);
    } else {
      setProfile(null);
    }
  }, []);

  useEffect(() => {
    if (!supabase) {
      setLoading(false);
      return;
    }

    let active = true;

    supabase.auth.getSession().then(async ({ data }) => {
      if (!active) return;
      setSession(data.session ?? null);
      if (data.session?.user) {
        await loadProfile(data.session.user.id);
      }
      if (active) setLoading(false);
    });

    const { data: listener } = supabase.auth.onAuthStateChange(async (_event, nextSession) => {
      if (!active) return;
      setSession(nextSession);
      if (nextSession?.user) {
        await loadProfile(nextSession.user.id);
      } else {
        setProfile(null);
      }
      setLoading(false);
    });

    return () => {
      active = false;
      listener.subscription.unsubscribe();
    };
  }, [loadProfile]);

  const signInWithEmail = async (email: string, password: string): Promise<AuthResult> => {
    if (!supabase) return { error: 'Supabase environment variables are not configured.' };
    const { error } = await supabase.auth.signInWithPassword({ email: email.trim(), password });
    return { error: error?.message ?? null };
  };

  const signUpWithEmail = async (
    email: string,
    password: string,
    displayName: string,
    redirectPath?: string
  ): Promise<AuthResult> => {
    if (!supabase) return { error: 'Supabase environment variables are not configured.' };
    const safePath = getSafeRedirectPath(redirectPath, '/profile');
    const redirectTo = redirectPath
      ? `${window.location.origin}${buildAuthRedirectUrl(safePath)}`
      : `${window.location.origin}/auth`;
    const { error } = await supabase.auth.signUp({
      email: email.trim(),
      password,
      options: {
        emailRedirectTo: redirectTo,
        data: {
          full_name: displayName.trim(),
        },
      },
    });
    return { error: error?.message ?? null };
  };

  const signInWithGoogle = async (redirectPath?: string): Promise<AuthResult> => {
    if (!supabase) return { error: 'Supabase environment variables are not configured.' };
    const safePath = getSafeRedirectPath(redirectPath, '/profile');
    const redirectTo = `${window.location.origin}${safePath}`;
    const { error } = await supabase.auth.signInWithOAuth({
      provider: 'google',
      options: {
        redirectTo,
      },
    });
    return { error: error?.message ?? null };
  };

  const sendPasswordReset = async (email: string): Promise<AuthResult> => {
    if (!supabase) return { error: 'Supabase environment variables are not configured.' };
    const redirectTo = `${window.location.origin}/auth`;
    const { error } = await supabase.auth.resetPasswordForEmail(email.trim(), {
      redirectTo,
    });
    return { error: error?.message ?? null };
  };

  const updateProfile = async (updates: {
    display_name: string;
    preferred_language: 'en' | 'bn';
  }): Promise<AuthResult> => {
    if (!supabase || !session?.user) {
      return { error: 'You must be signed in to update your profile.' };
    }
    const { error } = await supabase
      .from('profiles')
      .update({
        display_name: updates.display_name.trim(),
        preferred_language: updates.preferred_language,
      })
      .eq('id', session.user.id);

    if (!error) {
      await loadProfile(session.user.id);
    }
    return { error: error?.message ?? null };
  };

  const refreshProfile = async () => {
    if (session?.user) {
      await loadProfile(session.user.id);
    }
  };

  const signOut = async () => {
    if (!supabase) return;
    await supabase.auth.signOut();
    setSession(null);
    setProfile(null);
  };

  return (
    <AuthContext.Provider
      value={{
        isConfigured: isSupabaseConfigured,
        loading,
        session,
        user: session?.user ?? null,
        profile,
        role: profile?.role ?? 'viewer',
        signInWithEmail,
        signUpWithEmail,
        signInWithGoogle,
        sendPasswordReset,
        updateProfile,
        refreshProfile,
        signOut,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
};

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) {
    throw new Error('useAuth must be used within an AuthProvider');
  }
  return ctx;
}
