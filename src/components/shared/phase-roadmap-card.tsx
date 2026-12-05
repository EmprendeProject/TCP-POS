import Link from "next/link";
import { ArrowRight, Database, Layers } from "lucide-react";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";

export function ModuleRoadmapNotice({
  title,
  phase,
  description,
  readyTables,
  plannedFeatures,
  relatedLinks,
}: {
  title: string;
  phase: string;
  description: string;
  readyTables: string[];
  plannedFeatures: string[];
  relatedLinks: { label: string; href: string }[];
}) {
  return (
    <div className="max-w-3xl space-y-6">
      <div className="space-y-2">
        <Badge variant="brand">{phase}</Badge>
        <h1 className="text-2xl font-bold tracking-tight">{title}</h1>
        <p className="text-sm text-[var(--muted-foreground)] leading-relaxed">
          {description}
        </p>
      </div>

      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2 text-base">
            <Database className="h-4 w-4 text-emerald-600" />
            Esquema PostgreSQL y RLS ya aprovisionados
          </CardTitle>
          <CardDescription>
            Las tablas y relaciones de este módulo ya forman parte de las migraciones de Fase 1 para evitar migraciones destructivas al habilitar su interfaz.
          </CardDescription>
        </CardHeader>
        <CardContent className="flex flex-wrap gap-2">
          {readyTables.map((t) => (
            <code
              key={t}
              className="rounded-lg border border-[var(--border)] bg-[var(--muted)]/60 px-2.5 py-1 text-xs font-mono"
            >
              public.{t}
            </code>
          ))}
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2 text-base">
            <Layers className="h-4 w-4 text-[var(--brand)]" />
            Alcance programado para esta fase
          </CardTitle>
        </CardHeader>
        <CardContent>
          <ul className="space-y-2 text-sm text-[var(--muted-foreground)] list-disc pl-5">
            {plannedFeatures.map((f) => (
              <li key={f}>{f}</li>
            ))}
          </ul>
          <div className="mt-5 flex flex-wrap gap-2">
            {relatedLinks.map((l) => (
              <Button key={l.href} variant="outline" size="sm" asChild>
                <Link href={l.href}>
                  {l.label}
                  <ArrowRight className="h-3.5 w-3.5" />
                </Link>
              </Button>
            ))}
          </div>
        </CardContent>
      </Card>
    </div>
  );
}
