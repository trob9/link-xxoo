import { NextResponse, type NextRequest } from "next/server";
import { auth } from "@/auth";
import { prisma } from "@/lib/prisma";
import { secretBoxConfigured } from "@/lib/secret-box";
import { getProvider } from "@/lib/platforms/registry";
import { STATE_COOKIE, verifyState } from "@/lib/platforms/oauth-state";
import { redirectUri } from "@/lib/platforms/redirect-uri";
import { saveConnection, syncConnection } from "@/lib/platforms/service";
import { PlatformError } from "@/lib/platforms/types";
import { revalidatePath } from "next/cache";

// OAuth return leg. Order matters: signed-in owner -> state/CSRF check ->
// code exchange -> store sealed tokens -> first sync. The state cookie is
// always cleared, and nothing from the platform's response is echoed back.

export const dynamic = "force-dynamic";

function back(req: NextRequest, status: string) {
  const base = process.env.AUTH_URL ?? req.nextUrl.origin;
  const res = NextResponse.redirect(new URL(`/dashboard/media-kit?platform=${status}`, base), 303);
  res.cookies.set(STATE_COOKIE, "", { path: "/api/platforms", maxAge: 0 });
  return res;
}

export async function GET(req: NextRequest, { params }: { params: Promise<{ provider: string }> }) {
  const provider = getProvider((await params).provider);
  if (!provider) return new NextResponse("Not found", { status: 404 });

  const session = await auth();
  if (!session?.user?.id) {
    const base = process.env.AUTH_URL ?? req.nextUrl.origin;
    return NextResponse.redirect(new URL("/login", base), 303);
  }
  const profile = await prisma.profile.findUnique({
    where: { userId: session.user.id },
    select: { id: true, username: true },
  });
  if (!profile) return back(req, "error");

  const secret = process.env.AUTH_SECRET;
  const q = req.nextUrl.searchParams;
  const ok =
    secret &&
    verifyState({
      secret,
      provider: provider.id,
      profileId: profile.id,
      cookie: req.cookies.get(STATE_COOKIE)?.value,
      state: q.get("state"),
    });
  if (!ok) return back(req, "state");
  if (q.get("error") || !q.get("code")) return back(req, "denied");
  if (!provider.configured() || !secretBoxConfigured()) return back(req, "unavailable");

  try {
    const tokens = await provider.exchangeCode({
      code: q.get("code") as string,
      redirectUri: redirectUri(provider.id),
    });
    await saveConnection({ profileId: profile.id, provider: provider.id, tokens, handle: null });
  } catch (e) {
    if (!(e instanceof PlatformError)) console.error("platform connect failed", provider.id);
    return back(req, "error");
  }

  const row = await prisma.platformConnection.findUnique({
    where: { profileId_provider: { profileId: profile.id, provider: provider.id } },
    select: { id: true },
  });
  if (row) await syncConnection(row.id); // failure is shown on the card, connection stays
  revalidatePath("/dashboard/media-kit");
  revalidatePath(`/${profile.username}/media-kit`);
  revalidatePath(`/${profile.username}`);
  return back(req, `connected-${provider.id}`);
}
