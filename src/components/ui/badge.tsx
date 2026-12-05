import * as React from "react";
import { cva, type VariantProps } from "class-variance-authority";
import { cn } from "@/lib/utils";

const badgeVariants = cva(
  "inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-[11px] font-semibold transition-colors",
  {
    variants: {
      variant: {
        default: "bg-[var(--foreground)] text-[var(--background)]",
        secondary:
          "bg-[var(--brand-soft)] text-[var(--muted-foreground)]",
        brand:
          "bg-[var(--brand-tint)] text-[var(--brand-ink)]",
        success:
          "bg-emerald-500/12 text-emerald-700 dark:bg-emerald-500/20 dark:text-emerald-300",
        warning:
          "bg-amber-500/15 text-amber-800 dark:bg-amber-500/20 dark:text-amber-300",
        destructive:
          "bg-red-500/12 text-red-700 dark:bg-red-500/20 dark:text-red-300",
        info:
          "bg-sky-500/12 text-sky-700 dark:bg-sky-500/20 dark:text-sky-300",
        outline:
          "border border-[var(--border)] text-[var(--foreground)] bg-[var(--card)]",
      },
    },
    defaultVariants: {
      variant: "secondary",
    },
  }
);

export interface BadgeProps
  extends React.HTMLAttributes<HTMLSpanElement>,
    VariantProps<typeof badgeVariants> {}

export function Badge({ className, variant, ...props }: BadgeProps) {
  return (
    <span className={cn(badgeVariants({ variant }), className)} {...props} />
  );
}
