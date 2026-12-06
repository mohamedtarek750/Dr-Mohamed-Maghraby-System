"use client";
/** Uploads go through a server function with a ~4.5 MB request limit: large photos are made smaller in the browser first. */
export const MAX_UPLOAD_MB = 4;
const MAX = MAX_UPLOAD_MB * 1024 * 1024;

async function shrink(file: File): Promise<File> {
  if (!file.type.startsWith("image/") || file.size <= 1.5 * 1024 * 1024) return file;
  try {
    const img = await createImageBitmap(file);
    const scale = Math.min(1, 2400 / Math.max(img.width, img.height));
    const canvas = document.createElement("canvas");
    canvas.width = Math.round(img.width * scale); canvas.height = Math.round(img.height * scale);
    canvas.getContext("2d")!.drawImage(img, 0, 0, canvas.width, canvas.height);
    const blob = await new Promise<Blob | null>((res) => canvas.toBlob(res, "image/jpeg", 0.85));
    if (!blob || blob.size >= file.size) return file;
    return new File([blob], file.name.replace(/\.[^.]+$/, "") + ".jpg", { type: "image/jpeg" });
  } catch {
    return file; // a format this browser cannot draw (e.g. HEIC): send it as it is
  }
}

/** Makes the "file" entry fit, then calls the upload action. Too large even after that: a clear message, no request. */
export async function sendUpload<T>(fd: FormData, action: (fd: FormData) => Promise<T>): Promise<T> {
  const f = fd.get("file");
  if (f instanceof File && f.size > 0) {
    const small = await shrink(f);
    if (small.size > MAX) return { ok: false, error: "file_too_large" } as T;
    if (small !== f) fd.set("file", small);
  }
  return action(fd);
}
