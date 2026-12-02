// Admin-only: permanently deletes a quote and its items.
import { requirePermission, forbidden } from "../../_lib/staff-auth.js";

const sbHeaders = (env, extra = {}) => ({
  apikey: env.SUPABASE_SERVICE_ROLE_KEY,
  Authorization: `Bearer ${env.SUPABASE_SERVICE_ROLE_KEY}`,
  "Content-Type": "application/json",
  ...extra,
});

export async function onRequestPost({ request, env }) {
  if (!(await requirePermission(request, env, "eliminar_cotizaciones"))) return forbidden();

  const { quote_id } = await request.json().catch(() => ({}));
  if (!quote_id) {
    return new Response(JSON.stringify({ ok: false, error: "Falta quote_id" }), { status: 400 });
  }

  await fetch(`${env.SUPABASE_URL}/rest/v1/megasafety_b2b_quote_items?quote_id=eq.${quote_id}`, {
    method: "DELETE",
    headers: sbHeaders(env),
  });
  await fetch(`${env.SUPABASE_URL}/rest/v1/megasafety_quote_events?quote_id=eq.${quote_id}`, {
    method: "DELETE",
    headers: sbHeaders(env),
  });
  const res = await fetch(`${env.SUPABASE_URL}/rest/v1/megasafety_b2b_quotes?id=eq.${quote_id}`, {
    method: "DELETE",
    headers: sbHeaders(env),
  });
  if (!res.ok) {
    return new Response(JSON.stringify({ ok: false, error: await res.text() }), { status: 500 });
  }

  return new Response(JSON.stringify({ ok: true }), { status: 200, headers: { "Content-Type": "application/json" } });
}
