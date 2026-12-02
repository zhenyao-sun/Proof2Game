# Proof2Game

**Turn a math manuscript into a game you can play.**

Give Proof2Game a paper, a draft, or your math notes. A team of Codex agents reviews the argument and builds a bilingual browser game where you can explore the proof one step at a time.

[Quick start](#quick-start) · [Meet the team](#meet-the-team) · [Play a shared game](#play-a-shared-game)

## Quick start

**Copy the entire block into ChatGPT Desktop or Codex on your Mac.**

```text
Set up and run Proof2Game from this repository.
https://github.com/zhenyao-sun/Proof2Game

Follow Manual setup in the repository README and load skills/proof2game/SKILL.md.
Ask for my project folder and math manuscript or notes if I haven't provided them.
Preserve my original and run the guided workflow through delivery. Use a native Codex Goal only if requested and available.
```

You can attach a LaTeX file, Markdown notes, or a PDF, or paste an arXiv link. An unfinished draft is enough to get started.

## What you get

| Bring | Take away |
| --- | --- |
| **Your unpublished work** | A shareable game and an independently written paper in PDF and LaTeX. |
| **A public paper** | A game that follows the edition you chose, plus a generic English referee report in Markdown based on the original paper and the final reviewed game script. |

Proof2Game keeps your original and builds a separate English game script. Independent Codex reviewers check the argument, verify source citations, and judge the external theorems the proof relies on. For public papers, a separate reviewer checks the route against the exact edition you supplied. For unpublished work, the team explores whether the proof can be made simpler.

The Summary opens with one sentence stating the paper’s main contribution. The Assessment opens with the overall judgment, including the number of major issues and their collective impact when any are present. Major Issues and Minor Issues follow. Each item locates the original passage, quotes it in italics and states exactly what is wrong there and gives just enough evidence to check the diagnosis. All verbatim excerpts appear in italics, including inline quotations and quoted formulas. The authors decide how to address it. You can request a fresh report from the same approved manuscript. The public referee Writer uses the bundled [Humanizer v4.0.0](skills/proof2game/references/humanizer/SKILL.md) when drafting, revising and checking the report.

## What it's like to play

- **Explore the proof village.** Follow the roads between convention stations, statement halls and proof workshops. Completed houses light up. Use **Continue learning** to find your next house, then tap it to enter.
- **Work through one idea at a time.** Each card teaches one small step in a single sentence. Tap ✓ to continue, ↻ to explain what was unclear, or → to start a branch about your own question. You can open several branches from a card and explore further branches within them.
- **Follow a branch at your own pace.** Drag up or down to read its cards. Drag right to return to the exact card where you started. Drag left to choose a branch and resume at its latest card. Completing a branch brings you back to its starting point.
- **Read and revisit the source.** Switch to **Original** to read the manuscript and follow its references. Confirm the main line’s finish card or mark the level understood in Original to unlock the next house. To revisit an earlier step, tap × and confirm to remove that card and everything growing from it.
- **Keep a checkpoint.** Save a card tree in one click, restore the progress you had before a load or import, or download a save for the same game on another device.

## Meet the team

One Codex session coordinates the work. Each specialist takes a different part of the journey from manuscript to game.

<table>
  <tr>
    <td width="50%" valign="top">
      <p align="center"><img src="docs/agents/explorer.webp" width="144" alt="A fox tracing branches on a proof map"></p>
      <strong>Explorer</strong><br>
      <em>“What does this theorem depend on?”</em><br>
      Maps the lemmas behind the main results and looks for simpler ways to prove them.
    </td>
    <td width="50%" valign="top">
      <p align="center"><img src="docs/agents/reviewer.webp" width="144" alt="An owl examining a proof page with a magnifying glass"></p>
      <strong>Reviewer</strong><br>
      <em>“Does this step follow?”</em><br>
      Independently checks definitions, assumptions, deductions, source citations, and the external theorems the proof relies on.
    </td>
  </tr>
  <tr>
    <td width="50%" valign="top">
      <p align="center"><img src="docs/agents/fixer.webp" width="144" alt="A beaver fitting a missing piece into a puzzle"></p>
      <strong>Fixer</strong><br>
      <em>“Let's see where the argument breaks.”</em><br>
      Checks reported problems, repairs gaps where possible, and sends the revisions back for a fresh review.
    </td>
    <td width="50%" valign="top">
      <p align="center"><img src="docs/agents/game-developer.webp" width="144" alt="An otter assembling tiles for a game map"></p>
      <strong>Game Developer</strong><br>
      <em>“Try following that argument on a map.”</em><br>
      Builds an unlockable, bilingual game from the reviewed script and links to the cited sources.
    </td>
  </tr>
  <tr>
    <td width="50%" valign="top">
      <p align="center"><img src="docs/agents/writer.webp" width="144" alt="A heron with a fountain pen and manuscript pages"></p>
      <strong>Writer</strong><br>
      <em>“Let's get the argument onto the page.”</em><br>
      For an unpublished paper, a fresh GPT‑6.2 Astra Ultra session reads the verified game-script materials and all feedback, then chooses the results, proofs and presentation. For public work, Writer prepares a referee report.
    </td>
    <td width="50%" valign="top">
      <p align="center"><img src="docs/agents/tutor.webp" width="144" alt="A tortoise teaching with a chalkboard"></p>
      <strong>Tutor</strong><br>
      <em>“Where would you like to slow down?”</em><br>
      Walks through the proof with you and answers questions as you play.
    </td>
  </tr>
</table>

[Agent responsibilities](skills/proof2game/references/workers.md) · [Default model settings](skills/proof2game/references/roles.json)

## Play a shared game

Open the shared GitHub Pages link to enter the game directly in your browser. No Codex installation or local server is needed to play.

You can explore the map and locate the next house immediately. To enter a level, open **Settings → AI Connection** and verify your DeepSeek API key. DeepSeek generates tutor cards and bills your account.

New game exports include page-indexed Markdown transcriptions of their cited references. The tutor receives the relevant passages with the cited edition and page when answering a source question.

The browser remembers your verified connection. You can change or clear the key in **AI Connection**. The browser sends the key only to DeepSeek. Save files contain your cards, branches, submitted questions and understanding records. Transfer a current-format save to the same manuscript snapshot on another device. The map, original text and card canvas stay upright in portrait and wide windows.

Authors receive a locally tested portrait website with a working DeepSeek tutor. They choose whether and when to [publish it to GitHub Pages](skills/proof2game/references/game.md#publish-the-website). Existing published games keep their original runtime until their author explicitly requests a new export.

## Examples

- [Local smoothing for the Euclidean wave equation](https://zhenyao-sun.github.io/Proof2Game-OpenAI-Local-Smoothing/) — based on the OpenAI manuscript dated October 25, 2026. Play directly in your browser with your own DeepSeek API key.

## Revise an unpublished paper

Tell Proof2Game which draft to revise and share your feedback. For example, “Revise the attached draft using my collaborator’s comments.” Writer receives the designated draft, the verified game-script materials and all feedback. The coordinator checks compilation and source completeness, then delivers the clean paper and its LaTeX source plus a PDF compiled from a marked TeX copy. The marked copy shows additions and rewrites relative to the designated draft. [Writer instructions](skills/proof2game/references/writer.md#revise-a-delivered-paper)

## Manual setup

Use macOS with ChatGPT Desktop or Codex, local terminal access and independent agent sessions. Native Codex Goals are optional. Proof2Game uses Git and Python 3.11 or later. Use Pandoc for checking Markdown referee reports, Poppler for PDF intake, TeX Live or MacTeX for compilation, and Node.js 22 or later for authoring checks. To play a newly exported game, players need a browser and a personal DeepSeek API key. The PDF navigation check uses `pdftotext` or `pypdf`. Revision comparisons use `PyMuPDF>=1.24.11,<2` to check the compiled output. Automatic markup also uses `latexdiff` in the coordinator’s TeX environment.

If you already have a verified release checkout, use it and let Proof2Game check for updates. For a fresh setup, run:

```sh
proof2game_releases="$HOME/Library/Application Support/Proof2Game/releases"
mkdir -p "$proof2game_releases"
git clone --depth 1 --branch v0.8.0 https://github.com/zhenyao-sun/Proof2Game.git "$proof2game_releases/v0.8.0"
python3 "$proof2game_releases/v0.8.0/skills/proof2game/scripts/release.py" verify
```

Load the skill at the `entrypoint` returned by the verifier. You can run the full guided workflow, ingest a reference PDF, verify an existing game script, or request a refactor. [Skill documentation](skills/proof2game/SKILL.md)

## License

Proof2Game is released under the [MIT License](LICENSE). The bundled KaTeX code uses the [MIT License](skills/proof2game/assets/game-runtime/vendor/LICENSE-KaTeX.txt), and its fonts use the [SIL Open Font License](skills/proof2game/assets/game-runtime/vendor/fonts/OFL.txt).

The public referee Writer includes the full instructions from [Humanizer v4.0.0](https://github.com/blader/humanizer/tree/b48c832f0f809c1b5658edbb838c2521b72f2413), distributed with its [MIT license](skills/proof2game/references/humanizer/LICENSE).
