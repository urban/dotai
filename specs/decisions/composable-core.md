# Composable core capabilities

Implemented December 1, 2026, under Urban's architectural refactoring request on
`next`. Existing CLI behavior, persistence formats, ownership protections, and
runtime ownership remain the compatibility contract.

## Decisions and rationale

- `CoreLayer` composes the supported `RegistryLayer`, `SkillsLayer`,
  `ProjectContextLayer`, and `ReposLayer`. A consumer can select capabilities
  without constructing unrelated repository services. Repository operations need
  no cryptography capability and accept explicit progress decoration.
- Production dependency assembly belongs to `internal/FeatureLayers.ts`. Reusing
  its layer values preserves Effect's dependency sharing within a host graph.
  Hosts still own configuration, platform capabilities, scopes, and disposal.
  Package-specific test aggregation belongs in the test directory and reuses
  these production layers; production no longer contains test override wiring.
- Remove the retired source-based skill workflows, dependency planner, old
  lockfile engine, and renderer. The [accepted registry specification](../prd-skills-registry.md#breaking-change)
  already removes dependency loading and deprecated command compatibility.
  Retaining this parallel engine made obsolete behavior look supported and
  constructed dependencies that current public operations never used.
- Acquired skill provenance distinguishes local origins from Git origins with a
  required verified commit. The source owner validates this representation once;
  registry and context consumers no longer reconstruct its correlation from an
  optional commit field. Persisted snapshot and origin formats remain compatible.
- Context selection consumes the supplied skill selection capability. The CLI
  composition root owns the default arrangement, so customization applies to
  context selection as well as ordinary skill selection.
- Toolbox capture owns partial staging until a stable capture succeeds. Failure,
  interruption, and rejected attempts release staging; success transfers the
  captured directory to the caller. Cleanup failures remain observable.

## Evidence and review scope

Reviewed public core contracts and exports, production and test assembly,
registry/skills/context workflows, repository operations, filesystem/source
boundaries, CLI commands/prompts/output/runtime, and validation/distribution
tooling. Kept the existing public capability vocabulary and safety mechanisms;
no new package, dependency, or generic service framework was needed.

Current tests exercise feature recomposition, progress lifetime, actual prompt
customization, Git provenance rejection, discovery roots, and capture failure and
cancellation. Discovery behavior still supported by the registry was carried
from the retired suites into a public registry test. Current activation,
registration, retention, and preflight coverage remains with its capability owner.

`bun run check` passed static analysis, formatting, linting, all configured
TypeScript projects, 214 tests across 31 files, and distribution validation.
Distribution validation installed the packed packages in an isolated consumer,
checked public imports and rejected private exports, exercised installed CLI
workflows, and verified the local release artifact handoff without publishing.

Applied all four Work Mode principles and their test references, Architecture,
TypeScript Best Practices, and the applicable Effect capability, ownership,
failure, representation, lifetime, and evidence guidance. API facts came from
installed Effect 4.0.0-rc.112 and the Effect reference documentation/source.
The Electron reference supplied architectural context only because it uses v3.
Several other reference links were dangling; the optional external
`project-hygiene` skill was unavailable. Existing repository rules and analyzers
remained authoritative. This review supports the changes above, rather than a
claim that every possible architectural improvement has been exhausted.
