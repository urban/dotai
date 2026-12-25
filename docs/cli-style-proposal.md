# dotai CLI style proposal

Draft for review · [Open the interactive rules](cli-experience.html#rules) · [Compare all 20 commands](cli-experience.html#all)

These rules describe the proposed terminal output. The preview uses a dark theme. Actual colors depend on the terminal palette. The shell prompt, review badges and process exit codes sit outside the CLI design.

## Color and emphasis

### 1. Cyan for names and commands

Use cyan for skill and repository names, command examples and the focused choice. Underline focus so it stays visible without color. Keep ordinary paths neutral unless the user must act on one. [View example](cli-experience.html#registry-discover-public-skills--proposed) · [Comment on this rule](cli-experience.html#rule-cyan)

### 2. Green for success and flag names

Use a green check for a completed action and green words for healthy status. In help and option hints, green identifies literal flags such as --copy. The flag prefix distinguishes syntax from an outcome. [View example](cli-experience.html#registry-register-register-two-skills--proposed) · [Comment on this rule](cli-experience.html#rule-green)

### 3. Amber for attention

Highlight a changed source, skipped update, local edit or cleanup task. Say what needs attention and keep any successful part visible alongside it. [View example](cli-experience.html#repos-delete-checkout-deleted-with-a-leftover-link--proposed) · [Comment on this rule](cli-experience.html#rule-amber)

### 4. Red for errors and blocked actions

Use a red ERROR or BLOCKED heading when an operation cannot proceed. In a picker, mark disabled choices and explain why on focus. State the reason in words so color is never the only signal. [View example](cli-experience.html#context-sync-local-edits-block-synchronization--proposed) · [Comment on this rule](cli-experience.html#rule-red)

### 5. Gray for supporting information

Use muted text for counts, column headings, keyboard hints and secondary descriptions. Keep the primary explanation and recovery instructions at normal contrast. [View example](cli-experience.html#registry-list-current-sources-and-usage--proposed) · [Comment on this rule](cli-experience.html#rule-gray)

## Layout and writing

### 6. Bold capitals for sections

Keep short section headings flush left, bold and uppercase. Use sentence case for prompts, labels, status text and instructions. Preserve the spelling and case of names, paths and flags. [View example](cli-experience.html#context-add-preview-and-confirmation--proposed) · [Comment on this rule](cli-experience.html#rule-case)

### 7. Indent by two spaces per level

Use two spaces for a row and four for its description or source. Put a check or checkbox in the row’s first slot. Align related status values in columns so several rows can be scanned together. [View example](cli-experience.html#registry-discover-descriptions-in-a-narrow-terminal--proposed) · [Comment on this rule](cli-experience.html#rule-indent)

### 8. Separate sections with one blank line

Keep names and descriptions together. Separate sections, instructions and complex records with one blank line. Wrap prose under its starting column and split the key guide at a key boundary on narrow screens. [View example](cli-experience.html#skills-add-wrapped-description--proposed) · [Comment on this rule](cli-experience.html#rule-spacing)

### 9. Count the thing being listed

Put a muted count after the heading with two spaces between them. Name the unit explicitly when it could mean skills, targets or paths. Omit empty sections in plans and show zero in empty inventories. [View example](cli-experience.html#skills-remove-remove-from-project-and-global-targets--proposed) · [Comment on this rule](cli-experience.html#rule-counts)

### 10. Name the scope and mode

Use Project, Global or a specific target path. Distinguish Linked from Copied, local copy health from source health, and known usage from a complete inventory of every possible link. [View example](cli-experience.html#skills-list-links-and-copies--proposed) · [Comment on this rule](cli-experience.html#rule-scope)

### 11. Lead with status, keep diagnostics available

Show a short status and the next useful action. Reveal origins on focus and keep full fingerprints in proposed --verbose reports. Keep affected paths visible for recovery, disambiguation and Git review. [View example](cli-experience.html#registry-list-local-files-changed--verbose) · [Comment on this rule](cli-experience.html#rule-detail)

## Interaction and outcomes

For live progress, follow the approved [async interaction rules](../DESIGN.md#async-operations).
They take precedence over the earlier repository update examples in this draft.

### 12. Make selection and focus distinct

Start unchecked. Use the checkbox for selection and the underline for focus. Explain the consequence once above the list. Keep Move, Toggle, Enter and Cancel visible and label Enter with its action. [View example](cli-experience.html#registry-register-select-one-skill--proposed) · [Comment on this rule](cli-experience.html#rule-picker)

### 13. Preview before applying

For context changes, show the project, source, selected actions and file impact. Ask one short question and default to No. For removal, name what will be deleted and how many items are affected. [View example](cli-experience.html#context-remove-confirm-a-deletion--proposed) · [Comment on this rule](cli-experience.html#rule-confirm)

### 14. Report the outcome once

Replace the picker with a concise result. Keep an accepted plan visible and add a short receipt. Put optional follow-up commands in a separate section. Separate work that succeeded from work still required. [View example](cli-experience.html#context-add-apply-both-selections--proposed) · [Comment on this rule](cli-experience.html#rule-receipt)

### 15. Distinguish empty, unchanged and cancelled

Say when there are no results, a repeated action made no change, or the user cancelled. Give a useful starting command for empty lists. Leave the final outcome visible after a prompt closes. [View example](cli-experience.html#repos-update-no-checkouts-to-update--proposed) · [Comment on this rule](cli-experience.html#rule-empty)

### 16. Put the error before recovery

Lead with the cause. Identify the affected item or path. Offer a safe command or usage example when available. Keep the actual process exit code visible in the review, including errors that returned zero. [View example](cli-experience.html#registry-register-required-source-missing--proposed) · [Comment on this rule](cli-experience.html#rule-failure)

### 17. Keep copyable output intact

Preserve machine-readable text, shell completions and Markdown intended for copying. Keep version output to one line. A transient progress frame can stay compact because the final report carries the outcome. [View example](cli-experience.html#dotai-shell-completions--proposed) · [Comment on this rule](cli-experience.html#rule-literal)

## Review scope

The preview covers 223 paired states and 25 proposed detail views. The proposed `--verbose` option applies to `registry list`, `skills list` and `context status`. The captured exit codes are unchanged. Review the [failed clone](cli-experience.html#repos-add-clone-fails) and [cancelled confirmation](cli-experience.html#context-sync-cancel-during-confirmation) before deciding how scripts should handle them.

Open **Style rules** in the preview to add notes. Export feedback as Markdown or save an annotated HTML copy. Each note identifies its rule or terminal image and the review revision.
