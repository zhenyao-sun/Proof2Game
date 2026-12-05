# Main-session startup

## Select the release

Use a real checkout in your Codex Cloud workspace or on macOS with ChatGPT Desktop/Codex. At first use in this user-facing session, identify the loaded release, then run `python3 scripts/release.py check` from the skill folder. The helper derives its repository from its own location and compares the actual Git commit and stable tags at the configured public upstream. Record the release tag, commit, and resolved entrypoint. The record is local to the task. For successive uses in the same main session, reuse the verified selection. Internal sessions use the release and paths supplied by the coordinator.

An installation made by the v0.1.0 updater may remain in its existing release cache and have its original Git remote. Use the canonical entrypoint returned by the verifier. Use the existing project task directory when resuming. The intake helper recognizes its original storage location.

For a task already bound to an approved local hotfix, add `--local-commit SHA` to `check` and to `apply` if a published update is approved. Read the exact SHA from the ledger. The checker verifies the clean local commit and its tagged ancestor, compares that ancestor with upstream, and returns the actual local commit and entrypoint. A local commit supplied by the ledger does not approve any update.

- `current`: continue.
- `offline`: say what prevented checking and continue with the verified installed release. A first installation requires obtaining the package.
- `needs-confirmation`: show the installed and proposed versions and pause for approval. On skip, keep the installed release. On approval, run `python3 scripts/release.py apply --tag TAG --commit SHA` using the exact approved pair. Verify the returned entrypoint and read it before any task mutation. A newer proposal requires its own approval. Use the ledger's [select-release operation](state.md#initialization-dispatch-and-completion) to bind the new release to an existing task at a supported boundary. Preserve the task's target edition, Goal, research data and the older installation. Save and report any compatibility failure.
- `error`: give the actual error and save the task. A failed update leaves the previous installation available and the selected workflow paused.

## Authorized in-run local hotfixes

When the user has authorized in-run hotfixes, the main session must diagnose and implement compatible local fixes to observed bugs, repeated reversals, dead loops or concrete improvements. Clarify any substantive change of user requirements before implementing it. Preserve the current task and original data, inspect the diff, run relevant regression checks, and identify the actual clean local Git commit and entrypoint; distinguish this from a published release. Do not push or publish without explicit authorization. Bind the verified local hotfix identity to the existing task using `select-release` and preserve historical evidence. If applying the changed review standard requires a fresh round, archive the unapplied old round at a paused boundary, using the explicit `restart_review` option, then resume dispatch. Preserve still-valid classifications and counters rather than silently resetting them. Workers use the selected hotfix only; they do not independently update it.

In Cloud, keep releases and project files in writable workspace directories. Set `--cache` to a writable release parent when applying an update if needed.

For a first-time mathematical project, verify Git, Python 3.11+, and the tools that the chosen action actually needs. Check TeX and either `pdftotext` or the Python `pypdf` package before verifying a new game script. Check a visual PDF-reading tool and `pdfinfo` for PDF intake and source verification. Check `pdftoppm` for target PDF transcription and Node.js 22+ for game authoring and package checks. Locate real worker delegation and check native Goal capability using the actual host tools. Use the [worker launch procedure](workers.md#launch-models-in-codex-cloud) in Cloud and record `host: "codex-cloud"` in `begin`, direct `init` or `start`. Record the main conversation's actual session and configuration with the evidence available from the host. Record an unavailable model or effort as `unknown` with an explanation when the host does not expose it.

## Confirm scope and start tracking

Read the exact source version first. In the user-facing chat, show the proposed target theorem numbers and short statements. For an unnumbered claim, give a precise source locator. Ask the user to confirm this list and start verification with a native Codex Goal where supported. Wait for agreement even when the user has already named the theorems. Assign stable script IDs to the confirmed targets. Use `begin` to save that scope before building a new script.

Inspect the actual Goal for this chat before using a host operation that can create or replace it. Reuse a matching unfinished Goal only for continuation of the same verified manuscript, scope and checkpoint. If a different task already has a Goal, preserve it and ask the user which action to take. On a fresh run, create one real Goal with the supported host tool after scope confirmation. Define the objective to reach one of the recorded endpoints for this verification: same-version verification with proof closure and final route acceptance, a user-confirmed withdrawal of the last target, or an authorized and recorded transfer of responsibility. State the actual verification outcome at closure.

If the host requires an authorization step, request it and keep the saved scope while waiting. If the user explicitly declines a Goal, record that decision and continue in ledger-only mode. If the host lacks the necessary Goal capability, explain that briefly and use the ledger. Use `track-goal` with the observed Goal receipt or the factual fallback reason, then attach or build the script under that tracking. Follow the actual host tool's rules. An intake, manual refactor, revision or export by itself starts a separate Goal only on explicit user request.

## Wait, pause, or transfer

When a required source, decision or permission depends on the user, save the pending step and keep the existing Goal. Continue independent review work. Resume the same checkpoint as soon as the reply resolves the dependency. Treat “pause for now” as an explicit pause: preserve the Goal and checkpoint, use the host's supported pause when available, and wait for an explicit continuation. Follow the host's actual pause and resume controls.

In the same chat, resume the matching Goal after checking the exact manuscript version, target scope and checkpoint. If the user changes the target set in the same manuscript version, preserve the existing Goal, record their confirmed new list, and retain still-valid evidence. To continue a Cloud project in a new chat, use the [private project ZIP](project-package.md) and bind that chat's own tracking with `adopt-package`. The sender's Goal remains in its own chat.

For macOS chats sharing the same project directory, if the old Goal can only be resumed in another chat, ask whether to resume there or transfer. After explicit transfer approval, verify the old chat has stopped and saved its checkpoint. Record its actual closure as “transferred, verification unfinished” and bind the new chat's tracking using `takeover`. If the host cannot complete a lifecycle step, save the checkpoint and report the actual gap.

## Close verification

For both guided and standalone verification, seal the verified script after proof closure and math and final route review pass on the same revision. A withdrawal ends with the verified counterevidence and the user's decision, while the outcome remains “script did not pass.” Close and verify the actual bound Goal at the recorded endpoint, then save its closure receipt in the ledger. Report the targets, revision and file links for successful verification. Start only the delivery roles explicitly requested by the user, and only after this verification endpoint.
