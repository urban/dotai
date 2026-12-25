import { cancelled, noChange } from "../output/Output.js";
import { Console, Effect, Option } from "effect";
import { Argument, Command, Flag } from "effect/cli";

import { ProjectContextSelection } from "../prompts/ProjectContextSelection.js";
import { ProjectContext, ProjectContextPreflightError } from "@urban/dotai-core/ProjectContext";
import { CliInputError, CliReportedError } from "./CliErrors.js";
import { InteractiveInput } from "../prompts/PromptEnvironment.js";
import { withActivity } from "../runtime/Activity.js";
import {
  renderProjectContextDeclined,
  renderProjectContextError,
  renderProjectContextNoop,
  renderProjectContextPreview,
  renderProjectContextReceipt,
  renderProjectContextStatus,
} from "../output/ProjectContextOutput.js";

type PreparedProjectContextSync = import("@urban/dotai-core/ProjectContext").PreparedContext;
type Scope = import("effect/Scope").Scope;
const runContextWorkflow = (
  prepare: Effect.Effect<
    PreparedProjectContextSync,
    ProjectContextPreflightError | import("@urban/dotai-core/CoreConfig").MissingHomeDirectoryError,
    Scope
  >,
) =>
  Effect.scoped(
    Effect.gen(function* () {
      const prepared = yield* prepare.pipe(withActivity("Checking project context…"));
      const selection = yield* ProjectContextSelection;
      if (prepared.currentSkills.length === 0) {
        return yield* Console.log(renderProjectContextNoop(prepared));
      }
      if (!(yield* InteractiveInput)) {
        return yield* ProjectContextPreflightError.make({
          operation: "select context",
          path: prepared.target.rootPath,
          reason:
            "Interactive selection is unavailable. Run this context command in a terminal for selection, preview, and confirmation.",
        });
      }
      const names = yield* selection.chooseDesiredSkills(prepared);
      const preview = yield* prepared.preview(names).pipe(withActivity("Preparing preview…"));
      if (preview.noOp) {
        return yield* Console.log(noChange("No changes selected."));
      }
      yield* Console.log(renderProjectContextPreview({ prepared, preview }));
      const confirmed = yield* selection.confirmSynchronization({
        deletionCount: preview.changes.removed.length,
      });
      if (!confirmed) {
        return yield* Console.log(renderProjectContextDeclined(prepared.target));
      }
      const receipt = yield* prepared.apply(names).pipe(withActivity("Applying context changes…"));
      return yield* Console.log(renderProjectContextReceipt(receipt));
    }),
  ).pipe(
    Effect.catchTag("QuitError", () => Console.log(cancelled)),
    Effect.catch((error) =>
      Effect.gen(function* () {
        yield* error.pipe(renderProjectContextError, Console.error);
        return yield* CliReportedError.make({ exitCode: 1 });
      }),
    ),
  );

const membershipCommand = (mode: "add" | "sync") =>
  Command.make(
    mode,
    {
      source: Flag.String("source").pipe(
        Flag.optional,
        Flag.withDescription(
          "Explicit local/Git catalog; exactly one of --source and --registry is required",
        ),
      ),
      registry: Flag.Boolean("registry").pipe(
        Flag.withDefault(false),
        Flag.withDescription(
          "Use current registered content without fetching originals; conflicts with --source",
        ),
      ),
      target: Argument.String("target").pipe(
        Argument.optional,
        Argument.withDescription(
          "Existing project directory; defaults to the invocation directory",
        ),
      ),
    },
    Effect.fnUntraced(function* (input) {
      if (input.registry === Option.isSome(input.source)) {
        return yield* CliInputError.make({
          reason: "Exactly one of --registry and --source SOURCE is required.",
        });
      }
      const sync = yield* ProjectContext;
      yield* runContextWorkflow(
        sync.prepare({
          mode,
          catalog: Option.isSome(input.source)
            ? { kind: "source", source: input.source.value }
            : { kind: "registry" },
          ...(Option.isNone(input.target) ? undefined : { target: input.target.value }),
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
    target: Argument.String("target").pipe(
      Argument.optional,
      Argument.withDescription("Existing project directory; defaults to the invocation directory"),
    ),
  },
  Effect.fnUntraced(function* (input) {
    const sync = yield* ProjectContext;
    yield* runContextWorkflow(
      sync.prepare({
        mode: "remove",
        ...(Option.isNone(input.target) ? undefined : { target: input.target.value }),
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
    verbose: Flag.Boolean("verbose").pipe(
      Flag.withDefault(false),
      Flag.withDescription("Include source locations and full snapshot versions"),
    ),
    target: Argument.String("target").pipe(
      Argument.optional,
      Argument.withDescription("Existing project directory; defaults to the invocation directory"),
    ),
  },
  Effect.fnUntraced(function* (input) {
    const status = yield* ProjectContext;

    yield* Effect.scoped(
      status.status(Option.isNone(input.target) ? {} : { target: input.target.value }),
    ).pipe(
      Effect.flatMap((report) =>
        Console.log(renderProjectContextStatus({ report, verbose: input.verbose })),
      ),
      Effect.catch((error) =>
        Effect.gen(function* () {
          yield* error.pipe(renderProjectContextError, Console.error);
          return yield* CliReportedError.make({ exitCode: 1 });
        }),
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
