"use client";

import { useCopyButton } from "fumadocs-ui/utils/use-copy-button";
import { Check, Copy } from "lucide-react";

import { TerminalWindow } from "@/components/terminal-window";

export function TerminalCommand({ command }: { command: string }) {
  const [checked, onCopy] = useCopyButton(async () => {
    await navigator.clipboard.writeText(command);
  });

  return (
    <TerminalWindow
      className="@container mx-auto max-w-xl"
      action={
        <button
          type="button"
          onClick={onCopy}
          aria-label={checked ? "Copied command" : "Copy command"}
          className="inline-flex h-8 w-8 items-center justify-center rounded-md border border-fd-border bg-fd-background/80 text-fd-muted-foreground transition-colors hover:bg-fd-accent hover:text-fd-accent-foreground"
        >
          {checked ? (
            <Check className="h-3.5 w-3.5" />
          ) : (
            <Copy className="h-3.5 w-3.5" />
          )}
        </button>
      }
    >
      <div className="flex items-center gap-2 px-2 py-3 font-mono text-xs @min-[18rem]:px-4 @min-[18rem]:text-sm">
        <span className="text-fd-muted-foreground">$</span>
        <span className="text-fd-foreground">{command}</span>
      </div>
    </TerminalWindow>
  );
}
