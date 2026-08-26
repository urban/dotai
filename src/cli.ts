#!/usr/bin/env bun

import * as BunRuntime from "@effect/platform-bun/BunRuntime";
import * as BunServices from "@effect/platform-bun/BunServices";
import { Effect, Layer, ManagedRuntime } from "effect";
import { Command } from "effect/unstable/cli";

type BunServicesContext = import("@effect/platform-bun/BunServices").BunServices;

import "./EffectCliParamRcCompatibility";

import { LockfileStore } from "./LockfileStore";
import { MainLayer } from "./MainLayer";
import { MutationExecutor } from "./MutationExecutor";
import { Repos } from "./Repos";
import { SkillCatalog } from "./SkillCatalog";
import { SkillSelection } from "./SkillSelection";
import { SkillWorkflows } from "./SkillWorkflows";
import { SourceWorkspace } from "./SourceWorkspace";
import { TargetPaths } from "./TargetPaths";
import { WorkIndicator } from "./WorkIndicator";
import { commandRoot } from "./commands/root";
import { cliVersion } from "./shared/cli";

export type AppServices =
  | LockfileStore
  | MutationExecutor
  | Repos
  | SkillCatalog
  | SkillSelection
  | SkillWorkflows
  | SourceWorkspace
  | TargetPaths
  | WorkIndicator;

export const AppLive: Layer.Layer<AppServices, never, BunServicesContext> = Layer.mergeAll(
  MainLayer,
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
