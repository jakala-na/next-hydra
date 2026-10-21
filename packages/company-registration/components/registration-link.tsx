import { getTranslations } from "@repo/i18n";
import { Link } from "@repo/i18n/navigation";

export async function CompanyRegistrationLink() {
  const t = await getTranslations("web.customerAccount");
  return (
    <Link className="text-primary underline" href="/register">
      {t("companyRegistration")}
    </Link>
  );
}
