const segment = (value: string) => {
  if (!/^[A-Za-z0-9_-]+$/u.test(value)) {
    throw new Error("Invalid Merchant Center route segment.");
  }
  return value;
};

export const applicationPath = (
  projectKey: string,
  entryPoint: string,
  screen = ""
) => {
  if (screen && !/^[a-z0-9/-]+$/u.test(screen)) {
    throw new Error("Invalid application screen path.");
  }
  return `/${segment(projectKey)}/${segment(entryPoint)}${screen ? `/${screen}` : ""}`;
};

export const projectKeyFromPath = (pathname: string, entryPoint: string) => {
  const [, projectKey, actualEntryPoint] = pathname.split("/");
  return projectKey && actualEntryPoint === entryPoint
    ? segment(projectKey)
    : undefined;
};

export const safeReturnPath = (value: string | undefined, base: string) => {
  if (!value?.startsWith("/") || /[\\\r\n]/u.test(value)) {
    return base;
  }
  const url = new URL(value, "https://return.invalid");
  return url.origin === "https://return.invalid" &&
    (url.pathname === base || url.pathname.startsWith(`${base}/`))
    ? `${url.pathname}${url.search}${url.hash}`
    : base;
};
