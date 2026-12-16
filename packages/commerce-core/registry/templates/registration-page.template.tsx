import { hasLocale } from "@repo/i18n";
import { routing } from "@repo/i18n/routing";
import { notFound } from "next/navigation";
/*{% echo imports %}*/

export default async function RegistrationRoute({
  params,
}: {
  readonly params: Promise<{ readonly locale: string }>;
}) {
  const { locale } = await params;
  if (!hasLocale(routing.locales, locale)) {
    notFound();
  }
  const [content] = [
    /*{% echo slots.registration.open %}*/ {
      locale,
      /*{% if enabled.submit %}*/
      /*{% echo slots.submit | prepend: 'submit: ' | append: ',' %}*/
      /*{% endif %}*/
      /*{% if enabled.readSession %}*/
      /*{% echo slots.readSession | prepend: 'auth: { readSession: ' | append: ',' %}*/
      /*{% echo slots.authRoutes | prepend: 'routes: ' | append: '},' %}*/
      /*{% endif %}*/
      /*{% if enabled.alternative %}*/
      /*{% echo slots.alternative | prepend: 'footer: ' | append: ',' %}*/
      /*{% endif %}*/
    } /*{% echo slots.registration.close %}*/,
  ] as const;
  return await content;
}
