import {
  ArrowRight,
  ExternalLink,
  Layers3,
  Plug,
  ShieldCheck,
  Sparkles,
  Terminal,
} from "lucide-react";
import Link from "next/link";

import { Algolia } from "@/components/assets/algolia";
import { Arcjet } from "@/components/assets/arcjet";
import { Clerk } from "@/components/assets/clerk";
import { Commercetools } from "@/components/assets/commercetools";
import { Contentstack } from "@/components/assets/contentstack";
import { Drupal } from "@/components/assets/drupal";
import { Nextjs } from "@/components/assets/nextjs";
import { Resend } from "@/components/assets/resend";
import { Sentry } from "@/components/assets/sentry";
import { Shopify } from "@/components/assets/shopify";
import { Stripe } from "@/components/assets/stripe";
import { TurborepoIcon } from "@/components/assets/turborepo";
import { Typescript } from "@/components/assets/typescript";
import { Vercel } from "@/components/assets/vercel";
import { WorkOS } from "@/components/assets/workos";
import LightRays from "@/components/light-rays";
import { LogoLoop } from "@/components/logo-loop";
import SpotlightCard from "@/components/spotlight-card";
import { TerminalCommand } from "@/components/terminal-command";

const punchline = "Compose your own stack.";
const description =
  "Choose your providers and own the code that connects them.";

export const metadata = {
  description: `${punchline} ${description}`,
  title: "Next Hydra | Enterprise-grade Next.js monorepo template",
};

const starterKitFeatures = [
  {
    description: "Run, test and build every app from one place.",
    icon: Terminal,
    title: "One workflow",
  },
  {
    description: "Style a component once. Use it across every app.",
    icon: Layers3,
    title: "Shared design system",
  },
  {
    description: "Catch mismatches from query to component as you type.",
    icon: Sparkles,
    title: "End-to-end type safety",
  },
  {
    description: "Your pick of CMS, search, sign-in and commerce.",
    icon: Plug,
    title: "Modular integrations",
  },
  {
    description:
      "Security headers by default. Error tracking ready to connect.",
    icon: ShieldCheck,
    title: "Security & monitoring",
  },
  {
    description: "Cache what’s shared. Stream what’s personal.",
    icon: ArrowRight,
    title: "App Router",
  },
];

export default function HomePage() {
  return (
    <main className="flex flex-1 flex-col">
      <section className="relative isolate min-h-[85vh] overflow-hidden bg-fd-background">
        <div className="absolute inset-0 -z-10">
          <LightRays
            className="h-full w-full"
            raysColor="#c8a882"
            lightSpread={1.4}
            distortion={0.15}
            noiseAmount={0.02}
          />
        </div>
        <div className="absolute inset-0 -z-5 bg-linear-to-b from-fd-background/20 via-fd-background/5 to-fd-background/50" />
        <div className="container relative z-10 mx-auto flex min-h-[85vh] flex-col items-center justify-center px-4 py-20 md:py-32">
          <div className="mx-auto max-w-3xl text-center">
            <div className="mb-8 flex justify-center">
              <div className="inline-flex items-center gap-2 rounded-full border border-fd-border bg-fd-card/70 px-3 py-2.5 shadow-sm backdrop-blur-md sm:gap-4 sm:px-5">
                <span className="inline-flex items-center gap-1 font-medium text-xs sm:gap-2 sm:text-sm">
                  <Nextjs className="h-4 w-4" />
                  Next.js
                </span>
                <span className="h-4 w-px bg-fd-border" />
                <span className="inline-flex items-center gap-1 font-medium text-xs sm:gap-2 sm:text-sm">
                  <Typescript className="h-4 w-4" />
                  TypeScript
                </span>
                <span className="h-4 w-px bg-fd-border" />
                <span className="inline-flex items-center gap-1 font-medium text-xs sm:gap-2 sm:text-sm">
                  <TurborepoIcon className="h-4 w-4" />
                  Turborepo
                </span>
              </div>
            </div>
            <h1 className="mb-6 text-balance font-bold text-[clamp(1.6rem,8.8vw,2.75rem)] leading-tight tracking-tight md:text-6xl">
              <span className="whitespace-nowrap">Enterprise-grade</span>{" "}
              Next.js{" "}
              <span className="text-fd-primary sm:block">
                monorepo template
              </span>
            </h1>
            <p className="mx-auto mb-8 max-w-xl text-balance text-fd-muted-foreground text-lg">
              <span className="block font-medium text-fd-foreground">
                {punchline}
              </span>{" "}
              {description}
            </p>
            <div className="mb-8">
              <TerminalCommand command="pnpm create next-hydra@latest" />
            </div>
            <Link
              href="/docs"
              className="inline-flex items-center gap-2 rounded-lg bg-fd-primary px-6 py-3 font-medium text-fd-primary-foreground transition-colors hover:bg-fd-primary/90"
            >
              Read the docs
              <ArrowRight className="h-4 w-4" />
            </Link>
          </div>
        </div>
      </section>

      <div className="py-10">
        <div className="container mx-auto px-4">
          <LogoLoop
            logos={[
              {
                node: <Nextjs key="nextjs" />,
                title: "Next.js",
              },
              {
                node: <Vercel key="vercel" />,
                title: "Vercel",
              },
              {
                node: <Typescript key="typescript" />,
                title: "TypeScript",
              },
              {
                node: <TurborepoIcon key="turborepo" />,
                title: "Turborepo",
              },
              {
                node: <Commercetools key="commercetools" />,
                title: "commercetools",
              },
              {
                node: <Shopify key="shopify" />,
                title: "Shopify",
              },
              {
                node: <Drupal key="drupal" />,
                title: "Drupal",
              },
              {
                node: <Algolia key="algolia" />,
                title: "Algolia",
              },
              {
                node: <Contentstack key="contentstack" />,
                title: "Contentstack",
              },
              {
                node: <Sentry key="sentry" />,
                title: "Sentry",
              },
              {
                node: <Stripe key="stripe" />,
                title: "Stripe",
              },
              {
                node: <Clerk key="clerk" />,
                title: "Clerk",
              },
              {
                node: <WorkOS key="workos" />,
                title: "WorkOS",
              },
              {
                node: <Resend key="resend" />,
                title: "Resend",
              },
              {
                node: <Arcjet key="arcjet" />,
                title: "Arcjet",
              },
            ]}
          />
        </div>
      </div>

      <section className="relative overflow-hidden border-fd-border border-b py-24">
        <div className="absolute inset-0 -z-10 bg-[radial-gradient(circle_at_top,rgba(200,168,130,0.12),transparent_38%),linear-gradient(180deg,transparent,rgba(0,0,0,0.04))]" />
        <div className="container mx-auto px-4">
          <div className="mb-10 flex flex-wrap items-baseline justify-between gap-4">
            <h2 className="text-3xl font-bold tracking-tight md:text-5xl">
              Next.js,{" "}
              <span className="text-fd-primary">batteries included</span>
            </h2>
            <Link
              href="/docs/learn/project"
              className="inline-flex items-center gap-2 font-medium text-sm hover:underline"
            >
              Project tour <ArrowRight className="size-4" />
            </Link>
          </div>

          <div className="grid gap-5 md:grid-cols-2 xl:grid-cols-3">
            {starterKitFeatures.map((feature) => {
              const Icon = feature.icon;

              return (
                <SpotlightCard
                  key={feature.title}
                  className="group h-full border-fd-border bg-fd-card/85 backdrop-blur-sm"
                  spotlightColor="rgba(200, 168, 130, 0.16)"
                >
                  <div className="flex h-full flex-col gap-5">
                    <div className="inline-flex h-11 w-11 items-center justify-center rounded-2xl border border-fd-border bg-fd-background/80 text-fd-primary shadow-sm transition-transform duration-300 group-hover:scale-105">
                      <Icon className="h-5 w-5" />
                    </div>
                    <div className="space-y-2">
                      <h3 className="font-semibold text-fd-foreground text-xl tracking-tight">
                        {feature.title}
                      </h3>
                      <p className="text-balance text-fd-muted-foreground leading-7">
                        {feature.description}
                      </p>
                    </div>
                  </div>
                </SpotlightCard>
              );
            })}
          </div>
        </div>
      </section>

      <section className="relative overflow-hidden border-fd-border border-t py-24">
        <div className="absolute inset-0 -z-10 bg-[radial-gradient(circle_at_center,rgba(200,168,130,0.16),transparent_34%),linear-gradient(180deg,rgba(0,0,0,0.02),transparent_35%)]" />
        <div className="container mx-auto px-4">
          <div className="relative overflow-hidden rounded-[2rem] border border-fd-border bg-fd-card/80 p-8 shadow-[0_24px_80px_rgba(0,0,0,0.08)] backdrop-blur-sm md:p-12">
            <div className="absolute inset-x-12 top-0 h-px bg-gradient-to-r from-transparent via-fd-primary/60 to-transparent" />
            <div className="absolute -top-24 right-0 -z-10 h-56 w-56 rounded-full bg-fd-primary/10 blur-3xl" />
            <div className="absolute -bottom-20 left-8 -z-10 h-48 w-48 rounded-full bg-fd-primary/8 blur-3xl" />

            <div className="grid gap-10 lg:grid-cols-[minmax(0,1.1fr)_minmax(320px,0.9fr)] lg:items-end">
              <div className="max-w-2xl">
                <span className="mb-5 inline-flex w-fit items-center gap-2 rounded-full border border-fd-border bg-fd-background/70 px-4 py-2 font-medium text-[0.7rem] text-fd-muted-foreground uppercase tracking-[0.24em]">
                  Reliable Architecture
                </span>
                <h2 className="max-w-xl font-bold text-3xl tracking-tight md:text-5xl">
                  Architecture for humans and agents to collaborate.
                </h2>
                <p className="mt-5 max-w-xl text-base text-fd-muted-foreground leading-8 md:text-lg">
                  Start with a solid foundation and clear guidelines before you
                  let agents take over your architecture.
                </p>
                <div className="mt-8 flex flex-wrap items-center gap-4">
                  <Link
                    href="/docs"
                    className="inline-flex items-center gap-2 rounded-xl bg-fd-primary px-6 py-3.5 font-medium text-fd-primary-foreground transition-all hover:-translate-y-0.5 hover:bg-fd-primary/90"
                  >
                    Read the docs
                    <ArrowRight className="h-4 w-4" />
                  </Link>
                  <a
                    href="https://github.com/jakala-na/next-hydra"
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-2 rounded-xl border border-fd-border bg-fd-background/80 px-6 py-3.5 font-medium transition-all hover:-translate-y-0.5 hover:bg-fd-accent"
                  >
                    View on GitHub
                    <ExternalLink className="h-4 w-4" />
                  </a>
                </div>
              </div>

              <div className="space-y-4">
                <div className="rounded-[1.5rem] border border-fd-border bg-fd-background/65 p-4 shadow-sm">
                  <TerminalCommand command="pnpm create next-hydra@latest" />
                </div>
                <div className="grid gap-3 sm:grid-cols-2">
                  <div className="rounded-[1.25rem] border border-fd-border bg-fd-background/60 p-4">
                    <p className="font-medium text-fd-foreground text-sm">
                      Your project, your code
                    </p>
                    <p className="mt-2 text-fd-muted-foreground text-sm leading-6">
                      You get an editable Next.js repository and a setup guide
                      for the services you chose.
                    </p>
                  </div>
                  <div className="rounded-[1.25rem] border border-fd-border bg-fd-background/60 p-4">
                    <p className="font-medium text-fd-foreground text-sm">
                      Built-in checks
                    </p>
                    <p className="mt-2 text-fd-muted-foreground text-sm leading-6">
                      Check types, lint your code and run tests from the first
                      commit.
                    </p>
                  </div>
                </div>
              </div>
            </div>
          </div>
        </div>
      </section>
    </main>
  );
}
