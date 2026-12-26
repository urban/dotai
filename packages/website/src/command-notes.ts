const registrySelection = {
  guidance:
    "**Check unavailable registrations before using `--all`.** This selects every unavailable registration, even a previously internal skill whose metadata dotai can no longer read. Run `dotai registry list --all` first and pass exact names to limit the operation. Without names or `--all`, choose skills in a terminal.",
  all: "Select all available skills except those marked internal. Also select every unavailable registration. Cannot be combined with names",
};

// Only add examples here when the CLI doesn't already supply them.
export const notes: Readonly<
  Record<
    string,
    {
      behavior: string;
      example?: string;
      related: string;
      selection?: typeof registrySelection;
    }
  >
> = {
  "registry discover": {
    behavior:
      "Run this before registering a library. Check the names dotai finds against the directories containing each `SKILL.md`. Use `--all` to see internal skills too.",
    example: "dotai registry discover ../my-skills --all",
    related: "registry register",
  },
  "registry register": {
    behavior:
      "Keep a local source in place. Edits reach linked projects immediately. For a Git source, dotai saves a managed snapshot of each selected skill. Registering it again leaves the snapshot unchanged. Run [`dotai registry update`](/docs/reference/registry/update/) to fetch changes.",
    related: "skills add",
  },
  "registry list": {
    behavior:
      "Compare the last recorded fingerprint with the current content of a live source. This report reads local state without fetching from Git. Use the link counts to check which registrations are still in use.",
    example: "dotai registry list --all --verbose",
    related: "skills list",
  },
  "registry update": {
    selection: registrySelection,
    behavior:
      "Fetch changes from Git or record the current state of a local skill. To reconnect a moved source, pass its new directory containing `SKILL.md` with one name and `--path`. Copies and tracked context keep their current versions.",
    related: "skills refresh",
  },
  "registry unregister": {
    selection: registrySelection,
    behavior:
      "Remove active links first. Uncertain links also block removal, so check any projects that moved. Your original local files, project copies and tracked context stay in place.",
    example: "dotai registry unregister code-review",
    related: "skills remove",
  },
  "skills list": {
    behavior:
      "Run this inside a project after moving it. If dotai verifies the move, it records the new location and announces it once. If both locations exist, resolve the duplicate target before retrying.",
    example: "dotai skills list --verbose",
    related: "registry list",
  },
  "skills add": {
    behavior:
      "With neither mode flag, dotai links the skill into `.agents/skills/`. Editing through a link changes the shared source. Use `--copy` for an independent snapshot. To switch modes, remove the activation and add it again.",
    related: "registry register",
  },
  "skills refresh": {
    behavior:
      "Refresh uses the current registration. Update it first if you need a newer Git revision. Links already follow the source. Edited copies block refresh, so save your edits elsewhere before reconciling them.",
    example: "dotai skills refresh code-review",
    related: "registry update",
  },
  "skills remove": {
    behavior:
      "Detach skills before deleting a worktree. Removing a link or clean copy preserves the registration and tracked context. With `--all-targets`, an unreachable project or edited copy blocks the initial checks. A later write failure can leave some targets updated.",
    example: "dotai skills remove code-review --target ../project",
    related: "registry unregister",
  },
  "context add": {
    behavior:
      "Choose one catalog with `--registry` or `--source`. Select new skills in a terminal and confirm the preview. Review the copied skills under `.agents/context/` and the routes in `AGENTS.md` before committing them.",
    example: "dotai context add --registry",
    related: "context status",
  },
  "context sync": {
    behavior:
      "Choose the matching catalog with `--registry` or `--source`. In a terminal, select the updates to apply and confirm the preview. Skipped copies stay eligible for later updates. Resolve local edits before syncing.",
    example: "dotai context sync ../project --source ../my-skills",
    related: "context add",
  },
  "context remove": {
    behavior:
      "Select the copies to remove in a terminal and confirm the preview. Declining or leaving the selection empty preserves all entries. Removal also clears the selected routes from `AGENTS.md` and leaves ordinary activations alone.",
    example: "dotai context remove ../project",
    related: "context status",
  },
  "context status": {
    behavior:
      "Check for edited snapshots, missing routes and Git tracking issues before making changes. The report never writes or fetches. For a direct Git source, dotai cannot verify the latest remote revision offline.",
    example: "dotai context status --verbose",
    related: "context sync",
  },
  "repos init": {
    behavior:
      "The store lives at `~/.dotai/repos/`. Running this again keeps existing checkouts. Review the printed guidance before adding it to your project instructions.",
    example: "dotai repos init",
    related: "repos add",
  },
  "repos list": {
    behavior:
      "Use a name from this list when linking a checkout into your project. The list reflects the local store and never contacts remotes.",
    example: "dotai repos list",
    related: "repos link",
  },
  "repos update": {
    behavior:
      "Linked projects see updates immediately. Check the report for skipped repositories. A completed run exits with status `0` even if some checkouts could not advance.",
    example: "dotai repos update",
    related: "repos list",
  },
  "repos add": {
    behavior:
      "Install Git first. Give the checkout a short name so you can use it across projects. If cloning or pulling fails, dotai writes the error to stderr and exits with status `1`.",
    example: "dotai repos add https://github.com/Effect-TS/effect.git effect",
    related: "repos link",
  },
  "repos link": {
    behavior:
      "Run from the project root. The link under `.dotai/repos/` points at the shared checkout. Treat it as read-only. Check the report for changes to `.gitignore`.",
    example: "dotai repos link effect",
    related: "repos unlink",
  },
  "repos unlink": {
    behavior:
      "Run from the project that no longer needs the reference. The checkout stays available to other projects. An already absent link needs no further removal.",
    example: "dotai repos unlink effect",
    related: "repos link",
  },
  "repos delete": {
    behavior:
      "Save your work before deleting a shared checkout. The `--force` flag skips the Git status check and can discard local edits. Check the report for links that need manual cleanup.",
    example: "dotai repos delete effect",
    related: "repos unlink",
  },
};
