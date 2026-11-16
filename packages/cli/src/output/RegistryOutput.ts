import wrapAnsi from "wrap-ansi";

export const renderRegistryDiscovery = (input: {
  readonly skills: ReadonlyArray<{ readonly name: string; readonly description: string }>;
  readonly columns: number;
}): string =>
  input.skills.length === 0
    ? "No eligible skills found."
    : input.skills
        .map(
          (skill) =>
            `${skill.name}\n${wrapAnsi(skill.description, Math.max(1, input.columns - 2), {
              hard: true,
            })
              .split("\n")
              .map((line) => `  ${line}`)
              .join("\n")}`,
        )
        .join("\n\n");
