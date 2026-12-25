import { Console, Effect, Option, Terminal } from "effect";
import { Argument, Command, Flag } from "effect/cli";
import { Registry } from "@urban/dotai-core/Registry";
import { nameText } from "../output/Output.js";
import { withActivity } from "../runtime/Activity.js";
import { chooseSkills } from "../prompts/SkillSelection.js";
import { CliInputError } from "./CliErrors.js";
import { InteractiveInput } from "../prompts/PromptEnvironment.js";
import {
  renderRegistryDiscovery,
  renderRegistryList,
  renderRegistryMaintenance,
  renderRegistrations,
} from "../output/RegistryOutput.js";

const discover = Command.make(
  "discover",
  {
    source: Argument.String("source").pipe(
      Argument.withDescription("Local path or supported Git source to inspect"),
    ),
    all: Flag.Boolean("all").pipe(
      Flag.withDefault(false),
      Flag.withDescription("Include internal source skills"),
    ),
  },
  Effect.fnUntraced(function* (input) {
    const registry = yield* Registry;
    const skills = yield* registry.discover(input.source).pipe(withActivity("Inspecting source…"));
    const visible = skills.filter((skill) => input.all || !skill.internal);
    const terminal = yield* Terminal.Terminal;
    yield* Console.log(
      renderRegistryDiscovery({
        skills: visible,
        columns: yield* terminal.columns,
      }),
    );
  }),
).pipe(Command.withDescription("Inspect a source without registering or activating skills"));

const register = Command.make(
  "register",
  {
    source: Argument.String("source").pipe(
      Argument.withDescription("Local path for live references, or Git source for managed content"),
    ),
    names: Argument.String("source-name").pipe(
      Argument.variadic(),
      Argument.withDescription("Exact source-local names; omit for an unchecked picker"),
    ),
    all: Flag.Boolean("all").pipe(
      Flag.withDefault(false),
      Flag.withDescription(
        "Select all eligible visible source skills; excludes internal skills and conflicts with names",
      ),
    ),
    rename: Flag.String("rename").pipe(
      Flag.atLeast(0),
      Flag.withDescription(
        "Repeat SOURCE_NAME=NAME for selected managed Git skills only; never changes upstream",
      ),
    ),
    nonInteractive: Flag.Boolean("non-interactive").pipe(
      Flag.withDefault(false),
      Flag.withDescription("Disable pickers; provide names or --all when choices exist"),
    ),
  },
  Effect.fnUntraced(function* (input) {
    const registry = yield* Registry;
    if (input.all && input.names.length > 0) {
      return yield* CliInputError.make({
        reason: "--all and explicit names cannot be used together.",
      });
    }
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
      ) {
        return yield* CliInputError.make({
          reason: "Use one --rename SOURCE_NAME=NAME mapping per selected managed Git skill.",
        });
      }
      renames[original] = name;
    }
    let names: ReadonlyArray<string> = input.names;
    if (input.all) {
      names = (yield* registry.discover(input.source).pipe(withActivity("Inspecting source…")))
        .filter((skill) => !skill.internal)
        .map((skill) => skill.name);
    } else if (names.length === 0) {
      const choices = (yield* registry
        .registrationChoices({
          source: input.source,
          renames,
        })
        .pipe(withActivity("Inspecting source…"))).filter((skill) => !skill.internal);
      if (choices.length > 0) {
        if (input.nonInteractive || !(yield* InteractiveInput)) {
          return yield* CliInputError.make({
            reason: "Interactive selection is unavailable. Supply skill names or use --all.",
          });
        }
        names = yield* chooseSkills({
          submitLabel: "Register",
          message: "Register skills from " + nameText(input.source),
          guidance: choices.every((skill) => skill.origin.kind === "local")
            ? "Dotai uses the original files. Keep this folder in place for linked projects."
            : "Dotai stores a local Git snapshot. Run dotai registry update to fetch changes.",
          choices: choices.map((skill) => ({
            title: skill.name,
            description: `${skill.description}\n${skill.origin.kind === "local" ? skill.origin.path : skill.origin.url}`,
            value: skill.name,
            selected: false,
            disabled: skill.availability.state === "blocked",
            ...(skill.availability.state === "blocked"
              ? {
                  issue: { label: "blocked", detail: skill.availability.reason },
                }
              : undefined),
          })),
        });
      }
    }
    const outcomes = yield* registry
      .register({ source: input.source, names, renames })
      .pipe(withActivity({ label: "Inspecting source…", action: "register" }));
    yield* Console.log(renderRegistrations(outcomes));
  }),
).pipe(
  Command.withShortDescription("Register selected independent toolboxes without activation"),
  Command.withDescription(
    "Register selected independent toolboxes for this user, outside agent discovery. Local sources stay live and must remain available; Git content is managed. Registration activates nothing and repeated registration does not refresh content.",
  ),
  Command.withExamples([
    {
      command: "dotai registry register ./skills-source alpha beta",
      description: "Register live local skills without activating them",
    },
    {
      command:
        "dotai registry register github:example/skills#main alpha --rename alpha=example-alpha",
      description: "Adapt a managed Git name while preserving its source identity",
    },
  ]),
);

const list = Command.make(
  "list",
  {
    verbose: Flag.Boolean("verbose").pipe(
      Flag.withDefault(false),
      Flag.withDescription("Include source paths, commits and content fingerprints"),
    ),
    all: Flag.Boolean("all").pipe(
      Flag.withDefault(false),
      Flag.withDescription("Include internal registrations"),
    ),
  },
  Effect.fnUntraced(function* (input) {
    const entries = yield* (yield* Registry).list;
    const visible = entries.filter(
      (entry) => input.all || entry.state !== "available" || !entry.skill.internal,
    );
    yield* Console.log(renderRegistryList({ entries: visible, verbose: input.verbose }));
  }),
).pipe(
  Command.withShortDescription("Report registered content, availability, and known usage"),
  Command.withDescription(
    "Report backing, current versus observed content, source availability, managed integrity, and known target usage without fetching. Live observations are not content pins.",
  ),
);

const selectRegisteredNames = Effect.fnUntraced(function* (
  input: {
    readonly names: ReadonlyArray<string>;
    readonly all: boolean;
    readonly nonInteractive: boolean;
  },
  action: "update" | "unregister",
) {
  if (input.all && input.names.length > 0) {
    return yield* CliInputError.make({
      reason: "--all and explicit names cannot be used together.",
    });
  }
  if (input.names.length > 0) {
    return input.names;
  }
  const entries = (yield* (yield* Registry).list.pipe(withActivity("Checking registrations…")))
    .filter((entry) => entry.state !== "unmanaged")
    .filter((entry) => entry.state === "unavailable" || !entry.skill.internal);
  if (entries.length === 0) {
    return [];
  }
  const choices = entries.map((entry) =>
    entry.state === "available"
      ? {
          title: `${entry.skill.name}${entry.skill.name === entry.skill.snapshot.skillName ? "" : ` (source name: ${entry.skill.snapshot.skillName})`}`,
          description: `${entry.skill.description}\n${entry.skill.snapshot.kind === "local" ? entry.skill.snapshot.path : entry.skill.snapshot.url}`,
          value: entry.skill.name,
          selected: false,
        }
      : {
          title: `${entry.name}${entry.name === entry.origin.skillName ? "" : ` (source name: ${entry.origin.skillName})`}`,
          description: entry.origin.kind === "local" ? entry.origin.path : entry.origin.url,
          issue: { label: "unavailable", detail: entry.reason },
          value: entry.name,
          selected: false,
        },
  );
  if (input.all) {
    return choices.map((choice) => choice.value);
  }
  if (input.nonInteractive || !(yield* InteractiveInput)) {
    return yield* CliInputError.make({
      reason: "Interactive selection is unavailable. Supply registered names or use --all.",
    });
  }
  return yield* chooseSkills({
    message: action === "update" ? "Update registered skills" : "Unregister skills",
    submitLabel: action === "update" ? "Update" : "Unregister",
    guidance:
      action === "update"
        ? "Check local files or fetch Git updates. Existing copies stay unchanged."
        : "Active links block removal. Original local files and copies stay in place.",
    choices,
  });
});
const selectionOptions = {
  names: Argument.String("name").pipe(
    Argument.variadic(),
    Argument.withDescription(
      "Exact registered names, including internal names; omit for an unchecked picker",
    ),
  ),
  all: Flag.Boolean("all").pipe(
    Flag.withDefault(false),
    Flag.withDescription(
      "Select eligible visible registrations; excludes internal skills and conflicts with names",
    ),
  ),
  nonInteractive: Flag.Boolean("non-interactive").pipe(
    Flag.withDefault(false),
    Flag.withDescription("Disable pickers; provide names or --all when choices exist"),
  ),
};
const update = Command.make(
  "update",
  {
    ...selectionOptions,
    path: Flag.String("path").pipe(
      Flag.optional,
      Flag.withDescription(
        "Relocate one explicitly named local registration to the toolbox directory containing SKILL.md",
      ),
    ),
    discardLocalChanges: Flag.Boolean("discard-local-changes").pipe(
      Flag.withDefault(false),
      Flag.withDescription(
        "Replace edited managed Git content after source validation; explicit Git names only, no --all or live local entries. Back up edits first",
      ),
    ),
  },
  Effect.fnUntraced(function* (input) {
    if (
      Option.isSome(input.path) &&
      (input.all || input.names.length !== 1 || input.discardLocalChanges)
    ) {
      return yield* CliInputError.make({
        reason:
          "--path requires exactly one explicit registered name. It cannot use --all, a picker, multiple names, or --discard-local-changes.",
      });
    }
    if (input.discardLocalChanges && (input.all || input.names.length === 0)) {
      return yield* CliInputError.make({
        reason:
          "--discard-local-changes requires explicit managed Git names and cannot use --all or a picker.",
      });
    }
    const names = yield* selectRegisteredNames(input, "update");
    const outcomes = yield* (yield* Registry)
      .update({
        names,
        discardLocalChanges: input.discardLocalChanges,
        ...(Option.isSome(input.path) ? { path: input.path.value } : undefined),
      })
      .pipe(
        withActivity({
          label: Option.isSome(input.path) ? "Checking new source…" : "Checking registrations…",
          action: Option.isSome(input.path) ? "relocate" : "update",
        }),
      );
    yield* Console.log(
      renderRegistryMaintenance({
        outcomes,
        action: "update",
        path: Option.getOrUndefined(input.path),
      }),
    );
  }),
).pipe(
  Command.withShortDescription("Update registrations or explicitly relocate a local toolbox"),
  Command.withDescription(
    "Fetch selected managed Git registrations or validate/observe live local sources. Use NAME --path TOOLBOX to relocate one local registration, preserving links and snapshot continuity even if the former source is missing. --path requires one explicit name and conflicts with --all and --discard-local-changes. Copies and context snapshots advance only through refresh or selected sync.",
  ),
  Command.withExamples([
    {
      command: "dotai registry update code-review --path /new/source/code-review",
      description: "Relocate an existing local registration to its actual toolbox directory",
    },
  ]),
);
const unregister = Command.make(
  "unregister",
  selectionOptions,
  Effect.fnUntraced(function* (input) {
    const names = yield* selectRegisteredNames(input, "unregister");
    const outcomes = yield* (yield* Registry)
      .unregister(names)
      .pipe(withActivity({ label: "Checking registrations…", action: "unregister" }));
    yield* Console.log(renderRegistryMaintenance({ outcomes, action: "unregister" }));
  }),
).pipe(
  Command.withShortDescription("Remove registrations after ownership and known-link checks"),
  Command.withDescription(
    "Remove selected registrations after ownership and known-link checks. Active or uncertain ordinary links block removal; copies and context snapshots survive. Original local sources are never deleted. Checks cover recorded consumers, not arbitrary manual links or every filesystem.",
  ),
);
export const commandRegistry = Command.make("registry").pipe(
  Command.withShortDescription("Manage the shared per-user skills catalog"),
  Command.withDescription(
    "Manage one per-user catalog outside agent discovery. Registration, ordinary activation, and tracked context are separate. Supported on macOS/Linux local disks; interrupted writes require scoped manual recovery.",
  ),
  Command.withSubcommands([discover, register, list, update, unregister]),
);
