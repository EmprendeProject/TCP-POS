"use client";

import { useMemo, useState, useTransition } from "react";
import { Boxes, Package, Plus, Search, TriangleAlert, Upload, Wallet } from "lucide-react";
import { cx } from "@/lib/cx";
import { formatQty, formatUSD } from "@/lib/format";
import { Button } from "@/components/ui/button";
import { Chips, SearchField } from "@/components/ui/chips";
import { EmptyState } from "@/components/ui/empty-state";
import { IconButton } from "@/components/ui/icon-button";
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

type Filter = "all" | "low" | "out";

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
  const [bulkOpen, setBulkOpen] = useState(false);
  const [newError, setNewError] = useState<string>();
  const [formKey, setFormKey] = useState(0);
  const [creating, startCreating] = useTransition();
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [detailOpen, setDetailOpen] = useState(false);

  const stats = useMemo(() => {
    let low = 0;
    let out = 0;
    let value = 0;
    for (const p of data.products) {
      const state = stockState(p);
      if (state === "low") low++;
      if (state === "out") out++;
      if (p.stock !== null && p.stock > 0) value += p.stock * p.cost;
    }
    return { low, out, value };
  }, [data.products]);

  const filtered = useMemo(() => {
    const q = normalize(query.trim());
    return data.products.filter((p) => {
      const state = stockState(p);
      if (filter === "low" && state !== "low") return false;
      if (filter === "out" && state !== "out") return false;
      if (!q) return true;
      return normalize(p.name).includes(q) || normalize(p.sku ?? "").includes(q) || normalize(p.categoryName ?? "").includes(q);
    });
  }, [data.products, query, filter]);

  const selected = data.products.find((p) => p.id === selectedId) ?? null;

  function openNew() {
    setNewError(undefined);
    setFormKey((k) => k + 1);
    setNewOpen(true);
  }

  return (
    <>
      <PageHeader
        title="Inventario"
        right={
          canManageProducts ? (
            <div className={styles.headerTools}>
              <IconButton label="Importar inventario masivo" onClick={() => setBulkOpen(true)}>
                <Upload />
              </IconButton>
              <IconButton label="Nuevo producto" variant="lime" onClick={openNew}>
                <Plus />
              </IconButton>
            </div>
          ) : undefined
        }
        actions={
          canManageProducts ? (
            <>
              <Button variant="outline" icon={<Upload />} onClick={() => setBulkOpen(true)}>
                Importar masivo
              </Button>
              <Button icon={<Plus />} onClick={openNew}>
                Nuevo producto
              </Button>
            </>
          ) : undefined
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
                <Button icon={<Plus />} onClick={openNew}>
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
        <EmptyState icon={<Search />} title="Sin resultados" description="Prueba con otro nombre o cambia el filtro." />
      ) : (
        <ul className={styles.list}>
          {filtered.map((p) => {
            const status = stockStatus(p);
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
                      {p.categoryName ?? "Sin categoría"} · <span className="num">{formatUSD(p.price)}</span>
                    </p>
                  </div>
                  <div className={styles.rowStock}>
                    {p.stock !== null && (
                      <span className={cx(styles.rowQty, "num")}>
                        {formatQty(p.stock)}
                        <small>uds</small>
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
        title="Nuevo producto"
        description="Precio, costo y el stock con el que empiezas."
        footer={
          <Button type="submit" form="new-product" block size="lg" icon={<Plus />} loading={creating}>
            Crear producto
          </Button>
        }
      >
        <ProductForm
          key={formKey}
          formId="new-product"
          categories={data.categories}
          showInitialStock
          error={newError}
          onSubmit={(values) => {
            setNewError(undefined);
            startCreating(async () => {
              const res = await createProductAction(values);
              if (res.error) {
                setNewError(res.error);
                return;
              }
              toast.success(`“${values.name}” agregado al inventario.`);
              setNewOpen(false);
            });
          }}
        />
      </Sheet>

      <ProductSheet
        product={selected}
        open={detailOpen && selected !== null}
        onClose={() => setDetailOpen(false)}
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
