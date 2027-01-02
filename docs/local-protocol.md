# Skill Zoo Local Protocol

Skill Zoo desktop owns the local protocol. The CLI is an adjunct control surface: it may read and write desktop-owned local state, but it must follow the desktop app's protocol rather than define a separate one.

## Versioned Files

| File | Current Version | Role |
| --- | ---: | --- |
| `~/.agents/.skill-lock.json` | 3 | Desktop-owned install metadata for skills managed through Skill Zoo-compatible flows. |
| `~/.skill-zoo/archive/manifest.json` | 1 | Desktop-owned manifest for archived skills and restore metadata. |
| `~/.skill-zoo/imports.json` | 1 | Desktop-owned registry for skills imported from user-owned external folders. |
| `~/.skill-zoo/agents.json` | 1 | Desktop-owned custom coding-agent registrations. |
| `~/.skill-zoo/agent-lifecycle.json` | 1 | Recoverable multi-file registration lifecycle journal; transient. |
| `~/.skill-zoo/skill-update-history.json` | 1 | Desktop-only record of skill update runs. The CLI never reads or writes this file. |

## Custom Agents

`agents.json` has a required `version: 1` and optional `agents` array (missing means empty). Each record has `id`, `label` and `skillsDir`. IDs are immutable `custom-<UUID>` values, never reused; labels are trimmed, 1–64 Unicode scalar values and case-insensitively unique among custom records (shipped labels do not affect registry validity). `skillsDir` is an absolute path to the folder containing skill folders. Readers tolerate extra optional fields. Missing files mean built-ins only; malformed files and unsupported versions are reported, never silently treated as empty, and must not be overwritten: desktop startup degrades to built-in agents while logging the parse failure, later registry mutations surface the parse error, and writers preserve the original bytes.

Built-in and custom labels may match when their directories are disjoint. Effective registry resolution gives existing custom roots priority: a built-in default with an equal, ancestor or descendant root is suppressed, including aliases and existing-ancestor comparisons when a leaf is missing. Desktop and CLI preserve UUIDs and registry bytes; they do not migrate references or infer usage capabilities from labels. Suppressed IDs are absent from operational enumeration and cannot be installation/link targets. Desktop `get_agent_paths` and CLI `paths` include informational records with optional `suppressedBy` (the conflicting custom ID); these are outside visibility/order/cap. CLI internal `getAllAgentPaths` excludes them unless informational reporting explicitly opts in. Suppression is derived per runtime snapshot, not persisted.

Removing or moving a custom root can make the built-in available again. Dormant built-in preferences remain stored, and reactivation respects the active visibility cap. Retained real skills and existing external imports keep external ownership and original IDs under the reactivated built-in root, including incremental refresh; new import authoring still rejects active agent/SSOT roots. Archives retain original destinations. No ID aliases or usage-adapter reassignment are made.


Built-ins are shipped defaults. Readers merge them with the custom registry once per operation. A custom registration does not provide a usage-log adapter; shared management is available, while tool-specific statistics require an implemented adapter. CLI consumers resolve the same IDs and directories; registration authoring belongs to desktop Settings.

Registration rejects equal, aliased and ancestor/descendant overlaps with other agent roots, SSOT and app state. Existing external imports retain external ownership if a custom agent encloses them. Changing a directory or unregistering preserves real files and other-agent links; retained real skills are recorded in `imports.json` with their previous skill IDs so metadata remains associated. Archive destinations retain their original paths. Removed-agent references are readable but do not redirect restores to a replacement agent.

### Lifecycle Coordination and Recovery

Lifecycle changes to `agents.json`, `imports.json`, `settings.json` and optionally `metadata.json` use a v1 `agent-lifecycle.json` journal. It contains `committed` (boolean), `before` and `after` objects mapping only those allowed filenames to their original/new UTF-8 contents, or `null` for absence. Both snapshots must name the same files. An incomplete pair stops recovery before any write and leaves the journal in place. No arbitrary paths are accepted. A pending journal rolls back to `before`; a committed journal rolls forward to `after`. Recovery happens under the shared mutation lease before desktop startup or CLI mutations. Each file is replaced atomically. A successful commit removes the journal directly. Only interrupted transactions require replay before journal removal. Other state is not derived from the skill cache. Link cleanup follows durable commit and is best-effort, preserving real files and foreign links.

The cross-process lease reserves an IPv4 loopback TCP port for the app-config directory identity. On Unix use `unix:<device>:<inode>` from directory metadata, so case aliases and symlinks share a lease. On Windows use the canonical directory path, normalize separators to `/`, remove the `//?/` prefix and lowercase. Hash the resulting UTF-8 bytes with SHA-256, then use `10240 + (first two digest bytes as a big-endian u16 modulo 16384)`. The range stays below the usual automatic ephemeral-port range to avoid client-connection races after release. Both runtimes bind `127.0.0.1` exclusively for the operation. This is ownership only, not an HTTP/API service; it processes no commands. OS handle release also releases the lease after crashes, avoiding stale-PID reclamation races. A port collision or bind denial fails closed with an actionable busy/unavailable status. Existing operations touching agent targets cooperate with the lease. Network preparation may happen before acquisition only if paths are revalidated after acquisition.

Use matching desktop/CLI releases for custom agents: older releases ignore this registry and cannot promise custom-target parity. Downgrades preserve the registry and source files. Existing lock/archive/import schema versions remain unchanged.

`~/.skill-zoo/metadata.json` and `~/.skill-zoo/skills-cache.json` support desktop and CLI behavior, but they are not first-class versioned protocol files in this iteration. The cache is derived state and should not drive compatibility policy. `skills-cache.json` entries may include an optional `apps` map containing derived agent availability; readers must tolerate missing `apps` and writers should refresh it from filesystem state when rebuilding the cache.

Metadata identity is anchored to the installation directory and must not encode provenance. SSOT skills use `ssot:{relativeDir}` (for example `ssot:demo` or `ssot:category/nested`), agent skills use `agent:{agentId}:{dir}`, and external imports keep their registry IDs. Because lock loss or source churn changes provenance but not the installation, both runtimes rekey legacy `repo:{owner}/{repo}:{dir}` keys to `ssot:{dir}` when reading `metadata.json`, OR-merging into an existing canonical entry, and persist the converged state; any other key form passes through unchanged. The directory suffix is preserved in full, including any colons. If migration persistence fails, both runtimes warn and continue with migrated in-memory metadata, leaving the old file available for retry. Archived skills snapshot user flags at archive time and map the manifest's historical `original_skill_id` through the same rule when writing metadata back on restore. The historical ID itself is never rewritten.

Metadata refresh acquires the desktop metadata write lock before reading disk and replacing the in-memory map; metadata mutations and their save share that lock. Replacing an existing lock entry during installation preserves its unknown optional fields. Explicit duplicate merges refuse sources containing symbolic links or junctions, preserving the originals and their link targets.

### Archive identity and provenance

Only SSOT skills use installation records. Use the full relative directory,
including all parents, when looking up, archiving or restoring a record.
For example, archiving `group/demo` leaves `demo` intact. If an SSOT archive has an installation record whose explicit `lockKey`
differs from its directory after separator normalization, refuse both preview
and restore. Keep the files, manifest and active lock intact for manual recovery.
A missing key still defaults to the archived directory.

Before moving files, check the recorded destination against the current
owner's root and relative directory, or the matching retained import's
source path. Reject a stale home or a linked intermediate directory under
the owner root. A matching ID elsewhere cannot validate the restored path.
CLI and WUI restore previews include `skippedAgents` when links are unavailable.

An archive operation targets the selected physical home and ownership, not every
skill sharing its directory name. The installation lock describes SSOT content:
new archives of agent-native skills do not capture or remove a same-name SSOT
lock entry. Restore scans the recorded concrete home and preserves the original
agent identity (or an existing retained-import identity), even when another SSOT
skill has the same directory name. Ordinary failure recovery restores the lock
state present before the operation, including unknown optional fields.

This corrects ownership isolation without changing lock v3 or archive v1 fields.
Existing historical records remain readable; agent archives' old lock snapshots
are ignored rather than applied to SSOT. SSOT archives still preserve and restore
their installation provenance. Restore accepts only SSOT and agent ownership;
external/plugin/unknown historical archives and agent records missing their
original `homePath` are rejected before moving files. Their archive records,
archive files and original sources are retained for inspection/manual recovery.
The deterministic canonical-SSOT fallback and legacy metadata ID mapping remain
supported. There is no automatic rewriting of old manifests. The shared
`archive-roundtrip-cases.json` fixture exercises nested SSOT, nested agent, and
same-name independent installations, including historical agent lock snapshots.
`archive-unsupported-cases.json` pins the deliberately rejected legacy cases in
both runtimes. These are explicit operation-compatibility boundaries, not a change
to the stored v3/v1 JSON shapes.

The desktop archive service owns the writer lease, refresh coordination and exit
guard. It revalidates source ownership and SKILL.md before moving a directory;
an import registry that cannot be read safely prevents archive mutations. Cache
and metadata save failures retain ordinary rollback behavior; this does not
extend the agent lifecycle journal to skill files or promise crash atomicity.

An absent `commitSha` is an unknown installed version. Update checks do not
write the current remote SHA into that entry: a remote lookup cannot prove what
is installed. The desktop reports an unknown-baseline issue; an explicit update
from the skill detail establishes a baseline from the downloaded archive's commit.
Each updated skill keeps its original directory until its lock write succeeds;
lock publication failure restores that directory and leaves its old baseline.
This is ordinary error rollback, not crash or power-loss atomicity.

## Agent Link Semantics

`directory` stores the skill's path relative to its owning skill root and may be nested, for example `.system/openai-docs`. Agent skill directories are flat compatibility surfaces: the link created under `~/<agent>/skills/` uses the final path segment of `directory`, for example `~/.opencode/skills/openai-docs`. Link creation must not overwrite an existing real directory or a symlink/junction that points to a different target. Link removal must only remove a symlink/junction that resolves to the skill's current `homePath`. The desktop stages matched links in hidden `.links.backup.*` directories inside the agent skills directory during skill removal. After restoring the links on rollback, the desktop attempts to remove the staging directories. An incomplete rollback retains the staging directories and reports their paths. On commit the desktop attempts to remove the staging directories and logs cleanup failures. Scans ignore leftover staging directories. After a hard crash, the desktop leaves any staged links in place because commit intent is not durable.

## GitHub Source Refs

For GitHub lock entries, `ref` stores an explicit branch only when the user or curated source selected one, for example a `/tree/<branch>` URL. Missing `ref` means the skill follows the repository's default branch. Readers must not treat a missing `ref` as `main`; writers must omit `ref` when the branch is unknown/default rather than guessing.

## Content comparisons

| Evidence | Decision |
| --- | --- |
| `hashFingerprint` | Reuse a cached scan when file paths, sizes and timestamps match. |
| `contentHash` | Suggest duplicates. Scans skip `node_modules`, `.git`, `dist`, `build` and `__pycache__` and may omit unreadable data. |
| Complete merge comparison | Compare every relative directory and every regular file's SHA-256, including skipped trees. Reject links, special files and read failures. Reuse a unique existing store directory, including nested ones. Reject multiple store destinations. |
| `skillFolderHash` | Detect local changes against the installed baseline. |
| `contentDigest` | Detect upstream content changes. |
| `commitSha` | Identify the source revision and provide the legacy fallback when a remote digest is missing. |

Only the complete merge comparison can authorize replacing original directories with links. It compares names and contents, excluding file attributes, permissions and timestamps.

## Skill Folder Baseline Hash

For GitHub lock entries, `skillFolderHash` stores the desktop's content baseline for the installed skill folder: the lowercase hex SHA-256 over `relative-path + 0x00 + file-bytes` for every regular file below the skill directory except the OS metadata files `.DS_Store` and `Thumbs.db`, ordered by relative path bytes. Symbolic links are skipped and never followed, so only real content changes move the baseline; symlink targets are invisible to it. Nesting deeper than 20 levels is refused rather than hashed partially.

The desktop computes the baseline from staged files before publishing a remote install or update. An install rollback restores any prior lock entry and reports a recovery error if it must keep a changed or unreadable directory. If lock publication fails during update, a changed or unreadable replacement is retained alongside any original backup for manual recovery. Local edits, including saves in the desktop editor, preserve that baseline. Only a 64-character lowercase hex digest is a usable baseline. An existing folder without a usable baseline, or whose contents cannot be hashed, requires the same overwrite confirmation as a changed folder; its local state cannot be verified. Batch updates skip those cases and report them in the completion summary. A confirmed update writes a fresh baseline. A missing folder has no local content to protect and can be reinstalled. The CLI reads and preserves the field without interpreting it.

## Remote Content Digest

For GitHub lock entries, `contentDigest` stores the remote-side update baseline: the lowercase hex SHA-256 over `entry-path + 0x00 + entry-sha + 0x0A` for every tree entry (blobs and subtrees) under the entry's `skillPath` prefix in the recursive GitHub Trees response, ordered by entry-path bytes (UTF-8). An empty `skillPath` (a root-level skill) hashes the whole tree. An empty commit leaves this fingerprint unchanged. Changes in directories omitted during installation, such as `dist/`, still change the remote fingerprint.

Rust derives the field from the complete tree for the downloaded archive at publication. An install without a verifiable tree leaves the remote baseline unknown. The desktop compares the saved fingerprint with the fresh remote digest on every update check; the commit comparison remains the fallback while either side of the pair is missing. Writers must pair it with `commitSha`; readers must tolerate its absence (legacy entries) and never treat a missing digest as an update or a baseline failure. The CLI reads and preserves the field without interpreting it.

## External Imports

External imports are separately registered user-owned skill directories. New imports must originate outside Skill Zoo's SSOT and registered agent skill directories; existing external sources retain external ownership when a subsequently registered custom agent encloses them. The desktop app records these references in `~/.skill-zoo/imports.json`; the source directory remains the user's source of truth and must not be copied, moved, deleted, or archived by Skill Zoo-compatible tools.

An import entry's `sourcePath` points to the concrete skill root containing `SKILL.md`. `directory` stores the display/link identity used for agent symlink names. Readers must include valid external imports in installed-skill scans when `sourcePath/SKILL.md` exists. Missing or invalid external imports must remain in the imports registry for management and cleanup, but must not appear as installed skills.

Removing an external import means removing the registry entry and app-managed agent links that point to `sourcePath`; it must not remove files under `sourcePath`.

## Skill Update History

`skill-update-history.json` records one entry per desktop update run. Top-level fields are `version: 1` and `records`, a map keyed by record id; each record has camelCase `id`, `startedAt`, `finishedAt`, `mode`, `requestedSkills`, `updatedSkills`, `failedSkills`, `errors` and `status`. Record ids are `update-<unix nanos>` generated at append time. `mode` is `single` (one skill updated from its detail view), `selected` (a checked subset updated in bulk) or `all` (update everything). `status` is `noop` (nothing requested), `success` (all requested skills updated), `failed` (none updated) or `partial` (some updated, some failed). Reads sort records by `finishedAt` descending.

Writes go through the desktop app only, after each update run completes; a history write failure is logged and never fails the update itself. There is no automatic retention: records accumulate until the user deletes one or clears the history. A missing or empty file loads as an empty history; a malformed file surfaces a parse error and is never treated as empty or overwritten. Readers tolerate any `version`; writers refuse files with a version newer than they support. Like the other versioned files, read-modify-write writers preserve unknown optional fields at top level and per record.

## Skill Scan Recognition

A directory is recognized as a skill when it contains a `SKILL.md`. Scans must skip directory names in the shared skip list (`node_modules`, `.git`, `dist`, `build`, `__pycache__`) and the desktop app's own temporary and backup directories, which follow the `.name.{install|update|backup}.` pattern (for example `.demo.install.456`, `.demo.backup.123.0`). Other dot-prefixed namespaces (such as `.system/openai-docs`) are real skill directories and must be scanned normally. Symlink/junction resolution for external imports happens before this directory-name filter, so external imports are unaffected.

## Compatibility Rules

### Non-SSOT visibility settings

`settings.json` stores string preferences under `values`. For the local visibility
switch, an existing `show_non_ssot` key wins (`"false"` hides; other values show).
When it is absent, legacy `hide_non_ssot: "true"` hides non-SSOT skills; otherwise
they are shown. Reads do not migrate, delete or overwrite either key. User changes
write `show_non_ssot`, leaving legacy values intact. Lifecycle recovery preserves
both keys verbatim; the CLI does not interpret the desktop visibility preference.
The lifecycle fixtures cover legacy-only and conflicting current/legacy values.

Plugin skill discovery is gated by `plugins_discovery_enabled` in the same
`values` map: it is off unless the value is exactly `"true"`. When disabled, the
plugin scan contributes nothing and a cache rebuild purges previously discovered
plugin entries, so the switched-off feature has no runtime presence.

### General compatibility

- Desktop is the source of truth for local protocol shape and semantics.
- CLI changes must conform to the desktop-owned protocol and must not update fixtures to fit CLI implementation convenience.
- Readers should tolerate missing optional fields.
- Read-modify-write writers must preserve unknown optional fields (top-level and per-entry) so data written by newer producers survives older writers.
- Desktop and CLI writers must refuse versioned files with schema versions newer than they support.
- Adding optional fields usually does not require a schema version bump.
- Removing fields, renaming fields, changing required fields, or changing write/read semantics requires a schema version bump or an explicit migration plan.
- Do not rely on byte-for-byte JSON formatting. Compatibility is semantic.
- An unreadable `settings.json` is preserved as `settings.json.corrupt-<timestamp>` before the desktop starts with defaults; the unreadable bytes are never overwritten in place.

## Fixture Maintenance

Fixtures live in `fixtures/local-protocol/` and represent the desktop app's current protocol.

Update fixtures only when the desktop-owned protocol intentionally changes or when a fixture is proven wrong. If a CLI test fails against these fixtures, fix the CLI first unless the desktop protocol itself changed.

For a new optional field, update the relevant `*-full.json` fixture. Keep `*-minimal.json` minimal unless the field is required. For an incompatible schema change, promote the current future-version fixture into the new current-version fixture and add the next future-version fixture.

The `content-hash-vector/` tree plus `content-hash-vector-expected.json` pins the derived cache `contentHash` algorithm (raw relative path + `0x00` + bytes + `0x00`, component-wise sort). Both runtimes assert against the pinned digest for their platform (Unix `/` or Windows `\` separators). Digests agree between runtimes on the same platform, not across platforms. The root is depth 0; encountering any non-skipped directory beyond depth 20 makes the whole hash absent rather than producing a partial digest, even if that directory is empty.
