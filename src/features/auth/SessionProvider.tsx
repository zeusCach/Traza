import AsyncStorage from '@react-native-async-storage/async-storage';
import type { Session } from '@supabase/supabase-js';
import { createContext, useContext, useEffect, useRef, useState, type ReactNode } from 'react';
import { AppState, Platform } from 'react-native';

import { offlineAccountKey, storedAccount, supabase } from '@/database/supabase';
import { parseLocalAccount } from './localAccount';

type LocalSession = Pick<Session, 'user'>;
const SessionContext = createContext<LocalSession | null | undefined>(undefined);
const SignOutContext = createContext<() => Promise<void>>(async () => {});

export function SessionProvider({ children }: { children: ReactNode }) {
  const [session, setSession] = useState<LocalSession | null | undefined>(supabase ? undefined : null);
  const clearLocalAccount = useRef<() => Promise<void>>(async () => {});

  useEffect(() => {
    if (!supabase) return;
    const client = supabase;
    let active = true;
    let receivedAccount = false;
    let writes = Promise.resolve();
    function remember(value: LocalSession) {
      writes = writes.then(() => AsyncStorage.setItem(offlineAccountKey, JSON.stringify({ user: value.user })))
        .catch(() => undefined);
    }
    void storedAccount.then(cached => {
      if (!active || receivedAccount) return;
      const local = parseLocalAccount(cached);
      setSession(current => current === undefined ? local : current);
      if (local) remember(local);
    });
    const { data } = client.auth.onAuthStateChange((_event, value) => {
      if (!active || !value) return;
      receivedAccount = true;
      setSession({ user: value.user });
      remember(value);
    });
    // A failed/expired remote session must not hide an offline ride.
    // Only the explicit sign-out action below removes the local account.
    clearLocalAccount.current = async () => {
      receivedAccount = true;
      await writes;
      await AsyncStorage.removeItem(offlineAccountKey);
      if (active) setSession(null);
    };
    if (Platform.OS === 'web') return () => { active = false; data.subscription.unsubscribe(); };

    function refreshForState(state: string) {
      if (state === 'active') void client.auth.startAutoRefresh();
      else void client.auth.stopAutoRefresh();
    }

    refreshForState(AppState.currentState ?? 'active');
    const subscription = AppState.addEventListener('change', refreshForState);
    return () => {
      active = false;
      data.subscription.unsubscribe();
      subscription.remove();
      void client.auth.stopAutoRefresh();
    };
  }, []);

  async function signOut() {
    if (supabase) {
      const { error } = await supabase.auth.signOut({ scope: 'local' });
      if (error) throw error;
    }
    await clearLocalAccount.current();
  }

  return <SignOutContext.Provider value={signOut}>
    <SessionContext.Provider value={session}>{children}</SessionContext.Provider>
  </SignOutContext.Provider>;
}

export function useSignOut() {
  return useContext(SignOutContext);
}

export function useSession() {
  return useContext(SessionContext);
}
