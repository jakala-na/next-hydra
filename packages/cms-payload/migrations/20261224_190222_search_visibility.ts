import { MigrateUpArgs, MigrateDownArgs, sql } from "@payloadcms/db-postgres";

export async function up({ db, payload, req }: MigrateUpArgs): Promise<void> {
  await db.execute(sql`
   ALTER TABLE "pages_locales" ADD COLUMN "include_in_internal_search" boolean DEFAULT true;
  ALTER TABLE "_pages_v_locales" ADD COLUMN "version_include_in_internal_search" boolean DEFAULT true;`);
}

export async function down({
  db,
  payload,
  req,
}: MigrateDownArgs): Promise<void> {
  await db.execute(sql`
   ALTER TABLE "pages_locales" DROP COLUMN "include_in_internal_search";
  ALTER TABLE "_pages_v_locales" DROP COLUMN "version_include_in_internal_search";`);
}
