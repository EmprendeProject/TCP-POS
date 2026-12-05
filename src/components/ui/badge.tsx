import * as React from "react";
import { cva, type VariantProps } from "class-variance-authority";
import { cn } from "@/lib/utils";

const badgeVariants = cva(
  "inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-xs font-medium transition-colors",
  {
    variants: {
      variant: {
        default: "bg-zinc-900 text-white dark:bg-zinc-100 dark:text-zinc-900",
        secondary:
          "bg-zinc-100 text-zinc-700 dark:bg-zinc-800 dark:text-zinc-300",
        brand:
          "bg-[color-mix(in_srgb,var(--brand)_14%,transparent)] text-[var(--brand)]",
        success:
          "bg-emerald-500/12 text-emerald-700 dark:text-emerald-400",
        warning:
          "bg-amber-500/15 text-amber-700 dark:text-amber-400",
        destructive:
          "bg-red-500/12 text-red-700 dark:text-red-400",
        info:
          "bg-blue-500/12 text-blue-700 dark:text-blue-400",
        outline:
          "border border-[var(--border)] text-[var(--foreground)]",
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
