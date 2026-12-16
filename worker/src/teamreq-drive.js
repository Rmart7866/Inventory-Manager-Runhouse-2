// "From Drive" on the team stores staff page (owner, 2026-11-24).
//
// The team logo folder is private Google Drive, so the Worker cannot read it
// itself. tools/team-drive-picker.gs runs as a web app INSIDE the Google
// account that can see the folder, read only and scoped to that one folder,
// and this route is the only thing that calls it: staff (write secret) ->
// here -> the script, with DRIVE_KEY. The key never reaches the browser.
//
// GET /team-requests/drive?action=list[&folder=<id>]
//                          ?action=search&q=<words>
//                          ?action=thumb&id=<file id>
//                          ?action=file&id=<file id>
// Each answers the script's JSON unchanged: a file arrives as base64, which
// the page turns into a File and uploads through the normal logo route.

const ACTIONS = new Set(['list', 'search', 'thumb', 'file']);
// Measured 2026-11-24: a search through the script took 4 to 17 s and each
// thumbnail 2 to 6 s, so answers are kept in the Worker's cache: a search or
// a folder for 10 minutes (a new logo shows up within that), a file or its
// preview for a day (a logo's file id changes when it is replaced).
const KEEP = { search: 600, list: 600, thumb: 86400, file: 86400 };
const ID_RE = /^[A-Za-z0-9_-]{10,80}$/;

export async function handleDrive(request, env) {
  if (!env.DRIVE_SCRIPT_URL || !env.DRIVE_KEY) {
    return { status: 503, body: { error: 'The Drive picker is not set up yet: the Worker needs DRIVE_SCRIPT_URL and DRIVE_KEY.' } };
  }
  const url = new URL(request.url);
  const action = url.searchParams.get('action') || 'list';
  if (!ACTIONS.has(action)) return { status: 400, body: { error: 'Unknown action' } };
  const p = new URLSearchParams({ action, key: env.DRIVE_KEY });
  if (action === 'list') {
    const folder = url.searchParams.get('folder');
    if (folder) { if (!ID_RE.test(folder)) return { status: 400, body: { error: 'Bad folder id' } }; p.set('folder', folder); }
  } else if (action === 'search') {
    const q = String(url.searchParams.get('q') || '').trim().slice(0, 60);
    if (q.length < 2) return { status: 400, body: { error: 'Type at least two letters' } };
    p.set('q', q);
  } else {
    const id = url.searchParams.get('id') || '';
    if (!ID_RE.test(id)) return { status: 400, body: { error: 'Bad file id' } };
    p.set('id', id);
  }
  const out = await callScript(env, action, p, url.searchParams.get('fresh') === '1');
  return out.error ? { status: out.status, body: { error: out.error } } : { body: out.j };
}


// One call to the script, through the Worker's cache. p carries the action's
// own parameters; the key is added here and left out of the cache key, so it
// is never stored anywhere. Answers { j } or { status, error }.
async function callScript(env, action, p, fresh) {
  p = new URLSearchParams(p); p.set('action', action); p.delete('key');
  const cacheKey = new Request('https://team-drive.cache/' + action + '?' + p.toString());
  p.set('key', env.DRIVE_KEY);
  const cache = typeof caches !== 'undefined' ? caches.default : null;
  if (cache && !fresh) {
    const hit = await cache.match(cacheKey);
    if (hit) { try { return { j: await hit.json() }; } catch { /* a broken entry is fetched again */ } }
  }
  let res;
  try {
    // Apps Script answers with a redirect to googleusercontent.com; fetch follows it.
    res = await fetch(env.DRIVE_SCRIPT_URL + '?' + p.toString(), { redirect: 'follow' });
  } catch (e) {
    return { status: 502, error: 'Could not reach the Drive script: ' + String(e.message || e).slice(0, 120) };
  }
  const text = await res.text();
  let j;
  try { j = JSON.parse(text); } catch {
    // A Google sign-in page instead of JSON means the deployment is not "Anyone".
    return { status: 502, error: 'The Drive script did not answer with data (HTTP ' + res.status + '). Check it is deployed as a web app with access "Anyone".' };
  }
  if (j && j.error) {
    return j.error === 'not allowed'
      ? { status: 502, error: 'The Drive script refused the Worker key: DRIVE_KEY differs from the script property.' }
      : { status: 400, error: j.error };
  }
  if (cache) {
    await cache.put(cacheKey, new Response(JSON.stringify(j), { headers: { 'Content-Type': 'application/json', 'Cache-Control': 'max-age=' + KEEP[action] } }));
  }
  return { j };
}

// ---------------------------------------------------------------------------
// THE CUSTOMER BUILDER, EXISTING STORES ONLY (owner, 2026-12-16).
//
// "Add to my existing store" already loads a store's logos from the prepared
// list. For a store not on that list, the builder asks here, and gets the
// logos in OUR team logo folder whose names match the store's name.
//
// The builder is public, so this is deliberately narrow. It takes a store
// HANDLE, never words: the name searched is the collection's own title, read
// from Shopify, so nobody can type a search and browse the folder. Only image
// files come back (what the builder can draw), at most 12, and a file or its
// preview is served only if it is in THAT store's results. Logos on a store
// are on its public pages anyway; the folder as a whole is not.
//
// GET /team-requests/drive/public?store=<handle>                 { store, files:[{id,name}] }
// GET /team-requests/drive/public?store=<handle>&id=<id>&kind=thumb   the preview, as an image
// GET /team-requests/drive/public?store=<handle>&id=<id>&kind=file    the logo itself, as an image
const HANDLE_RE = /^[a-z0-9][a-z0-9-]{0,199}$/;
const IMAGE_MIME = /^image\/(png|jpeg|svg\+xml|webp)$/;
// Words in a store's title that say nothing about which team it is.
const GENERIC = new Set(['team', 'teams', 'store', 'stores', 'shop', 'the', 'and', 'of', 'official', 'apparel', 'gear', 'merch', 'merchandise', 'spirit', 'wear', 'collection', 'online']);

// The words searched for a store title: the distinctive ones, all of them,
// then the two longest, never just one (a lone "walpole" matches every
// Walpole team). Pure, so the test can pin it.
export function storeSearches(title) {
  const words = String(title || '').toLowerCase().normalize('NFKD').replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9 ]+/g, ' ').split(/\s+/).filter((w) => w.length >= 2 && !GENERIC.has(w));
  const uniq = [...new Set(words)];
  if (uniq.length < 2) return uniq.length && uniq[0].length >= 5 ? [uniq[0]] : [];
  const out = [uniq.join(' ')];
  const two = uniq.slice().sort((a, b) => b.length - a.length).slice(0, 2).join(' ');
  if (uniq.length > 2) out.push(two);
  return out;
}

async function storeTitle(env, handle) {
  const cache = typeof caches !== 'undefined' ? caches.default : null;
  const key = new Request('https://team-drive.cache/store-title?h=' + encodeURIComponent(handle));
  if (cache) { const hit = await cache.match(key); if (hit) return (await hit.json()).title; }
  const { createShopifyClient } = await import('./shopify.js');
  const body = await createShopifyClient(env).graphql('query($h:String!){ collectionByHandle(handle:$h){ title } }', { h: handle });
  const title = (body.data && body.data.collectionByHandle && body.data.collectionByHandle.title) || null;
  if (cache) await cache.put(key, new Response(JSON.stringify({ title }), { headers: { 'Content-Type': 'application/json', 'Cache-Control': 'max-age=86400' } }));
  return title;
}

async function storeFiles(env, title) {
  for (const q of storeSearches(title)) {
    const r = await callScript(env, 'search', { q });
    if (r.error) return r;
    const files = (r.j.files || []).filter((f) => IMAGE_MIME.test(f.mime || '')).slice(0, 12).map((f) => ({ id: f.id, name: f.name }));
    if (files.length) return { files };
  }
  return { files: [] };
}

export async function handleDrivePublic(request, env, cors) {
  const H = { ...cors, 'Access-Control-Allow-Methods': 'GET, OPTIONS' };
  const json = (o, status = 200) => new Response(JSON.stringify(o), { status, headers: { 'Content-Type': 'application/json; charset=utf-8', ...H } });
  if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers: H });
  if (request.method !== 'GET') return json({ error: 'GET only' }, 405);
  // Only the storefront may ask, the same allowlist as the intake.
  if (!H['Access-Control-Allow-Origin']) return json({ error: 'Not allowed from here' }, 403);
  if (!env.DRIVE_SCRIPT_URL || !env.DRIVE_KEY) return json({ files: [] });
  const url = new URL(request.url);
  const handle = String(url.searchParams.get('store') || '');
  if (!HANDLE_RE.test(handle)) return json({ error: 'Bad store' }, 400);
  let title;
  try { title = await storeTitle(env, handle); } catch { return json({ error: 'Could not read the store' }, 502); }
  if (!title) return json({ error: 'No such store' }, 404);
  const found = await storeFiles(env, title);
  if (found.error) return json({ files: [], error: 'Our logo files could not be read just now' }, 502);
  const id = url.searchParams.get('id');
  if (!id) return json({ store: title, files: found.files });
  if (!ID_RE.test(id) || !found.files.some((f) => f.id === id)) return json({ error: 'Not one of this store\'s logos' }, 404);
  const kind = url.searchParams.get('kind') === 'thumb' ? 'thumb' : 'file';
  const r = await callScript(env, kind, { id });
  if (r.error || !r.j || !r.j.data) return json({ error: r.error || 'No preview' }, r.status || 404);
  const mime = r.j.mime || 'image/png';
  if (!IMAGE_MIME.test(mime)) return json({ error: 'Not an image' }, 415);
  const bin = Uint8Array.from(atob(r.j.data), (c) => c.charCodeAt(0));
  return new Response(bin, { headers: { 'Content-Type': mime, 'Cache-Control': 'public, max-age=3600', ...H } });
}
