"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { requireProfile } from "@/lib/session";
import { nullIfBlank } from "@/lib/forms";
import { normalizeUrlInput } from "@/lib/url-normalize";
import {
  AVATAR_MAX_UPLOAD_BYTES,
  isSafeRasterImage,
} from "@/lib/avatar";
import { processBrandLogo } from "@/lib/brand-logo";

export type BrandFormState = { ok?: boolean; error?: string };

const MAX_BRANDS = 200;

// Same rule as Link.url: the optional brand link ends up as a real <a href>
// on a public page, so only http(s) may get through (no javascript: URLs).
const brandSchema = z.object({
  name: z.string().trim().min(1, "Give the brand a name").max(60, "Name: at most 60 characters"),
  url: z
    .string()
    .trim()
    .url("Link must be a valid URL")
    .refine((v) => {
      try {
        return /^https?:$/.test(new URL(v).protocol);
      } catch {
        return false;
      }
    }, "Link must be an http:// or https:// URL")
    .nullable(),
});

function revalidateBrandPages(username: string) {
  revalidatePath("/dashboard/brands");
  revalidatePath(`/${username}/brands`);
  revalidatePath(`/${username}`); // the "Brand partners" button appears/disappears
}

function parseBrandFields(formData: FormData) {
  const rawUrl = nullIfBlank(formData.get("url"));
  return brandSchema.safeParse({
    name: formData.get("name"),
    url: rawUrl === null ? null : normalizeUrlInput(rawUrl),
  });
}

// Returns the processed logo, null when no file was chosen, or an error string.
async function readLogoUpload(
  formData: FormData,
): Promise<{ logo: Buffer | null } | { error: string }> {
  const file = formData.get("logo");
  if (!(file instanceof File) || file.size === 0) return { logo: null };
  if (file.size > AVATAR_MAX_UPLOAD_BYTES) return { error: "Logo must be under 8MB" };
  if (!file.type.startsWith("image/")) return { error: "That doesn't look like an image" };
  const input = Buffer.from(await file.arrayBuffer());
  if (!isSafeRasterImage(input)) {
    return { error: "Unsupported image format — use JPEG, PNG, GIF, or WebP" };
  }
  try {
    return { logo: await processBrandLogo(input) };
  } catch {
    return { error: "Couldn't read that image — try a different file" };
  }
}

export async function addBrand(
  _prev: BrandFormState,
  formData: FormData,
): Promise<BrandFormState> {
  const { profile } = await requireProfile();

  const parsed = parseBrandFields(formData);
  if (!parsed.success) return { error: parsed.error.issues[0]?.message ?? "Invalid brand" };

  const upload = await readLogoUpload(formData);
  if ("error" in upload) return upload;

  if ((await prisma.brand.count({ where: { profileId: profile.id } })) >= MAX_BRANDS) {
    return { error: `You can add up to ${MAX_BRANDS} brands` };
  }

  const last = await prisma.brand.findFirst({
    where: { profileId: profile.id },
    orderBy: { order: "desc" },
    select: { order: true },
  });

  await prisma.brand.create({
    data: {
      profileId: profile.id,
      name: parsed.data.name,
      url: parsed.data.url,
      logoImage: upload.logo ? new Uint8Array(upload.logo) : null,
      order: (last?.order ?? -1) + 1,
    },
  });

  revalidateBrandPages(profile.username);
  return { ok: true };
}

export async function updateBrand(
  id: string,
  _prev: BrandFormState,
  formData: FormData,
): Promise<BrandFormState> {
  const { profile } = await requireProfile();

  const parsed = parseBrandFields(formData);
  if (!parsed.success) return { error: parsed.error.issues[0]?.message ?? "Invalid brand" };

  const upload = await readLogoUpload(formData);
  if ("error" in upload) return upload;

  const removeLogo = formData.get("removeLogo") === "on";

  // updateMany with profileId in the where is the ownership check: someone
  // else's brand id matches zero rows.
  await prisma.brand.updateMany({
    where: { id, profileId: profile.id },
    data: {
      name: parsed.data.name,
      url: parsed.data.url,
      ...(upload.logo
        ? { logoImage: new Uint8Array(upload.logo) }
        : removeLogo
          ? { logoImage: null }
          : {}),
    },
  });

  revalidateBrandPages(profile.username);
  return { ok: true };
}

export async function deleteBrand(id: string): Promise<void> {
  const { profile } = await requireProfile();
  await prisma.brand.deleteMany({ where: { id, profileId: profile.id } });
  revalidateBrandPages(profile.username);
}

export async function reorderBrands(orderedIds: string[]): Promise<void> {
  const { profile } = await requireProfile();

  const owned = await prisma.brand.count({
    where: { id: { in: orderedIds }, profileId: profile.id },
  });
  if (owned !== orderedIds.length) return;

  await prisma.$transaction(
    orderedIds.map((id, index) =>
      prisma.brand.update({ where: { id }, data: { order: index } }),
    ),
  );

  revalidateBrandPages(profile.username);
}
