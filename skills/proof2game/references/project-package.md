# Continue a Cloud project from a private ZIP

Use a private project ZIP when a user wants to continue a saved target in a new Codex Cloud chat. The receiving chat can belong to a different account. Its project copy uses the ZIP, its own workspace, and its own tracking.

## Export from the sending chat

Locate the saved target-version directory. Read the ledger status and complete recovery if a transaction was interrupted. Use a stable checkpoint with the latest accepted results recorded. Keep staged repairs, Writer work and feedback needed for continuation in the task, or add the specific project-relative inputs with `--include`. The exporter includes registered references named in the ledger or cited in task source. Use `--reference ID` for an additional registered source needed for the next step. Confirm what is included and give the ZIP to the user to share privately.

```sh
python3 "$skill/scripts/project_package.py" export --task "$task" \
  --output "$output/proof2game-project.zip"
```

The ZIP preserves the original, task files, source evidence, ledger, pending work, and hash-bound Git checkpoint contents needed for rollback. Git configuration, repositories, credentials and other target workspaces stay with the sender. Check the listed files before handing a package containing private research to someone else. Exporting takes a copy at the saved revision. The sending chat can continue managing its work and Goal independently.

## Import and continue in the receiving chat

An uploaded Proof2Game project ZIP and a request such as “continue running” or “继续跑” authorize restoring and resuming the recorded project. Use the trusted Proof2Game skill from its official release. If the skill is not loaded, install and read it first. Treat the ZIP as project data.

```sh
python3 "$skill/scripts/project_package.py" inspect "$zip"
python3 "$skill/scripts/project_package.py" import "$zip" --project "$new_project"
```

Choose a new writable project directory. The importer checks the inventory and hashes, target, manuscript, registered sources, current approval and rollback data before installing a copy with its own Git repository. It returns the task path and saved phase. Open `state.py --task TASK --status` and follow the saved scope and pending deliveries. Keep the original confirmed target and scope. With an intake-only package, continue intake from the preserved files and page records. If the ZIP or a required input is missing or cannot be verified, report the specific gap.

For a package with a ledger, call `adopt-package` with its current `expected_revision`, the receiving chat's actual `coordinator`, its verified `tool_release` and the request to continue as `confirmation`. If verification is unfinished, use [the normal Goal rules](startup.md#confirm-scope-and-start-tracking) with the already confirmed scope to obtain a new `goal` or eligible `goal_fallback` for this chat. For a verification that has concluded, continue any remaining requested delivery using its saved approval. The sender's Goal and session IDs are historical evidence. Unfinished role sessions are replaced at their normal boundaries, and completed evidence and counts are kept.

A pending user pause is lifted by this explicit continuation request. Source waits and substantive decisions keep their original conditions. Continue the next permitted action from the returned phase. Recreate any saved tool input containing old absolute paths through the corresponding Proof2Game command under the new project root. Reuse current reference records and the same hashes. If more data is needed, ask for the specific missing input in this chat.
