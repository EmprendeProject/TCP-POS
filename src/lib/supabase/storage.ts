import { randomUUID } from "crypto";
import { createAdminSupabaseClient, isAdminClientConfigured } from "./admin";

const MEDIA_BUCKET = "pos-media";
const MAX_UPLOAD_BYTES = 3 * 1024 * 1024;
const ALLOWED_TYPES: Record<string, string> = {
  "image/jpeg": "jpg",
  "image/jpg": "jpg",
  "image/png": "png",
  "image/webp": "webp",
  "image/gif": "gif",
};

let bucketChecked = false;

async function ensureMediaBucket() {
  if (bucketChecked) return;
  const admin = createAdminSupabaseClient();
  const { data } = await admin.storage.getBucket(MEDIA_BUCKET);
  if (!data) {
    const { error } = await admin.storage.createBucket(MEDIA_BUCKET, {
      public: true,
      fileSizeLimit: MAX_UPLOAD_BYTES,
      allowedMimeTypes: Object.keys(ALLOWED_TYPES),
    });
    if (error && !error.message.toLowerCase().includes("already exists")) {
      throw new Error(`No se pudo crear el espacio de imágenes: ${error.message}`);
    }
  }
  bucketChecked = true;
}

export type MediaFolder = "branding" | "avatars" | "products";

/**
 * Sube una imagen a Supabase Storage (bucket público `pos-media`).
 * Si falta SUPABASE_SECRET_KEY en el entorno, guarda un Data URL compacto como respaldo.
 */
export async function uploadMediaImage(params: {
  businessId: string;
  folder: MediaFolder;
  file: File;
}): Promise<string> {
  const { businessId, folder, file } = params;
  const mime = file.type.toLowerCase();
  const ext = ALLOWED_TYPES[mime];
  if (!ext) {
    throw new Error("Formato no soportado. Usa JPG, PNG, WebP o GIF.");
  }
  if (file.size === 0 || file.size > MAX_UPLOAD_BYTES) {
    throw new Error("La imagen debe pesar menos de 3 MB.");
  }

  const bytes = Buffer.from(await file.arrayBuffer());

  if (isAdminClientConfigured()) {
    try {
      await ensureMediaBucket();
      const admin = createAdminSupabaseClient();
      const path = `${businessId}/${folder}/${randomUUID()}.${ext}`;
      const { error } = await admin.storage.from(MEDIA_BUCKET).upload(path, bytes, {
        contentType: mime,
        cacheControl: "31536000",
        upsert: false,
      });
      if (!error) {
        const { data } = admin.storage.from(MEDIA_BUCKET).getPublicUrl(path);
        if (data?.publicUrl) return data.publicUrl;
      }
    } catch {
      // Fallback a Data URL si Storage no responde
    }
  }

  if (bytes.length > 350 * 1024) {
    throw new Error("La imagen sigue siendo muy grande. Intenta con una foto más liviana.");
  }
  return `data:${mime};base64,${bytes.toString("base64")}`;
}

export function isValidImageUrl(url: string): boolean {
  return /^https?:\/\/.+/i.test(url) || /^data:image\/(jpeg|jpg|png|webp|gif);base64,/i.test(url);
}
