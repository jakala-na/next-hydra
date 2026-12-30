import { MigrateUpArgs, MigrateDownArgs, sql } from "@payloadcms/db-postgres";

export async function up({ db, payload, req }: MigrateUpArgs): Promise<void> {
  await db.execute(sql`
   CREATE TYPE "public"."enum_search_entries_status" AS ENUM('pending', 'indexed', 'failed');
  CREATE TABLE "search_entries" (
    "id" varchar PRIMARY KEY NOT NULL,
    "destination" varchar NOT NULL,
    "document_id" numeric NOT NULL,
    "locale" varchar NOT NULL,
    "revision" varchar NOT NULL,
    "status" "enum_search_entries_status" NOT NULL,
    "changed_at" timestamp(3) with time zone NOT NULL,
    "indexed_at" timestamp(3) with time zone,
    "fingerprint" varchar,
    "last_error" varchar,
    "claim" varchar,
    "expires_at" timestamp(3) with time zone
  );

  CREATE UNIQUE INDEX "destination_documentId_locale_idx" ON "search_entries" USING btree ("destination","document_id","locale");
  CREATE INDEX "destination_status_changedAt_idx" ON "search_entries" USING btree ("destination","status","changed_at");`);
}

export async function down({
  db,
  payload,
  req,
}: MigrateDownArgs): Promise<void> {
  await db.execute(sql`
   DROP TABLE "search_entries" CASCADE;
  DROP TYPE "public"."enum_search_entries_status";`);
}
