import * as React from "react";
import type { LucideIcon } from "lucide-react";
import { cn } from "@/lib/utils";

export function EmptyState({
  icon: Icon,
  title,
  description,
  action,
  className,
}: {
  icon: LucideIcon;
  title: string;
  description: string;
  action?: React.ReactNode;
  className?: string;
}) {
  return (
    <div
      className={cn(
        "flex flex-col items-center justify-center rounded-3xl border border-dashed border-[var(--border)] bg-[var(--card)] px-6 py-12 text-center shadow-soft",
        className
      )}
    >
      <div className="mb-3 flex h-14 w-14 items-center justify-center rounded-full bg-[var(--brand-soft)] text-[var(--brand)]">
        <Icon className="h-6 w-6" />
      </div>
      <h4 className="text-sm font-bold">{title}</h4>
      <p className="mt-1 max-w-sm text-xs text-[var(--muted-foreground)] leading-relaxed">
        {description}
      </p>
      {action ? <div className="mt-5">{action}</div> : null}
    </div>
  );
}
