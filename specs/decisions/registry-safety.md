# Architecture decision record: registry safety and shared CLI durability

Status: safety design contract approved; human decision gate `qeai2a` completed November 12, 2026. Implementation continues in the epic's agent tickets.

Decision owner: Urban. Decisions recorded November 12, 2026.

Tracking: Task Manager ticket `qeai2a` (Approve registry safety design), under epic `25fz7z` (Deliver the shared skills registry).

Related specification: [Shared skills registry PRD](../prd-skills-registry.md), especially Storage and ownership, Failure and recovery contract, and Design boundaries for later planning.

## Purpose and authority

This record owns the detailed architecture decisions for the registry safety gate. The PRD owns product scope and observable behavior; Task Manager tracks remaining work and completion. Keep those sources linked rather than copying this design into every implementation ticket.

Urban approved replacing the earlier automatic crash-recovery design with the simpler contract below because Dotai is a local personal tool. That decision supersedes the stronger requirements listed in the decision history. This record now specifies the implementation contract under that approved scope. Explicit Urban approvals are distinguished from routine implementation defaults; module names, service signatures, and validator bodies are implementation work, not outstanding product decisions. No implementation has been performed by recording this design.

## Current approved decisions

### Safe writes and manual recovery

Managed registry/skills changes follow this direction:

1. Stage complete replacements and validate them before publication.
2. Coordinate writers and recheck ownership and the central generation before changing managed state.
3. Use individual safe replacements; retain previous managed content while publishing and saving ownership and central usage.
4. Verify success before removing retained previous content or temporary material needed for recovery.
5. Report each skill's outcome accurately. A later failure does not undo completed skills.

Central registrations and target usage remain one combined authority, validated and atomically replaced under coordinated writer access. This individual central-file replacement does not make content, project manifests, and central state one transaction. A failed ownership or central-state write must not be reported as full success.

After interruption, recovery is manual and documented. Dotai does not automatically complete or roll back interrupted operations. There is no required persistent transaction journal, automatic recovery engine, or guarantee of operation-level process-crash recovery. Power-loss recovery is best effort and manual; there is no guarantee against disk failure. Ordinary integrity checks must stop conflicting changes when they find inconsistent or uncertain ownership/state, preserve user edits and available retained material, and provide actionable manual guidance. The contract does not require detection of every interrupted intermediate state or promise that nothing was lost without evidence.

Outcomes distinguish completed work, a prior version retained when verified, and work requiring manual recovery. An I/O failure after publication begins stops further skills and exits nonzero, even when earlier independent skills completed. The implementation defaults below specify replacement, coordination, retention, cleanup, verification, and manual recovery. No new recovery command is approved.

### Manual recovery guidance

When a failure is caught, Dotai stops processing later skills and reports completed, failed, and verified-unchanged outcomes. It identifies affected paths and ownership that may be inconsistent, available retained prior-content locations, and specific scoped inspection/repair steps before retry. Guidance must preserve user edits and unrelated registry/target updates; it must never advise blindly restoring an entire central-state backup over later unrelated changes.

An abrupt process kill may produce no failure output. The next invocation is not guaranteed to detect every partial state. The manual recovery experience does not introduce a repair/recovery command; illustrative placeholder commands are not an approved command contract. The scoped recovery procedure below supplies the implementation default; commands render its actionable details for the actual failed paths.

This contract covers managed Git publication and managed activation, refresh, and removal. Live local development edits remain immediate external changes; Dotai does not make those edits transactional or provide a last-known-good source fallback. Context retains its preview/confirmation and Git/manual recovery behavior and uses applicable shared write mechanisms without acquiring central registry transaction tracking.

### Coarse writer coordination

Use one per-user writer lock, acquired once for the entire selected batch. Prepare/fetch/stage/validate all selected work before acquiring it. Acquisition is immediate when free; contention waits at most five seconds total, not five seconds per skill.

Under the lock, reread the central generation, ownership, and destinations. Reject a stale plan before any live publication. Keep the lock while publishing, saving, and verifying each selected skill independently. Stop at the first failure and retain earlier completed results. Release the lock on normal finish or handled failure.

A long batch blocks other Dotai writers. An abrupt kill may leave a stale lock; recovery requires manual verification that no writer is active. Never automatically break a stale-looking lock. The lock does not prevent external source edits; stable capture and source rechecks follow the approved capture contract below. Urban approved the coarse-lock tradeoff; the atomic lock-directory and own-token-only cleanup below are specified implementation defaults, not separately attributed human approvals.

### One owner of safe filesystem writes

Use one reusable owner for applicable safe filesystem-write mechanisms, including staging, safe replacement, and cleanup. Domain services own content validation, source identity, ownership, drift, and desired next state. Commands compose those policies with the shared mechanisms and present accurate results. Context owns routing, membership, and Git-specific review/manual recovery.

The shared mechanism does not own selection, naming, provenance policy, CLI parsing, or Git-specific product behavior. The earlier requirement for an elaborate shared durability service with persistent recovery tracking and automatic reconciliation is superseded. Use a small interface appropriate to the actual safe-write needs during implementation; this decision does not require a recovery-service API or a transaction across skills/projects.

### Supported operating systems and storage

Dotai supports macOS and Linux on local disks only. Windows, network drives, and cloud-synchronized managed storage are outside the supported scope. Within that scope, support is capability-based: destination-local staging and same-filesystem rename/replacement, symlinks, and exclusive private lock-directory creation must work. Unsupported operations fail clearly with affected paths; never fall back to cross-device copy/delete as a substitute for safe rename. No filesystem brand or flush/power-loss guarantee is implied. The specified primitives below are implementation defaults under the approved local-only scope.

### Complete byte-sensitive toolbox content

Every byte change inside a toolbox counts as a content change, without exceptions. Content coverage includes all files and hidden resources, with no ignored content patterns or normalization, such as line-ending conversion, that conceals byte changes. The no-exceptions rule applies to content-byte coverage, not to all filesystem metadata.

Changed bytes, executable permissions, and link destinations count as changes. Timestamps and file ownership are ignored. Reading or opening files, or saving identical bytes without changing executable permissions or link destinations, does not count as a change. Copies only become eligible for an available update; they never synchronize automatically.

### Shared versioned toolbox digests

Use versioned SHA-256 over a deterministic sorted inventory of relative paths, complete file bytes, executable status, and literal supported link destinations. Registry and context share one owner for toolbox canonicalization and digest calculation through a public interface; consumers must not duplicate algorithms or normalization. These digests detect content changes and local drift; they do not authenticate sources.

Maximize reuse of existing Effect services, including Effect crypto and applicable schema/filesystem services. The existing context digest already uses `Crypto.Crypto.digest`; retain the platform crypto service rather than adding another cryptographic implementation. Keep the codebase clean and avoid pass-through abstractions that own no meaningful behavior. The exact fingerprint format is specified below.

### Exact toolbox fingerprint format

Urban approved the UTF-8 line-record and raw-byte-length framing direction. The exact deterministic encoding is:

1. Begin the hash stream with UTF-8 bytes for `dotai-toolbox-v1\n`, where `\n` is one LF byte.
2. Inventory all entries below the skill root: regular files, directories (including empty directories), and allowed internal relative symlinks, including hidden resources. Exclude the root entry itself. A symlink contributes its literal target and is not recursively traversed as a directory entry.
3. Use safe POSIX relative paths and sort entries by unsigned lexicographic comparison of their UTF-8 path bytes. Apply no Unicode or content normalization. Reject duplicate/unsafe paths, paths or link text that cannot be represented faithfully as valid UTF-8 strings, unsupported special files, and invalid/out-of-range lengths. Structural path validation does not replace the filesystem containment/identity checks below.
4. Encode each entry's header as the compact output of `JSON.stringify` on the corresponding array below (no replacer/space), then UTF-8 encode it and append one LF. JSON escaping represents embedded newlines, quotes, and other control characters unambiguously.

| Entry | Header array | Bytes after header LF |
| --- | --- | --- |
| Directory | `[path, "directory"]` | None. |
| Symlink | `[path, "symlink", literalTarget]` | None. |
| Regular file | `[path, "file", exec, byteLength]` | Exactly `byteLength` raw file bytes, then one LF. |

`exec` is numeric `1` when any execute permission bit is set (`mode & 0o111` is nonzero), otherwise `0`. `byteLength` is the actual raw byte count, an integer from zero through `Number.MAX_SAFE_INTEGER`; larger or unrepresentable lengths are rejected. A file's contents are never decoded as text or normalized. Length framing permits arbitrary binary bytes and embedded LF without confusing the next header. Directory permissions, timestamps, and file ownership do not participate.

Hash the entire stream with SHA-256 and persist `{ format: "dotai-toolbox-v1", sha256: "<64 lowercase hex characters>" }`. Changes in content, path inventory (including empty directories), executable status, or literal allowed link targets affect the fingerprint. Registry and context use the same owner and format; this is change/drift detection rather than source authentication. Stable capture, source identity, symlink containment, and publication use their separate contracts below.

### Git snapshot revision and content staleness

Git-backed snapshots retain their verified resolved commit alongside the content fingerprint for provenance. The content fingerprint alone determines content staleness: a new commit with identical delivered toolbox content is not an available content update. Local snapshots have no commit; no old-format conversion is provided. Urban approved this policy; the appendix specifies its field-level implementation default.

### Contained resource symlinks

Preserve internal relative resource links as links only when they resolve within the same skill. Reject absolute resource links, broken links, loops, and escapes, including escapes through chained links or symlinked parent directories. The intentional owned root reference to a live development skill remains allowed and is distinct from internal resource links. Resolve the canonical recorded source root and manifest/source identity before new consumption and recheck the actual root/link identity and containment during capture; a changed or unprovable identity is a conflict. Removal only unlinks a verified owned link itself, never follows it to remove source bytes.

Urban approved a maximum of three capture attempts. For each attempt, compare complete source-before, staged-copy, and source-after inventories and fingerprints; all must agree. Recheck source root/reference identity and link containment before and after copying. Preserve relative links and their literal targets while capturing, validate all staged content, and discard only that attempt's private staging on observed change. After three unsuccessful attempts, fail before any target writes. Source validation failure (such as a broken/escaping link) is an error, not permission to publish partial content.

For managed naming adaptation, compare the three inventories before adaptation, then apply the approved managed rename in private staging, validate again, and compute the separate delivered fingerprint. Source and adapted fingerprints remain distinct. These checks detect observed changes; they do not guarantee an instantaneous filesystem snapshot or prevent changes after capture. The writer lock coordinates Dotai invocations, not external editors. Urban explicitly approved this symlink/capture policy; filesystem adapter details implement it without adding persistent platform identity fields.

### Context v2 clean break

Urban approved a clean break: context supports only the new v2 format. V1, unknown, and corrupt manifests are rejected with actionable recreation guidance; they are never interpreted as empty state or automatically overwritten. No compatibility reader, converter, legacy digest bridge, or migration service/tool is included. Supported direct-source acquisition remains a catalog input; it does not imply support for old manifests. Current-format context retains local-edit protection, per-entry provenance, selection semantics, preview/confirmation, and Git/manual recovery.

Urban will manually recreate project context where needed. Before recreation, preserve local edits and a Git/other backup, inspect the old ownership manifest and managed route section, and explicitly clear only the old owned context toolboxes, manifest, and routes. Preserve unrelated AGENTS.md content and unmanaged paths. Then use the current context workflow to create v2 membership with its normal preview/confirmation. This is documented manual work, not an automated migration or new cleanup command.

### Versioned schemas and source identity

Central state, ordinary activation manifests, and context manifests each have explicit schema versions. They reuse shared source-identity definitions. Link and copy activation records are distinct discriminated variants with the required fields for each mode; their states must not be represented by loosely optional combinations. Context accepts only v2; its writes retain preview/confirmation. Urban approved documenting this schema direction and later removed old-format compatibility. The appendix specifies the slimmer field-level schema as the implementation default under these approved policies.

### Central-state envelope

Urban approved these five central-state envelope fields:

| Field | Contract |
| --- | --- |
| `version` | Numeric literal `2`; valid v1 central records remain readable and upgrade on the next mutation. |
| `registryId` | UUID created once when the registry is initialized. |
| `generation` | UUID replaced on each successful state-changing save; no-op commands preserve it. |
| `entries` | Required object keyed by registered skill name. Each record includes a `registrationId` and discriminated backing data. |
| `targets` | Required object keyed by target UUID. Each record includes the canonical target path and its `skills` usage. |

Both maps are required even when empty. Missing required or unsupported fields fail validation rather than become empty state. This new central format does not convert old ordinary skill lockfiles. The approved envelope and the specified flattened registration/usage defaults below form the implementation contract; the exact fingerprint representation is specified above.

### Explicit local relocation amendment — November 28, 2026

The approved relocation contract extends the earlier source-identity and central-format decisions. `registry update NAME --path TOOLBOX` explicitly binds one existing local registration to a validated canonical toolbox, even when its former source is missing or the content differs. The directory and manifest name must match NAME. Reject selection expansion, multiple names, managed Git and discard flags. Neither source is mutated.

The registry verifies the stable reference's literal target and filesystem identity against recorded authority without dereferencing the former source. Under the existing writer lock and generation guard it revalidates destination identity, name, contents and containment, validates next authority, publishes the reference, saves central state, and verifies the result. IDs, entry location and target usage persist. Individual replacements do not make the operation atomic; partial publication reports affected state, reference, former/destination paths, failed phase and scoped recovery. Inconsistent references block further consumption rather than being adopted.

Central v2 requires `previousOrigins` on each local registration. Each relocation retains the former complete origin and all earlier origins, excluding the current origin and duplicates. Claims must agree with the skill name and cannot overlap another registration's claims. Central v1 is strictly decoded and upgraded in memory with empty history, preserving IDs, entries and usage; read/no-op never rewrites it. Subsequent mutations write v2. Unknown/malformed records fail closed. This narrow central upgrade supersedes the earlier central-v1-only format; it does not convert old ordinary/context manifests or digest formats.

The registry owns continuity matching through a small internal operation consumed by skills and context. Project snapshots keep the source path where capture occurred. Relocation writes no project content or metadata. Later explicit copy refresh and selected registry context sync can capture from the current origin, preserving all existing ownership, stable-capture and local-edit checks. Identical content and relevant metadata cause no context update or metadata churn. Direct-source context never uses registry relocation history. Removing a registration drops its history; a name or digest alone never reconnects snapshots to an unrelated registration. Exact same-origin re-registration remains supported. Portable context without provable continuity stays readable and requires explicit reassociation before update; no new reassociation command is introduced.

## Rationale and tradeoffs

Individual safe replacements and writer coordination protect ordinary operation without introducing a persistent multi-step recovery protocol for this local personal tool. Interrupted operations can leave content, ownership manifests, and central usage needing manual reconciliation. Urban accepts that limitation and the responsibility to follow documented recovery guidance. Retaining prior managed content and reporting uncertainty helps recovery without promising automatic rollback or guaranteed crash recovery.

The design still protects user edits and unmanaged paths and must not confuse a missing/corrupt authority with empty state. Retention and cleanup follow the ownership/evidence rules below without reintroducing the superseded recovery engine.

## Contract and implementation follow-through

| Concern | Specified contract | Implementation follow-through |
| --- | --- | --- |
| Safe writes/manual recovery | Destination-local staging, individual safe renames, retained previous content, target manifest then combined central state, verify before owned cleanup; manual scoped recovery. | Implement shared mechanisms and exercise caught failures and interruption boundaries without adding a journal or automatic recovery engine. |
| Writer coordination | One per-user batch lock; preparation before lock; at most five seconds contention; recheck generation/ownership/destinations; own-token release only; stale locks manual. | Implement the private lock-directory default and accurate per-skill outcomes. |
| Toolbox fingerprint | Exact `dotai-toolbox-v1` canonical stream and persisted SHA-256 representation above, with one shared owner. | Reuse Effect crypto; verify binary/newline/path/mode/link/directory cases through the shared public contract. |
| Schema/source identity | Central v2 envelope with strict v1 read/upgrade, flattened local/Git registration and snapshots, target/context v2, strict validation, no old ordinary/context-format compatibility. | Implement the declared owner validators and codecs from the appendix, preserving observed/cache/copy baselines and portable provenance. |
| Links/capture/filesystems | Contained relative links, verified owned unlink, matching source-before/staged/source-after captures with at most three attempts; macOS/Linux local filesystems providing required primitives. | Implement boundary/identity checks through filesystem adapters; fail clearly on unsupported capabilities and observed races. |

No human policy decisions remain open from this walkthrough. Urban authorized closing the gate after the final documentation review and validation; Task Manager records its completion. Implementation module names, signatures, validator bodies, and tests follow from this contract.

## Acceptance criteria

These requirements describe the eventual implementation, not current behavior:

1. Complete replacements are staged and validated before publication; acquisition/validation failure leaves the prior publication unchanged.
2. One reusable owner supplies applicable safe-write mechanisms while domain ownership/validation and context Git policy stay separate.
3. Coordinated writers recheck ownership/generation and preserve other invocations' central state and target ownership. Central registration and usage are validated and atomically replaced together.
4. Previous managed content is retained until success is verified. Cleanup preserves user edits, unmanaged paths, uncertain references, and material needed for documented manual recovery.
5. Per-skill outcomes accurately distinguish completed, verified prior-version-retained, and manual-recovery-required work. Later failures do not undo completed skills; post-publication failure stops further work and exits nonzero.
6. Interrupted operations have documented manual recovery procedures. Caught failures stop later skills and identify per-skill completed/failed/verified-unchanged outcomes, potentially inconsistent paths/ownership, retained prior-content locations, and scoped inspection/repair before retry. Preserve user edits and unrelated registry/target updates; never blindly restore an entire central-state backup over later changes. Abrupt termination may produce no output, and later invocations need not detect every partial state. Inconsistency found by ordinary integrity checks stops conflicting changes with guidance. No new recovery command, automatic completion/rollback, persistent journal, or operation-level crash-recovery guarantee is required.
7. Context retains preview/confirmation, local-edit protection, and Git/manual recovery while reusing applicable shared mechanisms. Only context v2 is supported; v1/unknown/corrupt formats stop with manual recreation guidance and are never treated as empty or overwritten. Current-format unselected provenance survives.
8. One shared owner computes versioned SHA-256 over a deterministic sorted inventory of relative paths, every toolbox file byte including hidden resources, executable status, and literal supported link destinations. No ignored content patterns or byte normalization conceal changes. Timestamps/ownership do not count; copies never automatically synchronize. Digests provide change/drift detection, not source authentication. Reuse Effect crypto and applicable schema/filesystem services without duplicate consumer algorithms or ceremonial pass-through abstractions.
9. Preserve only internal relative links resolving within the same skill; reject broken/looping/escaping links, revalidate source/root identity and containment, and unlink only verified owned links. Source-before/staged/source-after inventories and fingerprints agree within at most three attempts or capture fails before target writes; no instantaneous snapshot guarantee is made.
10. macOS/Linux local filesystem support requires destination-local staging, same-filesystem rename/replacement, symlinks, and exclusive private lock creation; unsupported capabilities fail clearly without cross-device rename fallback. Power-loss recovery is best effort/manual; disk failure has no guarantee.
11. Central state, activation, and context manifests are explicitly versioned and reuse shared source-identity definitions. Link/copy activation records are distinct discriminated variants with required fields; context v2 writes retain preview/confirmation without old-format conversion.
12. The central envelope uses numeric `version: 2`, a registry UUID created once, a generation UUID replaced on successful state-changing saves, and required `entries`/`targets` objects even when empty. No-ops preserve generation. Missing/unsupported fields fail validation rather than imply empty state; old ordinary lockfiles are not converted.
13. Acquire one per-user writer lock once for the selected batch after preparation, with at most five seconds total contention wait. Recheck generation/ownership/destinations before any live publication; keep the lock through independent per-skill publication/save/verification and stop on first failure. Release on finish/handled failure. Never automatically break stale locks; external source changes remain outside the lock.

## Decision history and supersession

All decisions below were made November 12, 2026. Later scope simplification governs current requirements.

| Decision | Current status |
| --- | --- |
| Require operation-level process-crash recoverability and centrally recorded recovery intent before live changes. | Superseded by the simpler safe-write/manual-recovery contract. |
| Automatically complete/reverse proven-safe interrupted operations on the next relevant mutating command. | Superseded; interrupted operations now use documented manual recovery, without automatic completion/rollback. |
| Require one shared durability service owning persistent recovery tracking, interruption detection, and reconciliation. | Superseded by one reusable owner for applicable safe filesystem-write mechanisms; no recovery engine is required. |
| Stage/validate complete content, coordinate writers, retain previous content until verified success, and report independent per-skill outcomes. | Retained in the current simpler contract. The former mandatory central recovery-intent step is removed. |
| Maintain this architecture record and reference it from the PRD and Task Manager. | Approved and current. |
| Support macOS/Linux local disks only; Windows/network/cloud-synchronized managed storage outside scope. | Approved and current; capability-based safe-write defaults now specified below. |
| Count all file bytes/hidden resources, executable permissions, and link destinations; ignore timestamps/ownership. Copies never automatically synchronize. | Approved and current; exact fingerprint encoding subsequently settled below. |
| Use shared versioned SHA-256 over sorted relative-path/byte/executable/link inventory, reusing Effect services with one canonicalization/digest owner. Digests detect changes/drift rather than authenticate sources. | Approved and current; exact encoding subsequently settled below. |
| Retain verified resolved Git commits alongside fingerprints for provenance; content fingerprint alone determines content staleness. Local snapshots have no commit; no old-format conversion is provided. | Approved policy; flattened stored schema specified below as implementation default. |
| Allow contained internal relative links and the intentional live-source root reference; reject broken/looping/escaping links. | Approved and current; capture/containment contract now specified above. |
| Keep v1 context readable and convert during confirmed writes, retaining legacy baselines/digest bridge. | Superseded by the v2-only clean break; no old-format reader, converter, or digest bridge remains. |
| Explicitly version central/activation/context schemas, share source identity, and distinguish link/copy variants. | Retained. Existing-context conversion is superseded; field-level defaults are specified below. |
| Central envelope: numeric version 2 (valid central v1 read/upgrade supported), registry UUID created once, generation UUID on successful changing saves, required entries keyed by skill name and targets keyed by target UUID. No-op generation unchanged; missing/unsupported fields fail; no old ordinary-lockfile conversion. | Approved envelope; flattened registration/usage defaults specified below and fingerprint representation settled. |
| Replace full automatic crash recovery with the simpler safe-write/manual-recovery contract for this local personal tool. | Approved and current; governs durability requirements in this record and the linked PRD. |
| Report caught failures with scoped manual inspection/repair guidance, retained content, and potentially inconsistent ownership/paths; preserve edits and unrelated updates. Abrupt kills may be silent and partial states may remain undetected. | Approved within the simpler contract; no new repair/recovery command is approved. |
| Support only context v2; reject v1/unknown/corrupt state with manual recreation guidance. Remove all compatibility readers/converters/legacy digest bridges. | Latest context policy approval; direct-source acquisition and current-format edit/provenance protection remain. |
| Prefer the slimmer flattened schema candidate. | Preferred shape, consolidated below as implementation default under approved policies; individual internal field choices are not separately attributed human approvals. |
| Use `dotai-toolbox-v1` prefix, unsigned UTF-8 sorted paths, compact JSON array/LF entry headers, length-framed raw file bytes, execute-bit status, directory/link records, and lowercase SHA-256 object. | Approved direction, pinned to the exact unambiguous encoding above; capture and publication contracts specified separately. |
| Keep one coarse per-user writer lock for an entire selected batch, with preparation before acquisition and at most five seconds total contention wait; recheck before publication, stop on first failure, no automatic stale-lock break. | Approved coordination policy; atomic private lock directory and own-token cleanup specified below as implementation defaults. |
| Preserve contained relative links and require matching source-before/staged/source-after captures within at most three attempts, with root/containment rechecks and verified owned unlink. | Final explicit policy approval from this walkthrough; no instantaneous snapshot guarantee. |

`qeai2a` is ready for final review and completion against this design record. Its Task Manager status is authoritative and is not changed by this document. Implementation tickets use this completed contract; recording defaults does not claim their code or tests already exist.

## Appendix: Effect Schema implementation contract

**Specified implementation defaults under the approved policies; documentation stubs, not production code.** Use the slimmer flattened source/backing data, direct activation-map values, and context v2 only. Urban approved the policies and preferred this shape; routine field-level choices below are implementation defaults rather than separately attributed explicit approvals. The central five-field envelope remains authoritative.

The string schema hooks are supplied by the existing domain owners. They are not claims that arbitrary strings are canonical paths, valid source identities, or verified commits. The skill-name hook retains the string-schema key type needed by `Record`. Production code reuses public source/manifest validators and Effect services rather than duplicating normalization. Schema checks validate structure/lexical rules; filesystem identity, containment, symlink safety, and cross-record ownership require owner validation after decoding.

```ts
import { Schema } from "effect";

const UuidSchema = Schema.String.check(Schema.isUUID());
const Sha256HexSchema = Schema.String.check(Schema.isPattern(/^[0-9a-f]{64}$/));

declare const SkillNameSchema: Schema.String;
declare const DescriptionSchema: Schema.Codec<string>;
declare const CanonicalPathSchema: Schema.Codec<string>;
declare const RelativeSkillPathSchema: Schema.Codec<string>;
declare const NamespacePathSchema: Schema.Codec<string>;
declare const GitUrlSchema: Schema.Codec<string>;
declare const NamedRefSchema: Schema.Codec<string>;
declare const VerifiedCommitSchema: Schema.Codec<string>;

const RequestedRefSchema = Schema.Union([
  Schema.Struct({ kind: Schema.Literal("default") }),
  Schema.Struct({ kind: Schema.Literal("named"), value: NamedRefSchema }),
  Schema.Struct({ kind: Schema.Literal("commit"), value: VerifiedCommitSchema }),
]);

const LocalOriginSchema = Schema.Struct({
  kind: Schema.Literal("local"),
  path: CanonicalPathSchema,
  skillPath: RelativeSkillPathSchema,
  skillName: SkillNameSchema,
});

const GitOriginSchema = Schema.Struct({
  kind: Schema.Literal("git"),
  url: GitUrlSchema,
  requestedRef: RequestedRefSchema,
  namespacePath: NamespacePathSchema,
  skillPath: RelativeSkillPathSchema,
  skillName: SkillNameSchema,
});

const ToolboxDigestSchema = Schema.Struct({
  format: Schema.Literal("dotai-toolbox-v1"),
  sha256: Sha256HexSchema,
});

const RegistrationSchema = Schema.Union([
  Schema.Struct({
    ...LocalOriginSchema.fields,
    registrationId: UuidSchema,
    observedDigest: ToolboxDigestSchema,
    previousOrigins: Schema.Array(LocalOriginSchema),
  }),
  Schema.Struct({
    ...GitOriginSchema.fields,
    registrationId: UuidSchema,
    commit: VerifiedCommitSchema,
    sourceDigest: ToolboxDigestSchema,
    digest: ToolboxDigestSchema,
  }),
]);

const SnapshotSchema = Schema.Union([
  Schema.Struct({
    ...LocalOriginSchema.fields,
    digest: ToolboxDigestSchema,
  }),
  Schema.Struct({
    ...GitOriginSchema.fields,
    commit: VerifiedCommitSchema,
    sourceDigest: ToolboxDigestSchema,
    digest: ToolboxDigestSchema,
  }),
]);

const UsageSchema = Schema.Struct({
  mode: Schema.Literals(["link", "copy"]),
  registrationId: UuidSchema,
});

const CentralStateSchema = Schema.Struct({
  version: Schema.Literal(2),
  registryId: UuidSchema,
  generation: UuidSchema,
  entries: Schema.Record(SkillNameSchema, RegistrationSchema),
  targets: Schema.Record(
    UuidSchema,
    Schema.Struct({
      path: CanonicalPathSchema,
      skills: Schema.Record(SkillNameSchema, UsageSchema),
    }),
  ),
});

const ActivationSchema = Schema.Union([
  Schema.Struct({
    kind: Schema.Literal("link"),
    registryId: UuidSchema,
    registrationId: UuidSchema,
  }),
  Schema.Struct({
    kind: Schema.Literal("copy"),
    snapshot: SnapshotSchema,
  }),
]);

const TargetManifestSchema = Schema.Struct({
  version: Schema.Literal(2),
  targetId: UuidSchema,
  skills: Schema.Record(SkillNameSchema, ActivationSchema),
});

const ContextManifestSchema = Schema.Struct({
  version: Schema.Literal(2),
  skills: Schema.Array(
    Schema.Struct({
      name: SkillNameSchema,
      description: DescriptionSchema,
      draft: Schema.Boolean,
      catalog: Schema.Literals(["source", "registry"]),
      snapshot: SnapshotSchema,
    }),
  ),
});

const decodeCentralState = Schema.decodeUnknownEffect(CentralStateSchema, {
  onExcessProperty: "error",
});
const decodeTargetManifest = Schema.decodeUnknownEffect(TargetManifestSchema, {
  onExcessProperty: "error",
});
const decodeContextManifest = Schema.decodeUnknownEffect(ContextManifestSchema, {
  onExcessProperty: "error",
});
```

### Field meaning and required owner validation

- `RegistrationSchema` flattens discriminated backing/source data into local versus Git variants. This replaces the earlier nested `backing` candidate while preserving `registrationId` and all observations/drift baselines; the central envelope still has exactly its five required fields.
- Local `path` is the canonical source root and `skillPath` is relative to it. Git `namespacePath` is repository-relative and `skillPath` is relative to that selected namespace. The source owner must preserve selected Git subpaths when composing identities; the source namespace or selected skill root is encoded as `.` only when it denotes that exact root. Other relative paths contain nonempty POSIX components, never absolute paths, backslashes, NUL, `.` components, or `..` traversal. Filesystem containment is independently revalidated. A named ref becomes a full commit pin only after verification, not because it looks hexadecimal. URL normalization must exclude credentials.
- Local `observedDigest` is a last-validated observation, not a pin or a prerequisite for live visibility. Git `sourceDigest` records original content; `digest` records published/adapted content for managed drift protection. The registered/materialized name is the `entries` key. Live local keys must equal `skillName`; managed Git keys may represent the approved naming adaptation.
- Copy activation values store `SnapshotSchema` directly under the skill-name map key; no repeated `materializedName` or activation wrapper is needed. `snapshot.digest` is the installed drift baseline and remains usable after unregistering. Local snapshots have no commit. Git commits remain provenance; content fingerprint alone determines content staleness.
- Central target usage only tracks mode and registration ID; it does not authorize target mutation. A link must match the live registry identity and verified owned link. Copies may retain usage referencing a retired registration. Target UUID/canonical location, key/identity agreement, duplicate registration identities/IDs, and actual manifest/path evidence require owner checks.
- Context `name` is the registered/materialized name and `catalog` distinguishes explicit direct-source versus registry selection. Its snapshot carries portable original source identity, requested ref/namespace, delivered digest, and Git revision where applicable. The flat source snapshot replaces the old catalog-wrapper candidate. A different origin reusing the name is a conflict; unselected entries retain their own snapshot/catalog metadata. Direct-source acquisition remains supported independently of the v2-only format.
- `ToolboxDigestSchema` now reflects the approved exact `dotai-toolbox-v1` two-field fingerprint representation. Its canonical stream includes directories, complete files/hidden resources, executable status, and literal allowed link destinations as specified above. No legacy digest variant or bridge is included. The surrounding registration/activation/context records are the implementation defaults specified here.
- Persisted JSON is decoded with excess-property errors. Unsupported/missing versions and fields fail, never imply empty authority. Structural schema success does not prove filesystem canonical identity or safe link resolution. Source/manifest owners must validate containment, source/ref policy, unique names, routes, ownership, local edits, and stable capture before writes. Existing Effect crypto/schema/filesystem facilities remain the preferred mechanisms.

### Safe-write implementation defaults

These are practical implementation defaults under the approved safe-write/manual-recovery scope, not additional promises of transactionality or separately attributed explicit user approvals:

1. Prepare validated replacements in unique private staging on the destination filesystem so each rename stays within one filesystem. Complete source acquisition/capture before the lock using the three-attempt capture contract above.
2. Use atomic creation of one private per-user lock directory for acquisition, with a UUID owner token. Contention retries fit within the approved five-second total budget. Cleanup removes only a lock still proven to belong to that invocation; malformed/uncertain lock evidence stops with manual guidance. After abrupt termination, do not break the lock automatically.
3. Under the lock, reread current central state and all affected ownership/destinations and reject a stale plan before changing live paths. Preserve unrelated entries and target records in each next combined state.
4. For managed Git publication, use validated versioned private storage plus a temporary symlink atomically renamed over the verified owned stable registry link. Retain the previous revision until success is verified. Live-local root references remain their own backing variant and source bytes are never replaced.
5. For an owned copied directory replacement, rename the old directory to a unique retained backup, then the staged directory into the destination. Those are individual safe renames, not an atomic directory transaction; interruption can leave a gap requiring manual recovery. For removal, retain an owned copy by renaming it aside; unlink a verified owned symlink itself without following its target. Unexpected/replaced paths remain conflicts.
6. Save any affected target ownership manifest with a safe individual replacement, then save combined central entries/targets with its new generation. A registry-only change has no target-manifest write. A failed metadata save is not full success and does not authorize deleting an unrecorded active link. There is no persistent operation intent or journal.
7. Verify the resulting owned paths, manifest, and combined central state before cleaning retained previous content/staging. Keep the approved coarse lock until the batch ends or its first failure. Report per-skill outcomes; previous completed skills remain completed. Cleanup does not cause an extra generation change. These steps make no flush/power-loss persistence guarantee.

Release a lock only when its stored UUID token still matches the invocation's acquired token; missing/changed/malformed ownership evidence stops with guidance and is never permission to remove another lock. On handled failure, attempt only owned-token cleanup; inability to establish ownership leaves the lock for manual inspection. A stale lock may be removed manually only after verifying no Dotai writer remains active.

Retained backup/revision/staging cleanup is allowed only for material still proven owned and unchanged from its validated baseline, no longer referenced by stable published paths/known active usage, and after matching content, ownership manifests, and central state are verified. Unexpected edits, replacement paths, or uncertain references preserve the material and report it. Do not garbage-collect uncertain leftovers. A cleanup failure reports retained material; it does not erase already verified per-skill completion or advance generation again.

Source root canonical origin and manifest identity are revalidated against the recorded local/Git source contract. Filesystem root/reference identity and containment are checked before and after capture using adapter evidence, without adding persistent platform identity fields. Context retains Git/manual recovery and reuses applicable safe-write primitives without central transaction tracking.

### Scoped manual recovery procedure

After a caught failure, stop later skills and identify completed/failed/verified-unchanged names, affected paths/ownership, retained prior content, and the specific verification that failed. Before manual repair, stop Dotai writers, verify none is active, preserve current edits, and back up the current central state, affected target manifest, and affected managed paths. Keep unrelated registry/target state intact.

Inspect only the reported skill's actual paths, owned link destinations, retained baseline fingerprints, and current target/central records. If the prior managed content is verified and ownership is unambiguous, manually restore that affected path or finish its matching ownership/usage edits from the current authoritative files. Otherwise preserve the conflicting material and resolve the identity/ownership conflict before retry. Never blindly replace the whole current central state with an older backup over unrelated later updates. Re-run existing integrity/list checks before retrying the selected command. Context uses its normal Git/manual recovery. No new repair/migration command or automatic completion/rollback is added.

### V2-only rejection and manual recreation

There is one context reader/schema: v2. V1, unknown, or corrupt context manifests stop with guidance to preserve edits/backups and manually recreate context. Do not reinterpret old entries as current snapshots, rebaseline installed bytes, infer registry provenance, or auto-overwrite the manifest. No converter, legacy digest marker, migration helper, or recovery command is added.

Manual recreation first preserves local edits and a Git/other backup, then inspects and explicitly clears only the old owned context toolboxes, old manifest, and managed route section. Preserve unrelated AGENTS.md content and unmanaged files. Recreate desired context through the existing add workflow with its normal source selection, preview, and confirmation. Current-format v2 entries retain all ordinary ownership, drift, route, and local-edit checks; read/no-op/cancel does not rewrite them.
