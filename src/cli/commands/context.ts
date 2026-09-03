import { Console, Effect, Option, Runtime, Schema } from "effect";
import { Argument, Command, Flag } from "effect/unstable/cli";

import { ProjectContextSelection } from "../../project-context/ProjectContextSelection";
import { ProjectContextStatus } from "../../project-context/ProjectContextStatus";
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

const syncCommand = Command.make(
  "sync",
  {
    source: Flag.string("source").pipe(
      Flag.withDescription("Explicit local or Git-backed project-skill source"),
    ),
    target: Argument.string("target").pipe(Argument.optional),
  },
  Effect.fnUntraced(function* (input) {
    const runtimeDirectories = yield* RuntimeDirectories;
    const sync = yield* ProjectContextSync;
    const selection = yield* ProjectContextSelection;

    const workflow = Effect.scoped(
      Effect.gen(function* () {
        const directories = yield* runtimeDirectories.getDirectories;
        const prepared = yield* sync.preflight({
          invocationWorkingDirectory: directories.currentWorkingDirectory,
          source: input.source,
          ...(Option.isNone(input.target) ? {} : { requestedTarget: input.target.value }),
        });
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
    "Synchronize the complete selected project-skill set after preview and confirmation",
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
  Command.withSubcommands([syncCommand, statusCommand]),
);
