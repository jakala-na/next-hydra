import { CustomerAreaContentSkeleton } from "@repo/design-system/components/layout/customer-area";
import {
  Card,
  CardContent,
  CardHeader,
} from "@repo/design-system/components/ui/card";
import { Skeleton } from "@repo/design-system/components/ui/skeleton";
import { useTranslations } from "@repo/i18n";

export function CompanyMembersSkeleton() {
  return (
    <CustomerAreaContentSkeleton context>
      <div className="grid gap-6">
        {[0, 1].map((section) => (
          <Card key={section}>
            <CardHeader>
              <Skeleton className="h-6 w-40" />
            </CardHeader>
            <CardContent className="grid gap-4">
              {[0, 1, 2].map((row) => (
                <div
                  key={row}
                  className="flex items-center gap-4 border-b py-3"
                >
                  <Skeleton className="h-5 w-48 max-w-[50%]" />
                  <Skeleton className="h-5 w-20" />
                  <Skeleton className="ml-auto h-8 w-20" />
                </div>
              ))}
            </CardContent>
          </Card>
        ))}
        <Card>
          <CardHeader>
            <Skeleton className="h-6 w-40" />
          </CardHeader>
          <CardContent className="grid gap-4">
            <Skeleton className="h-9 w-full" />
            <Skeleton className="h-9 w-28" />
          </CardContent>
        </Card>
      </div>
    </CustomerAreaContentSkeleton>
  );
}

export function CompanyProfileSkeleton() {
  return (
    <CustomerAreaContentSkeleton context>
      <div className="grid gap-6">
        <Skeleton className="h-5 w-44" />
        {[
          { count: 2, name: "company" },
          { count: 6, name: "billing" },
          { count: 6, name: "shipping" },
        ].map(({ count, name }) => (
          <section key={name} className="grid gap-4">
            {name === "company" ? null : <Skeleton className="h-6 w-36" />}
            <div className="grid gap-4 sm:grid-cols-2">
              {Array.from({ length: count }, (_, index) => (
                <div key={`field-${index}`} className="grid gap-2">
                  <Skeleton className="h-3.5 w-24" />
                  <Skeleton className="h-9 w-full" />
                </div>
              ))}
            </div>
          </section>
        ))}
        <Skeleton className="h-9 w-32" />
      </div>
    </CustomerAreaContentSkeleton>
  );
}

export function CompanyAccessSkeleton() {
  const t = useTranslations("web.customerArea.companySwitcher");
  return (
    <main
      aria-busy="true"
      className="container mx-auto min-h-96 max-w-2xl space-y-4 px-4 py-12"
    >
      <div role="status" aria-label={t("loading")}>
        <span className="sr-only">{t("loading")}</span>
        <div aria-hidden="true" className="grid gap-4">
          <Skeleton className="h-8 w-60 max-w-full" />
          <Skeleton className="h-12 w-full" />
          <Skeleton className="h-5 w-36" />
        </div>
      </div>
    </main>
  );
}
