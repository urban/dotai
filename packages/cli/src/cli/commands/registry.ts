import { Console, Effect, FileSystem, Path, Terminal } from "effect";
import { Argument, Command, Flag, Prompt } from "effect/unstable/cli";
import { Registry } from "../../registry/Registry";
import { RegistryInputError } from "../../registry/RegistryError";
import { makeProvidePromptEnvironment } from "../PromptEnvironment";

const discover = Command.make(
  "discover",
  {
    source: Argument.string("source"),
    all: Flag.boolean("all").pipe(Flag.withDefault(false)),
  },
  Effect.fnUntraced(function* (input) {
    const registry = yield* Registry;
    const skills = yield* registry.discover(input.source);
    const visible = skills.filter((skill) => input.all || !skill.manifest.metadata.internal);
    yield* Console.log(
      visible.length === 0
        ? "No eligible skills found."
        : visible
            .map(
              (skill) =>
                `${skill.name}${skill.manifest.metadata.internal ? " [internal]" : ""} — ${skill.manifest.description}\n  ${skill.origin.kind === "local" ? "live local" : "managed Git"}: ${skill.origin.kind === "local" ? skill.origin.path : skill.origin.url}${skill.manifest.metadata.dependencies.length > 0 ? "\n  Unsupported metadata.dependencies; registration requires absent or empty dependencies." : ""}`,
            )
            .join("\n"),
    );
  }),
);

const register = Command.make(
  "register",
  {
    source: Argument.string("source"),
    names: Argument.string("source-name").pipe(Argument.variadic()),
    all: Flag.boolean("all").pipe(Flag.withDefault(false)),
    rename: Flag.string("rename").pipe(Flag.atLeast(0)),
    nonInteractive: Flag.boolean("non-interactive").pipe(Flag.withDefault(false)),
  },
  Effect.fnUntraced(function* (input) {
    const registry = yield* Registry;
    if (input.all && input.names.length > 0)
      return yield* RegistryInputError.make({
        reason: "--all and explicit names are mutually exclusive.",
      });
    const renames: Record<string, string> = {};
    for (const mapping of input.rename) {
      const parts = mapping.split("=");
      const original = parts[0];
      const name = parts[1];
      if (
        parts.length !== 2 ||
        original === undefined ||
        name === undefined ||
        original.length === 0 ||
        name.length === 0 ||
        Object.hasOwn(renames, original)
      )
        return yield* RegistryInputError.make({
          reason: "Use one --rename SOURCE_NAME=NAME mapping per selected managed Git skill.",
        });
      renames[original] = name;
    }
    let names: ReadonlyArray<string> = input.names;
    if (input.all || names.length === 0) {
      const choices = (yield* registry.discover(input.source)).filter(
        (skill) => !skill.manifest.metadata.internal,
      );
      if (choices.length === 0) {
        yield* Console.log("No eligible skills to register.");
        return;
      }
      if (input.all) names = choices.map((skill) => skill.name);
      else {
        if (input.nonInteractive || !process.stdin.isTTY)
          return yield* RegistryInputError.make({
            reason: "Select explicit source names or use --all; selection input is unavailable.",
          });
        const fileSystem = yield* FileSystem.FileSystem;
        const path = yield* Path.Path;
        const terminal = yield* Terminal.Terminal;
        names = yield* makeProvidePromptEnvironment({ fileSystem, path, terminal })(
          Prompt.multiSelect({
            message: "Select independent skills to register:",
            choices: choices.map((skill) => ({
              title: `${skill.name} (${skill.origin.kind === "local" ? "live local" : "managed Git"})`,
              description: `${skill.manifest.description}\n${skill.origin.kind === "local" ? skill.origin.path : skill.origin.url}`,
              value: skill.name,
              selected: false,
            })),
          }).pipe(Prompt.run),
        );
      }
    }
    const outcomes = yield* registry.register({ source: input.source, names, renames });
    yield* Console.log(
      outcomes.length === 0
        ? "No skills selected; nothing changed."
        : outcomes.map((result) => `${result.name}: ${result.status}`).join("\n"),
    );
  }),
);

export const commandRegistry = Command.make("registry").pipe(
  Command.withSubcommands([discover, register]),
);
