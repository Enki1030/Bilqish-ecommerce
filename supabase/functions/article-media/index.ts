const allowedProjects = new Set([
  'https://cwwcatlrwhbrkufeascd.supabase.co',
  'https://iajpmjeqgxouqltqrwgp.supabase.co',
]);
const headers = { 'Cache-Control':'no-store', 'X-Content-Type-Options':'nosniff' };

Deno.serve(async request => {
  if (request.method !== 'GET') return new Response(null,{status:405,headers:{...headers,Allow:'GET'}});
  const key = Deno.env.get('SUPABASE_ANON_KEY');
  const service = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');
  const project = Deno.env.get('SUPABASE_URL');
  if (!project || !allowedProjects.has(project) || !key || !service) return new Response(null,{status:503,headers});
  const path = new URL(request.url).pathname.match(/\/article-media\/(blog\/[0-9a-f-]{36}\.webp)$/)?.[1];
  if (!path) return new Response(null,{status:404,headers});
  try {
    const reference = await fetch(project+'/rest/v1/rpc/is_published_article_media',{
      method:'POST',headers:{apikey:key,Authorization:'Bearer '+key,'Content-Type':'application/json'},
      body:JSON.stringify({object_path:path,project_origin:project}),redirect:'error',signal:AbortSignal.timeout(5000),
    });
    if (!reference.ok) return new Response(null,{status:503,headers});
    if (await reference.json() !== true) return new Response(null,{status:404,headers});
    const asset = await fetch(project+'/storage/v1/object/authenticated/article-drafts/'+path,{
      headers:{apikey:service,Authorization:'Bearer '+service,'Cache-Control':'no-cache'},
      redirect:'error',signal:AbortSignal.timeout(5000),
    });
    if (!asset.ok) {
      await asset.body?.cancel();
      return new Response(null,{status:asset.status>=500 ? 503 : 404,headers});
    }
    if (asset.headers.get('Content-Type')?.split(';')[0]!=='image/webp') {
      await asset.body?.cancel();
      return new Response(null,{status:404,headers});
    }
    return new Response(asset.body,{headers:{...headers,'Content-Type':'image/webp'}});
  } catch {
    return new Response(null,{status:503,headers});
  }
});
