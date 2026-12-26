import { NodeRuntime } from "@effect/platform-node";
import { Console, Effect, Option, Schema } from "effect";
import { CommandSpec } from "effect/cli";
import { cliConfig, commandRoot } from "../dist/commands/root.js";

const resolve = (path: ReadonlyArray<string>) =>
  Option.getOrThrow(CommandSpec.resolve(commandRoot, path, cliConfig));

const children = (parent: CommandSpec.Spec) =>
  parent.subcommands
    .filter((sub) => !sub.unlisted)
    .map((sub) => resolve([...parent.path, sub.name]));

const parameter = (input: CommandSpec.Argument | CommandSpec.Flag) => ({
  name: input.name,
  description: input.description,
  type: input.typeName,
  required: input.required,
  repeatable: input.variadic !== undefined,
  default: input.fallbacks.find((fallback) => fallback._tag === "Default")?.value,
});

const groups = children(resolve([commandRoot.name])).map((group) => ({
  name: group.name,
  commands: children(group).map((command) => ({
    name: command.name,
    summary: command.shortDescription ?? command.description,
    examples: command.examples,
    arguments: command.arguments.map(parameter),
    flags: command.flags
      .filter((flag) => !flag.hidden)
      .map((flag) => ({
        ...parameter(flag),
        scope: flag.scope._tag,
        aliases: flag.aliases,
        metavar: flag.metavar,
      })),
  })),
}));

NodeRuntime.runMain(
  Schema.encodeEffect(Schema.fromJsonString(Schema.Unknown))(groups).pipe(
    Effect.flatMap(Console.log),
  ),
);
