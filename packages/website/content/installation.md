# Installation

Use dotai on macOS or Linux with Node.js 24 or later and a local disk.

## Choose an installation

Check [GitHub Releases](https://github.com/urban/dotai/releases) for downloads. Until a release is available, build the CLI from a checkout with Git and pnpm. Use the pnpm version pinned in the repository’s `package.json`.

## Prepare your shell

Find the directory where pnpm places global commands.

```sh
pnpm bin -g
```

If the directory is missing from your `PATH`, run `pnpm setup` and open a new terminal before continuing.

## Build and link the CLI

Choose a location where you can keep the checkout. If you already cloned dotai, start at `pnpm install` inside that directory. Stop if any command fails.

```sh
git clone https://github.com/urban/dotai.git &&
cd dotai &&
pnpm install --frozen-lockfile &&
pnpm build &&
pnpm add --global "link:$PWD/packages/cli"
```

The link points to the compiled CLI. Run `pnpm build` again after updating the checkout. If you move it, repeat the link command from its new root.

## Verify the installation

Open a terminal outside the checkout and run these checks.

```sh
command -v dotai &&
dotai --version &&
dotai --help
```

The path should end in `dotai` inside the directory from `pnpm bin -g`. You should see a version and the available commands. If an older version runs, use `type -a dotai` to find the other installations.
