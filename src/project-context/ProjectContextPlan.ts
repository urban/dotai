type NormalizedSource = import("../source/Source").NormalizedSource;
type ProjectSkillRegistryEntry = import("./ProjectContextRegistry").ProjectSkillRegistryEntry;

export interface ProjectContextPlanInput {
  readonly currentSkills: ReadonlyArray<ProjectSkillRegistryEntry>;
  readonly desiredSkillNames: ReadonlyArray<string>;
  readonly registry: {
    readonly source: NormalizedSource;
    readonly skills: ReadonlyArray<ProjectSkillRegistryEntry>;
  };
  readonly source: NormalizedSource;
}

export type ProjectContextPlanStep =
  | { readonly _tag: "Add"; readonly skill: ProjectSkillRegistryEntry }
  | {
      readonly _tag: "Replace";
      readonly previous: ProjectSkillRegistryEntry;
      readonly skill: ProjectSkillRegistryEntry;
    }
  | { readonly _tag: "RetainRetired"; readonly skill: ProjectSkillRegistryEntry }
  | { readonly _tag: "Delete"; readonly skill: ProjectSkillRegistryEntry }
  | { readonly _tag: "Noop"; readonly skill: ProjectSkillRegistryEntry };

export interface ProjectContextPlan {
  readonly sourceChanged: boolean;
  readonly steps: ReadonlyArray<ProjectContextPlanStep>;
}

const compareCodePoints = (left: string, right: string): number =>
  left < right ? -1 : left > right ? 1 : 0;

const sourcesEqual = (left: NormalizedSource, right: NormalizedSource): boolean =>
  left._tag === "LocalSource"
    ? right._tag === "LocalSource" && left.filepath === right.filepath
    : right._tag === "GitSource" &&
      left.URL === right.URL &&
      left.ref === right.ref &&
      left.subpath === right.subpath;

const entriesEqual = (left: ProjectSkillRegistryEntry, right: ProjectSkillRegistryEntry): boolean =>
  left.name === right.name &&
  left.sourcePath === right.sourcePath &&
  left.description === right.description &&
  left.draft === right.draft &&
  left.sourceDigest === right.sourceDigest;

export const planProjectContext = (input: ProjectContextPlanInput): ProjectContextPlan => {
  const desiredNames = new Set(input.desiredSkillNames);
  const currentByName = new Map(input.currentSkills.map((skill) => [skill.name, skill]));
  const managedByName = new Map(input.registry.skills.map((skill) => [skill.name, skill]));
  const allNames = new Set([...desiredNames, ...managedByName.keys()]);
  const sourceChanged = !sourcesEqual(input.registry.source, input.source);
  const steps = [...allNames]
    .toSorted(compareCodePoints)
    .flatMap((name): ReadonlyArray<ProjectContextPlanStep> => {
      const current = currentByName.get(name);
      const managed = managedByName.get(name);

      if (!desiredNames.has(name)) {
        return managed === undefined ? [] : [{ _tag: "Delete", skill: managed }];
      }
      if (current === undefined) {
        return managed === undefined ? [] : [{ _tag: "RetainRetired", skill: managed }];
      }
      if (managed === undefined) {
        return [{ _tag: "Add", skill: current }];
      }
      return entriesEqual(current, managed) && !sourceChanged
        ? [{ _tag: "Noop", skill: current }]
        : [{ _tag: "Replace", previous: managed, skill: current }];
    });

  return { sourceChanged, steps };
};
