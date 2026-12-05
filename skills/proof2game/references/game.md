# Game delivery

Start this step for an explicitly requested game. Use the immutable filtered delivery directory that passed math and route review, after closing any verification Goal. Its approval.json must match the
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
4. Prepare [the selected citation fragments](#transcribe-citation-fragments).
   Pass their receipts and physical page plan through `--reference-pages FILE`.
   Use verified excerpts only when their exact fragments match this site's needs.
5. For a public paper, create a paper metadata JSON object with `title`,
   `authors` (a list), `version`, and `sha256` (the preserved original PDF or
   manuscript hash in its target record). Read the title and author credit
   from the original and use the exact version that was reviewed.

   ```sh
   python3 "$SKILL/scripts/game_developer.py" --main "$DELIVERY/main.tex" \
     --translation "$WORK/translation-zh.json" --source-bindings "$WORK/source-bindings.json" \
     --reference-pages "$WORK/reference-pages.json" \
     --paper-metadata "$WORK/paper.json" --output "$OUTPUT/game-site"
   ```

   Omit `--paper-metadata` for an unpublished project. Omit `--source-bindings`
   and `--reference-pages` when there are no external citations. The browser uses
   `deepseek-flash` for sentence-anchored conversations.

## Transcribe citation fragments

For each citation key, locate the specific statement, proof lines, formula,
or other text used from the cited version. Include the minimum excerpt from
nearby text needed to understand it. Ask the visual worker to read those
regions of the actual rendered PDF pages and transcribe only the selected
fragments. Use `reference_transcriber` in [roles.json](roles.json) and follow
the [Cloud launch procedure](workers.md#launch-models-in-codex-cloud) where applicable.
Check wording, formulas, numbering, assumptions and any necessary caption
against the images. Group the fragments by their physical PDF page with one
`<!-- page: N -->` line per selected page in increasing order. Mark unreadable
material with `[unclear]`. Page numbers locate the excerpts. The plan must
exclude unrelated portions on those same pages.

Record short fragment locators for each page in a JSON object, such as
`{"4":["Definition 2, first sentence"],"5":["Lemma 3 statement, including its assumptions"]}`.
Save the observed worker launch in a private JSON object with `session`,
`model`, `effort` and `evidence`, plus `model_fallback` when the Cloud
procedure used a substitute.

```sh
python3 "$SKILL/scripts/reference_ocr.py" "$REFERENCE/source.json" "$WORK/checked-excerpts.md" \
  --clips "$WORK/citation-locators.json" --worker "$WORK/transcriber.json" \
  --receipt "$WORK/citation-excerpts.json"
```

For a citation on page 5 with context from page 4, the export plan can use
`{"cited-key":{"context_pages":[4],"clip_receipt":"citation-excerpts.json"}}`.
Receipt paths are relative to the plan. The exporter binds the selected
Markdown to the exact PDF, physical pages and the checked fragment locators.
It copies the Markdown to `references/<citation-key>.md`, while the worker
launch evidence stays private. An older full-page transcript can help locate
a fragment for visual checking, then the selected text gets its own receipt.

When a fragment is known to be unavailable for distribution, keep its
version, locator and source URL. If none of the selected text on a page can
ship, mark that page in `link_only_pages`. An entirely link-only source can be
exported without a clip receipt. The browser uses the available excerpts
and informs the tutor when original evidence is insufficient.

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

Check that reading opens without a key and that provider requests go directly
to DeepSeek. Run the browser and simulated conversation tests on the exported
website. With an available DeepSeek key, verify the connection, ask a real
question and check reload. The optional
`node skills/proof2game/scripts/check_live_tutor.js "$OUTPUT/game-site"`
uses a local `DEEPSEEK_API_KEY`. If no workable key is available, deliver after
the browser and simulated conversation checks pass, and state that real
DeepSeek replies were not tested. Record which checks used simulation, real
provider traffic or physical devices.

## Deliver the website package

After browser acceptance, register the site and its `artifact_sha256` with
the delivery ledger. Package that checked directory and confirm the returned
`artifact_sha256` matches the ledger before delivering the ZIP.

```sh
python3 "$SKILL/scripts/game_developer.py" --package-website "$OUTPUT/game-site" \
  --output "$OUTPUT/game-website.zip"
```

The ZIP opens to the static site files, with `index.html` at the root.
Offer a preview when the user asks for one and the host can provide it. If
publication is requested separately, confirm the hosting platform and audience
with the author. Check the cited fragments for that audience, prepare the
appropriate package, then publish the approved site and share its HTTPS
address. Keep links, versions and exact locators for omitted fragments.
