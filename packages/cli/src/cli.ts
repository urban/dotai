#!/usr/bin/env bun

import * as BunRuntime from "@effect/platform-bun/BunRuntime";
import * as BunServices from "@effect/platform-bun/BunServices";
import { Effect, Layer, ManagedRuntime, Stdio } from "effect";

import "./EffectCliParamRcCompatibility";

import { MainLayer, SelectionLayer } from "./MainLayer";
import { runDotaiCli } from "./commands/root";

const appLayer = Layer.mergeAll(MainLayer, SelectionLayer);

const main = Stdio.Stdio.use(({ args }) => Effect.flatMap(args, runDotaiCli)).pipe(Effect.scoped);

const runtime = ManagedRuntime.make(appLayer.pipe(Layer.provideMerge(BunServices.layer)));

BunRuntime.runMain(
  runtime.contextEffect.pipe(
    Effect.flatMap((context) => Effect.provideContext(main, context)),
    Effect.ensuring(runtime.disposeEffect),
  ),
);
