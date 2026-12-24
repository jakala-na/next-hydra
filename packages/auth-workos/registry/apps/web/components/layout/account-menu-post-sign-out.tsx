"use client";

import { DropdownMenuItem } from "@repo/design-system/components/ui/dropdown-menu";
import { useTranslations } from "@repo/i18n";
import { LogOut } from "lucide-react";

export function PostSignOutMenuItem({ href }: { readonly href: string }) {
  const t = useTranslations("web.header");
  return (
    <form action={href} method="post">
      <DropdownMenuItem
        asChild
        onSelect={(event: Event) => {
          event.preventDefault();
        }}
      >
        <button className="w-full" type="submit">
          <LogOut className="size-4" />
          {t("signOut")}
        </button>
      </DropdownMenuItem>
    </form>
  );
}
