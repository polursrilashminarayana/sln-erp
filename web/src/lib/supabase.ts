import { createClient } from '@supabase/supabase-js';

const url = import.meta.env.VITE_SUPABASE_URL as string;
const key = import.meta.env.VITE_SUPABASE_KEY as string;

// Publishable key: safe in the browser. Every table is protected by row-level security.
export const supabase = createClient(url, key, {
  auth: { persistSession: true, autoRefreshToken: true },
});

export type Role = 'owner' | 'cashier';

export interface AppUser {
  id: string;
  full_name: string;
  phone: string | null;
  role: Role;
  branch_id: string | null;
  counter_id: string | null;
  language: 'en' | 'ta';
  is_active: boolean;
  created_at: string;
}
