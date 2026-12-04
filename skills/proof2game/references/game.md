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
   producer check meaning. Translate in the same sentence order. When natural
   Chinese punctuation differs, supply a `reading_alignment` object in the
   translation JSON. Map affected level IDs to the exclusive character offsets
   of each Chinese segment in that level’s uncommented TeX, including trailing
   whitespace in the final segment. Count Unicode code points. Review the two
   languages side by side. The exporter binds the resulting sentence index to
   the game and checks its coverage and math and reference anchors.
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
   when there are no external citations. The browser uses
   `deepseek-flash` for sentence-anchored conversations.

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
game. The manifest verifies the file's bytes. Each relevant excerpt retains the cited edition and physical page. The browser
chooses excerpts from the selected sentence and the player's question. The
bibliography provides links and locators.

## Check delivery locally

Serve the export on loopback, including under a repository subpath. Confirm
paper attribution and the map, Settings, focal zoom, drag and two-tap house
entry. Check portrait layout at iPhone 15 dimensions and the desktop reading
and conversation panes.

Verify that each ✓ reveals the next complete sentence, including its formulas
and references, and that the final ✓ completes the level. Check both languages,
oversized formula scrolling, return from a reference, and reopening with saved
progress. Exercise portable saves for the same snapshot and sentence index.

Tap ? on one sentence, send a question, reload, then ask about another sentence
in the same level. Check that the conversation keeps the history and that the
new user message carries the newly selected sentence. Test a failed request
and retry, Chinese IME composition, and returning to the original card. Test
source questions against the exact edition and page.

Use a real DeepSeek key in the browser to verify the connection and ask a
question. Confirm that reading opens without a key, that requests go directly
to DeepSeek and that the key stays out of site files and saves. Run
`node skills/proof2game/scripts/check_live_tutor.js "$OUTPUT/game-site"`
with a local `DEEPSEEK_API_KEY` for the opt-in provider check. Record which
results used real traffic, browser emulation or a physical device.

## Publish the website

After local acceptance, register the website directory and the exporter’s `artifact_sha256` with the delivery ledger and deliver it to the author. The author chooses whether and when to deploy. With authorization for a specific game, publish only the game website and share its HTTPS URL ending in a slash. Each site belongs to one original version and approved snapshot.

Include the checked Markdown transcriptions for the authorized audience.
Confirm the reference text may be shared with that audience before
publication. Keep the reference PDFs, source bindings, approvals, review
records, original uploads and player saves outside the site. Link to the DOI
of the cited edition or its official HTTPS record with verified locators.
