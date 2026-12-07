# Proof2Game

**Verify a math manuscript with independent review.**

Give Proof2Game a paper, a draft, or your math notes. Independent Codex agents review the theorems you confirm. You can ask for a bilingual learning game, a paper, or a referee report after validation.

[Quick start](#quick-start) · [Meet the team](#meet-the-team) · [Play a shared game](#play-a-shared-game)

## Quick start

**Copy the block into a Codex Cloud chat or ChatGPT Desktop/Codex on your Mac.**

```text
Set up and run Proof2Game from this repository.
https://github.com/zhenyao-sun/Proof2Game

Follow Manual setup in the repository README and load skills/proof2game/SKILL.md.
If I upload a Proof2Game project ZIP and ask to continue, restore its checkpoint and resume its saved scope.
Otherwise:
Ask for my project folder and math manuscript or notes if I haven't provided them.
Present the target theorem numbers and short statements for me to confirm.
After I confirm, start a native Codex Goal if supported. Ask me if the host requires authorization.
Preserve my original manuscript, build the separate script, and verify the confirmed theorems.
End the Goal when verification is complete and give me the verified script and review record.
Start any game or Writer output only if I explicitly request it.
```

You can attach a LaTeX file, Markdown notes, or a PDF, or paste an arXiv link. An unfinished draft is enough to get started.

## What you get

| Bring | Take away |
| --- | --- |
| **Your unpublished work** | A verified English script and review record. On request, a deployable game website ZIP or an independently written paper in PDF and LaTeX. |
| **A public paper** | A verified script checked against the edition you chose. On request, a deployable game website ZIP or an English referee report in Markdown. |

Proof2Game keeps your original and builds a separate English game script. Independent Codex reviewers check the argument, verify source citations, and judge the external theorems the proof relies on. For public papers, a separate reviewer checks the route against the exact edition you supplied. For unpublished work, the team explores whether the proof can be made simpler.

For Lean formalization, bring the verified script and its review record to the separately maintained [Proof2Lean](https://github.com/zhenyao-sun/Proof2Lean) project.

To continue a project in another Cloud chat, ask the original chat for a private Proof2Game project ZIP. Upload it in the receiving chat and say “continue running” or “继续跑”. The receiving chat can belong to another account and restores the checkpoint into its own workspace. [Project package instructions](skills/proof2game/references/project-package.md)

The Summary opens with one sentence stating the paper’s main contribution. The Assessment opens with the overall judgment, including the number of major issues and their collective impact when any are present. Major Issues and Minor Issues follow. Each item locates the original passage, quotes it in italics and states exactly what is wrong there and gives just enough evidence to check the diagnosis. All verbatim excerpts appear in italics, including inline quotations and quoted formulas. The authors decide how to address it. You can request a fresh report from the same approved manuscript.

Every Writer starts by checking the latest official Humanizer release. The Writer uses it throughout papers, revisions and referee reports, choosing how to apply it to the material. If the latest release cannot be verified, Proof2Game offers verified local versions and waits for your decision. The version used stays in the private project record. [Humanizer releases](https://github.com/blader/humanizer/releases)

## What it's like to play

- **Explore the proof village.** Follow the roads between convention stations, statement halls and proof workshops. Completed houses light up. Use **Continue learning** to find your next house, then tap it to enter.
- **Read the original one sentence at a time.** Tap ✓ to reveal the next sentence. Earlier sentences stay in place. Confirm the last sentence to unlock the next level.
- **Ask about any sentence you can see.** Tap ? beside it to open that level’s DeepSeek conversation. Each question carries the sentence you selected when you sent it, and the other messages in the level remain in the conversation.
- **Keep a checkpoint.** Save reading progress and conversations, or download a save for the same game on another device.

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
      For an unpublished paper, a fresh Writer session reads the verified game-script materials and all feedback, then chooses the results, proofs and presentation. The requested configuration is GPT‑6.2 Astra Ultra. For public work, Writer prepares a referee report.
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

Open the shared game link to enter the game directly in your browser. No Codex installation or local server is needed to play.

You can explore the map and locate the next house immediately. You can read without a key. To ask a question, verify your own DeepSeek API key in **Settings → AI Connection**. DeepSeek bills your account.

New game exports can include transcriptions of the cited pages and essential context. The tutor receives available passages with the exact edition and physical page. The bibliography links to the cited source, including pages distributed by link alone.

The browser remembers your verified connection. You can change or clear the key in **AI Connection**. The browser sends the key only to DeepSeek. Save files contain your reading progress and conversations. Transfer a current-format save to the same manuscript snapshot on another device. On a phone, the conversation opens separately and returns to the sentence. On a wide screen, reading and chat appear side by side.

On request, authors receive a browser-tested portrait website. The handoff identifies whether real DeepSeek replies were tested. Authors choose the platform and audience for each [publication](skills/proof2game/references/game.md#publish-the-website). Existing exports keep the runtime included in their original package.

## Examples

- [Local smoothing for the Euclidean wave equation](https://zhenyao-sun.github.io/Proof2Game-OpenAI-Local-Smoothing/) — based on the OpenAI manuscript dated October 25, 2026. Play directly in your browser with your own DeepSeek API key.

## Revise an unpublished paper

Tell Proof2Game which draft to revise and share your feedback. For example, “Revise the attached draft using my collaborator’s comments.” Writer receives the designated draft, the verified game-script materials and all feedback. The coordinator checks compilation and source completeness, then delivers the clean paper and its LaTeX source plus a PDF compiled from a marked TeX copy. The marked copy shows additions and rewrites relative to the designated draft. [Writer instructions](skills/proof2game/references/writer.md#revise-a-delivered-paper)

## Manual setup

Use Codex Cloud or ChatGPT Desktop/Codex on macOS, with terminal access and independent agent sessions. Verification creates a native Codex Goal by default where supported. The project ledger can track verification when Goal capability is unavailable or the user declines it. In Cloud, the coordinator actually attempts each requested worker model and effort before choosing a comparable available substitute. [Worker launch procedure](skills/proof2game/references/workers.md#launch-models-in-codex-cloud)

Proof2Game uses Git and Python 3.11 or later. Use Pandoc for Markdown referee reports, Poppler for PDF intake, TeX Live or MacTeX for compilation, and Node.js 22 or later for game checks. Install the TeX `amsrefs` package for scripts (`texlive-bibtex-extra` on Ubuntu). The PDF navigation check uses `pdftotext` or `pypdf`. Revision comparisons use `PyMuPDF>=1.24.11,<2` and automatic markup uses `latexdiff`. Players use a browser and a personal DeepSeek API key for questions.

If you already have a verified release checkout, use it and let Proof2Game check for updates. For a fresh setup, run:

```sh
if [ "$(uname -s)" = Darwin ]; then
  proof2game_releases="$HOME/Library/Application Support/Proof2Game/releases"
else
  # Run from a writable Codex Cloud workspace directory.
  proof2game_releases="$PWD/proof2game-releases"
fi
mkdir -p "$proof2game_releases"
git clone --depth 1 --branch v0.12.2 https://github.com/zhenyao-sun/Proof2Game.git "$proof2game_releases/v0.12.2"
python3 "$proof2game_releases/v0.12.2/skills/proof2game/scripts/release.py" verify
```

Load the skill at the `entrypoint` returned by the verifier. You can start guided verification, verify an existing script, request a game or Writer output, ingest a PDF reference, or request a refactor. [Skill documentation](skills/proof2game/SKILL.md)

## License

Proof2Game is released under the [MIT License](LICENSE). The bundled KaTeX code uses the [MIT License](skills/proof2game/assets/game-runtime/vendor/LICENSE-KaTeX.txt), and its fonts use the [SIL Open Font License](skills/proof2game/assets/game-runtime/vendor/fonts/OFL.txt).

The bundled offline option includes the full instructions from Humanizer v4.0.0. [Upstream source](https://github.com/blader/humanizer/tree/b48c832f0f809c1b5658edbb838c2521b72f2413) · [MIT license](skills/proof2game/references/humanizer/LICENSE)
