import { MigrateUpArgs, MigrateDownArgs, sql } from "@payloadcms/db-postgres";

export async function up({ db, payload, req }: MigrateUpArgs): Promise<void> {
  await db.execute(sql`
   CREATE TABLE "site_settings_footer_items_children" (
    "_order" integer NOT NULL,
    "_parent_id" integer NOT NULL,
    "_locale" "_locales" NOT NULL,
    "id" serial PRIMARY KEY NOT NULL,
    "title" varchar,
    "href" varchar,
    "_uuid" varchar
  );

  CREATE TABLE "_site_settings_v_version_footer_items_children" (
    "_order" integer NOT NULL,
    "_parent_id" integer NOT NULL,
    "_locale" "_locales" NOT NULL,
    "id" serial PRIMARY KEY NOT NULL,
    "title" varchar,
    "href" varchar,
    "_uuid" varchar
  );

  ALTER TABLE "media" ADD COLUMN "source_key" varchar;
  ALTER TABLE "pages_blocks_product_collection" ADD COLUMN "limit" numeric;
  ALTER TABLE "pages" ADD COLUMN "source_key" varchar;
  ALTER TABLE "_pages_v_blocks_product_collection" ADD COLUMN "limit" numeric;
  ALTER TABLE "_pages_v" ADD COLUMN "version_source_key" varchar;
  ALTER TABLE "site_settings_locales" ADD COLUMN "announcement_enabled" boolean DEFAULT false;
  ALTER TABLE "site_settings_locales" ADD COLUMN "announcement_link_url" varchar;
  ALTER TABLE "_site_settings_v_locales" ADD COLUMN "version_announcement_enabled" boolean DEFAULT false;
  ALTER TABLE "_site_settings_v_locales" ADD COLUMN "version_announcement_link_url" varchar;
  ALTER TABLE "site_settings_footer_items_children" ADD CONSTRAINT "site_settings_footer_items_children_parent_id_fk" FOREIGN KEY ("_parent_id") REFERENCES "public"."site_settings_footer_items"("id") ON DELETE cascade ON UPDATE no action;
  ALTER TABLE "_site_settings_v_version_footer_items_children" ADD CONSTRAINT "_site_settings_v_version_footer_items_children_parent_id_fk" FOREIGN KEY ("_parent_id") REFERENCES "public"."_site_settings_v_version_footer_items"("id") ON DELETE cascade ON UPDATE no action;
  CREATE INDEX "site_settings_footer_items_children_order_idx" ON "site_settings_footer_items_children" USING btree ("_order");
  CREATE INDEX "site_settings_footer_items_children_parent_id_idx" ON "site_settings_footer_items_children" USING btree ("_parent_id");
  CREATE UNIQUE INDEX "site_settings_footer_items_children_parent_uuid_idx" ON "site_settings_footer_items_children" USING btree ("_parent_id","_locale","_uuid");
  CREATE INDEX "site_settings_footer_items_children_locale_idx" ON "site_settings_footer_items_children" USING btree ("_locale");
  CREATE INDEX "_site_settings_v_version_footer_items_children_order_idx" ON "_site_settings_v_version_footer_items_children" USING btree ("_order");
  CREATE INDEX "_site_settings_v_version_footer_items_children_parent_id_idx" ON "_site_settings_v_version_footer_items_children" USING btree ("_parent_id");
  CREATE INDEX "_site_settings_v_version_footer_items_children_locale_idx" ON "_site_settings_v_version_footer_items_children" USING btree ("_locale");
  CREATE UNIQUE INDEX "media_source_key_idx" ON "media" USING btree ("source_key");
  CREATE UNIQUE INDEX "pages_source_key_idx" ON "pages" USING btree ("source_key");
  CREATE INDEX "_pages_v_version_version_source_key_idx" ON "_pages_v" USING btree ("version_source_key");
  UPDATE "site_settings_locales" AS localized
    SET "announcement_enabled" = parent."announcement_enabled",
        "announcement_link_url" = parent."announcement_link_url"
    FROM "site_settings" AS parent WHERE localized."_parent_id" = parent."id";
  ALTER TABLE "site_settings" DROP COLUMN "announcement_enabled";
  ALTER TABLE "site_settings" DROP COLUMN "announcement_link_url";
  UPDATE "_site_settings_v_locales" AS localized
    SET "version_announcement_enabled" = parent."version_announcement_enabled",
        "version_announcement_link_url" = parent."version_announcement_link_url"
    FROM "_site_settings_v" AS parent WHERE localized."_parent_id" = parent."id";
  ALTER TABLE "_site_settings_v" DROP COLUMN "version_announcement_enabled";
  ALTER TABLE "_site_settings_v" DROP COLUMN "version_announcement_link_url";`);
}

export async function down({
  db,
  payload,
  req,
}: MigrateDownArgs): Promise<void> {
  await db.execute(sql`
   ALTER TABLE "site_settings_footer_items_children" DISABLE ROW LEVEL SECURITY;
  ALTER TABLE "_site_settings_v_version_footer_items_children" DISABLE ROW LEVEL SECURITY;
  DROP TABLE "site_settings_footer_items_children" CASCADE;
  DROP TABLE "_site_settings_v_version_footer_items_children" CASCADE;
  DROP INDEX "media_source_key_idx";
  DROP INDEX "pages_source_key_idx";
  DROP INDEX "_pages_v_version_version_source_key_idx";
  ALTER TABLE "site_settings" ADD COLUMN "announcement_enabled" boolean DEFAULT false;
  ALTER TABLE "site_settings" ADD COLUMN "announcement_link_url" varchar;
  ALTER TABLE "_site_settings_v" ADD COLUMN "version_announcement_enabled" boolean DEFAULT false;
  ALTER TABLE "_site_settings_v" ADD COLUMN "version_announcement_link_url" varchar;
  ALTER TABLE "media" DROP COLUMN "source_key";
  ALTER TABLE "pages_blocks_product_collection" DROP COLUMN "limit";
  ALTER TABLE "pages" DROP COLUMN "source_key";
  ALTER TABLE "_pages_v_blocks_product_collection" DROP COLUMN "limit";
  ALTER TABLE "_pages_v" DROP COLUMN "version_source_key";
  UPDATE "site_settings" AS parent
    SET "announcement_enabled" = localized."announcement_enabled",
        "announcement_link_url" = localized."announcement_link_url"
    FROM (SELECT DISTINCT ON ("_parent_id") * FROM "site_settings_locales"
          ORDER BY "_parent_id", "_locale") AS localized WHERE localized."_parent_id" = parent."id";
  ALTER TABLE "site_settings_locales" DROP COLUMN "announcement_enabled";
  ALTER TABLE "site_settings_locales" DROP COLUMN "announcement_link_url";
  UPDATE "_site_settings_v" AS parent
    SET "version_announcement_enabled" = localized."version_announcement_enabled",
        "version_announcement_link_url" = localized."version_announcement_link_url"
    FROM (SELECT DISTINCT ON ("_parent_id") * FROM "_site_settings_v_locales"
          ORDER BY "_parent_id", "_locale") AS localized WHERE localized."_parent_id" = parent."id";
  ALTER TABLE "_site_settings_v_locales" DROP COLUMN "version_announcement_enabled";
  ALTER TABLE "_site_settings_v_locales" DROP COLUMN "version_announcement_link_url";`);
}
