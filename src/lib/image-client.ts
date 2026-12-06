/**
 * Redimensiona y comprime una imagen en el navegador antes de subirla,
 * para ahorrar datos móviles y mantener tiempos de carga instantáneos.
 */
export async function prepareImageFile(
  file: File,
  options: { maxSize: number; preserveAlpha?: boolean; quality?: number }
): Promise<File> {
  if (!file.type.startsWith("image/")) {
    throw new Error("Selecciona un archivo de imagen (JPG, PNG o WebP).");
  }
  if (file.size > 12 * 1024 * 1024) {
    throw new Error("La imagen es demasiado pesada (máximo 12 MB).");
  }

  // SVGs o GIFs pequeños se mantienen tal cual si no requieren compresión.
  if (file.type === "image/gif" && file.size <= 500 * 1024) {
    return file;
  }

  const bitmap = await loadImageElement(file);
  const { naturalWidth: w, naturalHeight: h } = bitmap;
  if (!w || !h) return file;

  const scale = Math.min(1, options.maxSize / Math.max(w, h));
  const outW = Math.max(1, Math.round(w * scale));
  const outH = Math.max(1, Math.round(h * scale));

  const canvas = document.createElement("canvas");
  canvas.width = outW;
  canvas.height = outH;
  const ctx = canvas.getContext("2d");
  if (!ctx) return file;

  const wantsAlpha = Boolean(options.preserveAlpha && (file.type === "image/png" || file.type === "image/webp"));
  if (!wantsAlpha) {
    ctx.fillStyle = "#ffffff";
    ctx.fillRect(0, 0, outW, outH);
  }
  ctx.drawImage(bitmap, 0, 0, outW, outH);

  const mime = wantsAlpha ? "image/webp" : "image/jpeg";
  const quality = options.quality ?? 0.84;

  const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, mime, quality));
  if (!blob) return file;

  // Fallback a PNG si el navegador no codificó WebP cuando se pidió transparencia.
  const finalBlob =
    wantsAlpha && blob.type !== "image/webp"
      ? (await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/png"))) ?? blob
      : blob;

  const ext = finalBlob.type === "image/png" ? "png" : finalBlob.type === "image/webp" ? "webp" : "jpg";
  const baseName = file.name.replace(/\.[^.]+$/, "") || "imagen";
  return new File([finalBlob], `${baseName}.${ext}`, { type: finalBlob.type });
}

function loadImageElement(file: File): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      URL.revokeObjectURL(url);
      resolve(img);
    };
    img.onerror = () => {
      URL.revokeObjectURL(url);
      reject(new Error("No se pudo leer la imagen seleccionada."));
    };
    img.src = url;
  });
}
