import { describe, expect, it } from "@effect/vitest";
import { Effect, Schema } from "effect";
import { CanonicalPathSchema, SkillNameSchema } from "../src/internal/source/SkillSnapshot.js";
import {
  decodeProjectContextRegistry,
  encodeProjectContextRegistry,
} from "../src/internal/project-context/ProjectContextRegistry.js";
import {
  renderProjectContextRouting,
  updateProjectContextRouting,
} from "../src/internal/project-context/ProjectContextRouting.js";
type ProjectContextRegistry =
  import("../src/internal/project-context/ProjectContextRegistry.js").ProjectContextRegistry;
type ProjectSkillRegistryEntry =
  import("../src/internal/project-context/ProjectContextRegistry.js").ProjectSkillRegistryEntry;
const skill = (
  rawName: string,
  digest = "1".repeat(64),
  description = `${rawName} description`,
): ProjectSkillRegistryEntry => {
  const name = SkillNameSchema.make(rawName);
  return {
    name,
    description,
    draft: false,
    catalog: "source",
    snapshot: {
      kind: "local",
      path: CanonicalPathSchema.make("/catalog"),
      skillPath: `skills/${name}`,
      skillName: name,
      digest: { format: "dotai-toolbox-v1", sha256: digest },
    },
  };
};
const registry = (skills: ReadonlyArray<ProjectSkillRegistryEntry>): ProjectContextRegistry => ({
  version: 2,
  skills,
});
const encodeUnknownJson = Schema.encodeSync(Schema.fromJsonString(Schema.Unknown));
describe("project context domain", () => {
  it.effect("strictly decodes only v2 and deterministically encodes per-entry provenance", () =>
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
      ]) {
        expect(
          (yield* decodeProjectContextRegistry(encodeUnknownJson(invalid)).pipe(Effect.flip))._tag,
        ).toBe("ProjectContextRegistryInvalidError");
      }
      expect(
        (yield* decodeProjectContextRegistry('{"version":1,"skills":[]}').pipe(Effect.flip)).reason,
      ).toContain("Preserve local edits");
    }),
  );
  it.effect("inserts, replaces, removes, and preserves routing line endings", () =>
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

  it.effect("rejects malformed marker ownership and mixed line endings", () =>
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
