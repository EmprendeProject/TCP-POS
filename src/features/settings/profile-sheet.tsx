"use client";

import { useEffect, useState, useTransition } from "react";
import { Building2, Check, User } from "lucide-react";
import { BRAND_ACCENTS } from "@/lib/branding";
import { cx } from "@/lib/cx";
import { Button } from "@/components/ui/button";
import { TextField } from "@/components/ui/field";
import { ImagePicker } from "@/components/ui/image-picker";
import { Pill } from "@/components/ui/pill";
import { Sheet } from "@/components/ui/sheet";
import { useToast } from "@/components/ui/toast";
import { LogoMark } from "@/components/shell/logo";
import type { ShellInfo } from "@/components/shell/shell-context";
import { updateBusinessProfileAction, updateProfileAction } from "./actions";
import styles from "./profile-sheet.module.css";

type Tab = "business" | "profile";

export function ProfileSettingsSheet({
  open,
  onClose,
  info,
}: {
  open: boolean;
  onClose: () => void;
  info: ShellInfo;
}) {
  const toast = useToast();
  const [tab, setTab] = useState<Tab>(info.canManageBusiness ? "business" : "profile");

  // Negocio
  const [bizName, setBizName] = useState(info.businessName);
  const [branchName, setBranchName] = useState(info.branchName);
  const [taxId, setTaxId] = useState(info.businessTaxId ?? "");
  const [bizPhone, setBizPhone] = useState(info.businessPhone ?? "");
  const [address, setAddress] = useState(info.businessAddress ?? "");
  const [logoUrl, setLogoUrl] = useState<string | null>(info.businessLogoUrl);
  const [brandColor, setBrandColor] = useState(info.brandColor);

  // Perfil personal
  const [fullName, setFullName] = useState(info.userName);
  const [userPhone, setUserPhone] = useState(info.userPhone ?? "");
  const [avatarUrl, setAvatarUrl] = useState<string | null>(info.avatarUrl);

  const [error, setError] = useState<string>();
  const [pending, startTransition] = useTransition();

  useEffect(() => {
    if (!open) return;
    setTab(info.canManageBusiness ? "business" : "profile");
    setBizName(info.businessName);
    setBranchName(info.branchName);
    setTaxId(info.businessTaxId ?? "");
    setBizPhone(info.businessPhone ?? "");
    setAddress(info.businessAddress ?? "");
    setLogoUrl(info.businessLogoUrl);
    setBrandColor(info.brandColor);
    setFullName(info.userName);
    setUserPhone(info.userPhone ?? "");
    setAvatarUrl(info.avatarUrl);
    setError(undefined);
  }, [open, info]);

  function saveBusiness() {
    setError(undefined);
    startTransition(async () => {
      const res = await updateBusinessProfileAction({
        name: bizName,
        branchName,
        taxId: taxId.trim() || undefined,
        phone: bizPhone.trim() || undefined,
        address: address.trim() || undefined,
        logoUrl,
        primaryColor: brandColor,
      });
      if (res.error) {
        setError(res.error);
        return;
      }
      toast.success("Datos del negocio actualizados.");
      onClose();
    });
  }

  function saveProfile() {
    setError(undefined);
    startTransition(async () => {
      const res = await updateProfileAction({
        fullName,
        phone: userPhone.trim() || undefined,
        avatarUrl,
      });
      if (res.error) {
        setError(res.error);
        return;
      }
      toast.success("Tu perfil fue actualizado.");
      onClose();
    });
  }

  return (
    <Sheet
      open={open}
      onClose={onClose}
      dismissible={!pending}
      size="lg"
      title={info.canManageBusiness ? "Personalizar negocio y perfil" : "Mi perfil"}
      description={
        info.canManageBusiness
          ? "Logo de tu empresa, color de marca y tus datos personales."
          : "Actualiza tu nombre, foto y teléfono."
      }
      footer={
        <Button
          block
          size="lg"
          loading={pending}
          onClick={tab === "business" && info.canManageBusiness ? saveBusiness : saveProfile}
        >
          Guardar cambios
        </Button>
      }
    >
      {info.canManageBusiness && (
        <div className={styles.tabs} role="tablist" aria-label="Sección">
          <button
            type="button"
            role="tab"
            aria-selected={tab === "business"}
            className={cx(styles.tab, tab === "business" && styles.tabActive)}
            onClick={() => {
              setTab("business");
              setError(undefined);
            }}
          >
            <Building2 aria-hidden />
            Mi negocio
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={tab === "profile"}
            className={cx(styles.tab, tab === "profile" && styles.tabActive)}
            onClick={() => {
              setTab("profile");
              setError(undefined);
            }}
          >
            <User aria-hidden />
            Mi perfil
          </button>
        </div>
      )}

      {tab === "business" && info.canManageBusiness ? (
        <div className={styles.form}>
          <ImagePicker
            label="Logo de la empresa"
            hint="Aparece en la barra superior, el menú y las invitaciones al equipo."
            value={logoUrl}
            folder="branding"
            shape="square"
            fit="contain"
            maxSize={512}
            preserveAlpha
            fallback={<LogoMark size={44} />}
            disabled={pending}
            onChange={setLogoUrl}
          />

          <TextField
            label="Nombre del negocio"
            placeholder="Ej. Bodegón La Esquina"
            value={bizName}
            onChange={(e) => setBizName(e.target.value)}
            disabled={pending}
          />

          <div className={styles.row2}>
            <TextField
              label="Sucursal"
              placeholder="Ej. Principal"
              value={branchName}
              onChange={(e) => setBranchName(e.target.value)}
              disabled={pending}
            />
            <TextField
              label="RIF (opcional)"
              placeholder="Ej. J-12345678-9"
              value={taxId}
              onChange={(e) => setTaxId(e.target.value)}
              disabled={pending}
            />
          </div>

          <TextField
            label="Teléfono del negocio (opcional)"
            type="tel"
            placeholder="Ej. 0412-1234567"
            value={bizPhone}
            onChange={(e) => setBizPhone(e.target.value)}
            disabled={pending}
          />

          <TextField
            label="Dirección (opcional)"
            placeholder="Ej. Av. Principal, Local 4, Caracas"
            value={address}
            onChange={(e) => setAddress(e.target.value)}
            disabled={pending}
          />

          <div>
            <p className={styles.sectionLabel}>Color de acento</p>
            <div className={styles.swatches} role="radiogroup" aria-label="Color de marca">
              {BRAND_ACCENTS.map((accent) => {
                const active = brandColor.toLowerCase() === accent.lime.toLowerCase();
                return (
                  <button
                    key={accent.id}
                    type="button"
                    role="radio"
                    aria-checked={active}
                    className={cx(styles.swatch, active && styles.swatchActive)}
                    disabled={pending}
                    onClick={() => setBrandColor(accent.lime)}
                  >
                    <span className={styles.swatchDot} style={{ background: accent.lime }}>
                      {active && <Check aria-hidden />}
                    </span>
                    <span>{accent.name}</span>
                  </button>
                );
              })}
            </div>
          </div>

          {error && <p className={styles.error}>{error}</p>}
        </div>
      ) : (
        <div className={styles.form}>
          <ImagePicker
            label="Foto de perfil"
            hint="Se muestra en tu barra superior y menú de cuenta."
            value={avatarUrl}
            folder="avatars"
            shape="circle"
            fit="cover"
            maxSize={400}
            disabled={pending}
            onChange={setAvatarUrl}
          />

          <TextField
            label="Tu nombre"
            placeholder="Nombre y apellido"
            value={fullName}
            onChange={(e) => setFullName(e.target.value)}
            disabled={pending}
          />

          <TextField
            label="Teléfono personal (opcional)"
            type="tel"
            placeholder="Ej. 0414-1234567"
            value={userPhone}
            onChange={(e) => setUserPhone(e.target.value)}
            disabled={pending}
          />

          <div className={styles.accountCard}>
            <span>{info.email}</span>
            <Pill tone="dark">{info.roleName}</Pill>
          </div>

          {error && <p className={styles.error}>{error}</p>}
        </div>
      )}
    </Sheet>
  );
}
