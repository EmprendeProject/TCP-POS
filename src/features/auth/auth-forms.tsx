"use client";

import { useState, useTransition, type FormEvent } from "react";
import { ArrowRight } from "lucide-react";
import { Button } from "@/components/ui/button";
import { NumberField, TextField, parseNumber } from "@/components/ui/field";
import { createBusinessAction, signInAction, signUpAction, type AuthResult } from "./actions";
import styles from "./auth.module.css";

function useAuthSubmit(action: (fd: FormData) => Promise<AuthResult>) {
  const [result, setResult] = useState<AuthResult>({});
  const [pending, startTransition] = useTransition();

  function onSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const formData = new FormData(e.currentTarget);
    setResult({});
    startTransition(async () => {
      const res = await action(formData);
      if (res) setResult(res);
    });
  }

  return { result, pending, onSubmit };
}

export function LoginForm() {
  const { result, pending, onSubmit } = useAuthSubmit(signInAction);
  return (
    <form className={styles.form} onSubmit={onSubmit} noValidate>
      <TextField label="Correo" name="email" type="email" autoComplete="email" placeholder="tu@correo.com" required />
      <TextField
        label="Contraseña"
        name="password"
        type="password"
        autoComplete="current-password"
        placeholder="••••••••"
        required
      />
      {result.error && <p className={styles.alert}>{result.error}</p>}
      <Button type="submit" size="lg" block loading={pending} iconRight={<ArrowRight />}>
        Entrar
      </Button>
    </form>
  );
}

export function RegisterForm() {
  const { result, pending, onSubmit } = useAuthSubmit(signUpAction);
  if (result.message) return <p className={styles.notice}>{result.message}</p>;
  return (
    <form className={styles.form} onSubmit={onSubmit} noValidate>
      <TextField label="Tu nombre" name="fullName" autoComplete="name" placeholder="Nombre y apellido" required />
      <TextField label="Correo" name="email" type="email" autoComplete="email" placeholder="tu@correo.com" required />
      <TextField
        label="Contraseña"
        name="password"
        type="password"
        autoComplete="new-password"
        placeholder="Mínimo 6 caracteres"
        required
      />
      {result.error && <p className={styles.alert}>{result.error}</p>}
      <Button type="submit" size="lg" block loading={pending} iconRight={<ArrowRight />}>
        Crear cuenta
      </Button>
    </form>
  );
}

export function OnboardingForm({ defaultName }: { defaultName: string }) {
  const [error, setError] = useState<string>();
  const [pending, startTransition] = useTransition();

  function onSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const fd = new FormData(e.currentTarget);
    const rate = parseNumber(String(fd.get("rate") ?? ""));
    setError(undefined);
    startTransition(async () => {
      const res = await createBusinessAction({
        businessName: String(fd.get("businessName") ?? ""),
        fullName: String(fd.get("fullName") ?? ""),
        rate: Number.isFinite(rate) ? rate : 0,
      });
      if (res?.error) setError(res.error);
    });
  }

  return (
    <form className={styles.form} onSubmit={onSubmit} noValidate>
      <TextField label="Nombre del negocio" name="businessName" placeholder="Ej. Bodega La Esquina" required />
      <TextField label="Tu nombre" name="fullName" defaultValue={defaultName} autoComplete="name" required />
      <NumberField
        label="Tasa del día"
        name="rate"
        prefix="Bs"
        placeholder="36,50"
        hint="Bolívares por cada dólar. La puedes cambiar cuando quieras."
        required
      />
      {error && <p className={styles.alert}>{error}</p>}
      <Button type="submit" size="lg" block loading={pending} iconRight={<ArrowRight />}>
        Crear negocio
      </Button>
    </form>
  );
}
