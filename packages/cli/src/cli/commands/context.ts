import { Console, Effect, Option, Runtime, Schema } from "effect";
import { Argument, Command, Flag } from "effect/unstable/cli";

import { ProjectContextSelection } from "../../project-context/ProjectContextSelection";
import { ProjectContextStatus } from "../../project-context/ProjectContextStatus";
import { ProjectContextPreflightError } from "../../project-context/ProjectContextErrors";
import { ProjectContextSync } from "../../project-context/ProjectContextSync";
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

const membershipCommand = (mode: "add" | "sync") =>
  Command.make(
    mode,
    {
      source: Flag.string("source").pipe(Flag.optional),
      registry: Flag.boolean("registry").pipe(Flag.withDefault(false)),
      target: Argument.string("target").pipe(Argument.optional),
    },
    Effect.fnUntraced(function* (input) {
      const runtimeDirectories = yield* RuntimeDirectories;
      const sync = yield* ProjectContextSync;
      const selection = yield* ProjectContextSelection;

      const workflow = Effect.scoped(
        Effect.gen(function* () {
          const directories = yield* runtimeDirectories.getDirectories;
          if (input.registry === Option.isSome(input.source))
            return yield* ProjectContextPreflightError.make({
              operation: "select catalog",
              path: "catalog",
              reason: "Exactly one of --registry and --source SOURCE is required.",
            });
          const prepared = yield* sync.preflight({
            invocationWorkingDirectory: directories.currentWorkingDirectory,
            mode,
            catalog: Option.isSome(input.source)
              ? { kind: "source", source: input.source.value }
              : { kind: "registry" },
            ...(Option.isNone(input.target) ? {} : { requestedTarget: input.target.value }),
          });
          if (prepared.currentSkills.length === 0) {
            for (const diagnostic of prepared.diagnostics)
              yield* Console.log(`Blocked/unavailable: ${diagnostic.name}: ${diagnostic.reason}`);
            return yield* Console.log(renderProjectContextNoop(prepared.target));
          }
          const desiredSkillNames = yield* selection.chooseDesiredSkills(prepared);
          const preview = yield* prepared.preview(desiredSkillNames);

          yield* Console.log(renderProjectContextPreview({ prepared, preview }));

          if (preview.noOp) {
            return yield* Console.log(renderProjectContextNoop(prepared.target));
          }

          const deletionCount = preview.plan.steps.filter((step) => step._tag === "Delete").length;
          const confirmed = yield* selection.confirmSynchronization({
            deletionCount,
            desiredSetIsEmpty: desiredSkillNames.length === 0,
          });

          if (!confirmed) {
            return yield* Console.log(renderProjectContextDeclined(prepared.target));
          }

          const receipt = yield* prepared.apply(desiredSkillNames);
          return yield* Console.log(renderProjectContextReceipt(receipt));
        }),
      );

      yield* workflow.pipe(
        Effect.catchTag("QuitError", () => Console.log(renderProjectContextCancelled())),
        Effect.catch((error) =>
          Console.error(renderProjectContextError(error)).pipe(
            Effect.andThen(Effect.fail(ProjectContextCliReportedError.make())),
          ),
        ),
      );
    }),
  ).pipe(
    Command.withDescription(
      mode === "add"
        ? "Add selected new project context after preview and confirmation"
        : "Update only selected stale project context after preview and confirmation",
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
  Command.withSubcommands([membershipCommand("add"), membershipCommand("sync"), statusCommand]),
);
