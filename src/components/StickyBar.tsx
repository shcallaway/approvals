import { cn } from "@shcallaway/gui";
import type { ComponentProps } from "react";

/**
 * The action row at the bottom of the screen on phones (thumb zone, clear of
 * the home bar); inline from `sm` up. By default it sticks while a long page
 * scrolls past it; `pinned` fixes it to the viewport even when the page is
 * short, and reserves its height so nothing hides behind it.
 */
export function StickyBar({
  className,
  pinned,
  ...props
}: ComponentProps<"div"> & { pinned?: boolean }) {
  return (
    <>
      {pinned && <div aria-hidden className="h-24 sm:hidden" />}
      <div
        className={cn(
          "z-10 -mx-4 border-t border-border bg-background/95 px-4 py-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] backdrop-blur sm:static sm:mx-0 sm:border-0 sm:bg-transparent sm:px-0 sm:pb-0",
          pinned ? "fixed inset-x-0 bottom-0 mx-0" : "sticky bottom-0",
          className,
        )}
        {...props}
      />
    </>
  );
}
