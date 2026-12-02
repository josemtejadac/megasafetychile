const SUPABASE_ANON_KEY = "sb_publishable_BtphNzcv_YrDNwRul86J0g_DiCGznE1";

// Returns the caller's auth user when they're an active admin, or an active
// worker an admin gave this permission to (mirrors private.megasafety_can).
export async function requirePermission(request, env, permission) {
  const token = (request.headers.get("Authorization") || "").replace(/^Bearer\s+/i, "");
  if (!token) return null;

  const userRes = await fetch(`${env.SUPABASE_URL}/auth/v1/user`, {
    headers: { apikey: SUPABASE_ANON_KEY, Authorization: `Bearer ${token}` },
  });
  if (!userRes.ok) return null;
  const user = await userRes.json();

  const res = await fetch(
    `${env.SUPABASE_URL}/rest/v1/megasafety_admins?user_id=eq.${user.id}&active=eq.true&select=role,permissions`,
    { headers: { apikey: env.SUPABASE_SERVICE_ROLE_KEY, Authorization: `Bearer ${env.SUPABASE_SERVICE_ROLE_KEY}` } }
  );
  const rows = await res.json();
  if (!Array.isArray(rows) || !rows.length) return null;
  const [staff] = rows;
  return staff.role === "admin" || (staff.permissions || []).includes(permission) ? user : null;
}

export function forbidden() {
  return new Response(JSON.stringify({ ok: false, error: "No tienes permiso para hacer esto. Pídeselo a la administradora." }), {
    status: 403,
    headers: { "Content-Type": "application/json" },
  });
}
