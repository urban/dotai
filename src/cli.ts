#!/usr/bin/env bun

import * as BunRuntime from "@effect/platform-bun/BunRuntime";
import * as BunServices from "@effect/platform-bun/BunServices";
import { Effect, Layer } from "effect";
import { Command } from "effect/unstable/cli";

import type { BunServices as BunServicesContext } from "@effect/platform-bun/BunServices";

import { LockfileStore } from "./LockfileStore";
import { MutationExecutor } from "./MutationExecutor";
import { Repos } from "./Repos";
import { SkillCatalog } from "./SkillCatalog";
import { SkillSelection } from "./SkillSelection";
import { MainLayer } from "./MainLayer";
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
}).pipe(Effect.provide(AppLive), Effect.scoped);

main.pipe(Effect.provide(BunServices.layer), BunRuntime.runMain);
