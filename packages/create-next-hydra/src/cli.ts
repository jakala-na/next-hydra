#!/usr/bin/env node
import { NodeRuntime } from "@effect/platform-node";
import { Effect } from "effect";

import { reportCliFailure } from "./cli-diagnostics.ts";
import { cliProgram } from "./index.ts";
import { runtime } from "./runtime.ts";

NodeRuntime.runMain(
  cliProgram().pipe(
    Effect.provide(runtime),
    Effect.catch((error) => {
      if (error._tag === "ShowHelp" && error.errors.length === 0) {
        return Effect.void;
      }
      return reportCliFailure(
        error,
        (process.argv[2] === "catalog" &&
          !process.argv.includes("--no-json") &&
          !process.argv.includes("--json=false")) ||
          process.argv.some((arg) =>
            [
              "--json",
              "--json=true",
              "--json-errors",
              "--json-errors=true",
            ].includes(arg)
          )
      );
    })
  )
);
