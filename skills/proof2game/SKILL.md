---
name: proof2game
description: Verify a supplied mathematics manuscript, draft, note, or arXiv version with independent review. Use for Proof2Game guided verification, existing script verification, game export, referee reports, paper writing or revision, manual refactor, and reference ingestion. Authoring uses macOS and Codex. Players read a hosted bilingual game in their browser and use their own DeepSeek key for questions.
---

# Proof2Game

Preserve the original manuscript. Use Chinese with the user unless they prefer English. Write the game script and public referee reports in English.

## Start or resume

Use the actual loaded checkout. Follow [startup.md](references/startup.md) to check the release and resolve the host's Goal and independent worker capabilities. The user-facing main session owns the workflow. Workers inherit its verified release.

| User action | Start and finish |
| --- | --- |
| Guided verification | Follow [intake](references/intake.md) to identify the project and exact manuscript version. Present the numbered target theorems with short statements and wait for confirmation. Set up tracking, then build the separate English game script and run [verification](references/verification.md). |
| Verify an existing script | Present the same target list for a new run. On continuation match the existing manuscript version, confirmed scope and checkpoint. Run [verification](references/verification.md) on the confirmed targets and their dependencies. |
| Export a game | Use [game delivery](references/game.md) on the sealed verified snapshot, including selected citation pages and browser acceptance. Confirm hosting and audience before publishing a game. |
| Write, review or revise a manuscript | Follow [Writer](references/writer.md) for the requested paper, public referee report, replacement report or unpublished revision. Run the shared Humanizer start before dispatching any Writer. Use the designated input and checked output for that route. |
| Manual refactor | Follow [verification](references/verification.md#refactor-discussion-and-recovery) and implement the agreed action at its recorded boundary. |
| Reference ingestion (`paper_ingest`) | Follow [intake](references/intake.md#acquire-and-select-a-reference) to verify and save the exact source PDF. Report its version and local path. |

Guided verification is the default when the user supplies a manuscript and requests no narrower operation. The new verification scope requires explicit confirmation even when the user initially names the targets. Use a separate target folder for a different original version.

## Verify and finish

For verified scope, read [workers.md](references/workers.md) for independent role boundaries and [state.md](references/state.md) for ledger operations and exact evidence bindings. The verification Goal is created by default after scope confirmation, with the host and authorization handling in [startup.md](references/startup.md). It covers setup and validation through same-revision proof closure and final route assessment. For a successful run, report the passing targets, verified version, and links to the verified script and review record.

Keep research files and receipts in the project. In public-literature mode, bind the proof to the exact edition and its date, preserve the original argument's core route, and keep ordinary mathematical review independent. Later evidence can diagnose an external theorem, while the existing publication cutoff still governs the script and its repairs. Material changes to a target require the user's confirmation. Record a confirmed final withdrawal as an ended verification whose script did not pass.

Start Game Developer or Writer only for an explicitly requested output. When that request is already on record, start it after verification and any bound Goal have ended. The ledger can then track each requested delivery independently. A shared substantive script problem discovered during delivery returns to review under the recorded scope and follows [the revalidation procedure](references/verification.md#snapshot-and-delivery-incidents).
