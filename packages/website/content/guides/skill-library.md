# Personal skill library

Register a skill once and choose which projects use it. Start with a local directory you edit or a Git repository you trust.

## Prepare the library

The examples use sibling directories under `~/work/`. Assume `storefront`, `payments` and `team-app` are existing projects. Keep your skills in a separate, permanent directory.

For a local library, create `~/work/my-skills/skills/code-review/SKILL.md` using the contents from [Your first skill](/docs/first-skill/). If you ran that tutorial, finish its cleanup first. Keep scripts and references inside `code-review/`. The directory and the frontmatter must name the same skill.

Check [existing names](/docs/reference/registry/list/) before choosing **one** source below. If you already have the registration you want, skip to activation. Stop if any command fails.

```sh
dotai registry list --all --verbose
```

## Use a local directory

[Discover](/docs/reference/registry/discover/) reads the library. Check that it shows `code-review` with the expected description.

```sh
dotai registry discover ~/work/my-skills
```

[Register](/docs/reference/registry/register/) that name to keep a live reference. Leave the source in place.

```sh
dotai registry register ~/work/my-skills code-review
```

## Use Git

For a managed snapshot, install Git and replace `example/skills` with a repository containing the same skill on `main`. Inspect the instructions and supporting files before registering.

```sh
dotai registry discover github:example/skills#main
```

Check the name and description before saving your snapshot.

```sh
dotai registry register github:example/skills#main code-review
```

dotai records the commit it fetched. Repeating registration keeps that revision. Use [registry update](/docs/reference/registry/update/) to advance it.

## Activate the skill

Run `dotai registry list --verbose` again and check the source. Projects still have their original selections. Now [link the skill in storefront or copy it into payments](/docs/guides/links-and-copies/).
