import { sql } from "@payloadcms/db-postgres";
import type { MigrateUpArgs, MigrateDownArgs } from "@payloadcms/db-postgres";

export async function up({ db }: MigrateUpArgs): Promise<void> {
  await db.execute(sql`
  ALTER TYPE "public"."_locales" ADD VALUE IF NOT EXISTS 'en-GB';
  ALTER TYPE "public"."_locales" ADD VALUE IF NOT EXISTS 'es-ES';
  ALTER TYPE "public"."_locales" ADD VALUE IF NOT EXISTS 'fr-FR';
  ALTER TYPE "public"."_locales" ADD VALUE IF NOT EXISTS 'de-DE';
  ALTER TYPE "public"."_locales" ADD VALUE IF NOT EXISTS 'it-IT';
  ALTER TYPE "public"."_locales" ADD VALUE IF NOT EXISTS 'pt-PT';
  ALTER TYPE "public"."_locales" ADD VALUE IF NOT EXISTS 'nl-NL';
  ALTER TYPE "public"."enum__pages_v_published_locale" ADD VALUE IF NOT EXISTS 'en-GB';
  ALTER TYPE "public"."enum__pages_v_published_locale" ADD VALUE IF NOT EXISTS 'es-ES';
  ALTER TYPE "public"."enum__pages_v_published_locale" ADD VALUE IF NOT EXISTS 'fr-FR';
  ALTER TYPE "public"."enum__pages_v_published_locale" ADD VALUE IF NOT EXISTS 'de-DE';
  ALTER TYPE "public"."enum__pages_v_published_locale" ADD VALUE IF NOT EXISTS 'it-IT';
  ALTER TYPE "public"."enum__pages_v_published_locale" ADD VALUE IF NOT EXISTS 'pt-PT';
  ALTER TYPE "public"."enum__pages_v_published_locale" ADD VALUE IF NOT EXISTS 'nl-NL';
  ALTER TYPE "public"."enum__site_settings_v_published_locale" ADD VALUE IF NOT EXISTS 'en-GB';
  ALTER TYPE "public"."enum__site_settings_v_published_locale" ADD VALUE IF NOT EXISTS 'es-ES';
  ALTER TYPE "public"."enum__site_settings_v_published_locale" ADD VALUE IF NOT EXISTS 'fr-FR';
  ALTER TYPE "public"."enum__site_settings_v_published_locale" ADD VALUE IF NOT EXISTS 'de-DE';
  ALTER TYPE "public"."enum__site_settings_v_published_locale" ADD VALUE IF NOT EXISTS 'it-IT';
  ALTER TYPE "public"."enum__site_settings_v_published_locale" ADD VALUE IF NOT EXISTS 'pt-PT';
  ALTER TYPE "public"."enum__site_settings_v_published_locale" ADD VALUE IF NOT EXISTS 'nl-NL';
  CREATE TABLE "pages_blocks_product_collection" (
    "_order" integer NOT NULL,
    "_parent_id" integer NOT NULL,
    "_path" text NOT NULL,
    "_locale" "_locales" NOT NULL,
    "id" serial PRIMARY KEY NOT NULL,
    "title" varchar,
    "description" varchar,
    "category_id" varchar,
    "limit" numeric,
    "_uuid" varchar,
    "block_name" varchar
  );
  CREATE TABLE "_pages_v_blocks_product_collection" (
    "_order" integer NOT NULL,
    "_parent_id" integer NOT NULL,
    "_path" text NOT NULL,
    "_locale" "_locales" NOT NULL,
    "id" serial PRIMARY KEY NOT NULL,
    "title" varchar,
    "description" varchar,
    "category_id" varchar,
    "limit" numeric,
    "_uuid" varchar,
    "block_name" varchar
  );
  ALTER TABLE "pages_blocks_product_collection" ADD CONSTRAINT "pages_blocks_product_collection_parent_id_fk" FOREIGN KEY ("_parent_id") REFERENCES "public"."pages"("id") ON DELETE cascade ON UPDATE no action;
  ALTER TABLE "_pages_v_blocks_product_collection" ADD CONSTRAINT "_pages_v_blocks_product_collection_parent_id_fk" FOREIGN KEY ("_parent_id") REFERENCES "public"."_pages_v"("id") ON DELETE cascade ON UPDATE no action;
  CREATE INDEX "pages_blocks_product_collection_order_idx" ON "pages_blocks_product_collection" USING btree ("_order");
  CREATE INDEX "pages_blocks_product_collection_parent_id_idx" ON "pages_blocks_product_collection" USING btree ("_parent_id");
  CREATE INDEX "pages_blocks_product_collection_path_idx" ON "pages_blocks_product_collection" USING btree ("_path");
  CREATE INDEX "pages_blocks_product_collection_locale_idx" ON "pages_blocks_product_collection" USING btree ("_locale");
  CREATE INDEX "_pages_v_blocks_product_collection_order_idx" ON "_pages_v_blocks_product_collection" USING btree ("_order");
  CREATE INDEX "_pages_v_blocks_product_collection_parent_id_idx" ON "_pages_v_blocks_product_collection" USING btree ("_parent_id");
  CREATE INDEX "_pages_v_blocks_product_collection_path_idx" ON "_pages_v_blocks_product_collection" USING btree ("_path");
  CREATE INDEX "_pages_v_blocks_product_collection_locale_idx" ON "_pages_v_blocks_product_collection" USING btree ("_locale");
  `);
}

export async function down({ db }: MigrateDownArgs): Promise<void> {
  await db.execute(sql`
    DROP TABLE "_pages_v_blocks_product_collection";
    DROP TABLE "pages_blocks_product_collection";
  `);
}
