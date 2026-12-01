import type { Session } from '@supabase/supabase-js';

/** Local identity is never passed to the auth client as a valid remote session. */
export function parseLocalAccount(raw: string | null): Pick<Session, 'user'> | null {
  if (!raw) return null;
  try {
    const value = JSON.parse(raw);
    const user = value?.user;
    if (typeof user?.id !== 'string' || !user.id ||
      !user.user_metadata || typeof user.user_metadata !== 'object') return null;
    return { user };
  } catch {
    return null;
  }
}
