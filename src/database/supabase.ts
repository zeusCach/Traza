import 'react-native-url-polyfill/auto';

import AsyncStorage from '@react-native-async-storage/async-storage';
import { createClient, processLock } from '@supabase/supabase-js';
import { Platform } from 'react-native';

const url = process.env.EXPO_PUBLIC_SUPABASE_URL;
const publishableKey = process.env.EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY;

// Read before the auth client can attempt an online refresh on cold startup.
// This identity only unlocks local data; Supabase still authorizes every request.
const storageKey = url ? `sb-${new URL(url).hostname.split('.')[0]}-auth-token` : undefined;
export const offlineAccountKey = storageKey ? `${storageKey}.offline-account` : 'traza.offline-account';
export const storedAccount = AsyncStorage.getItem(offlineAccountKey).then(async cached => {
  if (cached) return cached;
  return storageKey ? AsyncStorage.getItem(storageKey) : null;
}).catch(() => null);

export const supabase = url && publishableKey ? createClient(url, publishableKey, {
  auth: {
    ...(storageKey ? { storageKey } : {}),
    ...(Platform.OS === 'web' ? {} : { storage: AsyncStorage }),
    autoRefreshToken: true,
    persistSession: true,
    detectSessionInUrl: false,
    flowType: 'pkce',
    lock: processLock,
  },
}) : null;
