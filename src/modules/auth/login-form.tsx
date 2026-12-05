"use client";

import { useState, useTransition } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { AlertTriangle, ArrowRight, Lock, Mail } from "lucide-react";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input, Label } from "@/components/ui/input";
import { signInAction } from "./actions";

export function LoginForm({ isConfigured }: { isConfigured: boolean }) {
  const router = useRouter();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [isPending, startTransition] = useTransition();

  function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    startTransition(async () => {
      const res = await signInAction({ email, password });
      if (res.error) {
        toast.error(res.error);
      } else {
        toast.success("Bienvenido a TCP POS");
        router.push("/");
        router.refresh();
      }
    });
  }

  return (
    <div className="min-h-screen flex items-center justify-center p-4 bg-[var(--background)]">
      <div className="w-full max-w-md space-y-5">
        <div className="text-center space-y-2">
          <div className="mx-auto h-12 w-12 rounded-2xl bg-[var(--brand)] text-white flex items-center justify-center font-bold text-lg shadow-sm">
            TCP
          </div>
          <h1 className="text-2xl font-bold tracking-tight">TCP POS</h1>
          <p className="text-sm text-[var(--muted-foreground)]">
            Sistema Integral de Gestión Empresarial y Punto de Venta
          </p>
        </div>

        {!isConfigured && (
          <div className="rounded-xl border border-amber-500/40 bg-amber-500/10 p-4 text-xs space-y-2 text-amber-900 dark:text-amber-200">
            <div className="flex items-center gap-2 font-semibold">
              <AlertTriangle className="h-4 w-4 shrink-0" />
              <span>Falta completar la URL de Supabase en .env.local</span>
            </div>
            <p className="leading-relaxed">
              Tus llaves <code>NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY</code> y{" "}
              <code>SUPABASE_SECRET_KEY</code> ya están guardadas. Solo agrega{" "}
              <code>NEXT_PUBLIC_SUPABASE_URL=https://TU-REF.supabase.co</code> en{" "}
              <code>.env.local</code> y ejecuta <code>supabase/consolidated_setup.sql</code> en el SQL Editor de Supabase.
            </p>
          </div>
        )}

        <Card>
          <CardHeader>
            <CardTitle>Iniciar sesión</CardTitle>
            <CardDescription>
              Accede a tu panel de ventas, inventario y finanzas en tiempo real.
            </CardDescription>
          </CardHeader>
          <CardContent>
            <form onSubmit={handleSubmit} className="space-y-4">
              <div className="space-y-1.5">
                <Label htmlFor="login-email">Correo electrónico</Label>
                <div className="relative">
                  <Mail className="h-4 w-4 text-[var(--muted-foreground)] absolute left-3 top-3" />
                  <Input
                    id="login-email"
                    type="email"
                    required
                    placeholder="gerencia@tucomboperrero.com"
                    className="pl-9"
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                  />
                </div>
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="login-password">Contraseña</Label>
                <div className="relative">
                  <Lock className="h-4 w-4 text-[var(--muted-foreground)] absolute left-3 top-3" />
                  <Input
                    id="login-password"
                    type="password"
                    required
                    placeholder="••••••••"
                    className="pl-9"
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                  />
                </div>
              </div>

              <Button
                type="submit"
                className="w-full"
                disabled={isPending || !isConfigured}
              >
                {isPending ? "Verificando..." : "Entrar a TCP POS"}
                <ArrowRight className="h-4 w-4" />
              </Button>
            </form>

            <div className="mt-5 pt-4 border-t border-[var(--border)] text-center text-xs text-[var(--muted-foreground)]">
              ¿Primera vez configurando tu negocio?{" "}
              <Link
                href="/register"
                className="font-semibold text-[var(--brand)] hover:underline"
              >
                Crear cuenta administradora
              </Link>
            </div>
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
