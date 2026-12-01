import * as React from "react";
import { cva, type VariantProps } from "class-variance-authority";
import { cn } from "@/lib/utils";

const badgeVariants = cva(
  "inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-[11px] font-medium tracking-normal transition-colors",
  {
    variants: {
      variant: {
        default: "border-[#8b7cf6]/25 bg-[#8b7cf6]/10 text-[#c4bcff]",
        success: "border-emerald-500/20 bg-emerald-500/10 text-emerald-300",
        warning: "border-amber-500/25 bg-amber-500/10 text-amber-300",
        destructive: "border-rose-500/25 bg-rose-500/10 text-rose-300",
        secondary: "border-white/[0.08] bg-white/[0.04] text-zinc-400",
        outline: "border-white/[0.12] text-zinc-300",
      },
    },
    defaultVariants: {
      variant: "default",
    },
  }
);

export interface BadgeProps
  extends React.HTMLAttributes<HTMLSpanElement>,
    VariantProps<typeof badgeVariants> {}

export function Badge({ className, variant, ...props }: BadgeProps) {
  return <span className={cn(badgeVariants({ variant }), className)} {...props} />;
}
