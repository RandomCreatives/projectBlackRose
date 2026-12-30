import { MAX_UPLOAD_BYTES } from "./local-store";

/** Reject oversize files before allocating a second copy in application memory. */
export async function readGalleryUpload(file: File): Promise<Buffer> {
  if (file.size > MAX_UPLOAD_BYTES) throw new Error("Image is larger than 8 MB");
  return Buffer.from(await file.arrayBuffer());
}

/** Do not put backend/storage error details into redirect URLs or access logs. */
export function galleryUploadError(error: unknown): string {
  const allowed = ["Empty image file", "Image is larger than 8 MB", "Unsupported image format (use JPEG, PNG, or WebP)"];
  if (error instanceof Error && allowed.includes(error.message)) return error.message;
  console.error("gallery.upload_failed");
  return "Upload failed. Please try again.";
}
