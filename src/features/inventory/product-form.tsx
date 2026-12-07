"use client";

import { useId, useMemo, useState, type FormEvent } from "react";
import { Layers, Minus, Package, Plus, Search, Trash2, X } from "lucide-react";
import { cx } from "@/lib/cx";
import { formatQty, formatUSD, round2 } from "@/lib/format";
import { NumberField, TextField, parseNumber } from "@/components/ui/field";
import { ImagePicker } from "@/components/ui/image-picker";
import { ProductThumb } from "@/components/ui/product-thumb";
import { normalize } from "@/features/pos/cart";
import type { ComboItemInput, ProductInput } from "./actions";
import { computeComboAvailable } from "./combo-math";
import type { InvProduct } from "./queries";
import styles from "./inventory.module.css";

export type ProductFormValues = ProductInput & { initialStock: number };

type Initial = Partial<{
  name: string;
  category: string;
  sku: string;
  imageUrl: string | null;
  productType: "simple" | "combo";
  price: number;
  cost: number;
  minStock: number;
  comboItems: ComboItemInput[];
}>;

type DraftComponent = { productId: string; qtyText: string };

function numText(value: number | undefined): string {
  return value !== undefined && value > 0 ? String(value) : "";
}

/** Formulario de producto o combo. El botón de enviar vive en el footer de la hoja (atributo `form`). */
export function ProductForm({
  formId,
  initial = {},
  categories,
  availableComponents = [],
  cannotBeComboReason,
  showInitialStock,
  costLocked,
  error,
  onTypeChange,
  onSubmit,
}: {
  formId: string;
  initial?: Initial;
  categories: Array<{ id: string; name: string }>;
  availableComponents?: InvProduct[];
  cannotBeComboReason?: string;
  showInitialStock?: boolean;
  costLocked?: boolean;
  error?: string;
  onTypeChange?: (nextType: "simple" | "combo") => void;
  onSubmit: (values: ProductFormValues) => void;
}) {
  const listId = useId();
  const [productType, setProductType] = useState<"simple" | "combo">(initial.productType ?? "simple");
  const [name, setName] = useState(initial.name ?? "");
  const [category, setCategory] = useState(initial.category ?? "");
  const [sku, setSku] = useState(initial.sku ?? "");
  const [imageUrl, setImageUrl] = useState<string | null>(initial.imageUrl ?? null);
  const [price, setPrice] = useState(numText(initial.price));
  const [cost, setCost] = useState(numText(initial.cost));
  const [minStock, setMinStock] = useState(numText(initial.minStock));
  const [initialStock, setInitialStock] = useState("");
  const [draftItems, setDraftItems] = useState<DraftComponent[]>(
    () => (initial.comboItems ?? []).map((it) => ({ productId: it.productId, qtyText: String(it.quantity) }))
  );
  const [compQuery, setCompQuery] = useState("");
  const [pickerFocused, setPickerFocused] = useState(false);
  const [localError, setLocalError] = useState<string>();

  const isCombo = productType === "combo";
  const compMap = useMemo(() => new Map(availableComponents.map((p) => [p.id, p])), [availableComponents]);

  const resolvedDrafts = useMemo(() => {
    return draftItems
      .map((d) => {
        const prod = compMap.get(d.productId);
        if (!prod) return null;
        const parsedQty = parseNumber(d.qtyText);
        const qty = Number.isFinite(parsedQty) && parsedQty > 0 ? parsedQty : 0;
        return { draft: d, product: prod, qty };
      })
      .filter((x): x is NonNullable<typeof x> => x !== null);
  }, [draftItems, compMap]);

  const comboCost = useMemo(
    () => round2(resolvedDrafts.reduce((sum, item) => sum + item.product.cost * item.qty, 0)),
    [resolvedDrafts]
  );

  const comboAvailable = useMemo(
    () =>
      computeComboAvailable(
        resolvedDrafts
          .filter((item) => item.qty > 0)
          .map((item) => ({ quantity: item.qty, stock: item.product.stock }))
      ),
    [resolvedDrafts]
  );

  const matchingComponents = useMemo(() => {
    const q = normalize(compQuery.trim());
    const list = availableComponents.filter((p) => {
      if (!q) return true;
      return normalize(p.name).includes(q) || normalize(p.sku ?? "").includes(q) || normalize(p.categoryName ?? "").includes(q);
    });
    return list.slice(0, 8);
  }, [availableComponents, compQuery]);

  const priceN = parseNumber(price);
  const effectiveCostN = isCombo ? comboCost : parseNumber(cost);
  const margin =
    priceN > 0 && effectiveCostN >= 0 && Number.isFinite(effectiveCostN)
      ? ((priceN - effectiveCostN) / priceN) * 100
      : null;

  function num(text: string): number {
    if (!text.trim()) return 0;
    return parseNumber(text);
  }

  function switchType(next: "simple" | "combo") {
    if (next === "combo" && cannotBeComboReason) return;
    setProductType(next);
    setLocalError(undefined);
    onTypeChange?.(next);
  }

  function addComponent(productId: string) {
    setDraftItems((current) => {
      const existing = current.find((c) => c.productId === productId);
      if (existing) {
        const curQty = parseNumber(existing.qtyText);
        const nextQty = Number.isFinite(curQty) && curQty > 0 ? Math.round((curQty + 1) * 10000) / 10000 : 1;
        return current.map((c) => (c.productId === productId ? { ...c, qtyText: String(nextQty) } : c));
      }
      return [...current, { productId, qtyText: "1" }];
    });
    setCompQuery("");
    setPickerFocused(false);
    setLocalError(undefined);
  }

  function setComponentQty(productId: string, qtyText: string) {
    setDraftItems((current) => current.map((c) => (c.productId === productId ? { ...c, qtyText } : c)));
  }

  function stepComponentQty(productId: string, delta: number) {
    setDraftItems((current) =>
      current.map((c) => {
        if (c.productId !== productId) return c;
        const cur = parseNumber(c.qtyText);
        const base = Number.isFinite(cur) && cur > 0 ? cur : 0;
        const next = Math.max(Math.round((base + delta) * 10000) / 10000, delta < 0 ? 1 : delta);
        return { ...c, qtyText: String(next) };
      })
    );
  }

  function removeComponent(productId: string) {
    setDraftItems((current) => current.filter((c) => c.productId !== productId));
  }

  function submit(e: FormEvent) {
    e.preventDefault();
    const cleanName = name.trim();
    const parsedPrice = num(price);

    if (cleanName.length < 2) return setLocalError(isCombo ? "Ingresa el nombre del combo." : "Ingresa el nombre del producto.");
    if (!price.trim() || !Number.isFinite(parsedPrice) || parsedPrice < 0) {
      return setLocalError("Ingresa un precio de venta válido.");
    }

    if (isCombo) {
      if (draftItems.length === 0) {
        return setLocalError("Agrega al menos un producto que conforme el combo.");
      }
      const comboItems: ComboItemInput[] = [];
      for (const item of draftItems) {
        const q = parseNumber(item.qtyText);
        if (!Number.isFinite(q) || q <= 0) {
          const compName = compMap.get(item.productId)?.name ?? "un componente";
          return setLocalError(`Ingresa una cantidad mayor a cero para “${compName}”.`);
        }
        comboItems.push({ productId: item.productId, quantity: q });
      }
      setLocalError(undefined);
      onSubmit({
        name: cleanName,
        category: category.trim() || undefined,
        sku: sku.trim() || undefined,
        imageUrl,
        productType: "combo",
        price: parsedPrice,
        cost: comboCost,
        minStock: 0,
        initialStock: 0,
        comboItems,
      });
      return;
    }

    const values: ProductFormValues = {
      name: cleanName,
      category: category.trim() || undefined,
      sku: sku.trim() || undefined,
      imageUrl,
      productType: "simple",
      price: parsedPrice,
      cost: num(cost),
      minStock: num(minStock),
      initialStock: num(initialStock),
    };
    if ([values.cost, values.minStock, values.initialStock].some((v) => !Number.isFinite(v) || v < 0)) {
      return setLocalError("Revisa los números: deben ser cero o mayores.");
    }
    setLocalError(undefined);
    onSubmit(values);
  }

  const shownError = localError ?? error;

  return (
    <form id={formId} className={styles.form} onSubmit={submit} noValidate>
      <div>
        <div className={styles.typeSeg} role="radiogroup" aria-label="Tipo de producto">
          <button
            type="button"
            role="radio"
            aria-checked={!isCombo}
            className={cx(styles.typeBtn, !isCombo && styles.typeBtnActive)}
            onClick={() => switchType("simple")}
          >
            <Package aria-hidden />
            Producto individual
          </button>
          <button
            type="button"
            role="radio"
            aria-checked={isCombo}
            className={cx(styles.typeBtn, isCombo && styles.typeBtnActive)}
            onClick={() => switchType("combo")}
            disabled={Boolean(cannotBeComboReason)}
          >
            <Layers aria-hidden />
            Combo
          </button>
        </div>
        {cannotBeComboReason && <p className={styles.typeHint}>{cannotBeComboReason}</p>}
      </div>

      <ImagePicker
        label={isCombo ? "Foto del combo" : "Foto del producto"}
        hint="Opcional · tómala con tu cámara o súbela desde galería."
        value={imageUrl}
        folder="products"
        shape="square"
        fit="cover"
        maxSize={800}
        fallback={<ProductThumb name={name.trim() || (isCombo ? "CB" : "PR")} size={68} />}
        onChange={setImageUrl}
      />

      <TextField
        label="Nombre"
        placeholder={isCombo ? "Ej. Combo Ahumado" : "Ej. Harina PAN 1kg"}
        value={name}
        onChange={(e) => setName(e.target.value)}
        autoFocus={!initial.name}
      />
      <TextField
        label="Categoría"
        placeholder={isCombo ? "Ej. Combos" : "Ej. Víveres"}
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

      {isCombo && (
        <div className={styles.comboBuilder}>
          <div className={styles.comboBuilderHead}>
            <p className={styles.fieldLabel}>Productos que conforman el combo</p>
            <p className={styles.comboBuilderSub}>
              Al vender este combo se descontará automáticamente cada producto del inventario.
            </p>
          </div>

          {availableComponents.length === 0 ? (
            <p className={styles.comboEmpty}>
              Primero crea los productos individuales (ej. salchicha, pan, papas) para poder armar un combo.
            </p>
          ) : (
            <>
              <div className={styles.comboPicker}>
                <label className={styles.comboSearch}>
                  <Search aria-hidden />
                  <input
                    type="search"
                    placeholder="Buscar producto para agregar (ej. salchicha, pan)…"
                    value={compQuery}
                    onFocus={() => setPickerFocused(true)}
                    onBlur={() => window.setTimeout(() => setPickerFocused(false), 160)}
                    onChange={(e) => {
                      setCompQuery(e.target.value);
                      setPickerFocused(true);
                    }}
                    aria-label="Buscar producto para agregar al combo"
                  />
                  {compQuery && (
                    <button type="button" className={styles.comboSearchClear} onClick={() => setCompQuery("")} aria-label="Limpiar búsqueda">
                      <X />
                    </button>
                  )}
                </label>

                {(pickerFocused || compQuery.trim().length > 0) && (
                  <div className={styles.comboResults} role="listbox" aria-label="Productos disponibles">
                    {matchingComponents.length === 0 ? (
                      <p className={styles.comboNoMatch}>No encontramos “{compQuery.trim()}”.</p>
                    ) : (
                      matchingComponents.map((p) => {
                        const already = draftItems.some((d) => d.productId === p.id);
                        return (
                          <button
                            key={p.id}
                            type="button"
                            className={styles.comboOption}
                            onMouseDown={(e) => e.preventDefault()}
                            onClick={() => addComponent(p.id)}
                          >
                            <ProductThumb name={p.name} imageUrl={p.imageUrl} size={34} />
                            <span className={styles.comboOptionMain}>
                              <span className={styles.comboOptionName}>{p.name}</span>
                              <span className={cx(styles.comboOptionMeta, "num")}>
                                {p.stock !== null ? `${formatQty(p.stock)} disp.` : "Receta"} · Costo {formatUSD(p.cost)}
                              </span>
                            </span>
                            <span className={cx(styles.comboOptionAdd, already && styles.comboOptionAdded)}>
                              <Plus aria-hidden />
                              {already ? "+1" : "Agregar"}
                            </span>
                          </button>
                        );
                      })
                    )}
                  </div>
                )}
              </div>

              {resolvedDrafts.length > 0 ? (
                <ul className={styles.comboList}>
                  {resolvedDrafts.map(({ draft, product, qty }) => (
                    <li key={product.id} className={styles.comboRow}>
                      <ProductThumb name={product.name} imageUrl={product.imageUrl} size={38} />
                      <div className={styles.comboRowMain}>
                        <p className={styles.comboRowName}>{product.name}</p>
                        <p className={cx(styles.comboRowMeta, "num")}>
                          {formatUSD(product.cost)} c/u · {product.stock !== null ? `${formatQty(product.stock)} disp.` : "Receta"}
                        </p>
                      </div>
                      <div className={styles.comboQty}>
                        <button
                          type="button"
                          className={styles.comboQtyBtn}
                          aria-label={`Disminuir ${product.name}`}
                          onClick={() => stepComponentQty(product.id, -1)}
                          disabled={qty <= 1}
                        >
                          <Minus />
                        </button>
                        <input
                          inputMode="decimal"
                          className={cx(styles.comboQtyInput, "num")}
                          aria-label={`Cantidad de ${product.name}`}
                          value={draft.qtyText}
                          onChange={(e) => setComponentQty(product.id, e.target.value)}
                        />
                        <button
                          type="button"
                          className={styles.comboQtyBtn}
                          aria-label={`Aumentar ${product.name}`}
                          onClick={() => stepComponentQty(product.id, 1)}
                        >
                          <Plus />
                        </button>
                      </div>
                      <button
                        type="button"
                        className={styles.comboRemove}
                        aria-label={`Quitar ${product.name}`}
                        onClick={() => removeComponent(product.id)}
                      >
                        <Trash2 />
                      </button>
                    </li>
                  ))}
                </ul>
              ) : (
                <p className={styles.comboEmpty}>
                  Usa el buscador de arriba para elegir los productos que incluye este combo.
                </p>
              )}

              {resolvedDrafts.length > 0 && (
                <div className={styles.comboSummary}>
                  <div>
                    <span>Costo componentes</span>
                    <strong className="num">{formatUSD(comboCost)}</strong>
                  </div>
                  <div>
                    <span>Armables hoy</span>
                    <strong className="num">
                      {comboAvailable !== null ? `${formatQty(comboAvailable)} uds` : "—"}
                    </strong>
                  </div>
                </div>
              )}
            </>
          )}
        </div>
      )}

      <div className={styles.formRow}>
        <NumberField
          label="Precio de venta"
          prefix="$"
          placeholder="0.00"
          value={price}
          onChange={(e) => setPrice(e.target.value)}
        />
        <NumberField
          label={isCombo ? "Costo del combo" : "Costo"}
          prefix="$"
          placeholder="0.00"
          value={isCombo ? (comboCost > 0 ? comboCost.toFixed(2) : "0.00") : cost}
          onChange={(e) => setCost(e.target.value)}
          disabled={isCombo || costLocked}
          hint={
            isCombo
              ? margin !== null
                ? `Auto · Margen ${Math.round(margin)}%`
                : "Suma automática de componentes"
              : costLocked
                ? "Lo calcula la receta"
                : margin !== null
                  ? `Margen ${Math.round(margin)}%`
                  : undefined
          }
        />
      </div>

      {!isCombo && (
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
      )}

      <TextField label="Código / SKU (opcional)" placeholder="Código de barras o interno" value={sku} onChange={(e) => setSku(e.target.value)} />

      {!isCombo && showInitialStock && num(initialStock) > 0 && num(cost) > 0 && (
        <p className={styles.formNote}>
          Inviertes {formatUSD(num(initialStock) * num(cost))} en este stock inicial.
        </p>
      )}
      {shownError && <p className={styles.error}>{shownError}</p>}
    </form>
  );
}
