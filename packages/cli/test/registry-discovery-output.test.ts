import { describe, expect, it } from "@effect/vitest";
import { renderRegistryDiscovery } from "../src/output/RegistryOutput.js";

const skills = [
  {
    name: "stack-adopt",
    internal: false,
    description:
      "Migrate an existing project to The Stack's monorepo and a complexity-appropriate tool suite.",
  },
  {
    name: "stack-setup",
    internal: false,
    description:
      "Set up a new project monorepo using The Stack, selecting tools for the project's complexity.",
  },
];

describe("registry discovery output", () => {
  it("separates public and internal names with counts and complete descriptions", () => {
    expect(
      renderRegistryDiscovery({
        skills: [...skills, { name: "tools", description: "Build helpers", internal: true }],
        columns: 100,
      }),
    ).toBe(
      [
        "AVAILABLE SKILLS  2",
        "✓ stack-adopt    Found",
        "    Migrate an existing project to The Stack's monorepo and a complexity-appropriate tool suite.",
        "✓ stack-setup    Found",
        "    Set up a new project monorepo using The Stack, selecting tools for the project's complexity.",
        "",
        "INTERNAL SKILLS  1",
        "✓ tools    Found",
        "    Build helpers",
      ].join("\n"),
    );
  });

  it("indents every wrapped line at narrow terminal widths without losing text", () => {
    expect(renderRegistryDiscovery({ skills, columns: 32 })).toBe(
      [
        "AVAILABLE SKILLS  2",
        "✓ stack-adopt    Found",
        "    Migrate an existing project",
        "    to The Stack's monorepo and",
        "    a complexity-appropriate",
        "    tool suite.",
        "✓ stack-setup    Found",
        "    Set up a new project",
        "    monorepo using The Stack,",
        "    selecting tools for the",
        "    project's complexity.",
      ].join("\n"),
    );
  });

  it("wraps long words and wide characters and indents explicit newlines", () => {
    expect(
      renderRegistryDiscovery({
        skills: [
          { name: "alpha", internal: false, description: "abcdefghijklmnop\n日本語の説明文です" },
        ],
        columns: 12,
      }),
    ).toBe(
      "AVAILABLE SKILLS  1\n✓ alpha\n    Found\n    abcdefgh\n    ijklmnop\n    日本語の\n    説明文で\n    す",
    );
  });

  it("shows an empty inventory and the next command", () => {
    expect(renderRegistryDiscovery({ skills: [], columns: 96 })).toBe(
      "AVAILABLE SKILLS  0\n  No eligible skills found. Check the source or try dotai registry discover SOURCE --all.",
    );
  });
});
