# Game delivery

This is an internal step of guided startup. Use the immutable filtered delivery
directory that passed math and route review. Its approval.json must match the
game script and record closed proof obligations. Game production can run
alongside the applicable writing work and deliver independently. If game or
public referee work identifies a substantive flaw in the English snapshot,
pause the affected game and applicable public referee report, record the finding
in verification, and rebuild the affected products from the newly reviewed
snapshot. Correct a translation-only defect in the game translation.

## Translate and package

1. Run the exporter in translation-preparation mode.

   ```sh
   python3 "$SKILL/scripts/game_developer.py" --main "$DELIVERY/main.tex" --prepare-translation > "$WORK/translation-input.json"
   ```

2. Give the input JSON to the configured mathematics translator. Ask them to
   read the full script and return a JSON object with the same `schema`,
   `source_digest` and `files` keys and complete Chinese TeX content. Keep
   formulas, mathematical objects, meaning, ordering, argument IDs, file
   references, anchors, citations and numbering. Translate section/component
   titles and prose. English technical terms may remain where clearer.
   Verify fidelity and coverage against the source. The exporter checks
   structural identity and command/formula anchors; the translator and game
   producer check meaning.
3. Use the project intake `verify-citations` output as `source-bindings.json`
   if the script cites PDFs. Bind each citation key to the exact version and
   all actual physical PDF page locations. Where applicable, register the
   original target paper as that exact version before verifying a citation to
   it. Record the verified DOI of the selected edition when available. Use a
   stable official HTTPS record for an exact version without a DOI.
4. For a public paper, create a paper metadata JSON object with `title`,
   `authors` (a list), `version`, and `sha256` (the preserved original PDF or
   manuscript hash in its target record). Read the title and author credit
   from the original and use the exact version that was reviewed.

   ```sh
   python3 "$SKILL/scripts/game_developer.py" --main "$DELIVERY/main.tex" \
     --translation "$WORK/translation-zh.json" --source-bindings "$WORK/source-bindings.json" \
     --paper-metadata "$WORK/paper.json" --output "$OUTPUT/game-site"
   ```

   Omit `--paper-metadata` for an unpublished project. Omit `--source-bindings`
   when there are no external citations. The browser tutor uses
   `deepseek-flash` for Guide and Chat replies.

## Check delivery locally

Serve the exported directory on loopback and exercise the player-facing site, including under a repository subpath. Check the public paper’s original title, authors and exact version. Open the English map without a key, focus the next house, and verify that entering it opens AI Connection. Confirm that the official application link opens separately.

Use a real DeepSeek key in a local browser to verify the connection and receive a Guide opening, a suggested-question reply, a typed follow-up and a Regular chat reply. For the typed follow-up, ask for a single spoken sentence on the existing board and check that its items stay in place. Check the direct requests to the official DeepSeek host and the configured model. The player’s account pays for this usage. Reload to verify that the key stays verified and messages return. Check that the site and downloaded save contain no key. With Playwright and its WebKit browser installed, the opt-in check runs from the package checkout:

```sh
node skills/proof2game/scripts/check_live_tutor.js "$OUTPUT/game-site"
```

Supply `DEEPSEEK_API_KEY` via the local environment. Record the browser, model and actual outcomes. Simulate rejected credentials, credit or network failure, stale concurrent writes and retries. Check that replacing a rejected credential continues the pending player turn once. Keep keys and private game contents out of logs.

Check the visible roads against the manuscript tree and the spotlight on the next open house. On iPhone Safari and Android Chrome, check the landscape and tall-window layouts, safe areas, drag, pinch, long formulas and keyboard composition. The whole game rotates in a tall window. Test text and rendered mathematics in both languages. Distinguish physical-device observations from browser emulation.

The first Guide round writes on the level’s blackboard. Several rounds can explain different parts of the same expression while the board and scroll position stay in place. When a round needs new mathematics, it appends an item below earlier writing and brings it into view. Keep a compound formula in one item. Solid bullets mark the main argument. Hollow bullets mark optional side notes. On the latest board, select a side note and choose **Erase** to remove it from that point in the route. Revisiting the preceding screen restores its earlier visibility. Saved games include erasures with their exact Guide round and screen. Scroll vertically to reread earlier entries or horizontally within a wide formula. The one or two short spoken sentences below the board belong to the selected round. The model generates both parts. A crowded draft is rewritten around one point. A small overrun of the writing target can be kept when the mathematics and speech are clearly separated. If the opening repeatedly fails to format and a short, complete passage is available, the game identifies and shows the original source as a starting point. During live acceptance, distinguish that recovery from a generated opening and verify that the next player request receives a real tutor reply. Back and Forward flank the current explanation or responses. The same two arrows move through the alternating screens. From the explanation, **→** shows its specific confirmation, a question predicted from the board and prior exchanges, and free input with Send, each in its own row. **←** returns to the explanation. Switching between a round’s two screens keeps the board and reading position. Browsing an earlier round shows the board up to that round. From historical responses, **→** reopens the next existing explanation without submitting. On the newest unanswered response screen it stays disabled. Submitting a choice opens the next explanation. The first button on a closing board and the completion button in Original are the only ways to finish the level. Local confirmation on the newest board is saved immediately and survives a failed continuation, retry and reload. A question or text declaring completion does not unlock another level.

Complete one level and make progress in the next. Revisit the earlier Guide round, check its paired board and explanation and the two original button labels and reuse the same response. Change the response and check that only a successful new explanation replaces subsequent conversations, confirmations and map unlocks. Simulate a failed replacement and verify the entire previous route survives. After a successful replacement, scroll through the board and check that earlier entries remain and abandoned entries are gone. In Original, cancel and then confirm **Restart level**. Include a level completed directly from Original. Both operations preserve independent manual saves, current language and AI Connection.

Check temporary panel, board, reading position and draft restoration during a page session. Reload to resume the latest active board. Keep reference back/forward independent of Guide history. Check current-format manual saves, download/import, delete/undo and restoration after load or import. Reject different snapshots, unsupported versions and invalid files with the source and active state preserved. Same-origin tabs reject stale writes. Different devices can transfer a current-format save and continue its active route, including changing a prior response or restarting.

## Publish the website

After local acceptance, register the website directory and the exporter’s `artifact_sha256` with the delivery ledger and deliver it to the author. The author chooses whether and when to deploy. With authorization for a specific game, publish only the game website and share its HTTPS URL ending in a slash. Each site belongs to one original version and approved snapshot.

Keep external reference PDFs and transcriptions, source bindings, approvals, review records, original uploads and player saves out of the site. Include bilingual game content and figures needed to play. Link to the DOI of the cited edition or its official HTTPS record with the verified locators.
