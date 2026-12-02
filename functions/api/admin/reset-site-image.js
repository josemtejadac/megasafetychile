// Admin-only: reverts one site image slot back to the original static
// asset that ships with the site — clears every uploaded photo for that
// slot (and turns the carousel off, since there'd be nothing to rotate)
// and cleans up the files, in that order — same safe pattern as
// everything else touching this table.
import { requirePermission, forbidden } from "../../_lib/staff-auth.js";

export async function onRequestPost({ request, env }) {
  if (!(await requirePermission(request, env, "fotos"))) return forbidden();

  const { key } = await request.json().catch(() => ({}));
  if (!key) {
    return new Response(JSON.stringify({ ok: false, error: "Falta key" }), { status: 400 });
  }

  const sbHeaders = {
    apikey: env.SUPABASE_SERVICE_ROLE_KEY,
    Authorization: `Bearer ${env.SUPABASE_SERVICE_ROLE_KEY}`,
    "Content-Type": "application/json",
  };

  const existingRes = await fetch(
    `${env.SUPABASE_URL}/rest/v1/megasafety_site_images?key=eq.${encodeURIComponent(key)}&select=urls`,
    { headers: sbHeaders }
  );
  const [existing] = await existingRes.json();
  const oldUrls = existing?.urls || [];

  const updateRes = await fetch(`${env.SUPABASE_URL}/rest/v1/megasafety_site_images?key=eq.${encodeURIComponent(key)}`, {
    method: "PATCH",
    headers: sbHeaders,
    body: JSON.stringify({ urls: [], carousel_enabled: false, updated_at: new Date().toISOString() }),
  });
  if (!updateRes.ok) {
    return new Response(JSON.stringify({ ok: false, error: await updateRes.text() }), { status: 500 });
  }

  for (const oldUrl of oldUrls) {
    if (!oldUrl.includes("/megasafety-products/")) continue;
    try {
      const oldPath = decodeURIComponent(oldUrl.split("/megasafety-products/")[1] || "");
      if (oldPath) {
        await fetch(`${env.SUPABASE_URL}/storage/v1/object/megasafety-products/${oldPath}`, {
          method: "DELETE",
          headers: sbHeaders,
        });
      }
    } catch {
      // ignore
    }
  }

  return new Response(JSON.stringify({ ok: true }), {
    status: 200,
    headers: { "Content-Type": "application/json" },
  });
}
