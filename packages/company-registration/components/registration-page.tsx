import { getTranslations } from "@repo/i18n";
import type { Locale } from "@repo/i18n/types";
import type { ReactNode } from "react";

import { RegistrationForm } from "./registration-form";
import type {
  RegistrationFormResult,
  RegistrationFormValues,
} from "./registration-form-schema";

export interface CompanyRegistrationPageProps {
  readonly locale: Locale;
  readonly submit: (
    input: RegistrationFormValues
  ) => Promise<RegistrationFormResult>;
  readonly footer?: ReactNode;
}

export async function CompanyRegistrationPage({
  locale,
  submit,
  footer,
}: CompanyRegistrationPageProps) {
  const t = await getTranslations({
    locale,
    namespace: "web.registration.page",
  });

  return (
    <main className="min-h-[calc(100vh-10rem)] bg-[radial-gradient(circle_at_top,_rgba(120,113,108,0.12),_transparent_55%),linear-gradient(180deg,_#fafaf9,_#f5f5f4)] px-6 py-16">
      <div className="mx-auto max-w-4xl">
        <div className="mb-10 space-y-4">
          <p className="text-sm text-stone-500 uppercase tracking-[0.24em]">
            {t("eyebrow")}
          </p>
          <h1 className="max-w-2xl text-balance font-semibold text-4xl text-stone-950">
            {t("title")}
          </h1>
          <p className="max-w-2xl text-lg text-stone-600 leading-8">
            {t("description")}
          </p>
        </div>
        {footer === undefined ? null : <div className="mb-6">{footer}</div>}
        <RegistrationForm submit={submit} />
      </div>
    </main>
  );
}
