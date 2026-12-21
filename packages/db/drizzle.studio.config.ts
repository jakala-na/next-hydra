import { defineConfig } from "drizzle-kit";

const url = process.env.DATABASE_URL;
if (!url) {
  throw new Error(
    "Set DATABASE_URL in packages/db/.env or the environment before starting Drizzle Studio."
  );
}

// Studio inspects the connected database, independently of feature generation inputs.
export default defineConfig({
  dbCredentials: { url },
  dialect: "postgresql",
});
