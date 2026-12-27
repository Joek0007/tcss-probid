import { createClient } from 'jsr:@supabase/supabase-js@2';

// Nightly copy of the photo buckets into the private storage-backups bucket (cron job daily-storage-backup).
// r679 security: caller = the cron job only. It sends x-backup-secret from the vault; the secret is checked in the
// database (backup_storage_secret_ok, server-only). Before r679 anyone holding the app's public key could start a run.
const SUPABASE_URL = Deno.env.get('SUPABASE_URL')!;
const SERVICE_KEY = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!;
const SOURCE_BUCKETS = ['job-photos', 'tool-photos'];
const BACKUP_BUCKET = 'storage-backups';
const KEEP_DAYS = 30; // keep the newest 30 dated snapshots; older ones are pruned

async function listAll(sb: any, bucket: string, prefix = ''): Promise<string[]> {
  let out: string[] = [];
  const { data, error } = await sb.storage.from(bucket).list(prefix, { limit: 1000, sortBy: { column: 'name', order: 'asc' } });
  if (error) throw new Error(`list ${bucket}/${prefix}: ${error.message}`);
  for (const item of data || []) {
    const path = prefix ? `${prefix}/${item.name}` : item.name;
    if (item.id === null) {
      out = out.concat(await listAll(sb, bucket, path)); // folder -> recurse
    } else {
      out.push(path);
    }
  }
  return out;
}

Deno.serve(async (req: Request) => {
  try {
    const sb = createClient(SUPABASE_URL, SERVICE_KEY);
    const given = req.headers.get('x-backup-secret') || '';
    const { data: ok } = await sb.rpc('backup_storage_secret_ok', { p: given });
    if (ok !== true) return new Response(JSON.stringify({ ok: false, error: 'not allowed' }), { status: 403, headers: { 'Content-Type': 'application/json' } });

    await sb.storage.createBucket(BACKUP_BUCKET, { public: false }).catch(() => {});
    const date = new Date().toISOString().slice(0, 10);
    let copied = 0, bytes = 0, pruned = 0;
    const errors: string[] = [];
    for (const bucket of SOURCE_BUCKETS) {
      let paths: string[] = [];
      try { paths = await listAll(sb, bucket); } catch (e) { errors.push(String((e as any)?.message || e)); continue; }
      for (const p of paths) {
        const dl = await sb.storage.from(bucket).download(p);
        if (dl.error || !dl.data) { errors.push(`dl ${bucket}/${p}: ${dl.error?.message || 'no data'}`); continue; }
        const dest = `${date}/${bucket}/${p}`;
        const up = await sb.storage.from(BACKUP_BUCKET).upload(dest, dl.data, { upsert: true, contentType: dl.data.type || 'application/octet-stream' });
        if (up.error) { errors.push(`up ${dest}: ${up.error.message}`); continue; }
        copied++; bytes += dl.data.size || 0;
      }
    }
    // retention: keep only the newest KEEP_DAYS dated snapshots in the backup bucket
    try {
      const { data: roots } = await sb.storage.from(BACKUP_BUCKET).list('', { limit: 1000, sortBy: { column: 'name', order: 'asc' } });
      const days = (roots || []).filter((f: any) => f.id === null && /^\d{4}-\d{2}-\d{2}$/.test(f.name)).map((f: any) => f.name).sort();
      const drop = days.slice(0, Math.max(0, days.length - KEEP_DAYS));
      for (const d of drop) {
        const objs = await listAll(sb, BACKUP_BUCKET, d);
        if (objs.length) { const rm = await sb.storage.from(BACKUP_BUCKET).remove(objs); if (!rm.error) pruned += objs.length; }
      }
    } catch (e) { errors.push('prune: ' + String((e as any)?.message || e)); }
    return new Response(JSON.stringify({ ok: errors.length === 0, date, copied, bytes, pruned, errors }), { headers: { 'Content-Type': 'application/json' } });
  } catch (e) {
    return new Response(JSON.stringify({ ok: false, error: String((e as any)?.message || e) }), { status: 500, headers: { 'Content-Type': 'application/json' } });
  }
});
