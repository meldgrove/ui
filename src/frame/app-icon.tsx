"use client";

import { isValidElement, type ReactNode } from "react";
import { cn } from "../lib/utils.ts";

/** App artwork carries its own background. Plain glyphs still get the neutral tile. */
export function AppIcon({ icon, large = false }: { icon: ReactNode; large?: boolean }) {
  const tile = isValidElement<{ "data-app-tile"?: string }>(icon) && icon.props["data-app-tile"] != null;
  return (
    <span
      aria-hidden
      className={cn(
        "flex shrink-0 items-center justify-center",
        large ? "size-9" : "size-8",
        tile
          ? "[&_svg]:size-full!"
          : [
              "bg-primary text-primary-foreground rounded-lg",
              large ? "[&_svg]:size-5" : "[&_svg]:size-4 [&_svg]:text-current!",
            ],
      )}
    >
      {icon}
    </span>
  );
}
