#!/usr/bin/env bun

import * as BunRuntime from "@effect/platform-bun/BunRuntime";
import * as BunServices from "@effect/platform-bun/BunServices";
import { Effect, Layer, ManagedRuntime } from "effect";
import { Command } from "effect/unstable/cli";

type BunServicesContext = import("@effect/platform-bun/BunServices").BunServices;

import "./cli/EffectCliParamRcCompatibility";

import { MainLayer } from "./MainLayer";
import { ProjectContextSelection } from "./project-context/ProjectContextSelection";
import { SkillSelection } from "./skills/SkillSelection";
import { commandRoot } from "./cli/commands/root";
import { cliVersion } from "./cli/Output";

type MainLayerServices = import("./MainLayer").MainLayerServices;

export type AppServices = MainLayerServices | ProjectContextSelection | SkillSelection;

export const AppLive: Layer.Layer<AppServices, never, BunServicesContext> = Layer.mergeAll(
  MainLayer,
  ProjectContextSelection.layer,
  SkillSelection.layer.pipe(Layer.provide(MainLayer)),
);

export const main = Command.run(commandRoot, {
  version: cliVersion,
}).pipe(Effect.scoped);

const appRuntime = ManagedRuntime.make(
  Layer.mergeAll(AppLive.pipe(Layer.provide(BunServices.layer)), BunServices.layer),
);

BunRuntime.runMain(
  appRuntime.contextEffect.pipe(
    Effect.flatMap((context) => Effect.provideContext(main, context)),
    Effect.ensuring(appRuntime.disposeEffect),
  ),
);
