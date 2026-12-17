import {
  ArrowRight,
  Blocks,
  Braces,
  ExternalLink,
  GitBranch,
  GitCommitHorizontal,
  Layers3,
  PanelsTopLeft,
  TestTubeDiagonal,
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

import { StackExplorer } from "./stack-explorer";

import styles from "./hero.module.css";

const installCommand = "pnpm create next-hydra@latest";
const punchline = "Compose your own stack.";
const description =
  "Give your team and coding agents an architecture worth following.";

export const metadata = {
  description: `${punchline} ${description}`,
  title: "Next Hydra | Enterprise-grade Next.js monorepo template",
};

const starterKitFeatures = [
  {
    description:
      "Typed errors, explicit dependencies and composable services across your application.",
    icon: GitBranch,
    title: "Effect by design",
  },
  {
    description: "Write a query. Get its TypeScript types automatically.",
    icon: Braces,
    title: "GraphQL with gql.tada",
  },
  {
    description:
      "Keep routes thin. Put business logic in packages behind typed interfaces.",
    icon: Layers3,
    title: "Layered architecture",
  },
  {
    description: "Each CMS adapter maps content to the same typed React props.",
    icon: Blocks,
    title: "Shared design system",
  },
  {
    description: "Cache shared content. Stream personalized UI with Suspense.",
    icon: PanelsTopLeft,
    title: "Next.js App Router",
  },
  {
    description:
      "Test business logic with Vitest and user journeys with Playwright.",
    icon: TestTubeDiagonal,
    title: "Built-in quality checks",
  },
];

export default function HomePage() {
  return (
    <main className="flex flex-1 flex-col">
      <section
        className={`${styles.hero} relative isolate min-h-[85vh] overflow-hidden bg-fd-background`}
      >
        <div className={`${styles.rays} absolute inset-0 -z-10`}>
          <LightRays
            className="h-full w-full"
            raysColor="#c8a882"
            lightSpread={1.4}
            distortion={0.15}
            noiseAmount={0.02}
          />
        </div>
        <div
          className={`${styles.veil} absolute inset-0 -z-5 bg-linear-to-b from-fd-background/20 via-fd-background/5 to-fd-background/50`}
        />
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
            <p className="mx-auto mb-8 max-w-2xl text-balance text-fd-muted-foreground text-lg">
              <span className="block font-medium text-fd-foreground">
                {punchline}
              </span>{" "}
              {description}
            </p>
            <div className="mb-8">
              <TerminalCommand command={installCommand} />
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

      <section
        id="compose"
        aria-labelledby="compose-title"
        className="scroll-mt-12 py-16 md:py-20"
      >
        <div className="mx-auto max-w-6xl px-4">
          <h2
            id="compose-title"
            className="text-center text-balance font-bold text-3xl tracking-tight md:text-5xl"
          >
            What are you <span className="text-fd-primary">building?</span>
          </h2>
          <StackExplorer />
          <div className="mt-8 flex flex-wrap items-center justify-center gap-x-8 gap-y-4 font-medium text-sm">
            <Link
              href="/docs/learn/providers"
              className="inline-flex items-center gap-2 hover:underline"
            >
              Explore providers <ArrowRight className="size-4" />
            </Link>
            <a
              href="https://github.com/jakala-na/next-hydra"
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-2 hover:underline"
            >
              View on GitHub <ExternalLink className="size-4" />
            </a>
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
          <h2 className="mb-10 text-3xl font-bold tracking-tight md:text-5xl">
            Opinionated{" "}
            <span className="inline-block text-fd-primary">
              where it counts.
            </span>
          </h2>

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
      <section
        id="get-started"
        aria-labelledby="get-started-title"
        className="container mx-auto px-4 py-16 md:py-24"
      >
        <div className="relative isolate grid items-center gap-8 overflow-hidden rounded-[2rem] border border-fd-border bg-fd-card/80 px-5 py-8 shadow-[0_24px_80px_rgba(0,0,0,0.06)] sm:p-10 lg:grid-cols-2 lg:gap-12 lg:p-14">
          <div className="absolute inset-0 -z-10 bg-[radial-gradient(ellipse_at_85%_25%,rgba(200,168,130,0.22),transparent_55%),radial-gradient(ellipse_at_bottom_left,rgba(200,168,130,0.10),transparent_55%)]" />
          <div className="absolute inset-x-12 top-0 h-px bg-linear-to-r from-transparent via-fd-primary/60 to-transparent" />
          <div className="max-w-xl">
            <span className="mb-5 inline-flex items-center gap-2 rounded-full border border-fd-border bg-fd-background/70 px-3 py-1.5 font-medium text-[0.7rem] uppercase tracking-[0.18em]">
              <GitCommitHorizontal className="size-4 text-fd-primary" />
              Getting started
            </span>
            <h2
              id="get-started-title"
              className="font-bold text-3xl tracking-tight max-[360px]:text-[1.75rem] md:text-5xl"
            >
              Your first{" "}
              <span className="text-[#855222] dark:text-fd-primary">
                commit.
              </span>
            </h2>
            <p className="mt-4 max-w-lg text-pretty text-fd-muted-foreground leading-relaxed md:text-lg">
              Choose your services in the terminal. Next Hydra creates your
              monorepo and writes a setup guide for your stack.
            </p>
            <Link
              href="/docs/getting-started"
              className="mt-6 inline-flex items-center gap-2 font-medium text-sm hover:underline"
            >
              Follow the quickstart <ArrowRight className="size-4" />
            </Link>
          </div>
          <div className="relative mx-auto w-full min-w-0 max-w-xl">
            <div className="absolute -inset-24 -z-10 bg-[radial-gradient(var(--color-fd-primary)_1px,transparent_1px)] bg-size-[16px_16px] opacity-30 mask-radial-from-25% mask-radial-to-70%" />
            <div className="rounded-lg shadow-[0_16px_48px_rgba(0,0,0,0.12)]">
              <TerminalCommand command={installCommand} />
            </div>
          </div>
        </div>
      </section>
    </main>
  );
}
