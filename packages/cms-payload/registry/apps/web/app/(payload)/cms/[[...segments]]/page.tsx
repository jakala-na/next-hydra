import { generatePageMetadata, RootPage } from "@payloadcms/next/views";
import config from "@repo/cms/config";
import { importMap } from "@repo/cms/import-map";

type Args = {
  params: Promise<{ segments: string[] }>;
  searchParams: Promise<Record<string, string | string[]>>;
};

export const generateMetadata = async ({ params, searchParams }: Args) =>
  await generatePageMetadata({ config, params, searchParams });
export default async function Page({ params, searchParams }: Args) {
  return await RootPage({ config, importMap, params, searchParams });
}
