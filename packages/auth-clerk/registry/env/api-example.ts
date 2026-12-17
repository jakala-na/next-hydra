export const customer = [
  "# clerk customer authentication",
  "CLERK_AUTHORIZED_PARTIES=",
  "CLERK_SECRET_KEY=",
  "NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY=",
  "NEXT_PUBLIC_CLERK_SIGN_IN_URL=/sign-in",
  "CLERK_WEBHOOK_SECRET=",
] as const;

export const admin = [
  "# clerk admin authentication",
  "ADMIN_CLERK_AUTHORIZED_PARTIES=",
  "ADMIN_CLERK_PUBLISHABLE_KEY=",
  "ADMIN_CLERK_SECRET_KEY=",
] as const;
