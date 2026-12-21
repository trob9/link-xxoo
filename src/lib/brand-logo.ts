import sharp from "sharp";

// Server-only (sharp). Same safety story as the avatar upload — callers must
// run isSafeRasterImage() from ./avatar first; that magic-byte check is the
// real gate, this just re-encodes.
export const BRAND_LOGO_SIZE = 320; // longest side, px

// Unlike an avatar a logo is never cropped: fit "inside" keeps the whole mark,
// and WebP keeps any transparency. withoutEnlargement stops a tiny favicon
// being blown up into a blur.
export async function processBrandLogo(input: Buffer): Promise<Buffer> {
  return sharp(input, { limitInputPixels: true, unlimited: false })
    .rotate()
    .resize(BRAND_LOGO_SIZE, BRAND_LOGO_SIZE, {
      fit: "inside",
      withoutEnlargement: true,
    })
    .webp({ quality: 88 })
    .toBuffer();
}
