import Link from "next/link";
import { AuthLayout } from "@/features/auth/auth-layout";
import { RegisterForm } from "@/features/auth/auth-forms";

export const metadata = { title: "Crear cuenta · TCP POS" };

export default function RegisterPage() {
  return (
    <AuthLayout
      title="Crea tu cuenta"
      subtitle="En un minuto tendrás tu punto de venta listo."
      footer={
        <>
          ¿Ya tienes cuenta? <Link href="/login">Entrar</Link>
        </>
      }
    >
      <RegisterForm />
    </AuthLayout>
  );
}
