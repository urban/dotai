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
      source: Flag.string("source").pipe(
        Flag.optional,
        Flag.withDescription(
          "Explicit local/Git catalog; exactly one of --source and --registry is required",
        ),
      ),
      registry: Flag.boolean("registry").pipe(
        Flag.withDefault(false),
        Flag.withDescription(
          "Use current registered content without fetching originals; conflicts with --source",
        ),
      ),
      target: Argument.string("target").pipe(
        Argument.optional,
        Argument.withDescription(
          "Existing project directory; defaults to the invocation directory",
        ),
      ),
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
    Command.withShortDescription(
      mode === "add"
        ? "Add new copied context after preview/confirmation"
        : "Update selected stale context; preserve skipped entries",
    ),
    Command.withDescription(
      mode === "add"
        ? "Add selected new copied toolboxes and AGENTS.md routes after preview/confirmation. Existing memberships are preserved; adding does not refresh them. Use an explicit catalog and an interactive terminal."
        : "Update only selected already-added stale context after preview/confirmation. Skipped copies, routes, and provenance stay unchanged and remain eligible later; sync never adds or removes membership. Use an explicit catalog and an interactive terminal.",
    ),
  );

const removeCommand = Command.make(
  "remove",
  {
    target: Argument.string("target").pipe(
      Argument.optional,
      Argument.withDescription("Existing project directory; defaults to the invocation directory"),
    ),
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
  Command.withShortDescription("Remove selected owned context without a catalog"),
  Command.withDescription(
    "Remove only explicitly selected owned context and routes after preview/confirmation. No catalog is needed; local edit and ownership checks still apply. Empty selection or cancellation leaves context unchanged.",
  ),
);

const statusCommand = Command.make(
  "status",
  {
    target: Argument.string("target").pipe(
      Argument.optional,
      Argument.withDescription("Existing project directory; defaults to the invocation directory"),
    ),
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
).pipe(
  Command.withShortDescription("Report local and source context health without fetching"),
  Command.withDescription(
    "Report local snapshot/routing health separately from source updates, retirement, and identity conflicts, plus Git advisories. Never fetches or writes; direct Git source provenance remains unverified.",
  ),
);

export const commandContext = Command.make("context").pipe(
  Command.withShortDescription("Manage copied, tracked project context"),
  Command.withDescription(
    "Manage copied, tracked project context independently of ordinary activations. Mutations use unchecked selection, preview, and confirmation. Only v2 manifests are supported: preserve edits/backups and manually recreate old or corrupt context; no converter is provided.",
  ),
  Command.withSubcommands([
    membershipCommand("add"),
    membershipCommand("sync"),
    removeCommand,
    statusCommand,
  ]),
);
