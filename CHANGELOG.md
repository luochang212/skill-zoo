# Changelog

## [1.5.3] — 2027-01-02

### Changed
- State files are written through exclusive temporary files, so a neighboring `.tmp` draft is left untouched.
- `skill-zoo doctor` reports a leftover desktop update backup as a warning and leaves it untouched.
- CI validates the architecture decision records on every push.

### Fixed
- Crash recovery stops before any write when a lifecycle journal's before and after snapshots name different files, leaving the journal in place. A successful lifecycle commit removes the journal directly.
- When an update rollback cannot restore the previous folder, a changed or unreadable replacement is kept alongside the original backup for manual recovery. Agent links stay in place while an update backup remains.
- A cache rebuild that hits a lock, import registry, or SSOT read error reports the error and keeps the last good cache. Optional agent directories remain tolerant of read errors.
- Cleanup never unlinks a path that is not a link, and a missing library link is removed only when its skill has no update backup.
- Front matter closes only at a standalone `---` line, so dashes inside a value no longer end the header early.
- Remote change detection falls back to commit SHAs when a content digest is unpaired, so a skill is no longer reported as updateable on digest presence alone.
- CLI: state-file errors are propagated instead of hidden, and lifecycle journals and atomic writes use exclusive temporary names so sibling drafts are untouched.

## [1.5.2] — 2027-01-01

### Changed
- CLI: npm `skill-zoo@0.6.2` writes temporary files exclusively, restores the exact prior registry when a cache rebuild fails, and removes only links that still match their target on rollback.

### Fixed
- Installing or updating a skill from GitHub computes the content baseline from staged files and the downloaded repository tree; a failed install restores the previous record and keeps folders that were changed or cannot be read.
- Update checks share one request, cancel in-flight checks when an update finishes, and discard stale candidates so outdated updates no longer reappear.
- Archive and import batches reserve their destination paths across preview and apply, check external ownership in previews, deduplicate imports, and report only links that were actually created.
- Release automation refuses to publish a version lower than the currently distributed one, and Windows filesystem tests run in CI.

## [1.5.1] — 2026-12-18

### Changed
- Skill counts, relative dates, and version labels use tabular numerals so values stay aligned as they change.
- Dark-mode code blocks use the theme's card surface, keeping their background consistent with other panels.
- CLI: npm `skill-zoo@0.6.1` reads the shared desktop agent catalog and scans the filesystem once for `doctor`, `consistency`, and the Web UI state.

## [1.5.0] — 2026-12-16

### Added
- Skill details now show the skill's absolute path. Long paths fade at the left edge, and clicking the path copies the full path with a confirmation toast.

### Changed
- Desktop, CLI, website, and Rust dependencies are at their latest stable releases.
- CLI: npm `skill-zoo@0.6.0` includes the MiniMax Code and 豆包工作 agent support and the archive and consistency updates from 1.4.0.

## [1.4.0] — 2026-12-14

### Added
- MiniMax Code and 豆包工作 (Doubao Work) are now built-in agents. Enable them in Settings to manage skills in `~/.minimax/skills/` and `~/DoubaoWork/skills/`.
- Click the `+N` badge in skill details to configure agents, or hover to see the remaining names. Read-only views show all visible linked agents.

### Changed
- Duplicate scans suggest candidates. Before merging, Skill Zoo checks the entire directory tree, including build output and hidden directories. It keeps the originals if files differ, cannot be read, or include links or special files.
- Inactive translation sessions expire after 24 hours. Background translations keep their session until they finish.
- Merge prompts explain which copies will be removed. The Chinese website now uses localized accessibility labels.

### Fixed
- Archiving or removing a nested skill no longer takes the installation record of a same-named skill elsewhere. Agent-local skills no longer inherit a matching library skill's GitHub source.
- Restore now checks the destination against the current owner. If an older archive points to a different home or contains an installation record for another directory, Skill Zoo preserves the archive for manual recovery. CLI and Web UI previews also report unavailable agent links.
- Merging into an existing nested library skill reuses its directory. If multiple library directories match, Skill Zoo leaves them untouched.
- The app offers to restart only after the update finishes installing.

## [1.3.7] — 2026-12-13

### Added
- A Turkish translation of the README is available.

### Changed
- The tray refreshes skill usage when needed instead of polling every 30 seconds in the background.

### Fixed
- An unreadable `settings.json` is preserved as `settings.json.corrupt-<timestamp>` before the app starts with defaults, so a damaged file is no longer overwritten in place.
- Watcher rescan notices are forwarded, so a dropped event stream still triggers a full rebuild instead of leaving the skill list stale.
- GitHub repository trees marked as truncated are rejected with a clear error instead of hashing partial contents.
- Disk-full failures are classified as such on every platform rather than only where the OS error number is 28.
- Removing a skill now holds the same update-exit protection as other update operations, preventing removal from racing an in-flight update.
- Editing during an in-flight save no longer resets the editor to the saved revision, and reverting to the loaded content clears the dirty state.
- CLI: `doctor --fix` repairs only agent links inside Skill Zoo-managed storage and skips links that point elsewhere.
- CLI: npm `skill-zoo@0.5.1` also publishes the archive and restore rollback reporting from 1.3.5.

## [1.3.6] — 2026-12-03

### Changed
- Skill configuration now queries directory link status on demand for the selected skill only when the Configure dialog is open, and the installed skills list reuses toolbar filtering and a shared `Intl.Collator` for sorting.

### Fixed
- The main desktop window now stays hidden until the initial theme is applied, preventing a flash of the wrong appearance on startup.

## [1.3.5] — 2026-12-02

### Fixed
- Updating an installed skill whose local contents cannot be verified — including skills with a missing, empty, or legacy `skillFolderHash` baseline or an unreadable folder — now requires explicit overwrite confirmation on single updates and is skipped during batch updates. Confirming an update writes a fresh content baseline; missing folders remain reinstallable.
- Removing a skill now stages matched agent directory links before disposing the skill folder and restores them if disposal fails, reporting the staging paths when rollback is incomplete.
- Cancelling a repository load remains effective through cache rebuild and classification, and a load that has already produced a result no longer flips to cancelled.
- Switching catalog tabs in Discover preserves the loaded card limit and reserves matching skeleton rows and viewport height so the catalogue no longer shrinks or jumps.
- Hidden agents in Settings are sorted by localized display name while visible agents keep their configured order.
- CLI: archive and restore now surface incomplete rollback recovery failures along with both affected paths instead of swallowing recovery errors.
- Website: the download modal opens immediately with the manual release fallback while `version.json` is loading, refreshes the selected platform once resolved, ignores clicks from a closed modal, and describes agent links as directory links.

## [1.3.4] — 2026-12-02

### Changed
- Repository details have a wider information panel, and frontmatter metadata tables have a borderless layout.
- Native dialogs use rfd directly, enabling the Tauri 2.13 upgrade. Desktop, CLI, and website dependencies were refreshed.

### Fixed
- Discover preserves the loading placeholder row count when switching catalog tabs. The first batch appears immediately after a switch, and additional batches fade in without interrupting earlier animations.
- The header reserves space for the traffic-light controls on macOS. Linux and Windows use the same smaller logo inset.
- Local folder selection stays attached to the invoking window on Windows and macOS.
- Frozen Bun installs include the missing native formatter bindings for Linux and Windows x64 and the Windows x64 linter binding.

## [1.3.3] — 2026-12-01

### Changed
- Document preview typography: the reader gains a centered max-width column with larger responsive headings and tightened heading-to-content spacing, and inline code now offers line-wrap opportunities after path separators and punctuation without changing the copied text.
- Skill cards show a subtle resting shadow in light and dark themes.
- The project website was refreshed: rewritten feature copy, responsive screenshots with 660/1440 variants, agent icons converted to WebP with lazy loading, and an interactive local-library demo in the footer.

### Fixed
- Website: the scroll hint bounce pauses when the hero scrolls out of view, and two dead render-blocking font stylesheet requests were removed.

## [1.3.2] — 2026-11-30

### Changed
- Loading skeletons match the final list, sidebar, and agent-path layouts more closely, so content no longer shifts when real data replaces the placeholders.

### Fixed
- Windows header layout: the logo no longer keeps the 92px inset that exists to clear macOS traffic lights, so it sits at the header's own padding and balances the diagonal to the top-right window controls.
- Background refreshes no longer wipe visible data on failure: the local page, browse page, and repo detail keep stale data and show an inline retry banner instead; first-load failures still show the full error state.
- The local page skeleton holds until agent visibility and ordering are ready, so agents hidden in settings no longer flash into the list before disappearing.
- Archive loading shows its skeleton in the content area while the sidebar stays usable.
- Repo detail disables install, removal, and selection actions while the repo fails to load, and an already-open install dialog keeps cancel available with confirm disabled.
- Translation settings show neutral loading placeholders instead of the inferred language and a switch that only looks off while preferences are still being read.

## [1.3.1] — 2026-11-28

### Added
- Frameless Windows windows render custom title bar controls: minimize, maximize, and close live in the header and track the maximized state through resize events, with the window labeled for the taskbar and a visible tray icon on non-macOS platforms.

### Fixed
- Windows header layout: window controls pin to the top-right corner, header actions fuse into the caption cluster with caption spacing, the logo inset is restored, and the repo tasks trigger becomes a caption-sized icon-only button with its count in the tooltip.
- Grouped skill rows bleed to the container edge on hover and selection, group headers carry the hover feedback with a pill count, and the scrollbar stacks above sticky group headers so it stays clickable.

## [1.3.0] — 2026-11-28

### Added
- Repo installs resolve same-name skills by path instead of failing the batch: when a selection contains duplicates (bundle repos like anthropics/financial-services), the shallowest path wins with ties broken lexicographically, skipped copies surface in a toast, and flat view annotates duplicate rows with their parent path. The repo detail view gains a flat/grouped toggle, and grouped view renders every folder as a collapsible header band with a tri-state checkbox selecting the folder's installable skills.
- Pasting a GitHub tree or blob URL opens the repo detail pre-filtered to that subtree: a dismissible chip shows the active path, both view modes filter by it, and an unmatched path falls back to the full list with a notice. Whole-repo and subtree views of the same branch share selection state and refresh together.

### Changed
- Batch removal, archiving, restoring, and unlinking persist once for the whole batch — one trash pass, one lock write, one cache and metadata save — instead of paying the per-skill cost for every item. Per-item failure reporting is unchanged.
- Settings and skill-create validation errors report through toasts while fields keep their invalid state and focus, and error lines reserve their height so rows no longer shift when a message appears. Translation preference saves and cache clears surface exactly one localized error per failure.
- The discovery banner carousel reserves its slot with a muted shell sharing the final geometry while banners load, and images fade in individually instead of the carousel waiting for every image to decode before appearing.
- Recommended repositories replace pixelfx and HKUSTDial/Supervisor-Skills with cursor/plugins and cloudflare/skills.

### Fixed
- Subtree views no longer drop skills on large repos: path filtering runs on the backend before counting and truncation, so a subtree can return items the truncated whole-repo view cut off. Forced ZIP refreshes replace the cache atomically, keeping the previous archive readable while the new one downloads, fails, or is cancelled.
- Directory names ending in SKILL.md survive URL parsing; only blob links pointing at a real SKILL.md file trim that file segment from the path.
- The repo view's select-all checkbox counts only the currently installable skills, so selections outside the view no longer make it look fully checked.

## [1.2.2] — 2026-11-25

### Changed
- Skill lists and settings dialogs share error, retry, and confirmation components. Batch actions and settings reads reuse existing behavior through shared code.
- Desktop commands return structured errors across more operations. Repository metadata and README retrieval now live in a dedicated service, and skill scanning and update result handling share common code.

### Fixed
- Custom agent validation preserves field-specific messages and focus when a command returns a structured error.
- The archived skills view shows the underlying error message when the archive fails to load.

## [1.2.1] — 2026-11-22

### Fixed
- The local detail overlay no longer shows the system focus ring when it takes focus.

## [1.2.0] — 2026-11-21

### Changed
- Scans reuse content hashes across rebuilds: a stat-only fingerprint (path, size, mtime) of each skill's home tree lets startup rebuilds and watcher refreshes skip full byte reads for unchanged skills, SKILL.md parsing reads a 64KB head slice and only falls back to a full read when the frontmatter is not closed within it, and watcher-triggered incremental scans run on a blocking thread instead of occupying the async executor.
- The browser support baseline is raised to Safari 17 / macOS 14: the frontend build target is pinned to `safari17.0` and the macOS bundle requires macOS 14, enabling baseline methods such as `toSorted`.
- Dependencies are at their latest stable releases: notify 9, rusqlite 0.43 (bundled SQLite bumped), jest-dom 8, oxfmt 0.79, and in-range patches across the frontend, CLI and Rust lockfiles (genai 0.7.5, reqwest 0.13.5, vite 8.3.8, react-query 5.108.2 and more).

### Fixed
- The model management dialog keeps a stable height instead of resizing with its content.

## [1.1.1] — 2026-11-19

### Fixed
- The watcher's incremental scans skip the app's own staging directories (`.install.`, `.backup.`, `.update.`), so a skill still being copied into place can no longer surface as a phantom entry and broadcast a spurious change event.
- Removing skills holds the cache refresh lock, so a watcher rebuild running at the same moment can no longer resurrect entries the user just removed.
- Restoring an archived skill whose home agent keeps it in a nested folder no longer adds a flat symlink beside it, which made the same skill show up twice in that agent.
- The CLI import registry keeps unknown per-entry fields when re-importing a path that is already imported, so metadata written by a newer producer survives the rewrite. Re-import updates the recorded source path, directory and timestamp in place, matching the desktop.
- Skill Usage dialog text is localized: the footer line and the per-day and per-skill tooltips render in the user's language instead of staying English.

## [1.1.0] — 2026-11-18

### Added
- The repo panel renders a dedicated quota card when GitHub rate limits repository metadata: anonymous limits get a token-configuration shortcut that opens the GitHub connection settings, authenticated limits a plain body, and both carry a reset-time pill and a retry button. Same-day timestamps collapse to clock time, the README alert stays quiet when it would repeat the metadata error, and the generic rate-limit copy drops the retry hint the reset time now carries.

### Changed
- Empty states in the installed-skills view are per-context now: all, mine, starred, imported, and archived views each name themselves with a matching muted icon, a full library whose entries are all invisible says skills exist but none are shown instead of blaming filters, and filtered views show a bare title without actions. The orphaned noVisibleAgentsMatch message is removed.
- Release DMGs built on macOS CI regain their window decoration — icon layout, background, and window position — by opting only the DMG bundler out of the CI check instead of weakening the CI variable for the whole job.

## [1.0.1] — 2026-11-18

### Changed
- Archive records, archive manifests, and external-import entries now preserve unknown per-entry fields across desktop round-trips, matching the lock file's documented behavior, so metadata written by a newer CLI or desktop version survives older writers instead of being silently dropped. The CLI also writes `archivedByVersion` as the bare version, matching the desktop's format.

### Fixed
- Archived skills can be selected and restored through the batch bar again. The selection gate shared with other views also disabled row checkboxes in the archive view, leaving the advertised "Restore selected" flow unreachable; star and drag remain disabled there.
- Skill text writes from the editor now acquire the cross-process local lease, so they can no longer bypass a concurrent desktop or CLI operation and leave a skill silently desynchronized. Lease failures surface as the standard `operationInProgress` error, shaped consistently across commands.
- The file watcher self-heals when the first query runs before any skill directory exists: the rebuild path restarts the dead watcher, and a failed restart retries on every later query instead of staying silent until a force refresh.
- Loopback traffic (local LLM endpoints, test servers) is no longer routed into a system proxy on macOS: the shared HTTP client ensures NO_PROXY carries the loopback entries before building.
- Merging duplicate skills now operates on the visible local scope only: copies whose home agent is hidden stay untouched instead of being silently merged into the SSOT, and merging a single visible copy is rejected.
- CLI archive restore refuses to run when the archived SKILL.md is missing, and verifies the restored home against a cache rescan after the move, rolling back to a preserved archive record on identity mismatch. `runCli` releases the agent lease in a finally block when an action handler throws, and `imports clean` no longer asserts write access to lock and manifest files it never writes.
- Branch names in archive zip URLs are URL-encoded, so installing from a branch whose name contains special characters works again.
- The pull-to-refresh wheel listener is attached natively with `{passive:false}` so `preventDefault` actually blocks the zoom-gesture scroll chain; the local-imports dialog clears its refresh spinner timer on unmount; a failed update recheck keeps the "available" status when an update is already known instead of dropping to idle.
- Removing an external import also unwatches its source path instead of leaving a stale watcher behind, and external import candidate scanning caps its directory depth.

## [1.0.0] — 2026-11-18

### Added
- The website now publishes the decision atlas — every architecture decision record rendered as a static page at site build time and linked from a small footer dot.
- The Common Commands walkthrough demo is reworked around Codex: the paste target is a live page-layout conversation with a save-first hint, and the narration is localized in both languages.

### Changed
- Update checks for root-level skills now baseline on a content digest of the remote tree instead of the installed commit, so empty commits and unrelated pushes no longer flag "update available" (ADR 10). Existing lock entries keep their commit fallback until the next successful update establishes the digest baseline, and batch updates now report skills without an established baseline as errors instead of skipping them silently.
- Skill update history preserves unknown fields across version upgrades, and the update-history file protocol is documented alongside the other versioned state files.
- The discovery banner carousel caches resolved resource URLs across visits and starts autoplay only after its images are ready, instead of flashing skeletons on every visit.

### Fixed
- The CLI `skills --origin` help text now lists `external` as a filter value.

## [0.4.12] — 2026-11-11

### Fixed
- Holding a skill drag past the edge of the skill list no longer scrolls the list behind the drag. The residual scroll left after the v0.4.11 auto-scroll removal came from the browser's native selection gesture running underneath pointer drags; drag sources now cancel the left-button mousedown so that gesture never starts. Right-click menus and long-press drags are unaffected.

## [0.4.11] — 2026-11-10

### Fixed
- Dragging a skill onto an agent tab or the star action no longer auto-scrolls ancestor containers mid-drag; edge auto-scrolling is dropped from the drag preset because skills are dragged onto targets, never reordered.

## [0.4.10] — 2026-11-10

### Changed
- Removing a skill now moves its folder to the system trash (Finder / Recycle Bin / freedesktop trash) instead of deleting it irreversibly, so accidental removals are recoverable. Symlink cleanup and the SKILL.md identity guard are unchanged, and install-rollback cleanup still deletes plainly.
- The community catalog toggle's highlight now slides between the two tabs as a single pill instead of crossfading per button; the transition respects reduced-motion preferences.

### Fixed
- Opening a skill's detail page from a repository view no longer paints the persistent GitHub toggle button on top of the detail overlay.

## [0.4.9] — 2026-11-10

### Added
- Repository loads can be cancelled from the header task menu: cancelling aborts the backend load, removes the entry at once, and never surfaces as a failure. A detail page left without content shows a quiet cancelled state with an explicit reload, and a cancelled refresh keeps previously loaded skills visible.
- The community preview footer shows the repository it belongs to and jumps to its detail page on click.
- The empty Common Commands state shows an animated walkthrough — typing and saving a phrase in the manager dialog, opening the tray submenu, copying, and pasting into a chatbot — over a branded Skill Zoo window, localized in both languages.

### Changed
- Launching a second app instance focuses the running window instead of racing its writes.
- Translation sends the source file to the model verbatim in a single streaming request with an intent-based prompt, dropping the protection-marker pipeline that fought target-language grammar.
- The repository detail bulk install bar tightens to a compact toolbar with a live-count primary button; row-level install buttons fold into checkbox selection, single-line descriptions fade out instead of clipping mid-word, and the loading skeleton mirrors the new row shape.
- The discovery banner carousel keeps autoplaying through hover; hovering the dots still lights the active dot while playback continues.
- Local skill cards, their skeleton grid and count hint go back to the 245px minimum width after 233px proved too narrow in practice.

### Fixed
- Trackpad scroll momentum at the top of a long README no longer triggers the repo panel pull-to-refresh on its own; fresh flicks, slow drags, and mouse wheels still pull as before.
- The app scrolls normally outside the download task menu while the menu keeps scrolling its own list.
- Checkboxes no longer shift inline labels by a couple of pixels when toggled.
- Loading labels resolve through the canonical common.loading key, so screen readers and pending states no longer leak the raw key.
- A failed feedback-window open surfaces as a toast instead of falling back to a dead window.

## [0.4.8] — 2026-11-09

### Added
- The community catalog shows a quiet comet-sweep loading indicator under its skeleton grid while results load.

### Changed
- The discovery banner carousel keeps its height stable while images load, showing per-card skeletons and readable titles even when a banner image fails to load; the active dot carries a progress bar synced to autoplay.
- Theme and language selectors drop the selected-option shadow, and the About section uses a calmer brand tint that balances in dark mode.

### Fixed
- The model configuration editor refreshes the limits lookup when the model ID changes: hand-typed values are never overwritten, saved limits give way only when a lookup succeeds for the new ID, and a fruitless lookup keeps the saved values.
- New installations show Pi instead of OpenClaw among the default visible agents.

## [0.4.7] — 2026-11-08

### Changed
- Skill updates bind their version baseline to the downloaded archive's own commit instead of the branch's later state, recheck the remote folder hash immediately before replacing files, and keep the original directory until the metadata write succeeds — a failed update restores the original files.
- Skills installed before version tracking keep their unknown version and report a missing-baseline issue instead of being silently matched to today's remote state; an explicit update from the skill detail establishes a baseline.
- Clearing the download cache only removes completed archives: in-flight downloads, links and unknown files are preserved, and cleanup failures are reported with their paths instead of silently ignored.
- Plugin visibility switches show the chosen state immediately while saving, restore the previous value when the save fails, and keep the saved value when a later scan fails.
- Local skill cards use a slightly narrower minimum width (233px), fitting three columns at smaller window sizes.
- Dependencies refreshed across the frontend, CLI and Rust crates, including i18next 27, react-i18next 18 and rusqlite 0.41.

## [0.4.6] — 2026-11-08

### Changed
- Merging duplicate skills now verifies live ownership, content and link structure before moving anything, stages same-filesystem backups of the originals and existing cross-agent links, and commits the stores only after every save succeeds. A failed merge restores the originals, links and metadata instead of leaving the merge half-applied.
- External import registration rejects duplicate sources and colliding link names before writing anything, and a failed import restores the previous registry while preserving pre-existing links and original import timestamps.
- Archiving and restoring run through a guarded lifecycle service: restore resolves the physical source explicitly and keeps the original files untouched when it rejects unsupported records — external or plugin-owned items, and agent archives whose recorded home no longer exists.
- The CLI archive path follows the same provenance rules: only store-managed skills update the agent lock, and unsupported cases are rejected without moving files.
- Main-file and companion-file editing now share one draft implementation, so unsaved-change prompts and revert handling behave the same across the file views.
- Skill card titles use a slightly softer text color.

### Fixed
- Re-importing the same external skill through a changed parent directory no longer removes the agent links it just recreated.
- Refresh and update operations report cache-refresh failures instead of succeeding silently; background file changes wait for running refreshes and fall back to a full rebuild when an incremental update fails.
- A failed cache save no longer leaves the in-memory cache diverging from disk: incremental batch commits restore the previous snapshot.
- Skill scans agree on identity, origin and legacy lock metadata for nested skills regardless of which scan path found them.
- CLI consistency no longer reports external imports as conflicts or mismatches, and treats same-name copies as identical only when every copy has a verified matching content hash — unavailable hashes fall back to a conservative conflict.

## [0.4.5] — 2026-11-07

### Added
- The Discover page recommends popular and 24-hour trending skills from skills.sh. Community cards identify their source and metric period, sketch weekly install trends, and open a live preview that installs through the existing agent-selection flow. Saved catalog results remain browsable when the upstream request fails.

### Changed
- Cached translations are reused across providers, models and output settings. Switching models keeps previously translated content readable, and a failed retranslation preserves the last successful text instead of losing it.
- The installation dialog uses checkboxes with a select-all control instead of agent switches.
- Loading skeletons on the local and Discover pages match the real card layout, fill three rows, and hand over to content with a soft highlight; the skill preview shows a realistic skeleton and a compact install bar with a thin progress line.

### Fixed
- The skill preview keeps its install footer visible while installation status loads.

## [0.4.4] — 2026-11-07

### Added
- Repository loading continues in the background across page navigation. A header task menu tracks progress with retry and dismissal, keeps per-repository skill selections, and returns directly to the prepared skill list.
- Translated descriptions appear in the live preview as soon as the description stream completes, without waiting for the document body.
- The Markdown reader renders emphasis and strikethrough correctly around Chinese, Japanese and Korean punctuation.
- Relative links and heading anchors navigate inside the skill reader, revealing the target file in the file tree; repository README links open the matching GitHub page in the browser.

### Changed
- Settings, skill creation and the Discover page load on first navigation, reducing the JavaScript parsed at startup.
- Discovery repository details show metadata and the skill list without requesting a README, and full-page skeletons fill the default window while loading.
- The local toolbar stays on one line with agent names fading when space is tight, and agent tab widths stay stable when space allows.
- Local skill cards use a slightly narrower minimum width, fitting more columns at the default window size.

### Fixed
- skills.sh discovery retains repositories with dotted names such as `citypaul/.dotfiles` while still excluding domain-based sources.
- Interrupted repository ZIP downloads no longer leave partial temporary files behind on errors or cancellation.

## [0.4.3] — 2026-11-06

### Added
- Translation progress appears as a subtle overlay below the document toolbar, keeping the original readable while waiting for output. Icon-only stop and retry actions sit beside the translation button.

### Changed
- Model setup uses one sidebar configuration page with inline provider renaming, a deletion menu and automatic saving. First setup and adding a service share a standalone provider picker; the editor no longer shows a persistent unsaved-changes message.
- Provider presets are OpenAI, DeepSeek, Volcengine and custom. Existing connections to other services remain available.

### Fixed
- Recently used skills follow the Agent selected in Usage Habits. The tray offers a direct usage link, and usage reads share cached scans, retain that Agent's previous data on failure and support retry without mixing results after a switch.
- Compatible gateways returning unsigned thinking blocks no longer fail connection tests when the response structure and completion state are valid.
- Volcengine Coding Plan GLM-5.3-Flash translations over OpenAI Chat Completions explicitly use light reasoning instead of the service default. Known fixed-thinking models show thinking as on with a disabled switch, rather than appearing off.
- Translation failures show concise localized reasons, including quota exhaustion, request limits, authentication failures and timeouts. Background task notifications retain their skill context without inserting document banners or exposing upstream errors.
- Model configuration lookup waits for input-method composition and ignores whitespace-only model ID changes, preserving matched and manually entered limits.
- The Local page's content scrollbar aligns with the right edge.

## [0.4.2] — 2026-11-05

### Changed
- Manually started translations continue when navigating away. Returning to the same document and model configuration restores the session's progress, result, and original/translation selection without another request.
- Translation reconstructs frontmatter through YAML parsing and serialization, preserving name and other field values while translating description. Translated YAML formatting may change; original Skill files remain untouched.

### Fixed
- Final translation events are no longer discarded when the Tauri command returns before streamed events arrive. Automatic repair keeps the current translation visible and its progress toast remains until the task settles.
- Incomplete, duplicate, or out-of-order description markers no longer panic during streaming previews.
- Code fences respect blockquote depth, and frontmatter with a UTF-8 BOM or leading whitespace remains protected. Model prefaces before frontmatter are rejected instead of cached as successful translations with missing metadata tables.
- Document-protection fixes invalidate older translation caches; translations can be regenerated manually.

## [0.4.1] — 2026-11-05

### Added
- Skill usage statistics now include ZCode and DeepSeek Harness, with Codex selected by default. Exported usage screenshots include a GitHub repository signature.
- Model editing offers a thinking switch for supported endpoint/model combinations, with thinking disabled by default for translation and a warning that enabling it slows translation down.

### Changed
- Existing model provider edits save automatically, and model metadata resolution handles gateway and manufacturer fallbacks.

### Fixed
- Translation accepts legitimate inline marker reordering and repairs damaged regions using intact marker groups, avoiding duplicate markers when a targeted repair is spliced into the document.
- LLM requests follow each protocol’s endpoint conventions and classify stream failures consistently.
- Usage collectors handle Codex format changes. Screenshot footers stay on one line, while repository branding appears only in exported screenshots.
- Model ID editing places the caret at the end, and skill editor caret sizing is corrected.
- Editing a model ID no longer discards the stored thinking choice when the ID returns to the saved value.

## [0.4.0] — 2026-11-04

### Added
- Skill content translation. Settings → AI configures reusable model services (OpenAI, Anthropic, DeepSeek, Moonshot, ZCode, or a custom endpoint over one of three protocols), and the skill document toolbar translates Markdown files into nine supported languages. Translations stream into the reading view, are cached per document/configuration pair, and a "Prefer translations" switch shows an existing cached translation automatically when a document is opened. Each model row offers a connection test that sends one minimal request with the current draft credentials and reports latency or a safe failure reason; a "去配置" entry routes an empty model list into configuration without leaving the dialog.
- Damaged translations are now repaired instead of discarded. Intact protection markers anchor the damaged regions, only the affected source fragments are re-translated in one targeted request, and the spliced result is re-validated as a whole before caching. A visible toast announces the repair round; fragments larger than 4 KB are subdivided at paragraph boundaries so the re-translation stays focused. Protection markers themselves were shortened from a 64-character source hash to a short deterministic suffix, which already lets long, code-heavy documents pass the fidelity check far more often.
- GitHub tokens and model API keys are now viewable and editable in place. The dialogs load the real saved value through dedicated commands, present it in a password field with an eye toggle, and emptying the field and saving removes the credential; unchanged values keep saving disabled, and loading failures keep editing disabled.
- Skill creation is a single document-style page: name, description and body flow in one continuous writing area with auto-growing fields, uniform page width and no per-field boxes; multiline descriptions serialize into valid frontmatter, and creation keeps the existing validation and IPC. The Imports category gains a matching primary "Manage imports" entry that reuses the existing import dialog.

### Changed
- The app icon adopts the macOS 824-icon grid and fills in the missing icns sizes.
- Text inputs, search fields and settings dropdowns keep a static border on focus instead of tinting or ringing it.

### Fixed
- Translation shows a spinner in the content area until the first translated section arrives, instead of flashing the skill's "no content" empty state.
- With "Prefer translations" enabled, opening a document no longer flashes the original before swapping to the cached translation: the cache lookup holds the loading state and a hit renders the translation as the first frame.
- Credential inputs become focusable and editable once their asynchronous load completes, instead of staying disabled behind a race with the dialog's autofocus.

## [0.3.61] — 2026-11-02

### Added
- Settings → Advanced has a "Hide to menu bar when closed" switch, off by default. With it on, closing the main window hides it instead of quitting, so the tray's Common Commands and Recently Used keep working, and the window returns from the tray's "Open main window" or the macOS Dock icon. Real exits still ask for confirmation when a batch or selected update is running, and turning the switch off restores quit-on-close. The copy says hiding rather than minimizing, because a hidden window leaves no taskbar or Dock entry.

### Fixed
- The Chinese UI no longer translates the repos group's "Unassigned" row. That row sits among GitHub repository identifiers, which are never localized, so a translated word broke the column it belongs to. The English value stays in `zh.json` as an explicit key, so a translation audit can tell a deliberate value from an omission.

## [0.3.60] — 2026-10-31

### Added
- Skill Companion's common commands can now be transferred between devices through the clipboard. Export writes a versioned JSON envelope without local ids; import validates the envelope, skips whitespace-normalized duplicates (within the import and against the saved list), and appends new entries with fresh ids. Export is disabled for an empty list.

### Changed
- Removing a local import now asks for confirmation and states that only its managed agent links and registry entry are deleted; the original folder is untouched.

### Fixed
- Removing a skill whose cached home no longer contains `SKILL.md` no longer recursively deletes that path. A stale cache entry can therefore not destroy unrelated data that replaced the skill directory.

## [0.3.59] — 2026-10-25

### Fixed
- Scans no longer delete dangling symlinks the app did not create. Only links whose target lies inside the SSOT store or a known agent home directory are cleaned up; foreign dangling links (to dotfiles repos, unmounted volumes, or other tools' targets) are left in place, since scan-time deletion of a user link is irreversible. A directory planted as a symlink at the SSOT location is now reported as unattributable instead of panicking mid-command.
- Tray navigation now closes an open skill detail first, with the unsaved-draft confirmation when drafts exist, so the requested view is no longer hidden behind the detail overlay. Discarding the drafts applies the pending navigation.
- User-facing feedback strings are now localized in both languages: the render-error boundary, the shared dialog close button, the single-skill update toast, GitHub token failure feedback, and the native exit dialog labels (which read from the i18n files and are pinned by a test).
- The CLI now persists protocol state the way the desktop does: state writes flush to disk before the atomic rename, lifecycle recovery journals are written 0600 because they can restore bytes holding the GitHub token, empty state files read as absent, a literal `null` state file fails with a clean error, and archive IDs use the desktop's 16-character digest so the same skill archives to the same ID under either runtime.
- External imports dedupe by canonical path, so re-importing a registered folder through a symlinked parent reuses the original import and its import date instead of creating a duplicate.
- The CLI's web UI queues concurrent API calls through one lease instead of letting them reject each other, and its static handler rejects only exact `..` escape segments rather than any name starting with two dots.
- The CLI's cache content hash now matches the desktop byte-for-byte on each platform: paths sort component-wise in code-point order, and a tree deeper than 20 levels voids the whole hash instead of producing a partial digest. Both runtimes assert against a pinned fixture vector in `fixtures/local-protocol/`.

## [0.3.58] — 2026-10-23

### Added
- Skills installed by coding-agent plugins now appear as read-only entries in a dedicated Plugins category on the Local page, labeled with the source path they were found at. That includes Claude Code's marketplace clones and plugin caches. Discovery uses one generic rule for every registered agent rather than a vendor layout: a bounded walk of the agent's home directory that skips junk directories and other skill roots, keeping the newest copy when a name repeats. Plugin skills are excluded from same-name conflict, duplicate and install-preflight checks, and the backend refuses edit, save, link, archive, removal and update writes on them. (#8)
- A "Show plugin skills" switch under Settings → Skill maintenance controls that walk. It is off by default, and switching it off retracts every plugin entry immediately.
- Updates now protect local edits: `skillFolderHash` stores a real content baseline. That baseline is a SHA-256 over the installed folder's regular files, ordered by relative path, skipping symlinks and `.DS_Store`/`Thumbs.db`. A skill that no longer matches its baseline is marked "Modified locally"; a single update asks before overwriting it, and a batch update skips it and lists it in the completion summary so it can be updated on its own. Locks with no usable baseline keep updating without a warning and gain a baseline on the next successful write. This includes locks holding the legacy 40-character commit SHA.

### Changed
- The non-SSOT visibility preference is now "Show non-SSOT skills" instead of "Hide non-SSOT skills", and lives with plugin discovery under a "Skill maintenance" group. Existing users keep their effective choice: the legacy key is read as a fallback and is never rewritten or migrated.
- The Local sidebar's "My Skills" category is now "Mine" ("我的" in Chinese), alongside the new Plugins category.
- Recommended repositories replace `addyosmani/agent-skills` with `hugohe3/ppt-master`.
- Desktop dependencies were refreshed to their latest stable releases, and the Rust minimum version is now 1.90.

### Fixed
- An edit saved while an update was downloading is no longer overwritten: drift is checked again immediately before the content is replaced, and unfinished updates stay available instead of showing as complete.
- A `.DS_Store` or `Thumbs.db` written by a file browser no longer marks an installed skill as locally modified.
- A lock whose `skillFolderHash` holds a legacy commit SHA or any other non-conforming value is treated as an unknown baseline rather than as local drift.
- Clicking the update manager's force control no longer leaks the click into the overwrite flag.
- Plugin skills no longer offer edit, save or link controls, no longer appear twice when one name exists in several plugin trees, no longer occupy a slot in the link matrix, and disappear at once when discovery is switched off.

## [0.3.57] — 2026-10-22

### Changed
- The public landing page is now an independently built Astro site: static English at `/skill-zoo/`, Chinese at `/skill-zoo/zh/`, with the existing `?lang=zh|en` links, screenshots and release downloads preserved. GitHub Actions builds and deploys it independently of the desktop and CLI builds.
- The recommended-repositories list replaces `taste-skill` with `anatomy` (interactive isometric SVG illustrations).
- The website's Real-time FS Sync card now uses a dedicated hand-drawn sync-loop icon instead of the shared refresh glyph.

### Fixed
- Saving a verified GitHub token now refreshes active repository metadata, README and repository-search reads, and marks inactive ones stale for their next use. Valid disk caches remain reusable, failed saves leave queries untouched, and saving never starts an install or update write.
- GitHub API read failures now distinguish invalid credentials, anonymous or authenticated quota exhaustion, permission failures, missing repositories and transport errors, with actionable English/Chinese guidance and the quota retry time. Errors without a dedicated code keep their backend detail, and token setup guidance is no longer shown for authenticated quota exhaustion.
- A README recovered from a cached ZIP is persisted as stale instead of gaining a fresh seven-day cache lifetime, so saving a token retries GitHub while the fallback content remains available offline.
- Adding a common command now scrolls its editor into view and focuses it, so a long list no longer hides the new textarea below the fold.
- A metadata refresh can no longer overwrite a star or archive change written while it was reading disk, and batch deletion now applies and saves its metadata changes in one locked step.
- A late save no longer clears a newer draft: save confirmation and auxiliary drafts are bound to the editing session and skill identity, and undoing back to the saved text clears the draft.
- Merging duplicate skills refuses sources that contain symbolic links or junctions instead of silently dropping the links, and removes a destination it created when the merge fails.
- Reinstalling or updating an existing skill preserves lock fields the desktop does not recognize, so values written by newer producers survive an older writer.

## [0.3.56] — 2026-10-21

### Changed
- User metadata is keyed by installation directory instead of provenance, so stars and "my skills" survive a skill's source changing; legacy `repo:` keys are migrated on first load.
- The recommended-repositories list replaces `agentbay-ai/agentbay-skills` with `HKUSTDial/Supervisor-Skills` (research workflow from idea evaluation to rebuttal).
- The branch map now matches the repository: `main` is the development line, and the 0.3.56 compatibility branches are reference-only.

### Fixed
- Importing an external skill no longer overwrites an existing directory or a link pointing elsewhere: every target is preflighted and partial links roll back, `doctor fix` replaces only paths verified as symlinks, and collision errors now say how to proceed.
- Merging duplicate skills verifies every source and the destination before deleting any original, migrates user marks in one write, and rolls back a partial destination it created; skills containing symlinked files are rejected with a clear reason instead of leaving an "already occupied" directory behind.
- Desktop metadata writers reload disk state under the shared lease, so a mark committed by the CLI during a session is no longer overwritten by an older snapshot; cache refreshes reload metadata before rendering.
- Saving a skill confirms only the submitted revision: text typed while the save is in flight stays an unsaved draft. Auxiliary file drafts are kept per file and gate switching, closing and archiving.
- A late app-update check can no longer regress a finished download; the collapsed file sidebar is `inert` and returns focus to its toggle.
- Lock read-modify-write preserves unknown optional fields, so data written by newer producers survives older writers.
- The website's download links fall back to the releases list when no version is known instead of fabricating a `v0.0.0` asset URL.

## [0.3.55] — 2026-10-18

### Changed
- The GitHub API access token dialog is replace-only: a saved token is never redisplayed, only replaced, and it is verified live without the secret crossing the app's Tauri bridge.
- GitHub credentials are now written owner-only (0600) and filtered out of general settings reads and updates, so the token is no longer reachable through the settings surface. A blank legacy token is never sent to GitHub.
- The token lives under a section titled "Advanced features", placed below Skill Companion, with a connection icon.

### Fixed
- A saved GitHub token no longer leaks into general settings payloads; the app exposes only the saved and verification state until the user replaces it.

## [0.3.54] — 2026-10-15

### Added
- GitHub API access tokens can now be configured in Settings → GitHub Connection. A fine-grained public-repo token (no permissions required) is verified against GitHub's rate-limit endpoint before saving and raises the API quota from the anonymous 60 requests/hour to 5,000, so checking updates across many repositories no longer stops at the anonymous limit. Rate-limited update items now open the token dialog directly from the update manager, and the connection row shows the token's expiry, turning amber within seven days of expiring. (#7)
- Skill updates now continue in the background after the update manager is closed with X, Escape or an outside click, and a completion summary appears when they finish. While updates are running, closing the window or quitting from the tray asks for confirmation first; restarting for an app update and macOS Cmd+Q/Dock quit remain unguarded, a platform limitation of the current window library.

### Changed
- The GitHub connection row now derives its status line from live state instead of showing a static description. The status reflects anonymous quota, a configured token, freshly verified quota, or an expired token.

### Fixed
- An expired saved token no longer breaks GitHub reads with misleading "Repository or branch could not be found" failures: requests fall back to the anonymous quota until the token is replaced, matching what the connection row already said. Tokens without a recorded expiry are still sent, so revoked credentials keep failing loudly. Token and expiry now persist in a single write, so a failed save leaves the previous credentials untouched.
- Writing now returns a friendly "try again when it finishes" message in both languages instead of a raw internal error whenever another operation holds the local lease, for example removing a skill while updates run.

## [0.3.53] — 2026-10-14

### Added
- Skill info and audit popovers now animate in with a 140ms fade and a 3px rise, and install and save actions get press feedback. The desktop respects the OS "reduce motion" preference and observes it live: the banner carousel stops autoplaying and animated surfaces render their final state the moment the preference flips on mid-session, while shared Radix menus, dialogs and tooltips degrade via `motion-reduce:animate-none`.

### Fixed
- SKILL.md files saved with a leading UTF-8 BOM now parse correctly. Such BOMs are common in files written by Windows editors. The BOM is stripped before frontmatter extraction instead of silently breaking it, so a skill's name and description no longer disappear for such files.
- Downloaded repository archives are now scale-validated before extraction on every path that unpacks them: a decompressed-to-compressed ratio above 4x (with a 1 GiB floor so legitimate media-heavy archives still pass) or more than 100,000 entries is rejected as a decompression bomb. The Discover page previously extracted with only the download-size check, leaving the bomb vector reachable from there; it now applies the same guards as the install pipeline.

## [0.3.52] — 2026-10-13

### Fixed
- Opening a directory from the app on macOS now brings forward only the Finder window showing that directory and selects it in its parent, instead of activating Finder and pulling every open Finder window to the front. This covers a skill folder, an agent's skills directory, and the ZIP cache. Directories opened from the skill file tree take the same path, so all directory opening behaves consistently.

## [0.3.51] — 2026-10-11

### Added
- Custom coding agents can be registered, renamed, repointed and removed from Settings → Manage Coding Agents. Registrations live in a desktop-owned registry (`~/.skill-zoo/agents.json`, schema version 1) with stable UUID identities, and flow through the same install, link, archive and usage paths as the shipped built-ins. Lifecycle changes commit atomically through a recoverable journal, and a cross-process lease keeps the desktop app and the CLI from racing on local state.
- The add form derives the agent name from the chosen directory (last path segment, skipping a conventional `skills` leaf); a name edited by hand is never overwritten by later directory changes. In the manager list, the custom agent's label is itself the edit control, so built-in and custom rows keep the same layout.
- Registration checks real directory identity and overlap with existing agent roots, the SSOT store and Skill Zoo storage before saving; missing directories require explicit creation consent, and failed saves retain the draft with a field-level error.

### Changed
- Compatibility for existing users: with no `agents.json` present, behavior is unchanged (built-ins only). A shipped built-in whose directory collides with a custom registration is suppressed while the custom one stays active; equal names at disjoint directories coexist. Dormant visibility preferences survive and respect the 7-agent cap on reactivation. This introduces the versioned local protocol file `agents.json`; the CLI conforms to the desktop-owned schema.
- If `agents.json` is unreadable (corrupt, hand-edited, or written by a newer version), the app now starts with built-in agents and logs the parse error instead of failing to launch; saves refuse to overwrite the broken file and later registry changes surface the parse error.

### Fixed
- Unreadable subdirectories no longer block agent removal or path changes; they are skipped, matching the skill scanner's behavior.
- The local mutation lease sets `SO_REUSEADDR` on its loopback listener, so a fast release-and-reacquire (app restart, or the CLI following the desktop) no longer fails while the kernel keeps the closed port in a linger state. An actively held lease still fails the bind, preserving cross-process exclusivity.
- Badge row images in rendered markdown prose align correctly.

## [0.3.50] — 2026-10-09

### Fixed
- Coding agents can be toggled off again when the saved preference already exceeds the 7-agent visibility cap, for example 9 visible agents saved before the cap was introduced. The cap now only rejects updates that would grow past it, so over-cap states can be reduced one toggle at a time instead of failing every save with "Coding Agent 设置保存失败". (#10)

## [0.3.49] — 2026-10-02

### Changed
- Linux packages are built on Ubuntu 22.04 for compatibility with older glibc versions.

### Fixed
- Linux AppImages now make the bundled launcher executable for all users, fixing a startup `Permission denied` error.

## [0.3.48] — 2026-09-23

### Changed
- macOS 13.3 is now the minimum supported version, enforced as `bundle.macOS.minimumSystemVersion`. This matches the browser floor the toolchain already targets because macOS's WKWebView engine is tied to the OS version. That floor is Vite 8's default `safari16.4` build target and Tailwind v4's Safari 16.4 baseline. Systems below 13.3 can no longer launch the app.
- The frontend, CLI and Vite-config TypeScript projects now enable `noUncheckedIndexedAccess` and `verbatimModuleSyntax`, so unchecked index access and ambiguous type/value imports fail at compile time instead of at runtime. No user-visible behavior change.

### Fixed
- Hiding a coding agent no longer fails when its skill links cannot be removed. The visibility preference is now persisted first and is the only hard failure; link cleanup is best-effort. Any app-owned links that were moved are restored, and a concise notice reports that some skill links could not be cleaned up. (#10)
- Hiding an agent no longer removes skill links the app does not own. Cleanup is scoped to links pointing at the SSOT store or a known skill home, so links an agent manages itself (for example OpenClaw's `~/.openclaw/skills`) are left in place.

## [0.3.47] — 2026-09-18

### Changed
- The recommended-repositories list replaces `alirezarezvani/claude-skills` with `GoogleChrome/modern-web-guidance` (modern web platform guidance for coding agents).
- Frontend toolchain refresh: TypeScript 7, Vitest 5, jsdom 30, `@testing-library/jest-dom` 7, plus in-range bumps for React, Vite, Tailwind CSS, Radix UI and the rest. Every declared dependency now sits on its latest stable release.
- Rust dependencies brought up to date: serde, futures, thiserror, notify 8, rusqlite 0.40 and base64 0.23. `dirs` stays on 6.x because tauri itself requires `dirs ^6`.
- `rust-version` in `src-tauri/Cargo.toml` corrected from 1.85.0 to 1.88.0, the floor the dependency graph actually requires.

### Fixed
- The skill-detail file-tree sidebar animates again. Its transition targeted `transform` while Tailwind v4 compiles the slide to the `translate` property, and the width container snapped to zero in the same frame so collapsing was invisible.
- The collapsed Repos section no longer leaves invisible rows focusable or hides entries past an arbitrary height cap; collapsed entries are removed from the document and the toggle reports `aria-expanded`.
- Follow-the-system theme now applies on every view, not only while Settings is open, and no longer reverts an explicit light/dark choice.
- The theme switch no longer shows the previous palette during its view transition.
- The Enter key that confirms a Chinese IME candidate no longer navigates away from the repo search.
- Input fields keep a visible keyboard focus indicator that meets the 3:1 contrast floor; row and select-all checkboxes gained accessible names.

## [0.3.46] — 2026-08-18

### Added
- ZCode (the `zcode` desktop client and its bundled CLI) is registered as a supported agent. Skills live at `~/.zcode/skills/` as `SKILL.md` folders in the same format as Claude Code, so registration alone wires it into discovery, install, symlinks, the watcher, and all frontend surfaces. It is hidden by default, and usage tracking is deferred until ZCode's session-log format is known. ZCode also reads the shared `~/.agents/skills` store natively, so SSOT-installed skills are available to it without extra links.
- The CLI agent registry (`packages/cli/src/protocol/agents.ts`) mirrors the new ZCode entry.

## [0.3.45] — 2026-08-14

### Fixed
- SSOT and agent-directory scans now skip the app's own temporary and backup directories (`.name.install.*`, `.name.update.*`, `.name.backup.*`), so a crashed or failed install/update no longer leaves a hidden "ghost skill" behind. Dot-prefixed namespaces such as `.system` remain real skills and are still discovered.
- Installing or updating a skill from a repository no longer follows directory symlinks, and file symlinks are resolved relative to the link's own directory rather than the process working directory, with a recursion-depth cap. A skill archive can no longer pull arbitrary host files into the skill store.
- Concurrent downloads of the same repository now write to unique temporary files, so two simultaneous downloads can no longer truncate each other and corrupt the cached zip.
- Archiving or restoring a skill no longer freezes the whole app when the cache or metadata save fails because the store lock is released before rollback re-acquires it.
- File-content and image-content queries are now scoped by skill id, so two skills with the same-named file no longer share a cache entry (and saving one no longer wipes the other's); updating all skills now invalidates content caches immediately.

## [0.3.44] — 2026-08-13

### Added
- DeepSeek Harness (the `dsh` CLI) is registered as a supported agent. Skills live at `~/.dsh/skills/` as `SKILL.md` folders in the same format as Claude Code, so registration alone wires it into discovery, install, symlinks, the watcher, and all frontend surfaces. It is hidden by default, and usage tracking is deferred until DeepSeek Harness's session-log format is known. DeepSeek Harness also reads the shared `~/.agents/skills` store natively, so SSOT-installed skills are available to it without extra links.
- The CLI agent registry (`packages/cli/src/protocol/agents.ts`) mirrors the new DeepSeek Harness entry.

### Changed
- The recommended-repositories list replaces `multica-ai/andrej-karpathy-skills` with `Fission-AI/OpenSpec` (spec-driven development for AI coding assistants).

## [0.3.43] — 2026-08-04

### Added
- Moonshot's Kimi Code (the `kimi-code` CLI) is registered as a supported agent. Skills live at `~/.kimi-code/skills/` as `SKILL.md` folders in the same format as Claude Code, so registration alone wires it into discovery, install, symlinks, the watcher, and all frontend surfaces. It is hidden by default, and usage tracking is deferred until Kimi Code's session-log format is known.
- The CLI agent registry (`packages/cli/src/protocol/agents.ts`) now mirrors the desktop list, adding Grok Build, Pi, and Kimi Code.

## [0.3.42] — 2026-08-04

### Added
- Pi (the `pi` coding agent) is registered as a supported agent. Skills live at `~/.pi/agent/skills/` as `SKILL.md` folders in the same format as Claude Code, so registration alone wires it into discovery, install, symlinks, the watcher, and all frontend surfaces. It is hidden by default, and usage tracking is deferred until Pi's session-log format is known.

## [0.3.41] — 2026-07-31

### Added
- xAI's Grok Build (the `grok` CLI) is registered as a supported agent. Skills live at `~/.grok/skills/` as `SKILL.md` folders in the same format as Claude Code, so registration alone wires it into discovery, install, symlinks, the watcher, and all frontend surfaces. It is hidden by default, and usage tracking is deferred until Grok's session-log format is known.

### Changed
- The usage collector now streams session logs line-by-line instead of reading each file fully into memory, bounding peak memory to one line plus accumulated events, which matters for heavy users with multi-tens-of-megabyte JSONL logs. As part of this, an invalid-UTF-8 line is now skipped rather than causing the whole file to be dropped.
- The tray companion menu now always shows the "Add new item" action (previously it appeared only when the companion list was empty), placed above the disabled copy hint. "Add common command" is relabeled to "Add new item" (EN/ZH) to match the broader use.

## [0.3.40] — 2026-07-17

### Fixed
- Symlinked directories inside a fetched repository are now skipped during skill discovery, so a skill reachable through more than one path (for example an `.agents/skills` symlink pointing back at the repo's own `skills` directory) is no longer listed twice.

## [0.3.39] — 2026-07-17

### Fixed
- Repositories with a valid root `SKILL.md` (containing both `name` and `description` frontmatter) are now consistently treated as single-skill sources. Nested skills in such repos are no longer surfaced, and the install directory is normalized to a filesystem-safe name derived from the skill frontmatter.
- Invalid UTF-8 in root `SKILL.md` metadata no longer causes inconsistent behavior. It is now handled uniformly across preview, discovery, and install paths.
- Install and update selectors now correctly match root skills by lock path, including legacy installations made before root-skill normalization.

## [0.3.38] — 2026-07-15

### Fixed
- Skill state changes are now failure-atomic for linking, unlinking, installing, and removing skills. If a step fails partway, the operation rolls back instead of leaving partially-applied state.
- Removing an external import now persists the import-record removal before cleaning up agent links, so a failed link cleanup can no longer leave a dangling import entry.
- Dropping a skill onto an agent it is already linked to no longer fires a redundant notification.

### Changed
- Removed dead code and hardened skill operations across the skill and settings services.

## [0.3.37] — 2026-07-13

### Fixed
- Radix scroll areas no longer show both native and custom scrollbars on Windows, while preserving the existing macOS behavior.

## [0.3.36] — 2026-07-13

### Changed
- Skill drag-and-drop is re-enabled on Windows, where it had been disabled since 0.3.34 due to unreliable drag preview and link behavior in packaged builds.

### Fixed
- The drag-link success toast now appears in packaged/release builds. The Sonner toaster stylesheet was not loaded, so the toast rendered invisibly.

## [0.3.35] — 2026-07-12

### Fixed
- Skill drag-and-drop feedback is restored in packaged macOS builds, where the Tauri WebView was not reliably applying dnd-kit's runtime-injected drag-preview stylesheet.

## [0.3.34] — 2026-07-12

### Fixed
- Skill drag and drop is now disabled on Windows, where the drag preview and link flow were unreliable in packaged builds.

## [0.3.33] — 2026-07-12

### Fixed
- Skill drag link toast now clears any stale drag feedback layer state before showing, preventing the toast from being skipped when a previous drag interaction left lingering state.

## [0.3.32] — 2026-07-12

### Fixed
- Skill drag link success toast now waits for the agent link confirmation before appearing, preventing the toast from being suppressed when the linked state resolves after the drag animation completes.

## [0.3.31] — 2026-07-12

### Fixed
- Skill drag link success toast now waits for drag feedback to resolve before appearing, preventing a race where the toast could show before the card position settled.

## [0.3.30] — 2026-07-12

### Changed
- Skill drag-and-drop overlay extracted to a dedicated `SkillDndLayer` component, decoupled from the installed skills layout.

### Fixed
- Skill drag link success toast now appears after drag source cleanup, eliminating a visual flicker between the toast and the re-rendered card.

## [0.3.29] — 2026-07-12

### Changed
- Release automation now validates version metadata and required platform artifacts before publishing, and updates Homebrew only after the GitHub Release exists.

### Fixed
- Skill drag previews in packaged Windows and macOS apps now follow the pointer without showing an original-card-sized overlay mask.

## [0.3.28] — 2026-07-12

### Fixed
- Skill drag previews now follow the pointer in packaged Windows and macOS apps instead of remaining in the top-left corner.

## [0.3.27] — 2026-07-11

### Fixed
- Startup theme color flash on app launch.
- Skill drag preview misalignment on Windows.

## [0.3.26] — 2026-07-11

### Changed
- Skill file access centralized through `ManagedSkill`, so file paths are now relative to the skill root with path-traversal prevention, replacing absolute-path-based commands with safer `skillId` + `relativePath` alternatives.

### Fixed
- Startup theme flicker on app launch.
- Infinite re-renders caused by unstable default values in hooks.
- Wrench icon color now consistent with other icons in Skill Maintenance settings.

## [0.3.25] — 2026-07-10

### Added
- Batch unlink action for agent skills that removes multiple skill symlinks from an agent directory at once.
- Guide tray users to common commands when the tray menu is opened.

### Changed
- Consistency target navigation now provides better visual feedback when jumping to issues.
- Agent drag indicators simplified for a cleaner drag-and-drop experience.

### Fixed
- Automatic app update checks are now throttled to avoid excessive network requests.
- Skill cards now fill the full row height in grid view for uniform appearance.

## [0.3.24] — 2026-07-10

### Added
- Drag-and-drop for local skills: drag a skill card to the Star sidebar item to star it, or to an agent tab to create a symlink.

### Fixed
- Install preflight now scopes conflict checks to only the agent directories selected in the install dialog, not all visible agents.

## [0.3.23] — 2026-07-09

### Changed
- Local views and install conflict checks now use a narrower visible scope: only SSOT skills and skills whose home agent is currently visible in Settings. Hidden-agent skills and external imports no longer create conflicts users cannot resolve on the Local page.
- Install preflight only checks visible agent directories, not every known agent directory.
- Discover page and skills.sh search classify conflicts against visible local skills only.
- Archived skills are shown without agent visibility filtering.
- Consistency checks (duplicates, name mismatches) now exclude hidden-agent entity skills and external imports.
- Settings update shortcut label changed from "Update" to "New Version".

### Fixed
- External imports no longer trigger false conflict detection in discover and repository views.
- Repo skills with different source paths but identical install directories now correctly show as conflicts rather than falsely matching as installed.

## [0.3.22] — 2026-07-09

### Added
- External imports are now protected from destructive operations. Delete and overwrite actions treat them as read-only references, preventing accidental data loss.
- Target highlight animation when navigating to consistency issues from skill card badges.

### Fixed
- Skill install dialog controls are now locked while installation is pending, preventing double-clicks from queuing duplicate installs.
- External import symlinks no longer incorrectly target the SSOT store.
- External import links in the SSOT store are properly excluded from duplicate detection.
- Repo skills cache is now invalidated on rescan, ensuring the UI reflects the latest filesystem state after manual refresh.
- SkillHero linked agents now filter by the user's configured visible agent order.
- Consistency check issue counts and sidebar counts are now limited to visible skills only, matching the filtered card view.

## [0.3.21] — 2026-07-09

### Added
- Settings update shortcut that adds a compact update button to the settings header. It appears only when an update is available and scrolls to the update section in one click.
- Update availability caching across app restarts in localStorage, so the shortcut reappears immediately without waiting for a network check.
- Skill usage source breakdown showing which agents contributed to usage statistics.
- Official website link in the system tray menu.

### Changed
- App update flow now has a distinct "available" state. Updates are shown before downloading, giving users visibility into the target version.
- App updater downloads survive section unmount, so navigating away from settings no longer cancels an in-progress download.
- Filter installed skill cards by visible coding agents for consistency with the rest of the app.
- README fallback: when a repo's default branch lacks a README, the app now tries the cached branch zip.
- Improved Chinese error wording and widened docs navigation width.

### Fixed
- Tray menu title truncation now uses Unicode display width, correctly handling CJK characters.
- Skill usage screenshot now captures the inner content wrapper instead of the outer scroll area.
- Test: cast screenshot target through `unknown` to satisfy TypeScript type checks.

## [0.3.20] — 2026-07-08

### Added
- OpenCode skill usage tracking with extensible agent registry. The `skill_usage` collector now uses a registry pattern, so adding a new agent requires only one collector function and one registry entry.
- OpenCode slash-command skill invocations detected from injected SKILL.md text in user messages.
- Codex `$skill-name` prefix invocations detected alongside legacy `exec_command` SKILL.md reads.
- Pre-push git hook to run full CI checks (typecheck, tests, clippy, build) locally before pushing.

### Changed
- Skill usage whitelist broadened to all installed skills regardless of agent association. Previously skills had to be explicitly installed for the selected agent to appear.
- Agent selector in the usage habits dialog now dynamically derived from agent configs instead of hardcoded types.
- MAX_DOWNLOAD_BYTES raised from 500 MB to 5 GB.

## [0.3.19] — 2026-07-08

### Added
- Click inconsistency badges on skill cards to jump directly to the ConsistencyPanel tab with auto-scroll to the target skill.
- Persist the last selected agent in the skill usage dialog across sessions.
- Codex skill usage statistics in the usage habits dialog.

### Changed
- LF line endings enforced across all platforms via `.editorconfig`, `rustfmt.toml`, and `.gitattributes`.
- Upgraded rand crate from 0.8 to 0.10, regex from 1.10 to 1.12, and JavaScript dependencies to latest stable with tray settings menu.
- Project guide consolidated into AGENTS.md as the single entry point.
- Top navigation bar width tightened for better balance across screen sizes.
- Landing page improved with better i18n accessibility and wide-screen layout.
- Added Chinese mirror registry setup documentation.
- Removed CodeMirror 6 from README tech stack.

### Fixed
- Path separators normalized to forward slashes across all platforms for cross-platform consistency (CLI, homePath, display paths, archive tests).
- Windows verbatim path prefix (`\\?\`) stripped from external import display paths.
- HomePath dedup added to cache upsert; silent symlink failures now logged.
- Race condition when loading file tree directory children resolved.
- Skeleton grid increased from 8 to 12 cards for better first-screen coverage on large displays.
- Three bugs from code review: filteredIssuesMap navigation fields, upsert stale-dedup, and verbatim UNC prefix handling.
- CI guard no longer triggered by `rsplit('/')` in comments.
- Replaced `sort_by` with `sort_by_key` to satisfy clippy lint.
- Portable build missing `custom-protocol` feature, causing `ERR_CONNECTION_REFUSED` on startup.

## [0.3.18] — 2026-07-06

### Fixed
- White flash on startup in dark mode by setting the theme before the first paint.

## [0.3.17] — 2026-07-06

### Changed
- Import filter moved between star and my skills in the sidebar for better grouping.

### Fixed
- Lock file read-modify-write operations now use a process-wide mutex to prevent lost updates from concurrent writes.

## [0.3.16] — 2026-07-05

### Added
- Archive support for external imports: archived external import content is read from the source path.
- Import filter in the sidebar below the starred section.
- Import count displayed on the manage tab in the local imports dialog.
- Hint when batch-deleting imported skills in the remove dialog.

### Changed
- Removed the manual rescan skills button from settings.

### Fixed
- Remove dialog no longer shows scary warnings for external imports when deleting only imports.
- External import hints merged into the description text for clearer messaging.
- Resolved contradictory warning display in mixed batch delete scenarios.
- External import symlinks now properly recognized during filesystem scan.
- External imports handled correctly in duplicate group detection.
- Nested if collapsed to satisfy clippy lints.
- Improved font stack for Windows rendering on the docs page.

## [0.3.15] — 2026-07-05

### Added
- External imports: import skills from any local directory as symlinks, with live refresh when source directories change.
- Local imports dialog split into Import and Manage tabs, with manual refresh, clean stale links, select-all, origin labels, and full-path hover tooltips.
- CLI external imports management: `imports`, `imports scan`, `imports add`, `imports remove`, `imports clean` commands, and `--origin external` filter on `list`.
- Supported coding agent showcase section on the landing page.
- Pre-commit hook running format and lint checks.

### Changed
- Windsurf icon updated to the official favicon.
- Landing page reflects 18 supported coding agents.
- i18n label refinements.

### Fixed
- Import layout now uses independent scroll areas per region, preventing overflow.
- Backend error messages are surfaced in the UI instead of a generic fallback.
- Pre-existing symlinks are preserved when an import operation is rolled back.
- Toast feedback added when cleaning stale links.
- Main window now appears after the startup theme is applied, avoiding a flash of unstyled content.
- Only unrecognized errors surfaced in the UI; existing matching errors are no longer overridden.
- Empty candidate panel now shows a placeholder hint instead of being hidden.
- CLI protocol fixture tests compatible with bun test runner.

## [0.3.14] — 2026-07-04

### Changed
- Updated tray template icon.
- Refined skill companion usage labels.
- Polished local skills loading skeleton animation.

### Fixed
- Nested repo skills with duplicate leaf names can now be disambiguated by selecting the full path.
- Skill update button state no longer leaks across skill cards.

## [0.3.13] — 2026-07-04

### Added
- Support for 7 new coding agents, bringing the total to 18. The new agents are Windsurf, CodeBuddy, Qwen Code, Qoder, Kilo, Antigravity, and Qoder CN.
- Skill usage dialog can be saved as a screenshot; usage UI refreshed.
- Skill detail update flow with clearer feedback and agent display.

### Changed
- Docs landing page: rebuilt the product overview as a full-bleed layout, raised the coding-agent count to 18, and improved large-screen scaling.
- Skill update path rewritten with check-then-update semantics and structured errors.
- Minor i18n wording fixes.

### Fixed
- Skill usage screenshot now captures the full scrollable content.
- Aligned skill usage ranking columns and refined the dialog layout.
- Removing a skill now uses an archive-compatible lock key lookup.
- Corrected the calendar-day window in the skill usage period report.
- Removed the SimSun font fallback on Windows in the product page.

### Performance
- Removed unnecessary GPU compositor layers.

## [0.3.12] — 2026-07-03

### Added
- Tray skill companion shortcuts that let users right-click the tray to copy frequently used commands.
- Tray recent skills that automatically surface the last 5 skills used in Claude Code.
- Skill usage habits dialog with daily chart and skill ranking.
- Agent badges are now clickable to open the configure dialog.

### Changed
- Docs landing page: refined layout, typography, and product overview positioning.

### Fixed
- Tray recent skills now copies the skill name without a leading slash prefix.
- Unified badge styles for conflict, mismatch, and duplicate warnings.
- Race conditions in skill companion settings when saving, deleting, or reordering items.

## [0.3.11] — 2026-07-01

### Changed
- GitHub repos now follow the actual default branch instead of assuming `main`. The lock file stores an explicit branch only when specified; missing means "follow default."
- Network errors are now classified with specific diagnostics: DNS lookup failures, connection refused (firewall/proxy), TLS/certificate errors (corporate HTTPS inspection), and timeouts each get distinct error messages instead of a generic "Check your internet connection."
- SSH-style repo URLs (`git@github.com:owner/repo`) are now recognized in the search bar alongside HTTPS URLs and `owner/repo` shorthand.
- Repo info panel metadata errors now show a specific error message with a Retry button, replacing the previous silent gray text.

## [0.3.10] — 2026-06-29

### Added
- Update Manager dialog with per-skill selection, check diagnostics, and update history tab.
- Update history persistence that records each update operation with success/failure tracking.

### Changed
- GitHub URL parsing extracted to a shared module, used consistently across the backend.
- File read errors migrated from plain strings to structured codes for better error handling.
- Product page: enlarged carousel and buttons, refined CTA layout and mobile responsiveness.

### Fixed
- Update check diagnostics now surface per-skill error reasons instead of silently skipping.
- Fresh installs now record an update baseline so update detection works immediately.
- Footer background now matches the CTA gradient; duplicate footer block removed.
- Navigation padding unified; hero font-size scales properly on mobile.
- Edge cases in update history and stale persistence files hardened against data loss.

## [0.3.9] — 2026-06-26

### Fixed
- Bad request error display now surfaces the correct error message.
- Skill update workflow improved with precise path resolution and more robust error handling.

## [0.3.8] — 2026-06-24

### Added
- Linux AppImage and `.deb` build targets in CI pipeline.

### Changed
- Structured error handling unified from backend to frontend.
- CLI bumped to v0.3.1.
- Installation instructions simplified; Linux download instructions added.

### Fixed
- CLI: warn on contested agent links instead of over-repairing them.

## [0.3.7] — 2026-06-22

### Changed
- User-facing "Agent" renamed to "Coding Agent" (中文: "编程工具") across UI, README, and landing page.
- AgentPaths settings section icon changed from amber to indigo.
- Development guide moved from README to `docs/development.md`.
- Removed unused `home-page.webp`.
- CLI package released v0.3.0.
- Discovery page: replaced large repos (hermes-agent, gemini-cli, nuwa-skill) with addyosmani/agent-skills, multica-ai/andrej-karpathy-skills, and alirezarezvani/claude-skills.

## [0.3.6] — 2026-06-21

### Added
- Drag-to-reorder agents in settings page.

### Changed
- Manager dialog closes with standard X button for consistency.
- Manage-agents button made more discoverable.
- Agent row spacing unified in manager dialog.

## [0.3.5] — 2026-06-21

### Added
- WorkBuddy and Qoder CN agent support (default hidden).

### Changed
- Agent manager dialog unified into single drag-to-reorder view with inline visibility toggles.
- Visible agents capped at 7, enforced in both frontend and backend.
- Skill create page: file-tree sidebar hidden, agent selection removed.

### Fixed
- Skill cache app metadata now refreshed after symlink mutations, keeping agent availability in sync.

## [0.3.4] — 2026-06-19

### Changed
- GitHub Actions artifact workflows upgraded to the Node.js 24-compatible v6 actions.

### Fixed
- Large skill detail pages no longer freeze the UI by copying full content into the hidden editor while in overview mode.
- Markdown previews avoid redundant rendering while unrelated detail state changes.
- Dark mode prose body text now matches the foreground color for better readability.

## [0.3.3] — 2026-06-19

### Added
- Skill info popover. Hover the `…` button in the detail header to see repository, source, install/update dates.

### Changed
- Detail page header collapsed from three rows to two. Agent tags moved to the title row and the security audit icon moved into the action button group.
- Security audit supports icon-only display mode with color-coded aggregate status.
- Repository link replaced with inline info popover for cleaner header layout.

### Fixed
- Archive and lock files refuse to write format versions above the supported ceiling.
- Filesystem-derived queries refresh correctly after cache rescan.
- Agent skill link semantics aligned between UI and backend.

## [0.3.2] — 2026-06-12

### Changed
- Discoverable skill install state is now authoritative. Server-side classification (available, installed, conflict) replaces the client-side `installed` boolean.
- Duplicate skill merge requires all entries to have verified matching content hashes.
- `useRepoReadme` hook waits for the repository branch before fetching.
- Repo category matching and sidebar keys are now case-insensitive.
- CLI update path reports per-skill errors instead of silently skipping failed repos.
- Sidebar filter no longer toggles off when clicking the same category.

### Fixed
- Update button no longer shows success indicator before the mutation resolves.
- Clearing download cache no longer leaves the button stuck in loading state on error.
- Cache cleanup only counts bytes for files actually removed.
- App restart failure now surfaces a toast instead of silently failing.
- Updater error message corrected from install to download phase.
- Agent visibility switch disabled during pending mutation to prevent double-clicks.
- Cache rebuild filesystem scan offloaded to blocking thread pool.

## [0.3.1] — 2026-06-05

### Added
- Image preview in the skill file tree supports png, jpg, gif, webp, bmp, svg, avif, ico.
- Image icon and teal color treatment for image files in sidebar.

### Changed
- Skills cache (`skills-cache.json`) entries now include an optional `apps` map with derived agent availability, avoiding filesystem I/O on every read.
- Startup loads persisted skill cache immediately, reconciles with filesystem in background.
- File watcher uses incremental skill rescan for content changes, reducing I/O on external modifications.
- Skill data refreshed through file watcher without requiring a forced rebuild.
- `SkillCache` struct refactored with private fields and HashMap index for O(1) ID lookup.

### Fixed
- CLI test fixture paths now resolve correctly under Vite/Vitest.

## [0.3.0] — 2026-06-05

### Added
- Skill Zoo npm CLI (`npx skill-zoo`) that provides install, scan, status, and archive management from the terminal.
- Lightweight Skill Zoo Web UI (WUI) that provides a browser-based skill management dashboard.
- CLI diagnostics and inspect commands for troubleshooting installed skills.
- CLI doctor command with fix mode and cross-agent consistency checks.
- Pull-to-refresh with resilient caching for repository panel.
- Sidebar skill counts now reflect toolbar search query and agent filter.
- Local protocol documentation and cross-platform test fixtures.

### Changed
- Default app theme now follows system preference instead of forcing dark.
- Archive/restore plan moved from detail pane to modal dialog.
- Security audit repositioned into SkillHero as a compact popover.
- WUI markdown rendering moved to server-side for cleaner client code.
- Repository panel layout and markdown heading styles refined.
- Improved local skill detail navigation performance.
- Split app-release and npm-release into separate agent skills.
- Removed unused vendor chunk splitting config.

### Fixed
- Archive directory watcher now invalidates archived query cache on rescan.
- Pull-to-refresh parameters tuned; prose `<code>` visibility restored in markdown.

## [0.2.9] — 2026-06-03

### Added
- Draggable agent ordering that lets users reorder agents by drag-and-drop.
- Skill archive management UI with archive persistence.

### Changed
- Refined archived skill UI and visual treatment.
- Improved update flow and path validation.
- Split vendor chunks for smaller production bundles.
- Removed unused `@radix-ui/react-select`, `@radix-ui/react-tabs`, and 5 dead files.

### Fixed
- Skill card hover clipping and name font weight.

## [0.2.8] — 2026-06-02

### Fixed
- Hide repo panel when filtered results are empty; auto-navigate back on skill deletion.
- Refined skeleton screens to match real component layouts.

## [0.2.7] — 2026-06-01

### Added
- Repo info side panel with GitHub metadata cache and README preview.
- Responsive 1-2-3-4 column grid layout with auto-hide scrollbar.

### Changed
- Replaced native scrollbars with Radix ScrollArea.
- Toned down consistency badge saturation in dark mode.

### Security
- Added rehype-sanitize after rehype-raw to strip dangerous HTML from README content.

### Fixed
- SafeImg reset failed on src change; README cache now distinguishes 404 from network error.

## [0.2.6] — 2026-05-31

### Added
- Consistency badge visibility toggle with settings dropdown.

### Changed
- Refined dark theme, sidebar UI, scrollbar styling and typography.
- Updated documentation and bumped ZIP download limit to 500MB.
- Applied semantic scrollbar colors for better theme integration.

### Fixed
- Resolved lint errors and formatting issues.

## [0.2.5] — 2026-05-30

### Changed
- Unified directory skip list (`SKIP_DIRS`) across all scanners to match upstream `npx skills` CLI.
- Updated recommended repositories list.
- Improved Chinese wording ("管理器" → "管理工具").

### Fixed
- Resolved relative symlinks and Windows junctions correctly in agent detection and skill linking.
- Distinguished GitHub rate-limit errors from not-found errors in update checks; rate-limit now stops further requests while not-found continues.
- Fixed scrollbar styling not applying in WebKit browsers by moving rules out of `@layer base`.
- Fixed card grid bottom padding to prevent last card from being clipped.
- Removed unnecessary `AnimatePresence` wait mode for smoother view transitions.

## [0.2.4] — 2026-05-27

### Added
- Batch delete skills from the installed skills view.
- Branch field on repository banners.

### Changed
- Improved landing page mobile experience and navigation theme.
- Refactored download and progress system in repository details.
- Fine-grained text selection replaced global context menu blocking.
- Install dialog simplified; sidebar auto-expands on navigation.
- Replaced ComposioHQ banner with mattpocock.

### Fixed
- Download limit raised to 500MB; size errors no longer retry; fixed code block rendering.
- User files protected from being overwritten during skill linking.
- Fixed select-all keyboard shortcut collision.

## [0.2.3] — 2026-05-25

### Changed
- Release flow streamlined to a single commit; CI now auto-merges the Homebrew cask PR with no manual post-release steps.

### Fixed
- Download status label now appears before the website button in the settings bar.

## [0.2.2] — 2026-05-25

### Changed
- Release skill now includes Cargo.lock regeneration and cargo test in prerequisites.
- `.claude` directory added to `.gitignore`.

### Fixed
- version.json is now updated by the release skill instead of CI, avoiding tag-push conflicts.
- cargo fmt path corrected in release skill documentation.

## [0.2.1] — 2026-05-25

### Added
- OpenCode agent support.
- Unsaved changes dialog when switching skills in the editor.
- Official site button in the About section.

### Changed
- Consistency panel hints now have bold labels ("Same name, same content:", "Same name, different content:", "Name mismatch:").
- Update detection only reinstalls when a confirmed SHA difference exists, avoiding unnecessary downloads.
- Repository tree fetches are deduplicated by grouping skills per repo, reducing GitHub API calls.

### Fixed
- Atomic write temp files now preserve the original extension, preventing potential conflicts.

## [0.2.0] — 2026-05-24

### Added
- Download button and install modal for skill marketplace.
- Persistent file sidebar with editable skill files in the skill editor.

### Changed
- Top navigation bar replaces previous header layout.
- All-dark theme: consistent dark palette across every surface.
- Skill update detection uses folder-level SHA via Git Trees API.
- Visual polish: color tweaks, nav refinements, IPC flow animation.

## [0.1.13] — 2026-05-21

### Added
- Apple code signing and notarization for macOS releases.

### Changed
- README updated to reflect signed and notarized macOS app; removed unsigned app workaround.

## [0.1.12] — 2026-05-21

### Changed
- Update section UI refactored into standalone components (`StatusLabel`, `UpdateButton`), error states replaced with toast notifications.
- "Download & Install" button text shortened to "Update Now".

## [0.1.11] — 2026-05-21

### Added
- GitHub button in About section, always visible alongside update check for installer builds.

### Changed
- No-update result shows a toast notification instead of replacing the button with static text.
- Windows installer now the recommended download over portable version in README and release notes.

### Fixed
- Add `app` bundle target so macOS builds generate `.app.tar.gz` updater artifacts.
- Strip `.git` suffix from repo names when parsing GitHub URLs (e.g. `anthropics/skills.git`).

## [0.1.10] — 2026-05-21

### Added
- Skill update checking that compares installed skills against the latest GitHub commits with rate-limit handling.
- Streaming repo ZIP downloads with progress events and 50 MB size limit.
- Download cache management (clear cache, view size, open cache directory) in Settings.
- Software self-update via `tauri-plugin-updater` for macOS DMG and Windows NSIS installer.
- `AppUpdateSection` in Settings, which provides an auto-update flow for installers and a GitHub Releases link for portable builds.

### Changed
- Codex visible by default in agent settings.
- Skill update and update-all now refresh commit SHA after completion.
- Windows portable rebuilds with `--features portable` to skip updater plugin registration.
- CI generates and uploads `latest.json` updater manifest to GitHub Releases.

## [0.1.9] — 2026-05-18

### Fixed
- Add `color-scheme` CSS property so native scrollbars render dark in dark mode instead of white.

## [0.1.8] — 2026-05-18

### Changed
- Update release skill to reflect universal macOS DMG.

### Fixed
- Update optimistic cache types to match RepoSkillsResult.

### Changed
- Merge two macOS DMGs (Intel + Apple Silicon) into one universal binary.
- Soften dark theme colors by raising background/card/border lightness and adding a subtle warm tint.
- Replace repo skills truncation boolean with actual total count, raise cap from 500 to 800.

## [0.1.6] — 2026-05-17

### Changed
- Replace app logo with new design across native icons (PNG/ICO/ICNS) and Settings About panel, with rounded corners matching the previous icon's 23% radius ratio.
- Rewrite docs landing page as bilingual product overview with auto i18n.

### Fixed
- Use openUrl to open external links in system browser.

## [0.1.5] — 2026-05-09

### Added
- Security audit panel from skills.sh, displayed on skill detail pages.
- Batch merge all duplicates button in consistency panel.
- Filesystem watcher that auto-refreshes UI on skill changes.
- Atomic write for cache file persistence to prevent corruption.

### Changed
- Batch merge uses mutateAsync instead of manual promise wrapping.
- Code formatted with cargo fmt and oxfmt across the project.
- Lint config, README, and release checklist updated.

### Fixed
- Open skill folder now uses physical path (homePath) with directory fallback.
- Dialog zoom animation replaced with pure fade for reliability.

## [0.1.4] — 2026-05-08

### Added
- oxlint/oxfmt tooling for lint and format, with CI gates.

### Changed
- Switch from serde_yml to official serde_yaml.
- Harden CI workflow against supply chain and injection risks.
- README improvements: Trust & Security, Contributing, lint/format/test commands.

### Fixed
- RELEASE_BODY.md validation in CI before reading.
- Windows portable resources copied to exe directory instead of resources/ subfolder.

## [0.1.3] — 2026-05-05

### Added
- GitHub Releases button to about section.

### Changed
- Atomic skill install via tmp+rename, sanitize branch names for safe paths.
- Idiomatic Rust cleanups in skill.rs.

### Fixed
- Race condition in BannerCarousel.
- Lock ordering in get_installed_skills.
- Sorting not applied to grid view in InstalledSkills.

## [0.1.2] — 2026-05-04

### Added
- Skill content preview before install.
- Landing page i18n with English and Simplified Chinese support, auto-detected.
- CI release notes auto-fetch depth fix.

### Changed
- Dark mode palette switched from warm brown to neutral gray.
- README and landing page polished.

### Fixed
- ConsistencyPanel bugs.
- Landing page Windows tooltip display.

## [0.1.1] — 2026-05-03

### Added
- Landing page: glassmorphism styling, mobile responsive rewrite, copy button for brew install commands.
- macOS quarantine warning tooltip on download section.
- CI: portable Windows zip artifact, auto-generated release notes, renamed artifacts.
- Developer release guide under `docs/dev`.
- Release skill for agent-guided version publishing.

### Changed
- README and landing page restructured with Homebrew-first install approach.
- README tagline wording and image placement updated.

### Fixed
- CI: `--notes-file` usage to prevent shell from interpreting markdown as commands.
- CI: `git describe` failure in shallow clones, builds now limited to tags.

## [0.1.0] — 2026-05-02

### Initial Release

The first public release of Skill Zoo ships a local desktop GUI for managing AI Agent Skills. Homebrew publishing pipeline included from the start.
