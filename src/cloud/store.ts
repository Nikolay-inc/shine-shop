// The `saves` table of Supabase (supabase/001_init.sql): one row per player, visible only to them (RLS).
import type { SupabaseClient } from '@supabase/supabase-js';
import type { CloudPayload } from '../core';
import type { CloudStore } from './sync';

/** Postgres: the row already exists. */
const UNIQUE_VIOLATION = '23505';

export function supabaseStore(client: SupabaseClient): CloudStore {
  return {
    async load(user) {
      const { data, error } = await client.from('saves').select('rev,data').eq('user_id', user).maybeSingle();
      if (error) throw error;
      return data ? { rev: data.rev as string, payload: data.data as CloudPayload } : null;
    },
    async save(user, rev, base, payload) {
      const row = { rev, version: payload.version, data: payload, updated_at: new Date().toISOString() };
      if (base === null) {
        const { error } = await client.from('saves').insert({ user_id: user, ...row });
        if (error?.code === UNIQUE_VIOLATION) return false;
        if (error) throw error;
        return true;
      }
      const { data, error } = await client.from('saves').update(row).eq('user_id', user).eq('rev', base).select('rev');
      if (error) throw error;
      return data.length > 0;
    },
  };
}
