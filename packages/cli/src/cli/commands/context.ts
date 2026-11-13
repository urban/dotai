import { Console, Effect, Option, Runtime, Schema } from "effect";
import { Argument, Command, Flag } from "effect/unstable/cli";

import { ProjectContextSelection } from "../../project-context/ProjectContextSelection";
import { ProjectContextStatus } from "../../project-context/ProjectContextStatus";
import { ProjectContextPreflightError } from "../../project-context/ProjectContextErrors";
import { ProjectContextSync } from "../../project-context/ProjectContextSync";
import { CliInputError } from "../CliErrors";
import { InteractiveInput } from "../PromptEnvironment";
import { RuntimeDirectories } from "../../runtime/RuntimeDirectories";
import {
  renderProjectContextCancelled,
  renderProjectContextDeclined,
  renderProjectContextError,
  renderProjectContextNoop,
  renderProjectContextPreview,
  renderProjectContextReceipt,
  renderProjectContextStatus,
  renderProjectContextStatusError,
} from "../ProjectContextOutput";

class ProjectContextCliReportedError extends Schema.TaggedError<ProjectContextCliReportedError>()(
  "ProjectContextCliReportedError",
  {},
) {
  override readonly [Runtime.errorExitCode] = 1;
  override readonly [Runtime.errorReported] = false;
}

type PreparedProjectContextSync =
  import("../../project-context/ProjectContextSync").PreparedProjectContextSync;
type Scope = import("effect/Scope").Scope;
const runContextWorkflow = (
  prepare: Effect.Effect<PreparedProjectContextSync, ProjectContextPreflightError, Scope>,
) =>
  Effect.scoped(
    Effect.gen(function* () {
      const prepared = yield* prepare;
      const selection = yield* ProjectContextSelection;
      if (prepared.currentSkills.length === 0) {
        for (const diagnostic of prepared.diagnostics)
          yield* Console.log("Blocked/unavailable: " + diagnostic.name + ": " + diagnostic.reason);
        return yield* Console.log(renderProjectContextNoop(prepared.target));
      }
      if (!(yield* InteractiveInput))
        return yield* ProjectContextPreflightError.make({
          operation: "select context",
          path: prepared.target.rootPath,
          reason:
            "Interactive selection is unavailable. Run this context command in a terminal for selection, preview, and confirmation.",
        });
      const names = yield* selection.chooseDesiredSkills(prepared);
      const preview = yield* prepared.preview(names);
      yield* Console.log(renderProjectContextPreview({ prepared, preview }));
      if (preview.noOp) return yield* Console.log(renderProjectContextNoop(prepared.target));
      const confirmed = yield* selection.confirmSynchronization({
        deletionCount: preview.plan.steps.filter((step) => step._tag === "Delete").length,
        desiredSetIsEmpty: names.length === 0,
      });
      if (!confirmed) return yield* Console.log(renderProjectContextDeclined(prepared.target));
      return yield* Console.log(renderProjectContextReceipt(yield* prepared.apply(names)));
    }),
  ).pipe(
    Effect.catchTag("QuitError", () => Console.log(renderProjectContextCancelled())),
    Effect.catch((error) =>
      Console.error(renderProjectContextError(error)).pipe(
        Effect.andThen(Effect.fail(ProjectContextCliReportedError.make())),
      ),
    ),
  );

const membershipCommand = (mode: "add" | "sync") =>
  Command.make(
    mode,
    {
      source: Flag.string("source").pipe(Flag.optional),
      registry: Flag.boolean("registry").pipe(Flag.withDefault(false)),
      target: Argument.string("target").pipe(Argument.optional),
    },
    Effect.fnUntraced(function* (input) {
      if (input.registry === Option.isSome(input.source))
        return yield* CliInputError.make({
          reason: "Exactly one of --registry and --source SOURCE is required.",
        });
      const directories = yield* (yield* RuntimeDirectories).getDirectories;
      const sync = yield* ProjectContextSync;
      yield* runContextWorkflow(
        sync.preflight({
          invocationWorkingDirectory: directories.currentWorkingDirectory,
          mode,
          catalog: Option.isSome(input.source)
            ? { kind: "source", source: input.source.value }
            : { kind: "registry" },
          ...(Option.isNone(input.target) ? {} : { requestedTarget: input.target.value }),
        }),
      );
    }),
  ).pipe(
    Command.withDescription(
      mode === "add"
        ? "Add selected new project context after preview and confirmation"
        : "Update only selected stale project context after preview and confirmation",
    ),
  );

const removeCommand = Command.make(
  "remove",
  {
    target: Argument.string("target").pipe(Argument.optional),
  },
  Effect.fnUntraced(function* (input) {
    const directories = yield* (yield* RuntimeDirectories).getDirectories;
    const sync = yield* ProjectContextSync;
    yield* runContextWorkflow(
      sync.preflight({
        invocationWorkingDirectory: directories.currentWorkingDirectory,
        mode: "remove",
        ...(Option.isNone(input.target) ? {} : { requestedTarget: input.target.value }),
      }),
    );
  }),
).pipe(
  Command.withDescription(
    "Remove only selected owned project context after preview and confirmation",
  ),
);

const statusCommand = Command.make(
  "status",
  {
    target: Argument.string("target").pipe(Argument.optional),
  },
  Effect.fnUntraced(function* (input) {
    const runtimeDirectories = yield* RuntimeDirectories;
    const status = yield* ProjectContextStatus;
    const directories = yield* runtimeDirectories.getDirectories;

    yield* Effect.scoped(
      status.inspect({
        invocationWorkingDirectory: directories.currentWorkingDirectory,
        ...(Option.isNone(input.target) ? {} : { requestedTarget: input.target.value }),
      }),
    ).pipe(
      Effect.flatMap((report) => Console.log(renderProjectContextStatus(report))),
      Effect.catch((error) =>
        Console.error(renderProjectContextStatusError(error)).pipe(
          Effect.andThen(Effect.fail(ProjectContextCliReportedError.make())),
        ),
      ),
    );
  }),
).pipe(Command.withDescription("Report tracked project-context health without mutation"));

export const commandContext = Command.make("context").pipe(
  Command.withDescription("Manage tracked project context"),
  Command.withSubcommands([
    membershipCommand("add"),
    membershipCommand("sync"),
    removeCommand,
    statusCommand,
  ]),
);
