import { prisma } from "@/lib/prisma";

// [version] is only a cache-buster (the brand's updatedAt), exactly like the
// avatar route: the URL changes when the logo does, so it can be cached for
// good. Not used for lookup.
export async function GET(
  _request: Request,
  { params }: { params: Promise<{ id: string; version: string }> },
) {
  const { id } = await params;

  const brand = await prisma.brand.findUnique({
    where: { id },
    select: { logoImage: true },
  });

  if (!brand?.logoImage) return new Response(null, { status: 404 });

  return new Response(new Uint8Array(brand.logoImage), {
    headers: {
      "Content-Type": "image/webp",
      "Cache-Control": "public, max-age=31536000, immutable",
      "X-Content-Type-Options": "nosniff",
    },
  });
}
