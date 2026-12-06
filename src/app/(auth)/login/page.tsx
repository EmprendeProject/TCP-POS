import Link from "next/link";
import { AuthLayout } from "@/features/auth/auth-layout";
import { LoginForm } from "@/features/auth/auth-forms";

export const metadata = { title: "Entrar · TCP POS" };

export default function LoginPage() {
  return (
    <AuthLayout
      title="Hola de nuevo"
      subtitle="Entra para abrir tu caja y empezar a vender."
      footer={
        <>
          ¿No tienes cuenta? <Link href="/registro">Crear cuenta</Link>
        </>
      }
    >
      <LoginForm />
    </AuthLayout>
  );
}
