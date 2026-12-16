import { requireUser } from "@/lib/server/auth";
import { handle } from "@/lib/server/http";
import { canAccess, PRODUCT_PHOTO_ACCESS_AREAS, stateForUser } from "@/lib/access-control";
import { readProductPhoto, readPublicMenuPhoto, readPublicProductPhoto, readState } from "@/lib/server/store";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export function GET(request: Request) {
  return handle(() => {
    const params = new URL(request.url).searchParams;
    const productId = Number(params.get("id"));
    if (!Number.isSafeInteger(productId) || productId <= 0) return new Response(null, { status: 404 });
    const catalog = params.get("catalog");
    const menu = params.get("menu");
    if (catalog && menu) return new Response(null, { status: 404 });
    let photo: { bytes: Uint8Array; mediaType: string } | null;
    if (catalog) photo = readPublicProductPhoto(catalog, productId);
    else if (menu) {
      const menuId = Number(menu);
      if (!Number.isSafeInteger(menuId) || menuId <= 0) return new Response(null, { status: 404 });
      photo = readPublicMenuPhoto(menuId, productId);
    }
    else {
      const user = requireUser(request);
      if (!PRODUCT_PHOTO_ACCESS_AREAS.some(area => canAccess(user, area))) return new Response(null, { status: 404 });
      const state = stateForUser(readState(user.branchId || "main", user.warehouseIds?.[0]), user);
      if (!state.products.some(product => product.id === productId)) return new Response(null, { status: 404 });
      photo = readProductPhoto(productId);
    }
    if (!photo) return new Response(null, { status: 404 });
    const bytes = new ArrayBuffer(photo.bytes.byteLength);
    new Uint8Array(bytes).set(photo.bytes);
    return new Response(bytes, { headers: { "Content-Type": photo.mediaType, "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff" } });
  });
}
