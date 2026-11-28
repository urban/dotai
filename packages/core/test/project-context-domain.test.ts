import * as BunPath from "@effect/platform-bun/BunPath";
import { expect, layer } from "@effect/vitest";
import { Effect, Layer, Path, Schema } from "effect";
import { planProjectContext } from "../src/internal/project-context/ProjectContextPlan";
import {
  decodeProjectContextRegistry,
  encodeProjectContextRegistry,
} from "../src/internal/project-context/ProjectContextRegistry";
import {
  renderProjectContextRouting,
  updateProjectContextRouting,
} from "../src/internal/project-context/ProjectContextRouting";
import { resolveProjectContextTarget } from "../src/internal/project-context/ProjectContextTarget";
type ProjectContextRegistry =
  import("../src/internal/project-context/ProjectContextRegistry").ProjectContextRegistry;
type ProjectSkillRegistryEntry =
  import("../src/internal/project-context/ProjectContextRegistry").ProjectSkillRegistryEntry;
const skill = (
  name: string,
  digest = "1".repeat(64),
  description = `${name} description`,
): ProjectSkillRegistryEntry => ({
  name,
  description,
  draft: false,
  catalog: "source",
  snapshot: {
    kind: "local",
    path: "/catalog",
    skillPath: `skills/${name}`,
    skillName: name,
    digest: { format: "dotai-toolbox-v1", sha256: digest },
  },
});
const registry = (skills: ReadonlyArray<ProjectSkillRegistryEntry>): ProjectContextRegistry => ({
  version: 2,
  skills,
});
const encodeUnknownJson = Schema.encodeSync(Schema.fromJsonString(Schema.Unknown));
layer(Layer.mergeAll(BunPath.layer))("project context domain", (platformIt) => {
  platformIt.effect("resolves context independently from ordinary activations", () =>
    Effect.gen(function* () {
      const path = yield* Path.Path;
      expect(
        resolveProjectContextTarget({
          invocationWorkingDirectory: "/work",
          requestedTarget: "project",
          path,
        }),
      ).toEqual({
        rootPath: "/work/project",
        registryPath: "/work/project/.agents/context/project-skills.json",
        routingPath: "/work/project/AGENTS.md",
        skillsPath: "/work/project/.agents/context/project-skills",
      });
    }),
  );
  platformIt.effect(
    "strictly decodes only v2 and deterministically encodes per-entry provenance",
    () =>
      Effect.gen(function* () {
        const encoded = yield* encodeProjectContextRegistry(
          registry([skill("zeta"), skill("alpha")]),
        );
        expect(
          (yield* decodeProjectContextRegistry(encoded)).skills.map((entry) => entry.name),
        ).toEqual(["alpha", "zeta"]);
        expect(encoded.endsWith("\n")).toBe(true);
        for (const invalid of [
          { version: 1, skills: [] },
          { version: 3, skills: [] },
          { version: 2, skills: [], source: {} },
          registry([skill("alpha"), skill("alpha")]),
          registry([
            { ...skill("alpha"), snapshot: { ...skill("alpha").snapshot, skillPath: "../escape" } },
          ]),
          registry([skill("alpha", "bad-digest")]),
          registry([skill("alpha", undefined, "line\n<!-- dotai context start -->")]),
        ])
          expect(
            (yield* decodeProjectContextRegistry(encodeUnknownJson(invalid)).pipe(Effect.flip))
              ._tag,
          ).toBe("ProjectContextRegistryInvalidError");
        expect(
          (yield* decodeProjectContextRegistry('{"version":1,"skills":[]}').pipe(Effect.flip))
            .reason,
        ).toContain("Preserve local edits");
      }),
  );
  platformIt("plans only explicit independent changes and preserves unselected membership", () => {
    const alpha = skill("alpha");
    const beta = skill("beta");
    expect(
      planProjectContext({
        mode: "add",
        eligibleSkills: [alpha, beta],
        selectedSkillNames: ["beta"],
        registry: registry([alpha]),
      }).steps.map((step) => [step._tag, step.skill.name]),
    ).toEqual([["Add", "beta"]]);
    expect(
      planProjectContext({
        mode: "sync",
        eligibleSkills: [skill("alpha", "2".repeat(64)), beta],
        selectedSkillNames: ["alpha"],
        registry: registry([alpha, beta]),
      }).steps.map((step) => [step._tag, step.skill.name]),
    ).toEqual([["Replace", "alpha"]]);
    expect(
      planProjectContext({
        mode: "sync",
        eligibleSkills: [beta],
        selectedSkillNames: [],
        registry: registry([alpha, beta]),
      }).steps,
    ).toEqual([]);
  });
  platformIt.effect("inserts, replaces, removes, and preserves routing line endings", () =>
    Effect.gen(function* () {
      const multiline = skill("alpha", undefined, "First line\n\n## Heading\n- nested item");
      const inserted = yield* updateProjectContextRouting("# Existing\n", [multiline]);
      const replaced = yield* updateProjectContextRouting(inserted, [skill("beta")]);
      const removed = yield* updateProjectContextRouting(replaced, []);
      const crlf = yield* updateProjectContextRouting("# Existing\r\n", [skill("alpha")]);

      expect(inserted).toContain(
        "— First line\n  \n  ## Heading\n  - nested item\n<!-- dotai context end -->",
      );
      expect(replaced).toBe(yield* updateProjectContextRouting(replaced, [skill("beta")]));
      expect(removed).toBe("# Existing\n");
      expect(crlf.replaceAll("\r\n", "")).not.toContain("\n");
      expect(renderProjectContextRouting({ skills: [skill("zeta"), skill("alpha")] })).toMatch(
        /project-skills\/alpha[\s\S]*project-skills\/zeta/,
      );
    }),
  );

  platformIt.effect("rejects malformed marker ownership and mixed line endings", () =>
    Effect.gen(function* () {
      const duplicated = [
        "<!-- dotai context start -->",
        "<!-- dotai context start -->",
        "<!-- dotai context end -->",
      ].join("\n");
      const inline = "prefix <!-- dotai context start --> suffix";
      const mixed = "one\r\ntwo\n";

      expect((yield* updateProjectContextRouting(duplicated, []).pipe(Effect.flip))._tag).toBe(
        "ProjectContextRoutingInvalidError",
      );
      expect((yield* updateProjectContextRouting(inline, []).pipe(Effect.flip))._tag).toBe(
        "ProjectContextRoutingInvalidError",
      );
      expect((yield* updateProjectContextRouting(mixed, []).pipe(Effect.flip)).reason).toContain(
        "mixed",
      );
    }),
  );
});
