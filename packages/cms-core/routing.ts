/** A decoded page path must survive an exact lookup after web routing. */
export function isCmsPagePath(path: string): boolean {
  if (path === "/") {
    return true;
  }
  return (
    path.startsWith("/") &&
    path.trim() === path &&
    !path.startsWith("/api/") &&
    !/[?#%\\]/u.test(path) &&
    path
      .slice(1)
      .split("/")
      .every((part) => part !== "" && part !== "." && part !== "..")
  );
}
