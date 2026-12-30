/** Payload includes the object key in the folder for originals and variants. */
export function publicFileUrl(root: string, filename: string, prefix = "") {
  const key = [...prefix.split("/"), filename]
    .filter(Boolean)
    .map(encodeURIComponent)
    .join("/");
  return `${root}/${key}`;
}

export const storageKeys = [
  "PAYLOAD_STORAGE",
  "BLOB_READ_WRITE_TOKEN",
  "AWS_ACCESS_KEY_ID",
  "AWS_SECRET_ACCESS_KEY",
  "AWS_SESSION_TOKEN",
  "AWS_ENDPOINT_URL_S3",
  "AWS_REGION",
  "S3_BUCKET",
  "S3_REGION",
  "S3_ENDPOINT",
  "S3_PUBLIC_URL",
  "S3_FORCE_PATH_STYLE",
  "S3_ACCESS_KEY_ID",
  "S3_SECRET_ACCESS_KEY",
] as const;

/** An explicit storage selection replaces Web's entire group. Blank out
 * missing values so Node's --env-file cannot bring local overrides back. */
export function storageEnvironment(
  explicit: Record<string, string>,
  local: Record<string, string>
) {
  if (!explicit.PAYLOAD_STORAGE) {
    return {};
  }
  return Object.fromEntries(
    storageKeys
      .filter((key) => key in local)
      .map((key) => [key, explicit[key] ?? ""])
  );
}
