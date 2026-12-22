import { createEnv } from "@t3-oss/env-core/explicit";
import { z } from "zod";

export const keys = () =>
  createEnv({
    client: {
      NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY: z.string().startsWith("pk_"),
      NEXT_PUBLIC_CLERK_SIGN_IN_FALLBACK_REDIRECT_URL: z
        .string()
        .startsWith("/")
        .default("/"),
      NEXT_PUBLIC_CLERK_SIGN_IN_URL: z.string().startsWith("/"),
      NEXT_PUBLIC_CLERK_SIGN_UP_FALLBACK_REDIRECT_URL: z
        .string()
        .startsWith("/")
        .optional(),
      NEXT_PUBLIC_CLERK_SIGN_UP_URL: z.string().startsWith("/").optional(),
    },
    clientPrefix: "NEXT_PUBLIC_",
    runtimeEnvStrict: {
      CLERK_AUTHORIZED_PARTIES: process.env.CLERK_AUTHORIZED_PARTIES,
      CLERK_JWT_KEY: process.env.CLERK_JWT_KEY,
      CLERK_SECRET_KEY: process.env.CLERK_SECRET_KEY,
      NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY:
        process.env.NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY,
      NEXT_PUBLIC_CLERK_SIGN_IN_FALLBACK_REDIRECT_URL:
        process.env.NEXT_PUBLIC_CLERK_SIGN_IN_FALLBACK_REDIRECT_URL,
      NEXT_PUBLIC_CLERK_SIGN_IN_URL: process.env.NEXT_PUBLIC_CLERK_SIGN_IN_URL,
      NEXT_PUBLIC_CLERK_SIGN_UP_FALLBACK_REDIRECT_URL:
        process.env.NEXT_PUBLIC_CLERK_SIGN_UP_FALLBACK_REDIRECT_URL,
      NEXT_PUBLIC_CLERK_SIGN_UP_URL: process.env.NEXT_PUBLIC_CLERK_SIGN_UP_URL,
    },
    server: {
      CLERK_AUTHORIZED_PARTIES: z
        .string()
        .refine(
          (value) =>
            value
              .split(",")
              .some((authorizedParty) => authorizedParty.trim().length > 0),
          "CLERK_AUTHORIZED_PARTIES must contain at least one application origin"
        ),
      CLERK_JWT_KEY: z.string().optional(),
      CLERK_SECRET_KEY: z.string().startsWith("sk_"),
    },
  });

export const webhookKeys = () =>
  createEnv({
    client: {},
    clientPrefix: "NEXT_PUBLIC_",
    runtimeEnvStrict: {
      CLERK_WEBHOOK_SECRET: process.env.CLERK_WEBHOOK_SECRET,
    },
    server: {
      CLERK_WEBHOOK_SECRET: z.string().startsWith("whsec_"),
    },
  });

export const adminKeys = () =>
  createEnv({
    client: {},
    clientPrefix: "NEXT_PUBLIC_",
    runtimeEnvStrict: {
      ADMIN_CLERK_AUTHORIZED_PARTIES:
        process.env.ADMIN_CLERK_AUTHORIZED_PARTIES,
      ADMIN_CLERK_JWT_KEY: process.env.ADMIN_CLERK_JWT_KEY,
      ADMIN_CLERK_PUBLISHABLE_KEY: process.env.ADMIN_CLERK_PUBLISHABLE_KEY,
      ADMIN_CLERK_SECRET_KEY: process.env.ADMIN_CLERK_SECRET_KEY,
    },
    server: {
      ADMIN_CLERK_AUTHORIZED_PARTIES: z
        .string()
        .refine(
          (value) =>
            value
              .split(",")
              .some((authorizedParty) => authorizedParty.trim().length > 0),
          "ADMIN_CLERK_AUTHORIZED_PARTIES must contain at least one admin application origin"
        ),
      ADMIN_CLERK_JWT_KEY: z.string().optional(),
      ADMIN_CLERK_PUBLISHABLE_KEY: z.string().startsWith("pk_"),
      ADMIN_CLERK_SECRET_KEY: z.string().startsWith("sk_"),
    },
  });

export const signInKeys = () =>
  createEnv({
    client: {
      NEXT_PUBLIC_CLERK_SIGN_IN_URL: z
        .string()
        .startsWith("/")
        .default("/sign-in"),
    },
    clientPrefix: "NEXT_PUBLIC_",
    runtimeEnvStrict: {
      NEXT_PUBLIC_CLERK_SIGN_IN_URL: process.env.NEXT_PUBLIC_CLERK_SIGN_IN_URL,
    },
  });
