export type ImageMeta = { id: string; name: string; w: number; h: number; size: number; addedAt: number };

const ACCEPTED = ["image/png", "image/jpeg", "image/webp", "image/gif"];

export function isAcceptedImage(file: File) {
  return ACCEPTED.includes(file.type);
}

function toWebp(canvas: HTMLCanvasElement, quality: number): Promise<Blob> {
  return new Promise((resolve, reject) =>
    canvas.toBlob((b) => (b ? resolve(b) : reject(new Error("Could not encode image"))), "image/webp", quality),
  );
}

export async function compressImage(file: File, maxBytes: number) {
  const bitmap = await createImageBitmap(file);
  let width = bitmap.width;
  let height = bitmap.height;

  const longest = Math.max(width, height);
  if (longest > 2560) {
    width = Math.round((width * 2560) / longest);
    height = Math.round((height * 2560) / longest);
  }

  for (let attempt = 0; attempt < 8; attempt++) {
    const canvas = document.createElement("canvas");
    canvas.width = width;
    canvas.height = height;
    canvas.getContext("2d")!.drawImage(bitmap, 0, 0, width, height);

    for (const quality of [0.85, 0.7, 0.55]) {
      const blob = await toWebp(canvas, quality);
      if (blob.size <= maxBytes) return { blob, w: width, h: height };
    }
    width = Math.round(width * 0.75);
    height = Math.round(height * 0.75);
  }
  throw new Error("Image is too large even after compressing");
}

export async function uploadImage(room: string, blob: Blob, info: { name: string; w: number; h: number }): Promise<ImageMeta> {
  const res = await fetch(`/api/rooms/${room}/images`, {
    method: "POST",
    body: blob,
    headers: {
      "X-Image-Name": encodeURIComponent(info.name || "pasted image"),
      "X-Image-Width": String(info.w),
      "X-Image-Height": String(info.h),
    },
  });
  const data = await res.json();
  if (!res.ok) throw new Error(data.error ?? "Upload failed");
  return data;
}

export async function deleteUpload(room: string, kind: "images" | "files", id: string): Promise<void> {
  const res = await fetch(`/api/rooms/${room}/${kind}/${encodeURIComponent(id)}`, { method: "DELETE" });
  if (!res.ok) {
    const data = await res.json().catch(() => ({}));
    throw new Error(data.error ?? "Couldn't remove upload");
  }
}
export type FileMeta = { id: string; name: string; size: number; addedAt: number };

/** Upload with XHR rather than fetch: only XHR reports upload progress (big files take a while). */
export function uploadFile(room: string, file: File, onProgress?: (fraction: number) => void): Promise<FileMeta> {
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open("POST", `/api/rooms/${room}/files`);
    xhr.setRequestHeader("X-File-Name", encodeURIComponent(file.name || "file"));
    xhr.upload.onprogress = (e) => e.lengthComputable && onProgress?.(e.loaded / e.total);
    xhr.onerror = () => reject(new Error("Upload failed: check your connection"));
    xhr.onload = () => {
      let data: { id?: string; name?: string; size?: number; error?: string } = {};
      try {
        data = JSON.parse(xhr.responseText);
      } catch {
        // Cloudflare's own error pages aren't JSON
      }
      if (xhr.status < 200 || xhr.status >= 300) {
        return reject(new Error(data.error ?? (xhr.status === 413 ? "File too large" : "Upload failed")));
      }
      resolve({ id: data.id!, name: data.name!, size: data.size!, addedAt: Date.now() });
    };
    xhr.send(file);
  });
}

export function formatSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}
