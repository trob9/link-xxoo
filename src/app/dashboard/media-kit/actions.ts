"use server";

import { revalidatePath } from "next/cache";
import { prisma } from "@/lib/prisma";
import { requireProfile } from "@/lib/session";
import { parseMediaKitForm, serializeMediaKit } from "@/lib/media-kit";

export type MediaKitFormState = { ok?: boolean; error?: string };

// Saves the whole form at once: the editor always submits every field, so a
// blank field means "clear it", not "leave it alone". Only this profile's own
// row can be reached — the profile comes from the session, never the form.
export async function saveMediaKit(
  _prev: MediaKitFormState,
  formData: FormData,
): Promise<MediaKitFormState> {
  const { profile } = await requireProfile();

  const parsed = parseMediaKitForm((key) => String(formData.get(key) ?? ""));
  if (!parsed.ok) return { error: parsed.error };

  const data = serializeMediaKit(parsed.value);
  await prisma.mediaKit.upsert({
    where: { profileId: profile.id },
    create: { profileId: profile.id, ...data },
    update: data,
  });

  revalidatePath("/dashboard/media-kit");
  revalidatePath(`/${profile.username}/media-kit`);
  revalidatePath(`/${profile.username}`); // the "Media kit" button appears/disappears
  return { ok: true };
}
