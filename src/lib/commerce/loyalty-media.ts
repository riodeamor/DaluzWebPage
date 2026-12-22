export const LOYALTY_MEDIA_BUCKET = "loyalty-evidence";

export function evidenceImageType(bytes: Uint8Array) {
  if (bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return "image/jpeg";
  if ([137, 80, 78, 71, 13, 10, 26, 10].every((byte, index) => bytes[index] === byte)) return "image/png";
  if ([82, 73, 70, 70].every((byte, index) => bytes[index] === byte)
      && [87, 69, 66, 80].every((byte, index) => bytes[index + 8] === byte)) return "image/webp";
  return null;
}
