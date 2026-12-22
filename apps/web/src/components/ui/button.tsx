import * as React from "react";
import { Slot } from "radix-ui";
import { LoaderCircle } from "@/components/icons";
import { cn } from "@/lib/utils";
import "./button.css";

export type ButtonProps = React.ComponentProps<"button"> & {
  /** outline: the everyday button. primary: the one main action on a view. ghost: no box until hover. media: on top of a creative. */
  variant?: "outline" | "primary" | "ghost" | "media";
  /** Only when the colour means something: danger deletes or stops, success is on or saved, warn needs attention. */
  tone?: "neutral" | "danger" | "success" | "warn";
  /** sm 28px, md 36px, lg 40px. */
  size?: "sm" | "md" | "lg";
  /** Icon before the label. Without a label the button is square: give it an aria-label. */
  icon?: React.ReactNode;
  iconEnd?: React.ReactNode;
  /** Shown in brackets after the label. */
  count?: number;
  /** Swaps the icon for a spinner and blocks clicks. */
  loading?: boolean;
  asChild?: boolean;
};

export function Button({ variant = "outline", tone = "neutral", size = "md", icon, iconEnd, count, loading = false, asChild = false, disabled, className, children, ...props }: ButtonProps) {
  const Comp = asChild ? Slot.Root : "button";
  return (
    <Comp
      data-slot="button"
      data-variant={variant}
      data-tone={tone}
      data-size={size}
      data-icon-only={children == null || undefined}
      data-loading={loading || undefined}
      aria-busy={loading || undefined}
      {...(asChild ? { "aria-disabled": disabled || loading || undefined } : { disabled: disabled || loading })}
      className={cn("atria-btn", className)}
      {...props}
    >
      {loading ? <LoaderCircle aria-hidden className="atria-spin" /> : icon}
      {children != null && <Slot.Slottable>{children}</Slot.Slottable>}
      {count != null && <span className="atria-count">({count.toLocaleString("en-US")})</span>}
      {iconEnd}
    </Comp>
  );
}

/** Dark floating bar for actions on a selection. Put ordinary buttons inside. */
export function ButtonToolbar({ className, ...props }: React.ComponentProps<"div">) {
  return <div role="toolbar" className={cn("atria-toolbar", className)} {...props} />;
}
