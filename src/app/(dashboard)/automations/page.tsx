import { format } from "date-fns";
import { es } from "date-fns/locale";
import { Bell, CheckCheck } from "lucide-react";
import { getAppContext } from "@/lib/auth/context";
import { createServerSupabaseClient } from "@/lib/supabase/server";
import { Card, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { EmptyState } from "@/components/ui/empty-state";
import {
  markAllNotificationsReadAction,
  markNotificationReadAction,
} from "@/modules/directory/actions";

export const dynamic = "force-dynamic";

export default async function AutomationsPage() {
  const ctx = await getAppContext();
  const supabase = await createServerSupabaseClient();

  const { data } = await supabase
    .from("notifications")
    .select("*")
    .eq("business_id", ctx.business.id)
    .order("created_at", { ascending: false })
    .limit(50);

  const notifications = data ?? [];
  const unreadCount = notifications.filter((n) => !n.is_read).length;

  async function handleMarkAll() {
    "use server";
    await markAllNotificationsReadAction(ctx.business.id);
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold tracking-tight">Alertas y Automatizaciones</h1>
          <p className="text-sm text-[var(--muted-foreground)]">
            Alertas reales generadas automáticamente por stock bajo y diferencias de arqueo de caja.
          </p>
        </div>
        {unreadCount > 0 && (
          <form action={handleMarkAll}>
            <Button type="submit" variant="outline" size="sm">
              <CheckCheck className="h-4 w-4" />
              Marcar todas como leídas ({unreadCount})
            </Button>
          </form>
        )}
      </div>

      {notifications.length === 0 ? (
        <EmptyState
          icon={Bell}
          title="Sin notificaciones pendientes"
          description="Cuando un insumo baje del stock mínimo en una venta o exista una diferencia al cerrar caja, aparecerá automáticamente aquí."
        />
      ) : (
        <div className="space-y-2.5">
          {notifications.map((n) => (
            <Card
              key={n.id}
              className={n.is_read ? "opacity-65" : "border-[var(--brand)]/40"}
            >
              <CardContent className="p-4 flex items-start justify-between gap-4">
                <div className="space-y-1">
                  <div className="flex items-center gap-2">
                    <Badge
                      variant={
                        n.severity === "critical"
                          ? "destructive"
                          : n.severity === "warning"
                          ? "warning"
                          : "info"
                      }
                    >
                      {n.type}
                    </Badge>
                    <span className="text-xs text-[var(--muted-foreground)] tabular-nums">
                      {format(new Date(n.created_at), "dd MMM HH:mm", { locale: es })}
                    </span>
                  </div>
                  <p className="font-semibold text-sm">{n.title}</p>
                  <p className="text-xs text-[var(--muted-foreground)]">{n.message}</p>
                </div>
                {!n.is_read && (
                  <form
                    action={async () => {
                      "use server";
                      await markNotificationReadAction(n.id);
                    }}
                  >
                    <Button type="submit" size="sm" variant="ghost">
                      Leída
                    </Button>
                  </form>
                )}
              </CardContent>
            </Card>
          ))}
        </div>
      )}
    </div>
  );
}
