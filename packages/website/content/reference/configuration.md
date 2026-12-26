# Configuration

Choose the target and skill names on the command line. Use exact names in scripts to limit what can change.

## Paths and targets

Relative paths start at the directory where you invoke dotai. Project targets must already exist. Run from the project root unless you specify a target. dotai never searches parent directories for the root.

- [registry](/docs/reference/registry/register/) uses one library per user. Sources include local paths, Git URLs and `github:owner/repo#ref`. A `file://` URL uses Git acquisition.
- [skills](/docs/reference/skills/add/) defaults to the current directory. Use `--target PATH` for another directory or `--global` for `~/.agents/skills/`. Choose only one.
- [context](/docs/reference/context/add/) takes an optional project path. Add and sync require exactly one catalog, `--registry` or `--source SOURCE`.
- [repos link](/docs/reference/repos/link/) and unlink use the current directory.

## Selection

Omit names on registry and skills changes to choose in a terminal. Exact names proceed without confirmation. In scripts, pass names with `--non-interactive` to disable the picker.

```sh
dotai skills add code-review --copy --non-interactive
```

Use `--all` with registry discover, registry list and skills list to see internal skills. During selection, `--all` conflicts with names and skips skills known to be internal. **Registry update and unregister include every unavailable registration with `--all`**, even formerly internal skills. Check [registry list](/docs/reference/registry/list/) with `--all` first.

[Context changes](/docs/guides/team-context/) require a terminal to select and confirm when choices exist.

## Environment

- `HOME` sets the home directory for [personal storage](/docs/reference/files-and-storage/). dotai falls back to `USERPROFILE` when `HOME` is unset.
- `NO_COLOR=1` disables color. Redirecting stdout omits progress frames.
- `DOTAI_MAPLE_PORT` enables local trace export to Maple at `127.0.0.1` on the given port. Leave it unset for normal use.

## Reports and exits

Help and reports go to stdout. Syntax errors go to stderr. Use `--verbose` on registry list, skills list or context status for details.

- Registry and skills return `0` for success or no changes, `1` for operational or ownership failures, `2` for input errors and `130` for cancellation before changes.
- Declining or interrupting a context selection or confirmation leaves the project unchanged and returns `0`.
- Repository operations report failures on stderr and return `1`. A completed [repos update](/docs/reference/repos/update/) returns `0` even with skipped checkouts. Check the report.
