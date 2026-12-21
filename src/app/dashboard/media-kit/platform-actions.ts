"use server";

import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { prisma } from "@/lib/prisma";
import { requireProfile } from "@/lib/session";
import { secretBoxConfigured } from "@/lib/secret-box";
import { getProvider } from "@/lib/platforms/registry";
import { issueState, STATE_COOKIE, STATE_TTL_MS } from "@/lib/platforms/oauth-state";
import { disconnectOwned, syncOwned } from "@/lib/platforms/service";
import { redirectUri } from "@/lib/platforms/redirect-uri";

export type PlatformActionState = { ok?: boolean; error?: string };

// Every action takes the profile from the session, never from the form, and
// only a provider id that exists in the registry is accepted.

function providerFrom(formData: FormData) {
  return getProvider(String(formData.get("provider") ?? ""));
}

export async function connectPlatform(
  _prev: PlatformActionState,
  formData: FormData,
): Promise<PlatformActionState> {
  const { profile } = await requireProfile();
  const provider = providerFrom(formData);
  if (!provider) return { error: "Unknown platform." };
  if (!provider.configured() || !secretBoxConfigured()) {
    return { error: `${provider.name} isn't available yet.` };
  }
  const secret = process.env.AUTH_SECRET;
  if (!secret) return { error: `${provider.name} isn't available yet.` };

  const { state, cookie } = issueState({ secret, provider: provider.id, profileId: profile.id });
  const jar = await cookies();
  jar.set(STATE_COOKIE, cookie, {
    httpOnly: true,
    secure: (process.env.AUTH_URL ?? "").startsWith("https"),
    sameSite: "lax", // must survive the top-level redirect back from the platform
    path: "/api/platforms",
    maxAge: STATE_TTL_MS / 1000,
  });
  redirect(provider.authorizeUrl({ redirectUri: redirectUri(provider.id), state }));
}

export async function syncPlatform(
  _prev: PlatformActionState,
  formData: FormData,
): Promise<PlatformActionState> {
  const { profile } = await requireProfile();
  const provider = providerFrom(formData);
  if (!provider) return { error: "Unknown platform." };
  const r = await syncOwned(profile.id, provider.id);
  revalidateAll(profile.username);
  return r.ok ? { ok: true } : { error: r.error };
}

export async function disconnectPlatform(
  _prev: PlatformActionState,
  formData: FormData,
): Promise<PlatformActionState> {
  const { profile } = await requireProfile();
  const provider = providerFrom(formData);
  if (!provider) return { error: "Unknown platform." };
  await disconnectOwned(profile.id, provider.id);
  revalidateAll(profile.username);
  return { ok: true };
}

export async function setPlatformVisibility(
  _prev: PlatformActionState,
  formData: FormData,
): Promise<PlatformActionState> {
  const { profile } = await requireProfile();
  const provider = providerFrom(formData);
  if (!provider) return { error: "Unknown platform." };
  await prisma.platformConnection.updateMany({
    where: { profileId: profile.id, provider: provider.id },
    data: { showPublic: formData.get("showPublic") === "on" },
  });
  revalidateAll(profile.username);
  return { ok: true };
}

function revalidateAll(username: string) {
  revalidatePath("/dashboard/media-kit");
  revalidatePath(`/${username}/media-kit`);
  revalidatePath(`/${username}`);
}
