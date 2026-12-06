"use client";

import { useMemo, useState, useTransition } from "react";
import {
  Check,
  Copy,
  KeyRound,
  Link2,
  MessageCircle,
  Search,
  Trash2,
  TriangleAlert,
  UserPlus,
  Users,
} from "lucide-react";
import { cx } from "@/lib/cx";
import { formatDay } from "@/lib/format";
import { ROUTE_ORDER, type PermissionCode } from "@/lib/permissions";
import { Button } from "@/components/ui/button";
import { Chips, SearchField } from "@/components/ui/chips";
import { EmptyState } from "@/components/ui/empty-state";
import { TextField } from "@/components/ui/field";
import { IconButton } from "@/components/ui/icon-button";
import { Pill } from "@/components/ui/pill";
import { Sheet } from "@/components/ui/sheet";
import { useToast } from "@/components/ui/toast";
import { PageHeader } from "@/components/shell/page-header";
import { normalize } from "@/features/pos/cart";
import {
  createEmployeeDirectAction,
  createInviteAction,
  revokeInviteAction,
  updateEmployeeAction,
  type CreateDirectResult,
} from "./actions";
import type { EmployeesData, PendingInvite, RoleOption, TeamMember } from "./queries";
import { RolePicker } from "./role-picker";
import styles from "./employees.module.css";

type StatusFilter = "all" | "active" | "suspended";
type AddMode = "direct" | "invite";

const MODULE_LABELS: Record<string, string> = {
  "/": "Inicio",
  "/vender": "Vender",
  "/caja": "Caja",
  "/inventario": "Inventario",
  "/equipo": "Equipo",
};

function summarizeModules(permissions: PermissionCode[]): string {
  const mods = ROUTE_ORDER.filter((r) => permissions.includes(r.permission)).map((r) => MODULE_LABELS[r.href]);
  if (mods.length === 0) return "Sin módulos activos";
  return mods.join(" · ");
}

function generateEasyPassword(): string {
  const chars = "abcdefghjkmnpqrstuvwxyz23456789";
  let out = "";
  for (let i = 0; i < 8; i++) {
    out += chars[Math.floor(Math.random() * chars.length)];
  }
  return out;
}

function buildInviteUrl(token: string): string {
  if (typeof window === "undefined") return `/unirme/${token}`;
  return `${window.location.origin}/unirme/${token}`;
}

function openWhatsApp(text: string) {
  window.open(`https://wa.me/?text=${encodeURIComponent(text)}`, "_blank", "noopener,noreferrer");
}

export function EmployeesView({ data, businessName }: { data: EmployeesData; businessName: string }) {
  const toast = useToast();
  const [query, setQuery] = useState("");
  const [filter, setFilter] = useState<StatusFilter>("all");
  const [addOpen, setAddOpen] = useState(false);
  const [addMode, setAddMode] = useState<AddMode>("direct");
  const [addKey, setAddKey] = useState(0);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [detailOpen, setDetailOpen] = useState(false);
  const [revokingId, setRevokingId] = useState<string | null>(null);

  const counts = useMemo(() => {
    let active = 0;
    let paused = 0;
    for (const m of data.members) {
      if (m.status === "active") active++;
      else paused++;
    }
    return { active, paused, invites: data.invites.length };
  }, [data.members, data.invites.length]);

  const filtered = useMemo(() => {
    const q = normalize(query.trim());
    return data.members.filter((m) => {
      if (filter === "active" && m.status !== "active") return false;
      if (filter === "suspended" && m.status === "active") return false;
      if (!q) return true;
      return (
        normalize(m.fullName).includes(q) ||
        normalize(m.email ?? "").includes(q) ||
        normalize(m.roleName).includes(q)
      );
    });
  }, [data.members, query, filter]);

  const selected = data.members.find((m) => m.id === selectedId) ?? null;

  function openAdd(mode: AddMode) {
    setAddMode(mode);
    setAddKey((k) => k + 1);
    setAddOpen(true);
  }

  async function copyText(text: string, message: string) {
    try {
      await navigator.clipboard.writeText(text);
      toast.success(message);
    } catch {
      toast.info("No se pudo copiar automáticamente; selecciónalo manualmente.");
    }
  }

  async function revokeInvite(invite: PendingInvite) {
    setRevokingId(invite.configId);
    const res = await revokeInviteAction(invite.configId);
    setRevokingId(null);
    if (res.error) {
      toast.error(res.error);
      return;
    }
    toast.success("Invitación revocada.");
  }

  return (
    <>
      <PageHeader
        title="Equipo"
        right={
          <IconButton label="Agregar empleado" variant="lime" onClick={() => openAdd("direct")}>
            <UserPlus />
          </IconButton>
        }
        actions={
          <>
            <Button variant="outline" icon={<Link2 />} onClick={() => openAdd("invite")}>
              Invitar con enlace
            </Button>
            <Button icon={<UserPlus />} onClick={() => openAdd("direct")}>
              Agregar empleado
            </Button>
          </>
        }
      />

      {!data.adminConfigured && (
        <div className={styles.warnBanner} role="alert">
          <TriangleAlert aria-hidden />
          <div>
            <strong>Falta SUPABASE_SECRET_KEY en el servidor.</strong> Agrégala en tus variables de entorno (`.env.local` o
            Vercel) para crear accesos y enlaces de invitación automáticamente.
          </div>
        </div>
      )}

      <div className={styles.stats}>
        <div className={styles.stat}>
          <p className={styles.statLabel}>Activos</p>
          <p className={cx(styles.statValue, "num")}>{counts.active}</p>
        </div>
        <div className={styles.stat}>
          <p className={styles.statLabel}>Pausados</p>
          <p className={cx(styles.statValue, "num")}>{counts.paused}</p>
        </div>
        <div className={styles.stat}>
          <p className={styles.statLabel}>Invitaciones</p>
          <p className={cx(styles.statValue, "num")}>{counts.invites}</p>
        </div>
      </div>

      <div className={styles.quickBanner}>
        <div className={styles.quickBannerText}>
          <p className={styles.quickBannerTitle}>Acceso en PC de caja y teléfonos</p>
          <p className={styles.quickBannerSub}>
            Crea un acceso directo para la caja o envía un enlace por WhatsApp para que tu empleado se registre desde su móvil.
          </p>
        </div>
        <div className={styles.quickBannerActions}>
          <Button size="sm" icon={<UserPlus />} onClick={() => openAdd("direct")}>
            Crear acceso
          </Button>
          <Button size="sm" variant="light" icon={<Link2 />} onClick={() => openAdd("invite")}>
            Enlace de invitación
          </Button>
        </div>
      </div>

      {data.invites.length > 0 && (
        <section className={styles.sectionBlock} aria-label="Invitaciones pendientes">
          <div className={styles.sectionHeading}>
            <h2>Invitaciones pendientes</h2>
            <Pill tone="lime">{data.invites.length}</Pill>
          </div>
          <ul className={styles.inviteList}>
            {data.invites.map((inv) => {
              const url = buildInviteUrl(inv.token);
              const waMsg = `Hola${inv.employeeName ? ` ${inv.employeeName}` : ""}! Te invité a unirte a ${businessName} en TCP POS como ${inv.roleName}. Crea tu acceso aquí: ${url}`;
              return (
                <li key={inv.configId} className={styles.inviteCard}>
                  <div className={styles.inviteMain}>
                    <div className={styles.inviteTop}>
                      <span className={styles.inviteName}>{inv.employeeName || "Invitación abierta"}</span>
                      <Pill tone="blue">{inv.roleName}</Pill>
                    </div>
                    <span className={styles.inviteMeta}>
                      {summarizeModules(inv.permissions)} · vence {formatDay(inv.expiresAt)}
                    </span>
                  </div>
                  <div className={styles.inviteActions}>
                    <IconButton
                      label="Copiar enlace"
                      variant="soft"
                      size="sm"
                      onClick={() => void copyText(url, "Enlace copiado.")}
                    >
                      <Copy />
                    </IconButton>
                    <IconButton
                      label="Enviar por WhatsApp"
                      variant="soft"
                      size="sm"
                      onClick={() => openWhatsApp(waMsg)}
                    >
                      <MessageCircle />
                    </IconButton>
                    <IconButton
                      label="Revocar invitación"
                      variant="coral"
                      size="sm"
                      disabled={revokingId === inv.configId}
                      onClick={() => void revokeInvite(inv)}
                    >
                      <Trash2 />
                    </IconButton>
                  </div>
                </li>
              );
            })}
          </ul>
        </section>
      )}

      <div className={styles.toolbar}>
        <SearchField
          value={query}
          onChange={setQuery}
          placeholder="Buscar por nombre, correo o rol"
          className={styles.search}
        />
        <Chips<StatusFilter>
          label="Estado"
          value={filter}
          onChange={setFilter}
          options={[
            { value: "all", label: "Todos", count: data.members.length },
            { value: "active", label: "Activos", count: counts.active },
            { value: "suspended", label: "Pausados", count: counts.paused },
          ]}
        />
      </div>

      {filtered.length === 0 ? (
        <EmptyState
          icon={query ? <Search /> : <Users />}
          title={query ? "Sin resultados" : "Aún no hay empleados"}
          description={
            query
              ? "Prueba buscando con otro nombre o cambia el filtro."
              : "Agrega a tu gerente o cajeros para que usen el POS con sus propios permisos."
          }
          action={
            !query ? (
              <Button icon={<UserPlus />} onClick={() => openAdd("direct")}>
                Agregar empleado
              </Button>
            ) : undefined
          }
        />
      ) : (
        <ul className={styles.list}>
          {filtered.map((m) => (
            <li key={m.id}>
              <button
                type="button"
                className={cx(styles.memberRow, m.status !== "active" && styles.memberPaused)}
                onClick={() => {
                  setSelectedId(m.id);
                  setDetailOpen(true);
                }}
              >
                <span className={cx(styles.avatar, m.isOwner && styles.avatarDark)}>
                  {m.fullName.charAt(0).toUpperCase()}
                </span>
                <div className={styles.memberMain}>
                  <div className={styles.memberTop}>
                    <span className={styles.memberName}>{m.fullName}</span>
                    {m.isSelf && <Pill tone="neutral">Tú</Pill>}
                  </div>
                  <span className={styles.memberEmail}>{m.email || "Sin correo asignado"}</span>
                  <span className={styles.memberModules}>{summarizeModules(m.permissions)}</span>
                </div>
                <div className={styles.memberSide}>
                  <Pill tone={m.isOwner ? "dark" : "lime"}>{m.roleName}</Pill>
                  <Pill tone={m.status === "active" ? "green" : "coral"} dot>
                    {m.status === "active" ? "Activo" : "Pausado"}
                  </Pill>
                </div>
              </button>
            </li>
          ))}
        </ul>
      )}

      <AddMemberSheet
        key={addKey}
        open={addOpen}
        initialMode={addMode}
        roles={data.roles}
        businessName={businessName}
        onClose={() => setAddOpen(false)}
      />

      <MemberDetailSheet
        key={selected?.id ?? "none"}
        member={selected}
        roles={data.roles}
        open={detailOpen && selected !== null}
        onClose={() => setDetailOpen(false)}
      />
    </>
  );
}

/* ---------------------------------------------------------------------------------- */

function AddMemberSheet({
  open,
  initialMode,
  roles,
  businessName,
  onClose,
}: {
  open: boolean;
  initialMode: AddMode;
  roles: RoleOption[];
  businessName: string;
  onClose: () => void;
}) {
  const toast = useToast();
  const defaultRole = roles.find((r) => r.code === "cashier") ?? roles[0];
  const [mode, setMode] = useState<AddMode>(initialMode);
  const [fullName, setFullName] = useState("");
  const [email, setEmail] = useState("");
  const [phone, setPhone] = useState("");
  const [password, setPassword] = useState(() => generateEasyPassword());
  const [roleId, setRoleId] = useState(defaultRole?.id ?? "");
  const [permissions, setPermissions] = useState<PermissionCode[]>(defaultRole?.permissions ?? []);
  const [error, setError] = useState<string>();
  const [pending, startTransition] = useTransition();
  const [createdDirect, setCreatedDirect] = useState<CreateDirectResult["created"] | null>(null);
  const [createdInvite, setCreatedInvite] = useState<{ token: string; roleName: string } | null>(null);

  function selectRole(role: RoleOption) {
    setRoleId(role.id);
    setPermissions(role.permissions);
  }

  function submitDirect() {
    setError(undefined);
    startTransition(async () => {
      const res = await createEmployeeDirectAction({
        fullName,
        email,
        password,
        phone: phone.trim() || undefined,
        roleId,
        permissions,
      });
      if (res.error || !res.created) {
        setError(res.error ?? "No se pudo crear el empleado.");
        return;
      }
      toast.success(`Acceso creado para ${res.created.fullName}.`);
      setCreatedDirect(res.created);
    });
  }

  function submitInvite() {
    setError(undefined);
    startTransition(async () => {
      const res = await createInviteAction({
        employeeName: fullName.trim() || undefined,
        roleId,
        permissions,
      });
      if (res.error || !res.token) {
        setError(res.error ?? "No se pudo generar el enlace.");
        return;
      }
      toast.success("Enlace de invitación listo.");
      setCreatedInvite({ token: res.token, roleName: res.roleName ?? "Empleado" });
    });
  }

  async function copy(text: string, msg: string) {
    try {
      await navigator.clipboard.writeText(text);
      toast.success(msg);
    } catch {
      toast.info("Cópialo manualmente desde la pantalla.");
    }
  }

  const done = createdDirect !== null || createdInvite !== null;

  const inviteUrl = createdInvite ? buildInviteUrl(createdInvite.token) : "";
  const loginUrl = typeof window !== "undefined" ? `${window.location.origin}/login` : "/login";

  return (
    <Sheet
      open={open}
      onClose={onClose}
      dismissible={!pending}
      size="lg"
      title={done ? "Acceso listo" : mode === "direct" ? "Agregar empleado" : "Invitar con enlace"}
      description={
        done
          ? "Compártelo para que pueda entrar desde la PC de caja o su teléfono."
          : mode === "direct"
            ? "Crea su usuario y contraseña para que entre de inmediato."
            : "Envíale un enlace por WhatsApp para que cree su propia cuenta."
      }
      footer={
        done ? (
          <Button block size="lg" onClick={onClose}>
            Listo
          </Button>
        ) : mode === "direct" ? (
          <Button block size="lg" icon={<UserPlus />} loading={pending} onClick={submitDirect}>
            Crear acceso
          </Button>
        ) : (
          <Button block size="lg" icon={<Link2 />} loading={pending} onClick={submitInvite}>
            Generar enlace de invitación
          </Button>
        )
      }
    >
      {createdDirect ? (
        <div className={styles.readyBox}>
          <span className={styles.readyIcon}>
            <Check aria-hidden />
          </span>
          <p className={styles.readyTitle}>{createdDirect.fullName} ya tiene acceso</p>
          <p className={styles.readySub}>
            {createdDirect.linkedExistingAccount
              ? `Vinculamos su cuenta existente como ${createdDirect.roleName}. Puede entrar con su contraseña habitual.`
              : `Ya puede iniciar sesión como ${createdDirect.roleName} desde la PC o su celular.`}
          </p>
          <div className={styles.credBox}>
            <div className={styles.credRow}>
              <span>Acceso</span>
              <strong>{loginUrl}</strong>
            </div>
            <div className={styles.credRow}>
              <span>Correo</span>
              <strong>{createdDirect.email}</strong>
            </div>
            {!createdDirect.linkedExistingAccount && (
              <div className={styles.credRow}>
                <span>Contraseña</span>
                <strong>{createdDirect.password}</strong>
              </div>
            )}
            <div className={styles.credRow}>
              <span>Rol</span>
              <strong>{createdDirect.roleName}</strong>
            </div>
          </div>
          <div className={styles.shareActions}>
            <Button
              variant="soft"
              icon={<Copy />}
              onClick={() => {
                const msg = createdDirect.linkedExistingAccount
                  ? `Ya tienes acceso a ${businessName} (${createdDirect.roleName}) en ${loginUrl} con tu correo ${createdDirect.email}.`
                  : `Acceso a ${businessName} (${createdDirect.roleName})\nWeb: ${loginUrl}\nCorreo: ${createdDirect.email}\nClave: ${createdDirect.password}`;
                void copy(msg, "Credenciales copiadas.");
              }}
            >
              Copiar
            </Button>
            <Button
              icon={<MessageCircle />}
              onClick={() => {
                const msg = createdDirect.linkedExistingAccount
                  ? `Hola ${createdDirect.fullName}! Ya tienes acceso a ${businessName} como ${createdDirect.roleName}. Entra aquí: ${loginUrl} con tu correo ${createdDirect.email}.`
                  : `Hola ${createdDirect.fullName}! Aquí tienes tu acceso a ${businessName} (${createdDirect.roleName}) para entrar desde la PC o tu teléfono:\n\nLink: ${loginUrl}\nCorreo: ${createdDirect.email}\nClave: ${createdDirect.password}`;
                openWhatsApp(msg);
              }}
            >
              WhatsApp
            </Button>
          </div>
        </div>
      ) : createdInvite ? (
        <div className={styles.readyBox}>
          <span className={styles.readyIcon}>
            <Link2 aria-hidden />
          </span>
          <p className={styles.readyTitle}>Enlace listo para compartir</p>
          <p className={styles.readySub}>
            Al abrirlo en su teléfono o PC, creará su cuenta y entrará directo como <strong>{createdInvite.roleName}</strong>.
            Vence en 7 días (un solo uso).
          </p>
          <div className={styles.linkBox}>{inviteUrl}</div>
          <div className={styles.shareActions}>
            <Button variant="soft" icon={<Copy />} onClick={() => void copy(inviteUrl, "Enlace copiado.")}>
              Copiar enlace
            </Button>
            <Button
              icon={<MessageCircle />}
              onClick={() =>
                openWhatsApp(
                  `Hola${fullName.trim() ? ` ${fullName.trim()}` : ""}! Te invité a unirte a ${businessName} en TCP POS como ${createdInvite.roleName}. Regístrate desde tu teléfono o PC aquí: ${inviteUrl}`
                )
              }
            >
              WhatsApp
            </Button>
          </div>
        </div>
      ) : (
        <>
          <div className={styles.modeTabs} role="tablist" aria-label="Forma de alta">
            <button
              type="button"
              role="tab"
              aria-selected={mode === "direct"}
              className={cx(styles.modeTab, mode === "direct" && styles.modeTabActive)}
              onClick={() => {
                setMode("direct");
                setError(undefined);
              }}
            >
              <UserPlus aria-hidden />
              Crear acceso
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={mode === "invite"}
              className={cx(styles.modeTab, mode === "invite" && styles.modeTabActive)}
              onClick={() => {
                setMode("invite");
                setError(undefined);
              }}
            >
              <Link2 aria-hidden />
              Enlace de registro
            </button>
          </div>

          <div className={styles.form}>
            <TextField
              label={mode === "direct" ? "Nombre completo" : "Nombre (opcional)"}
              placeholder="Ej. María González"
              value={fullName}
              onChange={(e) => setFullName(e.target.value)}
            />

            {mode === "direct" && (
              <>
                <TextField
                  label="Correo para entrar"
                  type="email"
                  placeholder="maria@tunegocio.com"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                />

                <div className={styles.pwRow}>
                  <TextField
                    className={styles.pwField}
                    label="Contraseña inicial"
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    hint="Mínimo 6 caracteres. La podrá usar en PC y móvil."
                  />
                  <Button
                    variant="soft"
                    size="md"
                    icon={<KeyRound />}
                    onClick={() => setPassword(generateEasyPassword())}
                    title="Generar otra clave"
                  >
                    Otra
                  </Button>
                </div>

                <TextField
                  label="Teléfono (opcional)"
                  type="tel"
                  placeholder="Ej. 0412-1234567"
                  value={phone}
                  onChange={(e) => setPhone(e.target.value)}
                />
              </>
            )}

            <RolePicker
              roles={roles}
              roleId={roleId}
              permissions={permissions}
              disabled={pending}
              onSelectRole={selectRole}
              onChangePermissions={setPermissions}
            />

            {error && <p className={styles.error}>{error}</p>}
          </div>
        </>
      )}
    </Sheet>
  );
}

/* ---------------------------------------------------------------------------------- */

function MemberDetailSheet({
  member,
  roles,
  open,
  onClose,
}: {
  member: TeamMember | null;
  roles: RoleOption[];
  open: boolean;
  onClose: () => void;
}) {
  const toast = useToast();
  const [fullName, setFullName] = useState(member?.fullName ?? "");
  const [phone, setPhone] = useState(member?.phone ?? "");
  const [roleId, setRoleId] = useState(member?.roleId ?? roles[0]?.id ?? "");
  const [status, setStatus] = useState<"active" | "suspended">(member?.status === "active" ? "active" : "suspended");
  const [permissions, setPermissions] = useState<PermissionCode[]>(member?.permissions ?? []);
  const [newPassword, setNewPassword] = useState("");
  const [error, setError] = useState<string>();
  const [pending, startTransition] = useTransition();

  if (!member) return null;
  const current = member;

  function save() {
    setError(undefined);
    startTransition(async () => {
      const res = await updateEmployeeAction({
        id: current.id,
        fullName,
        phone: phone.trim() || undefined,
        roleId,
        status,
        permissions,
        newPassword: newPassword.trim() || undefined,
      });
      if (res.error) {
        setError(res.error);
        return;
      }
      toast.success("Cambios guardados.");
      onClose();
    });
  }

  return (
    <Sheet
      open={open}
      onClose={onClose}
      dismissible={!pending}
      size="lg"
      headerStart={
        <span className={cx(styles.avatar, current.isOwner && styles.avatarDark)}>
          {current.fullName.charAt(0).toUpperCase()}
        </span>
      }
      title={current.fullName}
      description={current.email || current.roleName}
      footer={
        !current.isOwner ? (
          <Button block size="lg" loading={pending} onClick={save}>
            Guardar cambios
          </Button>
        ) : undefined
      }
    >
      {current.isOwner ? (
        <div className={styles.ownerNote}>
          <strong>Propietario del negocio.</strong> Esta cuenta siempre conserva acceso completo a todos los módulos, caja,
          tasa y administración del equipo.
        </div>
      ) : (
        <div className={styles.form}>
          <div className={styles.statusRow}>
            <div className={styles.statusInfo}>
              <strong>{status === "active" ? "Acceso activo" : "Acceso pausado"}</strong>
              <small>
                {status === "active"
                  ? "Puede entrar al POS desde PC y teléfono."
                  : "No puede entrar hasta que reactives su cuenta."}
              </small>
            </div>
            <button
              type="button"
              role="switch"
              aria-checked={status === "active"}
              aria-label="Activar o pausar acceso del empleado"
              disabled={pending || current.isSelf}
              className={cx(styles.miniSwitch, status === "active" && styles.miniSwitchOn)}
              onClick={() => setStatus((s) => (s === "active" ? "suspended" : "active"))}
            >
              <span />
            </button>
          </div>

          <TextField label="Nombre" value={fullName} onChange={(e) => setFullName(e.target.value)} disabled={pending} />
          <TextField
            label="Teléfono (opcional)"
            type="tel"
            value={phone}
            onChange={(e) => setPhone(e.target.value)}
            disabled={pending}
          />

          <RolePicker
            roles={roles}
            roleId={roleId}
            permissions={permissions}
            disabled={pending}
            onSelectRole={(role) => {
              setRoleId(role.id);
              setPermissions(role.permissions);
            }}
            onChangePermissions={setPermissions}
          />

          <div className={styles.pwRow}>
            <TextField
              className={styles.pwField}
              label="Restablecer contraseña (opcional)"
              placeholder="Dejar vacío para mantener la actual"
              value={newPassword}
              onChange={(e) => setNewPassword(e.target.value)}
              disabled={pending}
            />
            <Button
              variant="soft"
              size="md"
              icon={<KeyRound />}
              disabled={pending}
              onClick={() => setNewPassword(generateEasyPassword())}
            >
              Generar
            </Button>
          </div>

          {error && <p className={styles.error}>{error}</p>}
        </div>
      )}
    </Sheet>
  );
}
