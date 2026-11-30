import { Effect, Layer } from "effect";
import { SkillActivations } from "./SkillActivations";
import { SkillActivationMaintenance } from "./SkillActivationMaintenance";
import { RegistryError } from "../registry/RegistryError";
import { Skills } from "../../Skills";
import { makeSkillTargetRemoval } from "./SkillTargetRemoval";
type SkillTargetInput = import("../../Skills").SkillTargetInput;
type AddSkillsInput = import("../../Skills").AddSkillsInput;
type MaintainSkillsInput = import("../../Skills").MaintainSkillsInput;
type ListSkillsResult = import("../../Skills").ListSkillsResult;
type AddSkillsResult = import("../../Skills").AddSkillsResult;
type MaintainSkillsResult = import("../../Skills").MaintainSkillsResult;
export const skillsLayer = Layer.effect(
  Skills,
  Effect.gen(function* () {
    const activations = yield* SkillActivations;
    const maintenance = yield* SkillActivationMaintenance;
    const allTargets = yield* makeSkillTargetRemoval;
    const list = (input: SkillTargetInput) =>
      activations.list(input).pipe(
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
      );
    return Skills.of({ list, listAllTargets, add, refresh, remove, removeAllTargets });
  }),
);
