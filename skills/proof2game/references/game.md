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
4. Prepare [the selected reference pages](#transcribe-selected-reference-pages).
   The exporter starts from the physical pages in the citation bindings.
   Use `--reference-pages FILE` to add essential context pages and omit pages
   that can only be linked for the intended audience. Reuse checked excerpts
   bound to the same original PDF.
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

## Transcribe selected reference pages

For each citation key, take its verified physical citation pages and add
only the context needed to understand the invoked material. Have a
`gpt-6.1-terra / high` worker view the actual rendered images for those pages.
Preserve their wording, reading order, formulas, numbering, assumptions and
necessary captions. Use one `<!-- page: N -->` line per selected physical
page in increasing order. Mark truly blank pages with `<!-- blank page -->`
and unreadable passages with `[unclear]`. Bind only completed, checked pages.

For example, if the script cites page 5 and needs context from page 4, select
pages 4 and 5. If page 5 can only be linked for the confirmed audience, the
export plan `{"cited-key":{"context_pages":[4],"link_only_pages":[5]}}`
keeps page 4 and retains the original citation and page-5 locator.

```sh
python3 "$SKILL/scripts/reference_ocr.py" "$REFERENCE/source.json" "$WORK/checked.md" --pages 4
```

This stores checked excerpts beside the original in `original.excerpts.md`
with an exact PDF and Markdown binding. Existing checked full-PDF transcripts
can supply those same selected pages. The exporter writes only the selected
Markdown under `references/<citation-key>.md`. An entirely link-only source
keeps its version, page locators and source URL without a Markdown file.
The browser hands relevant excerpts to the tutor with their actual physical
page numbers and tells the tutor when original evidence is insufficient.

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

## Publish the website

After local acceptance, register the site and its `artifact_sha256` with the
delivery ledger and give the website to the author. For each requested
publication, confirm the hosting platform and audience with the author.
Check the selected citation pages for that audience. Publish the approved
site and share its HTTPS address. Include only the approved reference
excerpts. Keep links, versions and exact page locators for omitted pages
and proceed with publication. Preserve the original PDFs, private evidence
and player data in their respective locations.
