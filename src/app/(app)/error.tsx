"use client";

import { RefreshCw, TriangleAlert } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { EmptyState } from "@/components/ui/empty-state";

export default function AppError({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  return (
    <Card>
      <EmptyState
        icon={<TriangleAlert />}
        title="Algo salió mal"
        description={error.message || "No pudimos cargar esta pantalla. Revisa tu conexión e inténtalo de nuevo."}
        action={
          <Button icon={<RefreshCw />} onClick={reset}>
            Reintentar
          </Button>
        }
      />
    </Card>
  );
}
