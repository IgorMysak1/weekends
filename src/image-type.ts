type ImageMediaType = "image/jpeg" | "image/png" | "image/gif" | "image/webp";

const SIGNATURES: { mediaType: ImageMediaType; offset: number; bytes: number[] }[] = [
  { mediaType: "image/png", offset: 0, bytes: [0x89, 0x50, 0x4e, 0x47] },
  { mediaType: "image/gif", offset: 0, bytes: [0x47, 0x49, 0x46, 0x38] },
  { mediaType: "image/webp", offset: 8, bytes: [0x57, 0x45, 0x42, 0x50] },
];

export function imageMediaType(image: Uint8Array): ImageMediaType {
  const match = SIGNATURES.find(({ offset, bytes }) =>
    bytes.every((byte, index) => image[offset + index] === byte),
  );
  return match?.mediaType ?? "image/jpeg";
}
