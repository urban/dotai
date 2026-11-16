import { describe, expect, it } from "@effect/vitest";
import { renderRegistryDiscovery } from "../src/output/RegistryOutput";

const skills = [
  {
    name: "stack-adopt",
    description:
      "Migrate an existing project to The Stack's monorepo and a complexity-appropriate tool suite.",
  },
  {
    name: "stack-setup",
    description:
      "Set up a new project monorepo using The Stack, selecting tools for the project's complexity.",
  },
];

describe("registry discovery output", () => {
  it("separates names, full descriptions and entries at wide terminal widths", () => {
    expect(renderRegistryDiscovery({ skills, columns: 100 })).toBe(
      "stack-adopt\n" +
        "  Migrate an existing project to The Stack's monorepo and a complexity-appropriate tool suite.\n\n" +
        "stack-setup\n" +
        "  Set up a new project monorepo using The Stack, selecting tools for the project's complexity.",
    );
  });

  it("indents every wrapped line at narrow terminal widths without losing text", () => {
    expect(renderRegistryDiscovery({ skills, columns: 32 })).toBe(
      [
        "stack-adopt",
        "  Migrate an existing project to",
        "  The Stack's monorepo and a",
        "  complexity-appropriate tool",
        "  suite.",
        "",
        "stack-setup",
        "  Set up a new project monorepo",
        "  using The Stack, selecting",
        "  tools for the project's",
        "  complexity.",
      ].join("\n"),
    );
  });

  it("wraps long words and wide characters and indents explicit newlines", () => {
    expect(
      renderRegistryDiscovery({
        skills: [{ name: "alpha", description: "abcdefghijklmnop\n日本語の説明文です" }],
        columns: 12,
      }),
    ).toBe("alpha\n  abcdefghij\n  klmnop\n  日本語の説\n  明文です");
  });

  it("preserves the empty discovery message", () => {
    expect(renderRegistryDiscovery({ skills: [], columns: 32 })).toBe("No eligible skills found.");
  });
});
