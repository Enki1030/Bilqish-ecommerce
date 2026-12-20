import { createClient } from '@supabase/supabase-js';

const supabaseUrl = import.meta.env.PUBLIC_SUPABASE_URL;
const supabaseKey = import.meta.env.PUBLIC_SUPABASE_ANON_KEY;
export const isStaging = import.meta.env.MODE === 'staging';
export const usesBallqishSchema = isStaging || supabaseUrl?.replace(/\/$/, '') === 'https://iajpmjeqgxouqltqrwgp.supabase.co';
if (isStaging && supabaseUrl !== 'https://cwwcatlrwhbrkufeascd.supabase.co') {
  throw new Error('Ballqish staging must use the explicitly approved staging project.');
}

export const catalogFields = 'id,name,model,model_type,category,description,material,color,seo_title,seo_description,price,weight_grams,image_url,gallery_urls,is_b2b,insole_option_ids,outsole_option_ids,status,stock_mode,sizes,created_at';

if (!supabaseUrl || !supabaseKey) {
  throw new Error('Missing Supabase environment variables. Please check your .env file.');
}

export const supabase = createClient(supabaseUrl, supabaseKey);
