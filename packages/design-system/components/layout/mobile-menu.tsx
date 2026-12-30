"use client";
import {
  Accordion,
  AccordionContent,
  AccordionItem,
  AccordionTrigger,
} from "@repo/design-system/components/ui/accordion";
import { Button } from "@repo/design-system/components/ui/button";
import {
  Sheet,
  SheetClose,
  SheetContent,
  SheetHeader,
  SheetTitle,
  SheetTrigger,
} from "@repo/design-system/components/ui/sheet";
import { useTranslations } from "@repo/i18n";
import { Menu } from "lucide-react";
import { DynamicIcon } from "lucide-react/dynamic";
import type { ComponentProps } from "react";

import { MenuLink } from "./menu-link";
import { isNavigationIcon } from "./navigation";
import type { NavigationItem } from "./navigation";

function MobileMenuLink(props: ComponentProps<typeof MenuLink>) {
  return (
    <SheetClose asChild>
      <MenuLink {...props} />
    </SheetClose>
  );
}

type MobileMenuProps = {
  navigationItems: NavigationItem[];
  Search?: React.ReactNode;
};

export function MobileMenu({ navigationItems, Search }: MobileMenuProps) {
  const hasSearch = Boolean(Search);
  const t = useTranslations("web.site");
  return (
    <Sheet>
      <SheetTrigger asChild>
        <Button variant="ghost" size="icon" className="lg:hidden">
          <Menu className="h-5 w-5" />
          <span className="sr-only">{t("toggle")}</span>
        </Button>
      </SheetTrigger>
      <SheetContent
        side="right"
        className="w-[300px] overflow-y-auto sm:w-[400px]"
      >
        <SheetHeader className="px-4 sm:px-6">
          <SheetTitle>{t("menu")}</SheetTitle>
        </SheetHeader>
        <div className="mt-8 flex flex-col gap-4 px-4 pb-6 sm:px-6">
          {hasSearch ? <div className="border-b pb-4">{Search}</div> : null}
          <div className="flex flex-col gap-2">
            {navigationItems.map((item, index) => {
              const hasChildren =
                Array.isArray(item.children) && item.children.length > 0;

              if (hasChildren) {
                const accordionValue = `item-${index.toString()}`;

                return (
                  <Accordion
                    // eslint-disable-next-line react/no-array-index-key
                    key={`accordion-${index.toString()}`}
                    type="single"
                    collapsible
                    className="w-full"
                  >
                    <AccordionItem
                      value={accordionValue}
                      className="border-b-0"
                    >
                      <AccordionTrigger className="py-2 font-semibold text-lg hover:no-underline">
                        {item.title}
                      </AccordionTrigger>
                      <AccordionContent className="mt-2">
                        <div className="flex flex-col gap-1">
                          {item.href ? (
                            <MobileMenuLink
                              href={item.href}
                              className="group flex gap-3 rounded-md border-transparent border-l-2 p-3 font-medium text-sm transition-colors hover:border-primary hover:bg-neutral-100"
                            >
                              <span className="text-primary">
                                {t("viewAll", { name: item.title })}
                              </span>
                            </MobileMenuLink>
                          ) : null}
                          {item.children?.map((child, childIndex) => (
                            <MobileMenuLink
                              // eslint-disable-next-line react/no-array-index-key
                              key={`child-${childIndex.toString()}`}
                              href={child.href}
                              className="group flex gap-3 rounded-md border-transparent border-l-2 p-3 transition-colors hover:border-primary hover:bg-neutral-100"
                            >
                              {isNavigationIcon(child.icon) ? (
                                <div className="text-foreground transition-colors group-hover:text-primary">
                                  <DynamicIcon
                                    name={child.icon}
                                    className="size-5 shrink-0"
                                  />
                                </div>
                              ) : null}
                              <div>
                                <div className="font-semibold text-foreground text-sm">
                                  {child.title}
                                </div>
                                {child.description ? (
                                  <p className="text-muted-foreground text-xs leading-snug">
                                    {child.description}
                                  </p>
                                ) : null}
                              </div>
                            </MobileMenuLink>
                          ))}
                        </div>
                      </AccordionContent>
                    </AccordionItem>
                  </Accordion>
                );
              }

              if (item.href) {
                return (
                  <MobileMenuLink
                    // eslint-disable-next-line react/no-array-index-key
                    key={`link-${index.toString()}`}
                    href={item.href}
                    className="py-2 font-medium text-lg transition-colors hover:text-primary"
                  >
                    {item.title}
                  </MobileMenuLink>
                );
              }

              return null;
            })}
          </div>
        </div>
      </SheetContent>
    </Sheet>
  );
}
