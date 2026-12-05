# TCP POS — Sistema Integral de Gestión Empresarial

Plataforma modular **POS + ERP multi-tenant y multimoneda (USD / VES)** desarrollada inicialmente para **Tu Combo Perrero (Venezuela)** y diseñada para escalar a SaaS comercial.

## Stack Tecnológico

- **Frontend / Server:** Next.js 15 (App Router), React 19, TypeScript, Tailwind CSS v4, Radix/shadcn UI, Lucide Icons, Recharts, PWA instalable.
- **Base de datos y Plataforma:** PostgreSQL 17 en Supabase (Auth, RLS multi-tenant, Realtime para KDS, funciones RPC atómicas e idempotentes).

## Puesta en marcha (2 pasos)

1. **Configurar variables en `.env.local`:**
   ```env
   NEXT_PUBLIC_SUPABASE_URL=https://TU-PROJECT-REF.supabase.co
   NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY=sb_publishable_...
   SUPABASE_SECRET_KEY=sb_secret_...
   GEMINI_API_KEY=... # Solo servidor (TCP AI y chatbot futuro)
   GEMINI_MODEL=gemini-4-hydrogen
   NEXT_PUBLIC_APP_URL=http://localhost:3000
   ```
2. **Aplicar el esquema en Supabase:**
   Ejecuta el script consolidado [`supabase/consolidated_setup.sql`](supabase/consolidated_setup.sql) (o las migraciones en orden `supabase/migrations/0001_*.sql` → `0006_*.sql`) en el **SQL Editor** de tu proyecto Supabase.
3. **Ejecutar localmente:**
   ```bash
   npm install
   npm run dev
   ```
   Abre `http://localhost:3000`, crea tu cuenta administradora y completa el **Onboarding** (puedes iniciar en limpio o activar el entorno demo de *Tu Combo Perrero* claramente etiquetado y removible desde Configuración).
