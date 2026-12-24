const permissionPart = (value: string) =>
  value
    .split("-")
    .map((part, index) =>
      index > 0 && /^\d/u.test(part)
        ? `/${part}`
        : part.replaceAll(/(?:^|_)[a-z]/gu, (match) => match.toUpperCase())
    )
    .join("");

export const applicationPermissionKeys = (entryPoint: string, group = "") => {
  const name = `${permissionPart(entryPoint)}${permissionPart(group)}`;
  return { Manage: `Manage${name}`, View: `View${name}` } as const;
};

export type AppliedPermission = {
  readonly name: string;
  readonly value: boolean;
};

/** Evaluates native grants. Backend callers must first verify their signed source. */
export const permissionChecker = (
  permissions: readonly AppliedPermission[]
) => {
  const granted = new Set(
    permissions.filter(({ value }) => value).map(({ name }) => name)
  );
  return {
    has: (permission: string) =>
      granted.has(`can${permission}`) ||
      (permission.startsWith("View") &&
        granted.has(`canManage${permission.slice(4)}`)),
  };
};
