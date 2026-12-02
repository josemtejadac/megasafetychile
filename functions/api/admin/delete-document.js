// Removes a product document (ficha técnica or registro ISP): clears the
// DB column and deletes the actual file from storage, mirroring
// delete-image.js — otherwise replaced/removed PDFs stay as orphaned junk
// in the bucket forever.
import { requirePermission, forbidden } from "../../_lib/staff-auth.js";
const FIELD_BY_TYPE = { ficha_tecnica: "ficha_tecnica_url", registro_isp: "registro_isp_url" };

export async function onRequestPost({ request, env }) {
  if (!(await requirePermission(request, env, "productos"))) return forbidden();

  const sbHeaders = {
    apikey: env.SUPABASE_SERVICE_ROLE_KEY,
    Authorization: `Bearer ${env.SUPABASE_SERVICE_ROLE_KEY}`,
    "Content-Type": "application/json",
  };

  const { product_id, doc_type } = await request.json().catch(() => ({}));
  const field = FIELD_BY_TYPE[doc_type];
  if (!product_id || !field) {
    return new Response(JSON.stringify({ ok: false, error: "Falta product_id o doc_type inválido" }), { status: 400 });
  }

  const productRes = await fetch(`${env.SUPABASE_URL}/rest/v1/megasafety_products?id=eq.${product_id}&select=${field}`, { headers: sbHeaders });
  const [product] = await productRes.json();
  const oldUrl = product?.[field];

  const updateRes = await fetch(`${env.SUPABASE_URL}/rest/v1/megasafety_products?id=eq.${product_id}`, {
    method: "PATCH",
    headers: sbHeaders,
    body: JSON.stringify({ [field]: null }),
  });
  if (!updateRes.ok) {
    return new Response(JSON.stringify({ ok: false, error: await updateRes.text() }), { status: 500 });
  }

  // Best-effort: also remove the file from storage. Non-fatal if it fails —
  // the DB no longer references it either way.
  if (oldUrl) {
    try {
      const path = decodeURIComponent(oldUrl.split("/megasafety-products/")[1] || "");
      if (path) {
        await fetch(`${env.SUPABASE_URL}/storage/v1/object/megasafety-products/${path}`, {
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
