# Architecture Decision Records

This directory is the repository's memory against two agent failure modes:
drifting from long-term decisions while deep in a task, and forgetting settled
choices until they resurface as inconsistencies.

Records here are written in Chinese. Front matter, the four required section
headings (Problem, Decision, Alternatives considered, Consequences), paths,
symbols, and file names stay English: adrkit validate matches those headings
literally, and paths plus identifiers are the joins back to the code. Titles,
descriptions, and prose are Chinese. Do not translate a record back to English,
and do not write a new record's prose in English.

Use this as an agent notebook, not a change log. Preserve important reasons
or constraints that code, tests, and existing documents cannot reliably explain.
Weigh importance, impact breadth, longevity, resistance to becoming stale, and
how hidden the context is. Routine upgrades and visual tweaks usually need no
record. Skipping is valid; notes are candidates, not obligations. Use the
propose/record workflows for the selection questions and examples.

Records follow the lifecycle folders proposed/, implemented/, rejected/, and
archived/. The folders are a context budget as well as a lifecycle:
implemented/ is current authority and is read in full; proposed/ is intent and
is checked; rejected/ is anti-pattern memory and is checked;
archived/ is lowest-value retired history and is not read by default. The four
folders are the whole record inventory: no other folder may sit under adr/ or
inside one of them, and a Markdown record at the adr/ root fails validation
rather than disappearing from the list command.

A proposal is unshipped even when its direction has been settled. Implemented
records describe shipped decisions and receive stable ADR numbers. A rejection
is a durable terminal record of a declined proposal: it is removed only when
another record owns the warning it blocks, never for appearing stale —
rejections are unnumbered, so removing a redundant one cannot reuse a number.
Archived records are retired history, not current authority. They are ordinary
Git-tracked records: adrkit validate checks them like the rest of the
inventory, and Git history shows any later change.

Implemented records may refresh facts they actually claim; changes within a
decision's implementation freedom need no update. Existing records are not
precedent for recording similar edits. A changed recorded choice needs a new
record. Supersede a replaced decision; retire one whose current behavior has
another authoritative owner.

A record earns its reading cost by vetoing work: it must name a future change
it would stop that the code and tests would not stop anyway. A record that
never vetoed a change is bookkeeping: delete it, never archive it.
A record that once guided work and no longer does is archived, not deleted.
Deletion is for records that should never have existed. Deletion always goes
through adrkit delete, never by hand: the command refuses while code cites the
record or another record references it.
It applies the same checks to an archived record, so the repository stays
valid after every deletion. Decision numbers form an append-only journal at
adr/.decision-sequence: allocation and removal both append to it, so a removed
number is never reallocated and deleting even the highest number cannot hand it
to a later decision. Removing a rejection is a deliberate edit: its warning must
be owned by another record first. Git history retains every removed record, as
it retains every archived one.

The canonical header includes status, date, and created: YYYY-MM-DD (the
birth date, never re-stamped). Numbered records declare raised-by: human | agent
and decided-by: human | agent; these are provenance declarations, not proof
of approval. A required description explains when to read the record; optional
paths: [src/payments/**] scope a record to the files it governs.

Use adrkit propose for unshipped work, adrkit implement after it ships, and
adrkit record for an already-shipped decision. Use adrkit reject with a reason
for a proposal that will not ship. A full replacement archives the old
implemented record through adrkit supersede; adrkit archive also retires
implemented guidance whose rationale is no longer needed in the active set.

Run adrkit list to discover records. Read the relevant implemented/ records in
full, check the relevant proposed/ records for intent and the rejected/ records
for the bad cases they warn against, and consult archived/ only when a task
cites history. Do not decide relevance by title alone; when a task targets
specific files, adrkit relevant <path> retrieves the records scoped to them.
For actual changes, use adrkit relevant --base <review-base> or --staged.
Supplement scope matches with inventory reading for unscoped decisions and
resolve incomplete-search diagnostics; no match does not mean no constraints.
Run adrkit validate to check the repository.
