"use client";

import { useMemo, useState, useTransition } from "react";
import { BookOpen, Boxes, Layers, Package, Plus, Search, TriangleAlert, Upload, Wallet } from "lucide-react";
import { cx } from "@/lib/cx";
import { formatQty, formatUSD } from "@/lib/format";
import { Button, ButtonLink } from "@/components/ui/button";
import { Chips, SearchField } from "@/components/ui/chips";
import { EmptyState } from "@/components/ui/empty-state";
import { IconButton, IconLink } from "@/components/ui/icon-button";
import { Pill } from "@/components/ui/pill";
import { ProductThumb } from "@/components/ui/product-thumb";
import { Sheet } from "@/components/ui/sheet";
import { useToast } from "@/components/ui/toast";
import { PageHeader } from "@/components/shell/page-header";
import { normalize } from "@/features/pos/cart";
import { createProductAction } from "./actions";
import { BulkImportSheet } from "./bulk-import-sheet";
import { ProductForm } from "./product-form";
import { ProductSheet } from "./product-sheet";
import type { InventoryData } from "./queries";
import { stockState, stockStatus } from "./status";
import styles from "./inventory.module.css";

type Filter = "all" | "combos" | "low" | "out";

export function InventoryView({
  data,
  canManageProducts = true,
  canAdjustStock = true,
}: {
  data: InventoryData;
  canManageProducts?: boolean;
  canAdjustStock?: boolean;
}) {
  const toast = useToast();
  const [query, setQuery] = useState("");
  const [filter, setFilter] = useState<Filter>("all");
  const [newOpen, setNewOpen] = useState(false);
  const [newType, setNewType] = useState<"simple" | "combo">("simple");
  const [bulkOpen, setBulkOpen] = useState(false);
  const [newError, setNewError] = useState<string>();
  const [formKey, setFormKey] = useState(0);
  const [creating, startCreating] = useTransition();
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [detailOpen, setDetailOpen] = useState(false);

  const simpleComponents = useMemo(
    () => data.products.filter((p) => p.productType !== "combo"),
    [data.products]
  );

  const stats = useMemo(() => {
    let combos = 0;
    let low = 0;
    let out = 0;
    let value = 0;
    for (const p of data.products) {
      if (p.productType === "combo") {
        combos++;
        continue;
      }
      const state = stockState(p);
      if (state === "low") low++;
      if (state === "out") out++;
      if (p.stock !== null && p.stock > 0) value += p.stock * p.cost;
    }
    return { combos, low, out, value };
  }, [data.products]);

  const filtered = useMemo(() => {
    const q = normalize(query.trim());
    return data.products.filter((p) => {
      const state = stockState(p);
      if (filter === "combos" && p.productType !== "combo") return false;
      if (filter === "low" && (p.productType === "combo" || state !== "low")) return false;
      if (filter === "out" && (p.productType === "combo" || state !== "out")) return false;
      if (!q) return true;
      return (
        normalize(p.name).includes(q) ||
        normalize(p.sku ?? "").includes(q) ||
        normalize(p.categoryName ?? "").includes(q) ||
        p.comboItems.some((c) => normalize(c.name).includes(q))
      );
    });
  }, [data.products, query, filter]);

  const selected = data.products.find((p) => p.id === selectedId) ?? null;

  function openNew(defaultType: "simple" | "combo" = "simple") {
    setNewError(undefined);
    setNewType(defaultType);
    setFormKey((k) => k + 1);
    setNewOpen(true);
  }

  return (
    <>
      <PageHeader
        title="Inventario"
        right={
          <div className={styles.headerTools}>
            <IconLink href="/catalogo" label="Catálogo y lista de precios">
              <BookOpen />
            </IconLink>
            {canManageProducts && (
              <>
                <IconButton label="Importar inventario masivo" onClick={() => setBulkOpen(true)}>
                  <Upload />
                </IconButton>
                <IconButton label="Nuevo producto o combo" variant="lime" onClick={() => openNew("simple")}>
                  <Plus />
                </IconButton>
              </>
            )}
          </div>
        }
        actions={
          <>
            <ButtonLink href="/catalogo" variant="outline" icon={<BookOpen />}>
              Catálogo
            </ButtonLink>
            {canManageProducts && (
              <>
                <Button variant="outline" icon={<Upload />} onClick={() => setBulkOpen(true)}>
                  Importar masivo
                </Button>
                <Button variant="outline" icon={<Layers />} onClick={() => openNew("combo")}>
                  Nuevo combo
                </Button>
                <Button icon={<Plus />} onClick={() => openNew("simple")}>
                  Nuevo producto
                </Button>
              </>
            )}
          </>
        }
      />

      <div className={styles.stats}>
        <div className={styles.stat}>
          <span className={styles.statIcon}>
            <Boxes />
          </span>
          <p className={styles.statLabel}>Productos</p>
          <p className={cx(styles.statValue, "num")}>{data.products.length}</p>
        </div>
        <div className={styles.stat}>
          <span className={cx(styles.statIcon, (stats.low > 0 || stats.out > 0) && styles.statWarn)}>
            <TriangleAlert />
          </span>
          <p className={styles.statLabel}>Por reponer</p>
          <p className={cx(styles.statValue, "num")}>{stats.low + stats.out}</p>
        </div>
        {canManageProducts && (
          <div className={cx(styles.stat, styles.statWide)}>
            <span className={styles.statIcon}>
              <Wallet />
            </span>
            <p className={styles.statLabel}>Valor del inventario</p>
            <p className={cx(styles.statValue, "num")}>{formatUSD(stats.value)}</p>
          </div>
        )}
      </div>

      <div className={styles.toolbar}>
        <SearchField value={query} onChange={setQuery} placeholder="Buscar por nombre, código o categoría" className={styles.search} />
        <Chips<Filter>
          label="Filtro"
          value={filter}
          onChange={setFilter}
          options={[
            { value: "all", label: "Todos", count: data.products.length },
            { value: "combos", label: "Combos", count: stats.combos },
            { value: "low", label: "Stock bajo", count: stats.low },
            { value: "out", label: "Agotados", count: stats.out },
          ]}
        />
      </div>

      {data.products.length === 0 ? (
        <EmptyState
          icon={<Package />}
          title="Tu inventario está vacío"
          description={
            canManageProducts
              ? "Agrega tu primer producto con su precio y el stock que tienes."
              : "Aún no hay productos cargados en esta sucursal."
          }
          action={
            canManageProducts ? (
              <div className={styles.emptyActions}>
                <Button icon={<Plus />} onClick={() => openNew("simple")}>
                  Nuevo producto
                </Button>
                <Button variant="outline" icon={<Upload />} onClick={() => setBulkOpen(true)}>
                  Subir Excel / CSV
                </Button>
              </div>
            ) : undefined
          }
        />
      ) : filtered.length === 0 ? (
        filter === "combos" && !query.trim() ? (
          <EmptyState
            icon={<Layers />}
            title="Aún no tienes combos"
            description="Arma un combo con los productos que ya vendes para que al venderlo se descuenten automáticamente del inventario."
            action={
              canManageProducts ? (
                <Button icon={<Plus />} onClick={() => openNew("combo")}>
                  Crear combo
                </Button>
              ) : undefined
            }
          />
        ) : (
          <EmptyState icon={<Search />} title="Sin resultados" description="Prueba con otro nombre o cambia el filtro." />
        )
      ) : (
        <ul className={styles.list}>
          {filtered.map((p) => {
            const status = stockStatus(p);
            const isCombo = p.productType === "combo";
            return (
              <li key={p.id}>
                <button
                  type="button"
                  className={styles.row}
                  onClick={() => {
                    setSelectedId(p.id);
                    setDetailOpen(true);
                  }}
                >
                  <ProductThumb name={p.name} imageUrl={p.imageUrl} size={58} />
                  <div className={styles.rowMain}>
                    <p className={styles.rowName}>{p.name}</p>
                    <p className={styles.rowMeta}>
                      {isCombo
                        ? `Combo · ${p.comboItems.length} ${p.comboItems.length === 1 ? "producto" : "productos"}`
                        : (p.categoryName ?? "Sin categoría")}{" "}
                      · <span className="num">{formatUSD(p.price)}</span>
                    </p>
                  </div>
                  <div className={styles.rowStock}>
                    {p.stock !== null && (
                      <span className={cx(styles.rowQty, "num")}>
                        {formatQty(p.stock)}
                        <small>{isCombo ? "disp." : "uds"}</small>
                      </span>
                    )}
                    <Pill tone={status.tone}>{status.label}</Pill>
                  </div>
                </button>
              </li>
            );
          })}
        </ul>
      )}

      <Sheet
        open={newOpen}
        onClose={() => setNewOpen(false)}
        dismissible={!creating}
        title={newType === "combo" ? "Nuevo combo" : "Nuevo producto"}
        description={
          newType === "combo"
            ? "Agrupa productos individuales que se descontarán automáticamente al vender."
            : "Precio, costo y el stock con el que empiezas."
        }
        footer={
          <Button type="submit" form="new-product" block size="lg" icon={<Plus />} loading={creating}>
            {newType === "combo" ? "Crear combo" : "Crear producto"}
          </Button>
        }
      >
        <ProductForm
          key={formKey}
          formId="new-product"
          initial={{ productType: newType }}
          categories={data.categories}
          availableComponents={simpleComponents}
          showInitialStock
          error={newError}
          onTypeChange={setNewType}
          onSubmit={(values) => {
            setNewError(undefined);
            startCreating(async () => {
              const res = await createProductAction(values);
              if (res.error) {
                setNewError(res.error);
                return;
              }
              toast.success(
                values.productType === "combo"
                  ? `Combo “${values.name}” creado.`
                  : `“${values.name}” agregado al inventario.`
              );
              setNewOpen(false);
            });
          }}
        />
      </Sheet>

      <ProductSheet
        product={selected}
        allProducts={data.products}
        open={detailOpen && selected !== null}
        onClose={() => setDetailOpen(false)}
        onSelectProduct={(id) => setSelectedId(id)}
        categories={data.categories}
        canManageProducts={canManageProducts}
        canAdjustStock={canAdjustStock}
      />

      {canManageProducts && (
        <BulkImportSheet
          open={bulkOpen}
          onClose={() => setBulkOpen(false)}
          existingProducts={data.products}
          canAdjustStock={canAdjustStock}
        />
      )}
    </>
  );
}
