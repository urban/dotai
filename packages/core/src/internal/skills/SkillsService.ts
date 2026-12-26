import { Effect, Layer } from "effect";
import { SkillActivations } from "./SkillActivations.js";
import { SkillActivationMaintenance } from "./SkillActivationMaintenance.js";
import { RegistryError } from "../registry/RegistryError.js";
import { Skills } from "../../Skills.js";
import { makeSkillTargetRemoval } from "./SkillTargetRemoval.js";
type ListSkillsInput = import("../../Skills.js").ListSkillsInput;
type AddSkillsInput = import("../../Skills.js").AddSkillsInput;
type MaintainSkillsInput = import("../../Skills.js").MaintainSkillsInput;
type ListSkillsResult = import("../../Skills.js").ListSkillsResult;
type AddSkillsResult = import("../../Skills.js").AddSkillsResult;
type MaintainSkillsResult = import("../../Skills.js").MaintainSkillsResult;
export const skillsLayer = Layer.effect(
  Skills,
  Effect.gen(function* () {
    const activations = yield* SkillActivations;
    const maintenance = yield* SkillActivationMaintenance;
    const allTargets = yield* makeSkillTargetRemoval;
    const list = (input: ListSkillsInput) =>
      (input.locationPolicy === "read-only"
        ? activations.inspect(input)
        : activations.list(input).pipe(Effect.withSpan("Skills.list"))
      ).pipe(
        Effect.map((result): ListSkillsResult => ({
          ...result,
          target: { kind: result.target.kind, rootPath: result.target.rootPath },
        })),
        Effect.mapError((error) =>
          error._tag === "RegistryInputError" || error._tag === "RegistryError"
            ? error
            : RegistryError.make({ reason: error.message }),
        ),
      );
    const add = (input: AddSkillsInput) =>
      activations.add(input).pipe(
        Effect.map((result): AddSkillsResult => ({
          ...result,
          target: { kind: result.target.kind, rootPath: result.target.rootPath },
        })),
        Effect.mapError((error) =>
          error._tag === "RegistryInputError" || error._tag === "RegistryError"
            ? error
            : RegistryError.make({ reason: error.message }),
        ),
        Effect.withSpan("Skills.add"),
      );
    const refresh = (input: MaintainSkillsInput) =>
      maintenance.refresh(input).pipe(
        Effect.map((result): MaintainSkillsResult => ({
          ...result,
          target: { kind: result.target.kind, rootPath: result.target.rootPath },
        })),
        Effect.mapError((error) =>
          error._tag === "RegistryInputError" || error._tag === "RegistryError"
            ? error
            : RegistryError.make({ reason: error.message }),
        ),
        Effect.withSpan("Skills.refresh"),
      );
    const remove = (input: MaintainSkillsInput) =>
      maintenance.remove(input).pipe(
        Effect.map((result): MaintainSkillsResult => ({
          ...result,
          target: { kind: result.target.kind, rootPath: result.target.rootPath },
        })),
        Effect.mapError((error) =>
          error._tag === "RegistryInputError"
            ? error
            : RegistryError.make({ reason: error.message }),
        ),
        Effect.withSpan("Skills.remove"),
      );
    const listAllTargets = allTargets.list.pipe(
      Effect.map((results): ReadonlyArray<ListSkillsResult> =>
        results.map((result) => ({
          ...result,
          target: { kind: result.target.kind, rootPath: result.target.rootPath },
        })),
      ),
      Effect.mapError((error) =>
        error._tag === "RegistryInputError" || error._tag === "RegistryError"
          ? error
          : RegistryError.make({ reason: error.message }),
      ),
    );
    const removeAllTargets = (names: ReadonlyArray<string>) =>
      allTargets.remove(names).pipe(
        Effect.mapError((error) =>
          error._tag === "RegistryInputError"
            ? error
            : RegistryError.make({
                reason:
                  error._tag === "SkillRemovalError"
                    ? error.message
                    : "Could not verify all selected target projects. Check that they are accessible and their skill installation records are consistent before retrying. No skills were removed.",
              }),
        ),
        Effect.withSpan("Skills.removeAllTargets"),
      );
    return Skills.of({ list, listAllTargets, add, refresh, remove, removeAllTargets });
  }),
);
