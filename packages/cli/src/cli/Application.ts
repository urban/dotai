import { Effect, Layer, ManagedRuntime, Stdio } from "effect";

import "./EffectCliParamRcCompatibility";

import { MainLayer } from "../MainLayer";
import { ProjectContextSelection } from "../project-context/ProjectContextSelection";
import { SkillSelection } from "../skills/SkillSelection";
import { runDotaiCli } from "./commands/root";

const appLayer = Layer.mergeAll(
  MainLayer,
  ProjectContextSelection.layer,
  SkillSelection.layer.pipe(Layer.provide(MainLayer)),
);

const main = Stdio.Stdio.use(({ args }) => Effect.flatMap(args, runDotaiCli)).pipe(Effect.scoped);

type PlatformServices =
  | Layer.Services<typeof appLayer>
  | Exclude<Effect.Services<typeof main>, Layer.Success<typeof appLayer>>;

export const makeCliProgram = (platform: Layer.Layer<PlatformServices>) => {
  const runtime = ManagedRuntime.make(appLayer.pipe(Layer.provideMerge(platform)));

  return runtime.contextEffect.pipe(
    Effect.flatMap((context) => Effect.provideContext(main, context)),
    Effect.ensuring(runtime.disposeEffect),
  );
};
