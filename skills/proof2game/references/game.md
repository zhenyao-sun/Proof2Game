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
4. Prepare [the reference transcriptions](#transcribe-the-reference-pdfs) for
   all cited versions before export. Reuse an existing checked transcript
   when the exact PDF and Markdown still match its binding.
5. For a public paper, create a paper metadata JSON object with `title`,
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
   `deepseek-flash` for main and branch cards.

## Transcribe the reference PDFs

Give a `gpt-6.1-terra / high` worker the exact local PDF and its cited
locations. Divide long PDFs into physical page ranges when needed. Have the
worker render every physical page and read each page image to transcribe it.
Count a page only after Terra has seen and transcribed it. Check the cited
equations, statements and their assumptions in the PDF. Preserve the original wording,
headings, reading order, mathematical notation, numbering, footnotes and
figure captions. Put `<!-- page: 1 -->`, `<!-- page: 2 -->` and so on on their
own lines before every physical page. Use `<!-- blank page -->` for an actual
blank page, `[unclear]` for irrecoverable text and `<!-- draft page -->` for a
page awaiting transcription or review. Package the checked image transcriptions.

Once the transcript is checked, install it beside the original and bind its
bytes to the PDF. For the usual `original.pdf`, the command writes
`original.md` and `original.ocr.json`.

```sh
python3 "$SKILL/scripts/reference_ocr.py" "$REFERENCE/source.json" "$WORK/checked.md"
```

The exporter puts each transcript at `references/<citation-key>.md` in the
game. The manifest verifies the file's bytes. The tutor receives short
excerpts with physical page numbers and editions, using the branch topic,
rewrite feedback, current card and active level to locate relevant text.
The bibliography provides links and locators. If an excerpt does not
establish a specific claim, the tutor reports the missing evidence.

## Check delivery locally

Serve the exported directory on loopback and exercise the player-facing site, including under a repository subpath. Check the public paper’s original title, authors and exact version. Open the English map without a key, focus the next house, and verify that entering it opens AI Connection. Confirm that the official application link opens separately.

Use a real DeepSeek key in the browser. Verify the key and generate an opening card and a branch goal. Confirm that requests use the designated model on DeepSeek’s official host, that the player’s account pays for usage, and that the key stays out of the site and progress files. Reload and check the connection and saved card tree. The opt-in WebKit check accepts an exported directory and reads `DEEPSEEK_API_KEY` from the local environment.

```sh
node skills/proof2game/scripts/check_live_tutor.js "$OUTPUT/game-site"
```

Check the exported site in portrait, using iPhone 15 as the phone layout reference. Inspect the map with the browser controls visible and with reduced browser chrome. Verify the brand and Settings at the top corners and progress and Continue at the bottom corners. Open Settings and check language, saves and connection. Exercise the full-screen canvas, focal zoom, drag and two-tap house entry. Inspect Original and Card Canvas in both languages, including mixed prose and math, short inline formulas, local scrolling of oversized formulas, internal reference round trips and external citations.

Check that explaining the manuscript's own rule does not send an unrelated
excerpt. Then ask about a named definition or formula in a reference. Inspect
the edition, physical page and excerpt sent to the tutor, and compare the
generated card with the PDF. Exercise an absent locator. Check that confirming
a branch answer produces a separate finish card and that confirming it returns
to its origin.

On the main line and a branch, confirm individual cards and check the successor below. Rewrite a leaf with attached branches. Test multiple topics from one card, nested branches, the ordered outgoing goal menu and the return to the exact origin after a branch finishes. Drag vertically through the current column and horizontally between columns. Test typed input and Chinese IME composition with the mobile keyboard visible.

With Settings open, verify that its controls sit above the map and that
tapping outside dismisses Settings without selecting a house or moving the
map. Verify that the map responds again after dismissal.

Check that × sits directly above → on the right and that ↻ sits to the left
of ✓ at the bottom of a waiting leaf. Compare the baseline of an overflowing
inline formula with plain text on the same line. Test a short
horizontal drag that snaps back, a successful drag that follows the pointer
before settling, and a formula drag that leaves the column in place.

Complete a level from each supported entry, the main finish card and Original. After progressing to a later level, revisit the earlier level and delete a main card with the two-click ×. Verify exact subtree pruning, a waiting predecessor or a fresh main opening, temporary locking of subsequent levels and recovery of their existing records on recompletion. Deleting a branch goal returns to the origin and preserves independent branches.

Exercise a failed generation, retained feedback, retry, a pending language switch, and a late result after deletion or restoration. Simulate credential rejection during a branch or rewrite request, replace and verify the key, and confirm a single eventual result. Verify card trees and confirmations across automatic, manual and portable saves, including load/import backup and recovery, delete/undo and rejection of old, invalid or mismatched saves. Record outcomes and distinguish real provider traffic, browser emulation and physical-device results.

## Publish the website

After local acceptance, register the website directory and the exporter’s `artifact_sha256` with the delivery ledger and deliver it to the author. The author chooses whether and when to deploy. With authorization for a specific game, publish only the game website and share its HTTPS URL ending in a slash. Each site belongs to one original version and approved snapshot.

Include the checked Markdown transcriptions for the authorized audience.
Confirm the reference text may be shared with that audience before
publication. Keep the reference PDFs, source bindings, approvals, review
records, original uploads and player saves outside the site. Link to the DOI
of the cited edition or its official HTTPS record with verified locators.
