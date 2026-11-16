import { dual } from "effect/Function";
import { sameOrigin } from "../source/SkillSnapshot";
import { sameDigest } from "../toolbox/Toolbox";
type ProjectSkillRegistryEntry = import("./ProjectContextRegistry").ProjectSkillRegistryEntry;
export type ProjectContextPlanStep =
  | { readonly _tag: "Add"; readonly skill: ProjectSkillRegistryEntry }
  | {
      readonly _tag: "Replace";
      readonly previous: ProjectSkillRegistryEntry;
      readonly skill: ProjectSkillRegistryEntry;
    }
  | { readonly _tag: "Delete"; readonly skill: ProjectSkillRegistryEntry }
  | { readonly _tag: "Noop"; readonly skill: ProjectSkillRegistryEntry };
export interface ProjectContextPlan {
  readonly sourceChanged: boolean;
  readonly steps: ReadonlyArray<ProjectContextPlanStep>;
}
export const contextEntryNeedsUpdate: {
  (available: ProjectSkillRegistryEntry): (current: ProjectSkillRegistryEntry) => boolean;
  (current: ProjectSkillRegistryEntry, available: ProjectSkillRegistryEntry): boolean;
} = dual(
  2,
  (current: ProjectSkillRegistryEntry, available: ProjectSkillRegistryEntry): boolean =>
    !sameDigest(current.snapshot.digest, available.snapshot.digest) ||
    current.description !== available.description ||
    current.draft !== available.draft,
);

export const planProjectContext = (input: {
  readonly mode: "add" | "sync" | "remove";
  readonly currentSkills: ReadonlyArray<ProjectSkillRegistryEntry>;
  readonly selectedSkillNames: ReadonlyArray<string>;
  readonly registry: { readonly skills: ReadonlyArray<ProjectSkillRegistryEntry> };
}): ProjectContextPlan => {
  const current = new Map(input.currentSkills.map((entry) => [entry.name, entry]));
  const owned = new Map(input.registry.skills.map((entry) => [entry.name, entry]));
  const steps = input.selectedSkillNames
    .toSorted()
    .flatMap((name): ReadonlyArray<ProjectContextPlanStep> => {
      const available = current.get(name);
      const previous = owned.get(name);
      if (input.mode === "remove")
        return previous === undefined ? [] : [{ _tag: "Delete", skill: previous }];
      if (available === undefined) return [];
      if (input.mode === "add")
        return previous === undefined
          ? [{ _tag: "Add", skill: available }]
          : [{ _tag: "Noop", skill: previous }];
      return previous !== undefined &&
        sameOrigin(previous.snapshot, available.snapshot) &&
        contextEntryNeedsUpdate(previous, available)
        ? [{ _tag: "Replace", previous, skill: available }]
        : [{ _tag: "Noop", skill: previous ?? available }];
    });
  return {
    sourceChanged: steps.some(
      (step) => step._tag === "Replace" && step.previous.catalog !== step.skill.catalog,
    ),
    steps,
  };
};
