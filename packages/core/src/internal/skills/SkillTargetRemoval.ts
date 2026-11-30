import { Effect, Option, Schema } from "effect";
import { TargetOwnership } from "../activation-ownership/TargetOwnership";
import { RegistryInputError } from "../registry/RegistryError";
import { SkillNameSchema } from "../registry/RegistryState";
import { RegistryStore } from "../registry/RegistryStore";
import { SkillActivations } from "./SkillActivations";
import { SkillActivationMaintenance } from "./SkillActivationMaintenance";
import { SkillRemovalError } from "./SkillRemovalError";

type TargetLocation = import("../activation-ownership/TargetOwnership").TargetLocation;
type SkillTargetInput = import("../../Skills").SkillTargetInput;
type MaintainSkillsResult = import("../../Skills").MaintainSkillsResult;

const targetInput = (target: TargetLocation): SkillTargetInput =>
  target.kind === "global" ? { global: true } : { target: target.rootPath };

/** Central usage locates consumers; verified target manifests authorize removal. */
export const makeSkillTargetRemoval = Effect.gen(function* () {
  const store = yield* RegistryStore;
  const ownership = yield* TargetOwnership;
  const activations = yield* SkillActivations;
  const maintenance = yield* SkillActivationMaintenance;

  const list = Effect.gen(function* () {
    const state = yield* store.read;
    if (Option.isNone(state)) return [];
    const results = [];
    for (const [targetId, recorded] of Object.entries(state.value.targets).sort(([, a], [, b]) =>
      a.path.localeCompare(b.path),
    )) {
      if (Object.keys(recorded.skills).length === 0) continue;
      const { target } = yield* ownership.resolveKnown({ targetId, targetPath: recorded.path });
      results.push(yield* activations.list(targetInput(target)));
    }
    return results;
  });

  const remove = Effect.fnUntraced(function* (selected: ReadonlyArray<string>) {
    const names = yield* Effect.forEach([...new Set(selected)], (name) =>
      Schema.decodeEffect(SkillNameSchema)(name).pipe(
        Effect.mapError(() =>
          RegistryInputError.make({ reason: `Invalid target skill name ${name}.` }),
        ),
      ),
    );
    const state = yield* store.read;
    if (Option.isNone(state) || names.length === 0) return [];
    const prepared = [];
    // Preflight every affected target before any activation is detached.
    for (const [targetId, recorded] of Object.entries(state.value.targets).sort(([, a], [, b]) =>
      a.path.localeCompare(b.path),
    )) {
      const selectedNames = names.filter((name) => Object.hasOwn(recorded.skills, name));
      if (selectedNames.length === 0) continue;
      const { target, manifest } = yield* ownership.resolveKnown({
        targetId,
        targetPath: recorded.path,
      });
      const { execute } = yield* maintenance.prepareRemove(
        { ...targetInput(target), names: selectedNames },
        manifest,
      );
      prepared.push({ target, execute });
    }
    const completed: Array<MaintainSkillsResult> = [];
    for (const entry of prepared) {
      const result = yield* entry.execute.pipe(
        Effect.mapError((error) =>
          SkillRemovalError.make({
            reason: `Removal stopped in ${entry.target.rootPath}. ${error.message} Completed targets: ${completed.map((result) => result.target.rootPath).join(", ") || "none"}. Later targets were not processed; registrations were preserved.`,
          }),
        ),
      );
      completed.push({
        ...result,
        target: { kind: result.target.kind, rootPath: result.target.rootPath },
      });
    }
    return completed;
  });
  return { list, remove };
});
