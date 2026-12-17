import type { ReactNode } from "react";

import { cn } from "@/lib/cn";

export function TerminalWindow({
  action,
  children,
  className,
}: {
  action?: ReactNode;
  children: ReactNode;
  className?: string;
}) {
  return (
    <div
      className={cn(
        "overflow-hidden rounded-lg border border-fd-border bg-fd-card",
        className
      )}
    >
      <div className="flex min-h-12 items-center justify-between border-fd-border border-b bg-fd-muted px-3 py-2">
        <div className="flex items-center gap-1.5">
          <div className="h-3 w-3 rounded-full bg-red-500" />
          <div className="h-3 w-3 rounded-full bg-yellow-500" />
          <div className="h-3 w-3 rounded-full bg-green-500" />
        </div>
        {action}
      </div>
      {children}
    </div>
  );
}

/**
 * Shows a fenced code block as the output of a command. It uses the system
 * monospace font because the site font has no box-drawing characters.
 */
export function Terminal({ children }: { children: ReactNode }) {
  return (
    <TerminalWindow className="my-6 [&_code]:font-[ui-monospace,Menlo,Consolas,monospace] [&_figure]:my-0 [&_figure]:rounded-none [&_figure]:border-0 [&_figure]:shadow-none">
      {children}
    </TerminalWindow>
  );
}
