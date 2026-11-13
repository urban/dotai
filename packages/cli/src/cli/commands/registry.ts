import { Console, Effect, FileSystem, Path, Terminal } from "effect";
import { Argument, Command, Flag, Prompt } from "effect/unstable/cli";
import { Registry } from "../../registry/Registry";
import { CliInputError } from "../CliErrors";
import { RegistryMaintenance } from "../../registry/RegistryMaintenance";
import { InteractiveInput, makeProvidePromptEnvironment } from "../PromptEnvironment";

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
      return yield* CliInputError.make({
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
        return yield* CliInputError.make({
          reason: "Use one --rename SOURCE_NAME=NAME mapping per selected managed Git skill.",
        });
      renames[original] = name;
    }
    let names: ReadonlyArray<string> = input.names;
    if (input.all || names.length === 0) {
      const choices = (yield* registry.discover(input.source)).filter(
        (skill) => !skill.manifest.metadata.internal,
      );
      if (input.all || choices.length === 0) names = choices.map((skill) => skill.name);
      else {
        if (input.nonInteractive || !(yield* InteractiveInput))
          return yield* CliInputError.make({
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

const list = Command.make(
  "list",
  { all: Flag.boolean("all").pipe(Flag.withDefault(false)) },
  Effect.fnUntraced(function* (input) {
    const entries = yield* (yield* RegistryMaintenance).list();
    const visible = entries.filter(
      (entry) => input.all || entry.state !== "available" || !entry.skill.internal,
    );
    yield* Console.log(
      visible.length === 0
        ? "No registered skills."
        : visible
            .map((entry) =>
              entry.state === "unmanaged"
                ? `${entry.name}: ${entry.reason}`
                : entry.state === "unavailable"
                  ? `${entry.name}${entry.name === entry.origin.skillName ? "" : ` (source name: ${entry.origin.skillName})`} (${entry.backing === "local" ? "live local" : "managed Git"}): unavailable or invalid — ${entry.reason}\n  ${entry.origin.kind === "local" ? entry.origin.path : entry.origin.url}`
                  : `${entry.skill.name}${entry.skill.name === entry.skill.snapshot.skillName ? "" : ` (source name: ${entry.skill.snapshot.skillName})`}${entry.skill.internal ? " [internal]" : ""} (${entry.skill.backing === "local" ? "live local" : "managed Git"}): ${entry.changed ? "source changed since last observation" : "current"}\n  ${entry.skill.description}\n  ${entry.skill.snapshot.kind === "local" ? entry.skill.snapshot.path : entry.skill.snapshot.url}\n  current ${entry.skill.snapshot.digest.sha256}; last observed ${entry.lastObserved?.sha256 ?? "unavailable"}${entry.skill.snapshot.kind === "git" ? `; commit ${entry.skill.snapshot.commit}` : ""}\n  Known links: ${entry.knownLinks}; copies: ${entry.knownCopies}`,
            )
            .join("\n"),
    );
  }),
);

const selectRegisteredNames = Effect.fnUntraced(function* (
  input: {
    readonly names: ReadonlyArray<string>;
    readonly all: boolean;
    readonly nonInteractive: boolean;
  },
  action: string,
) {
  if (input.all && input.names.length > 0)
    return yield* CliInputError.make({
      reason: "--all and explicit names are mutually exclusive.",
    });
  if (input.names.length > 0) return input.names;
  const entries = (yield* (yield* RegistryMaintenance).list())
    .filter((entry) => entry.state !== "unmanaged")
    .filter((entry) => entry.state === "unavailable" || !entry.skill.internal);
  if (entries.length === 0) return [];
  const choices = entries.map((entry) =>
    entry.state === "available"
      ? {
          title: `${entry.skill.name}${entry.skill.name === entry.skill.snapshot.skillName ? "" : ` (source name: ${entry.skill.snapshot.skillName})`} (${entry.skill.backing === "local" ? "live local" : "managed Git"})`,
          description: `${entry.skill.description}\n${entry.skill.snapshot.kind === "local" ? entry.skill.snapshot.path : entry.skill.snapshot.url}`,
          value: entry.skill.name,
          selected: false,
        }
      : {
          title: `${entry.name}${entry.name === entry.origin.skillName ? "" : ` (source name: ${entry.origin.skillName})`} (${entry.backing === "local" ? "live local" : "managed Git"}; unavailable or invalid)`,
          description: `${entry.reason}\n${entry.origin.kind === "local" ? entry.origin.path : entry.origin.url}`,
          value: entry.name,
          selected: false,
        },
  );
  if (input.all) return choices.map((choice) => choice.value);
  if (input.nonInteractive || !(yield* InteractiveInput))
    return yield* CliInputError.make({
      reason: "Select explicit registered names or use --all; selection input is unavailable.",
    });
  const fileSystem = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const terminal = yield* Terminal.Terminal;
  return yield* makeProvidePromptEnvironment({ fileSystem, path, terminal })(
    Prompt.multiSelect({ message: `Select independent skills to ${action}:`, choices }).pipe(
      Prompt.run,
    ),
  );
});
const selectionOptions = {
  names: Argument.string("name").pipe(Argument.variadic()),
  all: Flag.boolean("all").pipe(Flag.withDefault(false)),
  nonInteractive: Flag.boolean("non-interactive").pipe(Flag.withDefault(false)),
};
const update = Command.make(
  "update",
  {
    ...selectionOptions,
    discardLocalChanges: Flag.boolean("discard-local-changes").pipe(Flag.withDefault(false)),
  },
  Effect.fnUntraced(function* (input) {
    if (input.discardLocalChanges && (input.all || input.names.length === 0))
      return yield* CliInputError.make({
        reason:
          "--discard-local-changes requires explicit managed Git names and cannot use --all or a picker.",
      });
    const names = yield* selectRegisteredNames(input, "update");
    const outcomes = yield* (yield* RegistryMaintenance).update({
      names,
      discardLocalChanges: input.discardLocalChanges,
    });
    yield* Console.log(
      outcomes.length === 0
        ? "No skills selected; nothing changed."
        : outcomes
            .map(
              (entry) =>
                `${entry.name}: ${entry.status}\n  Known linked targets: ${entry.knownLinks}; copied snapshots: ${entry.knownCopies} unchanged.${entry.retained.length > 0 ? `\n  Prior content retained: ${entry.retained.map((material) => `${material.path} (${material.reason})`).join(", ")}` : ""}`,
            )
            .join("\n"),
    );
  }),
);
const unregister = Command.make(
  "unregister",
  selectionOptions,
  Effect.fnUntraced(function* (input) {
    const names = yield* selectRegisteredNames(input, "unregister");
    const outcomes = yield* (yield* RegistryMaintenance).unregister(names);
    yield* Console.log(
      outcomes.length === 0
        ? "No skills selected; nothing changed."
        : outcomes
            .map(
              (entry) =>
                `${entry.name}: ${entry.status}${entry.retained.length > 0 ? `\n  Private prior revision retained: ${entry.retained.map((material) => `${material.path} (${material.reason})`).join(", ")}` : ""}`,
            )
            .join("\n"),
    );
  }),
);
export const commandRegistry = Command.make("registry").pipe(
  Command.withSubcommands([discover, register, list, update, unregister]),
);
