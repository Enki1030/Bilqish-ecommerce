import { createClient } from '@supabase/supabase-js';

const supabaseUrl = import.meta.env.VITE_SUPABASE_URL;
const supabaseKey = import.meta.env.VITE_SUPABASE_ANON_KEY;
export const isStaging = import.meta.env.MODE === 'staging';
export const usesBallqishSchema = isStaging || supabaseUrl?.replace(/\/$/, '') === 'https://iajpmjeqgxouqltqrwgp.supabase.co';
if (isStaging && supabaseUrl !== 'https://cwwcatlrwhbrkufeascd.supabase.co') {
  throw new Error('Ballqish staging must use the explicitly approved staging project.');
}

if (!supabaseUrl || !supabaseKey) {
  throw new Error('Missing Supabase environment variables. Please check your .env file.');
}

export const supabase = createClient(supabaseUrl, supabaseKey);
