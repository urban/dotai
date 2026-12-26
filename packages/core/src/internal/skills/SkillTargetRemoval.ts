import { Effect, Option, Record as Records, Schema } from "effect";
import { BatchProgress } from "../../CoreConfig.js";
import { TargetOwnership } from "../activation-ownership/TargetOwnership.js";
import { RegistryInputError } from "../registry/RegistryError.js";
import { SkillNameSchema } from "../registry/RegistryState.js";
import { RegistryStore } from "../registry/RegistryStore.js";
import { SkillActivations } from "./SkillActivations.js";
import { SkillActivationMaintenance } from "./SkillActivationMaintenance.js";
import { SkillRemovalError } from "./SkillRemovalError.js";

type TargetLocation = import("../activation-ownership/TargetOwnership.js").TargetLocation;
type SkillTargetInput = import("../../Skills.js").SkillTargetInput;
type MaintainSkillsResult = import("../../Skills.js").MaintainSkillsResult;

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
    if (Option.isNone(state)) {
      return [];
    }
    const results = [];
    for (const [targetId, recorded] of Records.toEntries(state.value.targets).sort(([, a], [, b]) =>
      a.path.localeCompare(b.path),
    )) {
      if (Records.isEmptyRecord(recorded.skills)) {
        continue;
      }
      const { target } = yield* ownership.resolveKnown({ targetId, targetPath: recorded.path });
      results.push(yield* activations.inspect(targetInput(target)));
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
    if (Option.isNone(state) || names.length === 0) {
      return [];
    }
    const prepared = [];
    // Preflight every affected target before any activation is detached.
    const affected = Records.toEntries(state.value.targets)
      .map(([targetId, recorded]) => ({
        targetId,
        path: recorded.path,
        selectedNames: names.filter((name) => Records.has(recorded.skills, name)),
      }))
      .filter((entry) => entry.selectedNames.length > 0)
      .sort((a, b) => a.path.localeCompare(b.path));
    const report = yield* (yield* BatchProgress)(affected.map((entry) => entry.path));
    for (const { targetId, path, selectedNames } of affected) {
      yield* report(path, "Checking");
      const { target, manifest } = yield* ownership.resolveKnown({
        targetId,
        targetPath: path,
      });
      const { execute } = yield* maintenance.prepareRemove(
        { ...targetInput(target), names: selectedNames },
        manifest,
      );
      prepared.push({ target, execute, path });
      yield* report(path, "Queued");
    }
    const completed: Array<MaintainSkillsResult> = [];
    for (const entry of prepared) {
      yield* report(entry.path, "Applying");
      const result = yield* entry.execute.pipe(
        Effect.mapError((error) =>
          SkillRemovalError.make({
            reason: `Removal stopped in ${entry.target.rootPath}. ${error.message} Completed targets: ${completed.map((result) => result.target.rootPath).join(", ") || "none"}. Later targets were not processed; registrations were preserved.`,
          }),
        ),
      );
      yield* report(
        entry.path,
        result.outcomes.some((item) => item.status === "removed") ? "Changed" : "Unchanged",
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
