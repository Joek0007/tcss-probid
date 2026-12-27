import { createClient } from 'https://esm.sh/@supabase/supabase-js@2.45.4'

const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
}
function json(status: number, obj: unknown) {
  return new Response(JSON.stringify(obj), { status, headers: { ...CORS, 'Content-Type': 'application/json' } })
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: CORS })
  if (req.method !== 'POST') return json(405, { error: 'Method not allowed' })
  try {
    const SUPABASE_URL = Deno.env.get('SUPABASE_URL')!
    const SERVICE_KEY = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!
    const ANON_KEY = Deno.env.get('SUPABASE_ANON_KEY')!
    const authHeader = req.headers.get('Authorization') || ''
    if (!authHeader) return json(401, { error: 'Not authenticated' })

    const userClient = createClient(SUPABASE_URL, ANON_KEY, { global: { headers: { Authorization: authHeader } } })
    const { data: { user }, error: uerr } = await userClient.auth.getUser()
    if (uerr || !user) return json(401, { error: 'Not authenticated' })

    const admin = createClient(SUPABASE_URL, SERVICE_KEY)

    // Only an ACTIVE OWNER may remove a login
    const { data: prof, error: perr } = await admin.from('profiles').select('role,is_active').eq('id', user.id).single()
    if (perr || !prof || prof.role !== 'owner' || prof.is_active !== true) {
      return json(403, { error: 'Only the owner may remove a login' })
    }

    const body = await req.json().catch(() => ({})) as Record<string, unknown>
    let targetId = body.user_id ? String(body.user_id) : ''
    const email = body.email ? String(body.email).trim().toLowerCase() : ''

    // Resolve by email if no id was given (used when deleting a team member)
    if (!targetId && email) {
      const { data: list } = await admin.auth.admin.listUsers({ page: 1, perPage: 1000 })
      const found = list && list.users && list.users.find((u) => String(u.email || '').toLowerCase() === email)
      if (!found) return json(200, { ok: true, removed: false, reason: 'no login for that email' })
      targetId = found.id
    }

    if (!targetId) return json(400, { error: 'Missing user_id or email' })
    if (targetId === user.id) return json(400, { error: 'You cannot remove your own login' })

    // Never delete an owner login
    const { data: tprof } = await admin.from('profiles').select('role').eq('id', targetId).single()
    if (tprof && tprof.role === 'owner') return json(403, { error: 'Cannot remove an owner login' })

    // Remove profile first (covers no-cascade setups), then the auth account
    await admin.from('profiles').delete().eq('id', targetId)
    const { error: derr } = await admin.auth.admin.deleteUser(targetId)
    if (derr) return json(400, { error: derr.message })

    return json(200, { ok: true, removed: true })
  } catch (e) {
    return json(500, { error: String((e as Error)?.message || e) })
  }
})

