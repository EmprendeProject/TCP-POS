"use client";

import { useState, useTransition, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import { ArrowRight, LogOut } from "lucide-react";
import authStyles from "@/features/auth/auth.module.css";
import { ROUTE_ORDER, type PermissionCode } from "@/lib/permissions";
import { Button, ButtonLink } from "@/components/ui/button";
import { TextField } from "@/components/ui/field";
import { Pill } from "@/components/ui/pill";
import { acceptInviteAction, acceptInviteForCurrentUserAction, signOutForInviteAction } from "./actions";
import styles from "./employees.module.css";

const MODULE_LABELS: Record<string, string> = {
  "/": "Inicio",
  "/vender": "Vender",
  "/caja": "Caja",
  "/inventario": "Inventario",
  "/equipo": "Equipo",
};

export function JoinInviteForm({
  token,
  businessName,
  roleName,
  defaultName,
  permissions,
  signedInEmail,
  alreadyMember,
}: {
  token: string;
  businessName: string;
  roleName: string;
  defaultName: string;
  permissions: PermissionCode[];
  signedInEmail: string | null;
  alreadyMember: boolean;
}) {
  const router = useRouter();
  const [fullName, setFullName] = useState(defaultName);
  const [email, setEmail] = useState("");
  const [phone, setPhone] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string>();
  const [pending, startTransition] = useTransition();

  const modules = ROUTE_ORDER.filter((r) => permissions.includes(r.permission)).map((r) => MODULE_LABELS[r.href]);

  function onSubmit(e: FormEvent) {
    e.preventDefault();
    setError(undefined);
    startTransition(async () => {
      const res = await acceptInviteAction({
        token,
        fullName,
        email,
        password,
        phone: phone.trim() || undefined,
      });
      if (res.error) {
        setError(res.error);
        return;
      }
      router.push(res.redirectTo ?? "/");
      router.refresh();
    });
  }

  function joinAsCurrent() {
    setError(undefined);
    startTransition(async () => {
      const res = await acceptInviteForCurrentUserAction(token);
      if (res.error) {
        setError(res.error);
        return;
      }
      router.push(res.redirectTo ?? "/");
      router.refresh();
    });
  }

  return (
    <div className={styles.joinBox}>
      <div className={styles.invitePills}>
        <Pill tone="dark" size="md">
          Rol: {roleName}
        </Pill>
        {modules.map((m) => (
          <Pill key={m} tone="lime" size="md">
            {m}
          </Pill>
        ))}
      </div>

      {alreadyMember ? (
        <>
          <p className={authStyles.notice}>
            Ya formas parte de <strong>{businessName}</strong> con la cuenta <strong>{signedInEmail}</strong>. Comparte
            este enlace con tu empleado para que cree su acceso.
          </p>
          <ButtonLink href="/equipo" size="lg" block iconRight={<ArrowRight />}>
            Volver a Equipo
          </ButtonLink>
        </>
      ) : signedInEmail ? (
        <>
          <p className={authStyles.notice}>
            Tienes sesión abierta como <strong>{signedInEmail}</strong>. Puedes unirte con esta cuenta o cerrar sesión para
            crear un usuario nuevo.
          </p>
          {error && <p className={authStyles.alert}>{error}</p>}
          <Button size="lg" block loading={pending} iconRight={<ArrowRight />} onClick={joinAsCurrent}>
            Unirme con esta cuenta
          </Button>
          <Button
            variant="soft"
            size="md"
            block
            icon={<LogOut />}
            disabled={pending}
            onClick={() => startTransition(() => signOutForInviteAction(token))}
          >
            Usar otra cuenta
          </Button>
        </>
      ) : (
        <form className={authStyles.form} onSubmit={onSubmit} noValidate>
          <TextField
            label="Tu nombre"
            placeholder="Nombre y apellido"
            autoComplete="name"
            value={fullName}
            onChange={(e) => setFullName(e.target.value)}
            required
          />
          <TextField
            label="Correo electrónico"
            type="email"
            placeholder="tu@correo.com"
            autoComplete="email"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            required
          />
          <TextField
            label="Contraseña"
            type="password"
            placeholder="Mínimo 6 caracteres"
            autoComplete="new-password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            hint="La usarás para entrar en la PC de caja o en tu teléfono."
            required
          />
          <TextField
            label="Teléfono (opcional)"
            type="tel"
            placeholder="Ej. 0412-1234567"
            autoComplete="tel"
            value={phone}
            onChange={(e) => setPhone(e.target.value)}
          />
          {error && <p className={authStyles.alert}>{error}</p>}
          <Button type="submit" size="lg" block loading={pending} iconRight={<ArrowRight />}>
            Crear mi acceso
          </Button>
        </form>
      )}
    </div>
  );
}
