# Dotai CLI design

Use these rules for all user-facing commands. A person reading the last screen
should be able to tell what changed, where it changed and whether they need to
act. The [visual review](docs/cli-experience.html#rules) illustrates the original
proposal. Follow the [async rules](#async-operations) and
[final reports](#final-reports) below for current progress and outcomes.

## Anatomy of a report

```text
PROJECT SKILLS  2
  /work/app

  payments               Linked    Current
    Source edits affect every project linked to this skill.

  release                Copied    Update available
    To update this copy, run dotai skills refresh release
```

Start with the scope and the result. Keep related facts together so the first
line of each record can be scanned on its own. Save detail for a second line,
the focused choice or an explicit request.

## Color and emphasis

Use the terminal palette. Pair every color with text, a symbol or a change in
position. Preserve meaning with `NO_COLOR` and in redirected output.

| Role            | Use it for                                                          | Example                                                       |
| --------------- | ------------------------------------------------------------------- | ------------------------------------------------------------- |
| Cyan            | Names, command examples and focused choices                         | `payments`, `dotai skills list`                               |
| Green           | Completed actions, healthy states and literal flags in help         | `✓ alpha    Registered`, `Current`, `--copy`                  |
| Yellow or amber | Changes, local edits, recoverable issues and cleanup still required | `Update available`, `Backup retained`                         |
| Red             | Failures, blockers and disabled choices                             | `ERROR`, `BLOCKED`                                            |
| Muted gray      | Counts, column headers, key hints and supporting information        | `Known usage`                                                 |
| Default         | Explanations, paths and recovery instructions                       | `Back up your edits before refreshing or removing this copy.` |

For live work and final outcome rows, use the state colors in [Async operations](#async-operations).
Keep commands, flags, paths and identifiers in their original case.

## Layout and labels

- **Headings** are bold, uppercase, flush left and short. Use sentence case
  for questions, field labels, status text and instructions. Omit trailing
  punctuation on headings and short status labels.
- **Counts** follow the heading after two spaces. Count visible items. Name
  the unit when a total might mean skills, targets or paths. Show zero for an
  empty inventory. Omit empty action groups from a plan.
- **Rows** in inventories and prompts start two spaces in. Progress and final
  outcome rows start in the first column. Put descriptions, sources and reasons four spaces in.
  Align comparable fields with at least two spaces between them. Measure
  terminal cells, including wide characters and excluding ANSI escape codes.
- **Spacing** uses one blank line between sections, between complex records
  and before a separate instruction. Keep a name and its details together.
  Wrap prose to its starting column. Move fields below a long name when a
  table no longer fits. Keep literal output copyable.
- **Scope** uses `Project`, `Global` or the actual target path. Say `Linked` or
  `Copied`. A link follows its source and a copy needs a refresh. Call recorded
  references `Known usage`. Report local integrity and source freshness
  separately, since an intact copy can have an update available.
- **Detail** starts with the status and any safe next action. Show origins on
  focus. Use `registry list --verbose` for source and registration fingerprints,
  `skills list --verbose` for activation sources and `context status --verbose`
  for synchronization and version details. Keep paths visible when needed
  to distinguish targets or recover changes.

## Selection and confirmation

1. Explain the consequence once above the choices. Start unchecked. Focus
   moves independently of selection. Underline the focused item in color and
   use a visible pointer without color. Only the checkbox shows selection.
2. Reveal the focused description and source. Explain why a disabled item is
   unavailable and exclude it from all selection actions.
3. Keep `↑↓ Move`, `Space Toggle`, `Enter` with its specific action and
   `Ctrl+C Cancel` visible. Break the guide between keys on narrow screens.
4. For context changes, show the project, source, nonempty action groups and
   file impact before applying. Ask once, default to No and include a count
   when deleting. Keep an accepted plan visible and follow it with a short
   report of the applied changes. Clear a picker without echoing its selection again.

## Outcomes and errors

- **Success** states the result once. Separate optional next steps from work
  still required. Keep successful actions visible alongside skipped work,
  retained backups and cleanup failures.
- **Empty** shows a zero count and a useful first command. **Unchanged** names
  the reason. **Declined** and **cancelled** acknowledge the user's decision.
  Say that nothing changed only when that is known.
- **Failure** starts with `ERROR` and the cause on stderr. Report it once and
  exit nonzero. Identify the item or
  path and offer a safe `TRY` command when one is known. For invalid syntax,
  follow with `USAGE` and the specific `HELP` command. Explain blocked choices
  in place. Preserve warnings about partial writes and data loss.

```text
ERROR
  Repository store missing at /home/user/.dotai/repos.

TRY
  dotai repos init
```

## Adding a command

Use [shared output helpers](packages/cli/src/output/Output.ts) for headings,
rows, details and errors. Keep wording in the command's output module.
Define usage, arguments and flags on the command so the
[help presenter](packages/cli/src/output/Help.ts) can render them consistently.
Reuse the [selection prompt](packages/cli/src/prompts/SkillSelection.ts).
Keep business decisions in core. Preserve version output on one line and
leave completions, Markdown and machine-readable payloads intact.

Test the applicable states in disposable home and project directories. Include
empty, success, repeated invocation, partial success, failure and cancellation
where supported. Check narrow and wide terminals, color on and off, piped
stdout and stderr, the exit status and the state after restarting. See the
[command reference](docs/cli-reference.md) for existing exit behavior.

## Async operations

Show what is waiting, what is running and what actually changed. For a batch,
list the items as soon as their names are known. Keep one row per item in the
original order, even when work finishes out of order. For a single operation
outside a batch, use the same leading indicator without a batch count.

| State            | First slot       | Row color  | Status                                |
| ---------------- | ---------------- | ---------- | ------------------------------------- |
| Checking         | ○                | Gray       | Show the checked count below the list |
| Already current  | ✓                | Muted gray | No change label needed                |
| Waiting for work | ↓                | Red        | queued                                |
| Working          | Animated spinner | Yellow     | updating, or the action in progress   |
| Change confirmed | ✓                | Green      | updated, or the completed action      |
| Skipped          | !                | Red        | skipped · short reason                |

Start the indicator in the first terminal column. State takes precedence over
cyan names inside this list. The red arrow means work is waiting.
Use an exclamation mark and a reason for a skip. Keep the
usual ERROR or BLOCKED heading for a command that cannot proceed. Use both
symbols and words so the outcome remains legible without color.

Align the status column and leave one blank line before the summary. Keep
the completed rows and totals visible once. Count changes separately from
items that were already current. Never mark an item green just because a
process exited successfully. Preserve partial successes when another item
fails. Do not animate while waiting for a selection or confirmation.

One renderer owns the live display. Stop it on success, failure or interruption.
If the list cannot fit, show compact progress and print the full result at the
end. Write only the final report to pipes and files. Keep machine-readable
output, shell completions and copyable text intact.

Use the [shared progress rows](packages/cli/src/output/ProgressOutput.ts) for
live lists and the [activity wrapper](packages/cli/src/runtime/Activity.ts)
around each uninterrupted operation. End that scope before a picker, preview
or confirmation. Keep prepared files available until the full workflow ends.

For registry and skill changes, show the action currently running, such as
fetching, preparing or copying. An item can be queued while the rest of the
selection is checked. Mark it green only after its change has been verified.
For removal across projects, use one row per affected target. Preserve the
final report's links, target paths, backup warnings and recovery instructions.

### Final reports

Use the batch layout for one item and many. The
[completed batch renderer](packages/cli/src/output/ProgressOutput.ts) owns
the check marks, row colors, alignment and totals. Use it for all repository
commands, discovery, registration, registry maintenance, context changes
and skill maintenance.

```text
PROJECT SKILLS  3
  /work/app

✓ api-guide        Refreshed
✓ code-review      Unchanged
✓ release-notes    Refreshed

2 refreshed  ·  1 unchanged
```

- Start with a scope heading and the number of visible results. Keep a
  project path below the heading when it applies to the whole list.
- Put `✓` in column one, then a space, the name and a sentence-case status.
  Align statuses four spaces beyond the longest name. On narrow terminals,
  move the status to a continuation line. Indent details four spaces.
- Color the whole row green for a confirmed change. Use muted gray for
  unchanged items, read-only findings and a completed pull whose effect is
  unknown. Say `Found`, `Unchanged` or `Pull completed` as appropriate.
  Preserve the distinction when color is off.
- For multiple mutation results, print one summary after a blank line.
  Count changes, unchanged items and skips separately. A single item or a
  read-only list needs no summary. For removal across targets, count targets and keep the
  skill names and backup warnings under their target.
- Report context changes from the applied result. Keep file impact, next
  steps, Git advisories and recovery instructions separate from status rows.
  Empty selections, declines, cancellations and blockers get an explanation
  without a success check.

For `repos list`, use gray `Found` rows. Listing a checkout does not test its
remote. For `repos update`, keep the live queue compact and use explicit
statuses in the final report. Show a red `!` and the reason for each skip.
Keep setup Markdown, link sources, ignore-file changes and cleanup warnings
outside the status column.

```text
REPOSITORY UPDATES  3
✓ alpha    Updated
! beta     Skipped · no remote
✓ gamma    Already up to date

1 updated  ·  1 unchanged  ·  1 skipped
```

### Repository updates

The December 24, 2026 `repos-update-v1` review established the red queue and
parallel updates. In this example, one repo has changed, two are updating,
one is current and one is waiting.

```text
✓ effect              updated
⠹ effect-atom-chat    updating
⠴ effect-harness      updating
✓ effect-local
↓ xstate              queued

1 of 4 updated  ·  1 up to date
```

The [repository display](packages/cli/src/output/RepositoryUpdateOutput.ts)
owns the status text and totals. The [work indicator](packages/cli/src/runtime/WorkIndicator.ts)
owns the animation and cleanup. The [repository operation](packages/core/src/internal/repos/RepositoryUpdates.ts)
decides which checkouts need work and confirms what changed.

Run `pnpm run cli repos update` in a disposable home with managed local clones.
Check an unchanged clone, an available fast-forward and a checkout without a
remote. Repeating the command should turn a green check gray. See the
[command tests](packages/cli/test/dotai-repos.test.ts) and
[terminal tests](packages/cli/test/work-indicator.test.ts).

## Documentation website

See [website development](README.md#documentation-website) to run the site.
The [layout](packages/website/src/layout.ts) gives every page the same skip link,
sticky masthead and footer. Keep the orange **dot** and foreground **ai** together
as one wordmark. Follow **Docs** from the homepage and check that the links stay
in place when the scrollbar appears. The CLI version links to its release
notes and comes before the GitHub icon, which opens the repository.
The footer shows the copyright on the left and links to `llms.txt` before
the theme control. Check that the notice and link remain visible and the
link opens the Markdown index with JavaScript disabled.

The [shared styles](packages/website/src/style.css) set the type and palette
for both the homepage and manual. Link underlines match the text at rest
and turn orange on hover. The current page has a straight orange edge.

The [homepage](packages/website/src/home.ts) at `/` introduces
the CLI beside a [skill folder](packages/website/public/skill-library.svg).
Keep the explanation short so the two paths into the manual are easy to find.
Review the [layout](packages/website/src/home.css) in both themes at desktop
and phone widths. Hover over **Get started** and check that both the label and
arrow turn white. With JavaScript disabled, follow **Get started** to installation
and **Command reference** to the command list. Docs should become active on
entering the manual.

The [manual](packages/website/src/docs.ts) adds navigation,
the article, code examples and links to its Markdown. Keep navigation two levels
deep. **Getting started**, **Guides**, **Reference** and each command group
open by default with page links directly below them. Separate sections with
fine rules and put the chevron at the end of each heading. Review `/docs/first-skill/`
at desktop and phone widths, including both mobile menus with JavaScript off.

The [command reference](packages/website/src/reference.ts) generates an overview
and one article per subcommand. From `/docs/reference/`, collapse and reopen a
command group with the keyboard. Check that the chevron turns down and the commands appear
indented. Hover over **Previous** and **Next** and check that the background
changes without underlining the text. Follow a command link.
On `/docs/reference/repos/delete/` the sidebar should scroll to show the current
command without moving the article or focus. Check that **Browse docs** on a
phone marks the same command.

The [browser script](packages/website/src/client.ts) enables copying when the
clipboard is available and remembers an explicit theme across pages. In the
footer, use the arrow keys to choose **Light** or **Dark**, then reload.
Choose **System** to clear the override and follow system changes again.
Without storage the selection lasts for the current page. Without JavaScript
the site follows the system and hides the theme control. Without clipboard
access, readers can select code or open the Markdown directly.
