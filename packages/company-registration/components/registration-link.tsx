import { getTranslations } from "@repo/i18n";
import { Link } from "@repo/i18n/navigation";

import { companyRegistrationPath } from "./registration-path";

export async function CompanyRegistrationLink() {
  const t = await getTranslations("web.customerAccount");
  return (
    <Link className="text-primary underline" href={companyRegistrationPath}>
      {t("companyRegistration")}
    </Link>
  );
}
