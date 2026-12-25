#!/usr/bin/env node

import { NodeCrypto, NodeRuntime, NodeServices } from "@effect/platform-node";
import { Console, Effect, Layer, ManagedRuntime, Stdio } from "effect";

import { MainLayer, SelectionLayer } from "./MainLayer.js";
import { CliReportedError } from "./commands/CliErrors.js";
import { runDotaiCli } from "./commands/root.js";
import { problem } from "./output/Output.js";
import { localTracing } from "./runtime/LocalTracing.js";

const appLayer = Layer.mergeAll(MainLayer, SelectionLayer, localTracing);

const main = Stdio.Stdio.use(({ args }) => Effect.flatMap(args, runDotaiCli)).pipe(Effect.scoped);

const runtime = ManagedRuntime.make(
  appLayer.pipe(
    Layer.provideMerge(
      Layer.mergeAll(NodeServices.layer, NodeCrypto.layerDigest, NodeCrypto.layerSecureRandom),
    ),
  ),
);

NodeRuntime.runMain(
  runtime.contextEffect.pipe(
    Effect.catchTag("InvalidMaplePort", (error) =>
      Console.error(problem(error.message)).pipe(
        Effect.andThen(CliReportedError.make({ exitCode: 2 })),
      ),
    ),
    Effect.flatMap((context) => Effect.provideContext(main, context)),
    Effect.ensuring(runtime.disposeEffect),
  ),
);
