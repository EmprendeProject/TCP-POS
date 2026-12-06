"use client";

import { useRef, useState, useTransition, type ReactNode } from "react";
import { Camera, ImagePlus, Trash2 } from "lucide-react";
import { cx } from "@/lib/cx";
import { prepareImageFile } from "@/lib/image-client";
import type { MediaFolder } from "@/lib/supabase/storage";
import { uploadImageAction } from "@/features/settings/actions";
import styles from "./image-picker.module.css";

export function ImagePicker({
  label,
  hint,
  value,
  folder,
  shape = "square",
  fit = "cover",
  maxSize = 800,
  preserveAlpha = false,
  fallback,
  disabled,
  onChange,
}: {
  label: string;
  hint?: string;
  value: string | null;
  folder: MediaFolder;
  shape?: "square" | "circle";
  fit?: "cover" | "contain";
  maxSize?: number;
  preserveAlpha?: boolean;
  fallback?: ReactNode;
  disabled?: boolean;
  onChange: (nextUrl: string | null) => void;
}) {
  const inputRef = useRef<HTMLInputElement>(null);
  const [error, setError] = useState<string>();
  const [uploading, startUpload] = useTransition();

  function onSelect(file: File | undefined) {
    if (!file) return;
    setError(undefined);
    startUpload(async () => {
      try {
        const optimized = await prepareImageFile(file, { maxSize, preserveAlpha });
        const fd = new FormData();
        fd.append("file", optimized);
        fd.append("folder", folder);
        const res = await uploadImageAction(fd);
        if (res.error || !res.url) {
          setError(res.error ?? "No se pudo subir la imagen.");
          return;
        }
        onChange(res.url);
      } catch (err) {
        setError(err instanceof Error ? err.message : "No se pudo procesar la imagen.");
      } finally {
        if (inputRef.current) inputRef.current.value = "";
      }
    });
  }

  return (
    <div className={styles.wrap}>
      <div className={cx(styles.preview, shape === "circle" && styles.circle, fit === "contain" && styles.contain)}>
        {value ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={value} alt="" />
        ) : (
          fallback ?? <ImagePlus aria-hidden />
        )}
      </div>

      <div className={styles.body}>
        <p className={styles.label}>{label}</p>
        {hint && <p className={styles.hint}>{hint}</p>}

        <div className={styles.actions}>
          <label className={styles.fileBtn}>
            <Camera aria-hidden />
            <span>{uploading ? "Subiendo…" : value ? "Cambiar foto" : "Subir foto"}</span>
            <input
              ref={inputRef}
              type="file"
              accept="image/*"
              disabled={disabled || uploading}
              onChange={(e) => onSelect(e.target.files?.[0])}
            />
          </label>

          {value && (
            <button
              type="button"
              className={styles.removeBtn}
              disabled={disabled || uploading}
              onClick={() => {
                setError(undefined);
                onChange(null);
              }}
            >
              <Trash2 aria-hidden />
              Quitar
            </button>
          )}
        </div>

        {error && <p className={styles.error}>{error}</p>}
      </div>
    </div>
  );
}
