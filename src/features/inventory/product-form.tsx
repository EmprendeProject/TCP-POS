"use client";

import { useId, useState, type FormEvent } from "react";
import { formatUSD } from "@/lib/format";
import { NumberField, TextField, parseNumber } from "@/components/ui/field";
import { ImagePicker } from "@/components/ui/image-picker";
import { ProductThumb } from "@/components/ui/product-thumb";
import type { ProductInput } from "./actions";
import styles from "./inventory.module.css";

export type ProductFormValues = ProductInput & { initialStock: number };

type Initial = Partial<{
  name: string;
  category: string;
  sku: string;
  imageUrl: string | null;
  price: number;
  cost: number;
  minStock: number;
}>;

function numText(value: number | undefined): string {
  return value !== undefined && value > 0 ? String(value) : "";
}

/** Formulario de producto. El botón de enviar vive en el footer de la hoja (atributo `form`). */
export function ProductForm({
  formId,
  initial = {},
  categories,
  showInitialStock,
  costLocked,
  error,
  onSubmit,
}: {
  formId: string;
  initial?: Initial;
  categories: Array<{ id: string; name: string }>;
  showInitialStock?: boolean;
  costLocked?: boolean;
  error?: string;
  onSubmit: (values: ProductFormValues) => void;
}) {
  const listId = useId();
  const [name, setName] = useState(initial.name ?? "");
  const [category, setCategory] = useState(initial.category ?? "");
  const [sku, setSku] = useState(initial.sku ?? "");
  const [imageUrl, setImageUrl] = useState<string | null>(initial.imageUrl ?? null);
  const [price, setPrice] = useState(numText(initial.price));
  const [cost, setCost] = useState(numText(initial.cost));
  const [minStock, setMinStock] = useState(numText(initial.minStock));
  const [initialStock, setInitialStock] = useState("");
  const [localError, setLocalError] = useState<string>();

  const priceN = parseNumber(price);
  const costN = parseNumber(cost);
  const margin = priceN > 0 && costN >= 0 && Number.isFinite(costN) ? ((priceN - costN) / priceN) * 100 : null;

  function num(text: string): number {
    if (!text.trim()) return 0;
    return parseNumber(text);
  }

  function submit(e: FormEvent) {
    e.preventDefault();
    const values: ProductFormValues = {
      name: name.trim(),
      category: category.trim() || undefined,
      sku: sku.trim() || undefined,
      imageUrl,
      price: num(price),
      cost: num(cost),
      minStock: num(minStock),
      initialStock: num(initialStock),
    };
    if (values.name.length < 2) return setLocalError("Ingresa el nombre del producto.");
    if (!price.trim() || !Number.isFinite(values.price)) return setLocalError("Ingresa un precio de venta válido.");
    if ([values.cost, values.minStock, values.initialStock].some((v) => !Number.isFinite(v) || v < 0)) {
      return setLocalError("Revisa los números: deben ser cero o mayores.");
    }
    setLocalError(undefined);
    onSubmit(values);
  }

  const shownError = localError ?? error;

  return (
    <form id={formId} className={styles.form} onSubmit={submit} noValidate>
      <ImagePicker
        label="Foto del producto"
        hint="Opcional · tómala con tu cámara o súbela desde galería."
        value={imageUrl}
        folder="products"
        shape="square"
        fit="cover"
        maxSize={800}
        fallback={<ProductThumb name={name.trim() || "PR"} size={68} />}
        onChange={setImageUrl}
      />

      <TextField
        label="Nombre"
        placeholder="Ej. Harina PAN 1kg"
        value={name}
        onChange={(e) => setName(e.target.value)}
        autoFocus={!initial.name}
      />
      <TextField
        label="Categoría"
        placeholder="Ej. Víveres"
        list={listId}
        value={category}
        onChange={(e) => setCategory(e.target.value)}
        hint="Escribe una nueva o elige una existente."
      />
      <datalist id={listId}>
        {categories.map((c) => (
          <option key={c.id} value={c.name} />
        ))}
      </datalist>

      <div className={styles.formRow}>
        <NumberField label="Precio de venta" prefix="$" placeholder="0.00" value={price} onChange={(e) => setPrice(e.target.value)} />
        <NumberField
          label="Costo"
          prefix="$"
          placeholder="0.00"
          value={cost}
          onChange={(e) => setCost(e.target.value)}
          disabled={costLocked}
          hint={costLocked ? "Lo calcula la receta" : margin !== null ? `Margen ${Math.round(margin)}%` : undefined}
        />
      </div>

      <div className={styles.formRow}>
        {showInitialStock && (
          <NumberField
            label="Stock inicial"
            suffix="uds"
            placeholder="0"
            value={initialStock}
            onChange={(e) => setInitialStock(e.target.value)}
          />
        )}
        <NumberField
          label="Stock mínimo"
          suffix="uds"
          placeholder="0"
          value={minStock}
          onChange={(e) => setMinStock(e.target.value)}
          hint="Te avisamos al llegar aquí."
        />
      </div>

      <TextField label="Código / SKU (opcional)" placeholder="Código de barras o interno" value={sku} onChange={(e) => setSku(e.target.value)} />

      {showInitialStock && num(initialStock) > 0 && num(cost) > 0 && (
        <p className={styles.formNote}>
          Inviertes {formatUSD(num(initialStock) * num(cost))} en este stock inicial.
        </p>
      )}
      {shownError && <p className={styles.error}>{shownError}</p>}
    </form>
  );
}
