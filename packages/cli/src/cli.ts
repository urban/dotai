#!/usr/bin/env bun

import * as BunRuntime from "@effect/platform-bun/BunRuntime";
import * as BunServices from "@effect/platform-bun/BunServices";
import { Effect, Layer, ManagedRuntime, Stdio } from "effect";

import "./cli/EffectCliParamRcCompatibility";

import { MainLayer } from "./MainLayer";
import { ProjectContextSelection } from "./project-context/ProjectContextSelection";
import { SkillSelection } from "./skills/SkillSelection";
import { runDotaiCli } from "./cli/commands/root";

const appLayer = Layer.mergeAll(
  MainLayer,
  ProjectContextSelection.layer,
  SkillSelection.layer.pipe(Layer.provide(MainLayer)),
);

const main = Stdio.Stdio.use(({ args }) => Effect.flatMap(args, runDotaiCli)).pipe(Effect.scoped);

const runtime = ManagedRuntime.make(appLayer.pipe(Layer.provideMerge(BunServices.layer)));

BunRuntime.runMain(
  runtime.contextEffect.pipe(
    Effect.flatMap((context) => Effect.provideContext(main, context)),
    Effect.ensuring(runtime.disposeEffect),
  ),
);
