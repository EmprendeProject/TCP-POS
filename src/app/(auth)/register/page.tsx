"use client";

import { useState, useTransition } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { ArrowRight, Lock, Mail, User } from "lucide-react";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input, Label } from "@/components/ui/input";
import { signUpAction } from "@/modules/auth/actions";

export default function RegisterPage() {
  const router = useRouter();
  const [fullName, setFullName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [isPending, startTransition] = useTransition();

  function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    startTransition(async () => {
      const res = await signUpAction({ fullName, email, password });
      if (res.error) {
        toast.error(res.error);
      } else if (res.needsEmailConfirmation) {
        toast.success(
          "Cuenta creada. Revisa tu correo para confirmar tu acceso y luego inicia sesión."
        );
        router.push("/login");
      } else {
        toast.success("Cuenta creada. Ahora configura tu negocio.");
        router.push("/onboarding");
      }
    });
  }

  return (
    <div className="min-h-screen flex items-center justify-center p-4 bg-[var(--background)]">
      <div className="w-full max-w-md space-y-5">
        <div className="text-center space-y-2">
          <div className="mx-auto h-14 w-14 rounded-full bg-[var(--brand)] text-white flex items-center justify-center font-bold text-lg shadow-float">
            TCP
          </div>
          <h1 className="text-2xl font-bold tracking-tight">Crear cuenta</h1>
          <p className="text-sm text-[var(--muted-foreground)]">
            Registra al propietario o administrador principal del negocio
          </p>
        </div>

        <Card>
          <CardHeader>
            <CardTitle>Nueva cuenta TCP POS</CardTitle>
            <CardDescription>
              Después de registrarte podrás crear tu negocio y sucursal principal.
            </CardDescription>
          </CardHeader>
          <CardContent>
            <form onSubmit={handleSubmit} className="space-y-4">
              <div className="space-y-1.5">
                <Label htmlFor="reg-name">Nombre completo</Label>
                <div className="relative">
                  <User className="h-4 w-4 text-[var(--muted-foreground)] absolute left-3 top-3" />
                  <Input
                    id="reg-name"
                    required
                    placeholder="Ej. Brayan Domínguez"
                    className="pl-9"
                    value={fullName}
                    onChange={(e) => setFullName(e.target.value)}
                  />
                </div>
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="reg-email">Correo electrónico</Label>
                <div className="relative">
                  <Mail className="h-4 w-4 text-[var(--muted-foreground)] absolute left-3 top-3" />
                  <Input
                    id="reg-email"
                    type="email"
                    required
                    placeholder="tu@correo.com"
                    className="pl-9"
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                  />
                </div>
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="reg-pass">Contraseña (mínimo 6 caracteres)</Label>
                <div className="relative">
                  <Lock className="h-4 w-4 text-[var(--muted-foreground)] absolute left-3 top-3" />
                  <Input
                    id="reg-pass"
                    type="password"
                    minLength={6}
                    required
                    placeholder="••••••••"
                    className="pl-9"
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                  />
                </div>
              </div>

              <Button type="submit" className="w-full" disabled={isPending}>
                {isPending ? "Creando cuenta..." : "Continuar al onboarding"}
                <ArrowRight className="h-4 w-4" />
              </Button>
            </form>

            <div className="mt-5 pt-4 border-t border-[var(--border)] text-center text-xs text-[var(--muted-foreground)]">
              ¿Ya tienes cuenta?{" "}
              <Link
                href="/login"
                className="font-semibold text-[var(--brand)] hover:underline"
              >
                Iniciar sesión
              </Link>
            </div>
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
