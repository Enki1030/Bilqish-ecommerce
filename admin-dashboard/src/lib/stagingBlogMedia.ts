import { supabase } from './supabase';

const project = new URL(import.meta.env.VITE_SUPABASE_URL).origin;
export const usePrivateBlogMedia = project === 'https://cwwcatlrwhbrkufeascd.supabase.co' || project === 'https://iajpmjeqgxouqltqrwgp.supabase.co';
const mediaRoot = `${project}/functions/v1/article-media/`;
const pattern = new RegExp(mediaRoot.replace(/[.*+?^\x24{}()|[\]\\]/g, '\\$&') + '(blog/[0-9a-f-]{36}\\.webp)', 'g');
const bucket = () => supabase.storage.from('article-drafts');

export async function previewBlogMedia(value: string, previews: Map<string,string>) {
  for (const [url,path] of value.matchAll(pattern)) {
    const { data,error } = await bucket().createSignedUrl(path,900);
    if (error || !data) throw new Error('Pratinjau media privat tidak tersedia.');
    previews.set(data.signedUrl,url);
    value=value.replaceAll(url,data.signedUrl);
  }
  return value;
}

export function canonicalBlogMedia(value: string, previews: ReadonlyMap<string,string>) {
  for (const [preview,url] of previews) {
    value=value.replaceAll(preview,url).replaceAll(preview.replaceAll('&','&amp;'),url);
  }
  return value;
}

export async function uploadBlogMedia(file: File, previews: Map<string,string>) {
  const path='blog/'+crypto.randomUUID()+'.webp';
  const storage=bucket();
  const {error}=await storage.upload(path,file,{contentType:'image/webp',cacheControl:'0',upsert:false});
  if (error) throw error;
  return previewBlogMedia(mediaRoot+path,previews);
}
