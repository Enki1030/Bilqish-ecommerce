import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { createHash, randomUUID } from 'node:crypto';
import { mkdtempSync, readFileSync, rmdirSync, unlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createClient } from '@supabase/supabase-js';

const legacy = 'https://bhglsmwwjudxsgjmdkvy.supabase.co';
const ref = process.argv.includes('--apply-ballqish-project') ? 'iajpmjeqgxouqltqrwgp' : 'cwwcatlrwhbrkufeascd';
const staging = `https://${ref}.supabase.co`;
const bucket = 'article-drafts';
const media = `${staging}/functions/v1/article-media/`;
const columns = 'id,slug,title,content,excerpt,cover_image,category,author_name,meta_title,meta_description,tags,featured_product_ids,read_time_minutes,views_count,status,published_at,created_at,updated_at';
const hash = value => createHash('sha256').update(value).digest('hex');
const imageTags = /<img\b[^>]*?\ssrc\s*=\s*(["'])(.*?)\1/gi;
const legacyPath = '/storage/v1/object/public/product-image/';
const attachment = process.argv[2];
assert.ok(attachment, 'Supply the local Markdown export path');

function readArticle(cell) {
  try {
    return JSON.parse(cell);
  } catch {
    // The copied Markdown doubled the JSON backslash before HTML attribute quotes.
    assert.ok(/\\{2}"/.test(cell), 'Unexpected Markdown escaping');
    return JSON.parse(cell.replace(/(?<!\\)\\{2}"/g, '\\"'));
  }
}

function check(result, label) {
  if (result.error) throw new Error(`${label} failed (${result.error.code ?? result.error.status ?? 'unknown'})`);
  return result.data;
}

function assertSame(actual, expected, label) {
  if (actual !== expected) throw new Error(label);
}

async function download(url) {
  const response = await fetch(url, { redirect: 'error', signal: AbortSignal.timeout(20000) });
  assert.ok(response.ok, `Image download failed (${response.status})`);
  const data = Buffer.from(await response.arrayBuffer());
  assert.ok(data.length >= 12 && data.toString('ascii', 0, 4) === 'RIFF' && data.toString('ascii', 8, 12) === 'WEBP', 'Unexpected image format');
  return data;
}

const articles = readFileSync(attachment, 'utf8').split(/\r?\n/)
  .map(line => line.match(/^\s*\|\s*(\{.*\})\s*\|\s*$/)?.[1]).filter(Boolean).map(readArticle);
const assets = new Map();
assert.equal(articles.length, 11);
assert.equal(new Set(articles.map(article => article.id)).size, 11);
assert.equal(new Set(articles.map(article => article.slug)).size, 11);
assert.equal(articles.filter(article => article.status === 'Published').length, 4);
assert.equal(articles.filter(article => article.status === 'Draft').length, 7);

for (const article of articles) {
  assert.ok(Object.keys(article).every(key => columns.split(',').includes(key)), 'Unexpected article field');
  assert.ok(/^[\da-f-]{36}$/.test(article.id) && article.slug && article.title && article.cover_image, 'Article identity incomplete');
  assert.ok(typeof article.content === 'string' && !article.featured_product_ids?.length, 'Unexpected article relation or content');
  assert.ok(!article.meta_title && !article.meta_description, 'Unexpected source SEO data');
  if (article.status === 'Published') assert.ok(Date.parse(article.published_at) <= Date.now(), 'Invalid public publication date');
  const inline = [...article.content.matchAll(imageTags)].map(match => match[2]);
  assert.equal(inline.length, [...article.content.matchAll(/<img\b/gi)].length, 'Unmapped inline image');
  for (const value of [article.cover_image, ...inline]) {
    const url = new URL(value);
    assert.ok(url.origin === legacy && url.pathname.startsWith(legacyPath) && !url.search && !url.hash, 'Unexpected legacy media URL');
    const asset = assets.get(value) ?? { path: `blog/${randomUUID()}.webp`, isPublic: false };
    asset.isPublic ||= article.status === 'Published';
    assets.set(value, asset);
  }
}
assert.equal(assets.size, 15);
console.log(JSON.stringify({ articles: 11, published: 4, drafts: 7, assets: 15,
  publicAssets: [...assets.values()].filter(asset => asset.isPublic).length }));
if (!process.argv.includes('--apply-staging') && !process.argv.includes('--apply-ballqish-project')) process.exit(0);

const apply = process.env.BALLQISH_STAGING_SERVICE_ROLE_KEY;
const publicKey = process.env.BALLQISH_STAGING_PUBLISHABLE_KEY;
const cli = process.env.BALLQISH_STAGING_CLI;
assert.ok(apply && publicKey && cli, 'Scoped staging runner environment is required');
if (ref === 'iajpmjeqgxouqltqrwgp') assert.equal(process.env.BALLQISH_BLOG_APPROVED_TARGET,ref);
const options = { auth: { autoRefreshToken: false, persistSession: false } };
const service = createClient(staging, apply, options);
const anon = createClient(staging, publicKey, options);
const admin = createClient(staging, publicKey, options);
const storage = service.storage.from(bucket);
const stagedPaths = [];
const ids = articles.map(article => article.id);
const uuid = randomUUID();
const adminEmail = `fixture-blog-${uuid}@ballqish.example`;
const adminPassword = randomUUID() + randomUUID();
let adminId;
let granted = false;
let insertStarted = false;
let passed = false;

function sql(statement) {
  try {
    execFileSync(cli, ['db', 'query', `--remote=${ref}`, '--yes', statement], { stdio: 'pipe' });
  } catch {
    throw new Error('Scoped staging SQL failed');
  }
}

function insertArchivedArticles(rows) {
  const data = Buffer.from(JSON.stringify(rows)).toString('base64');
  const directory = mkdtempSync(join(tmpdir(), 'ballqish-blog-rehearsal-'));
  const source = join(directory, 'scoped-import.sql');
  try {
    // One staging transaction preserves the original public dates while restoring the publication trigger before commit.
    writeFileSync(source, `do $rehearsal$
begin
  lock table public.articles in access exclusive mode;
  if exists (select from public.articles) then raise exception 'Staging articles already exist'; end if;
  alter table public.articles disable trigger articles_publication_time;
  insert into public.articles (${columns})
    select ${columns} from jsonb_populate_recordset(null::public.articles, convert_from(decode('${data}', 'base64'), 'UTF8')::jsonb);
  alter table public.articles enable trigger articles_publication_time;
end
$rehearsal$;`, { mode: 0o600 });
    try {
      execFileSync(cli, ['db', 'query', `--remote=${ref}`, '--yes', '--file', source], { stdio: 'pipe' });
    } catch {
      throw new Error('Staging article snapshot insert failed');
    }
  } finally {
    try { unlinkSync(source); } finally { rmdirSync(directory); }
  }
}

assert.equal(check(await service.storage.getBucket(bucket), 'Read staging bucket').public, false);
for (const [url, asset] of assets) {
  asset.data = await download(url);
  asset.checksum = hash(asset.data);
}
console.log('PASS 15 legacy image downloads and WebP format checks');

try {
  const { user } = check(await service.auth.admin.createUser({ email: adminEmail, password: adminPassword, email_confirm: true }), 'Create temporary staging admin');
  adminId = user.id;
  sql(`insert into public.admin_emails (email) values ('${adminEmail}')`);
  granted = true;
  check(await admin.auth.signInWithPassword({ email: adminEmail, password: adminPassword }), 'Sign in as temporary staging admin');
  assert.equal(check(await admin.from('articles').select('id').limit(1), 'Read staging baseline as admin').length, 0, 'Staging articles already exist');

  for (const asset of assets.values()) {
    stagedPaths.push(asset.path);
    check(await storage.upload(asset.path, asset.data, { contentType: 'image/webp', cacheControl: '0', upsert: false }), 'Upload private staging asset');
    const stored = check(await storage.download(asset.path), 'Read back private staging asset');
    assertSame(hash(Buffer.from(await stored.arrayBuffer())), asset.checksum, 'Staging object checksum mismatch');
  }
  const staged = articles.map(article => ({ ...article,
    published_at: article.status === 'Draft' ? null : article.published_at,
    cover_image: media + assets.get(article.cover_image).path,
    content: article.content.replace(imageTags, (tag, quote, value) => tag.replace(/\ssrc\s*=\s*(["'])(.*?)\1/i, ` src="${media + assets.get(value).path}"`)),
  }));
  insertArchivedArticles(staged);
  insertStarted = true;

  const privateRows = check(await admin.from('articles').select(columns).in('id', ids), 'Read all articles as admin');
  const publicRows = check(await anon.from('articles').select('id').in('id', ids), 'Read articles anonymously');
  assert.equal(privateRows.length, 11);
  assert.deepEqual(publicRows.map(row => row.id).sort(), staged.filter(row => row.status === 'Published').map(row => row.id).sort());

  for (const row of privateRows) {
    const expected = staged.find(article => article.id === row.id);
    for (const key of Object.keys(expected)) {
      const normalize = value => key.endsWith('_at') && value ? new Date(value).toISOString() : value;
      assertSame(hash(JSON.stringify(normalize(row[key]))), hash(JSON.stringify(normalize(expected[key]))), `Article field mismatch (${key})`);
    }
  }
  for (const asset of assets.values()) {
    const response = await fetch(media + asset.path, { redirect: 'error', signal: AbortSignal.timeout(15000) });
    assert.equal(response.status, asset.isPublic ? 200 : 404, 'Incorrect anonymous media visibility');
    if (asset.isPublic) assertSame(hash(Buffer.from(await response.arrayBuffer())), asset.checksum, 'Public image checksum mismatch');
    else {
      await response.body?.cancel();
      const signed = check(await admin.storage.from(bucket).createSignedUrl(asset.path, 60), 'Create temporary admin preview');
      assertSame(hash(await download(signed.signedUrl)), asset.checksum, 'Admin image checksum mismatch');
    }
  }
  passed = true;
  console.log('PASS 11 article records, public and admin visibility, and 15 media checksums');
} finally {
  const cleanupErrors = [];
  async function cleanup(action) {
    try { await action(); } catch { cleanupErrors.push(true); }
  }
  if (!passed) {
    if (insertStarted) await cleanup(() => sql(`delete from public.articles where id in (${ids.map(id => `'${id}'`).join(',')})`));
    if (stagedPaths.length) await cleanup(async () => check(await storage.remove(stagedPaths), 'Rollback staging media'));
  }
  if (granted) await cleanup(() => sql(`delete from public.admin_emails where email='${adminEmail}'`));
  if (adminId) await cleanup(async () => check(await service.auth.admin.deleteUser(adminId), 'Remove temporary staging admin'));
  if (cleanupErrors.length) throw new Error('Staging cleanup needs verification');
}
