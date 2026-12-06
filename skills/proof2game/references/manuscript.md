# Game script

Create an English script alongside the preserved original. The two-section assembly in
[script-template.tex](../assets/script-template.tex) demonstrates the structure.
Copy it as `main.tex` and [script-example/](../assets/script-example/) as `components/`,
then replace the example material and declarations with the project’s mathematics.
Use `\MSgap{...}` for a specific missing proof obligation. A gap stays open for verification.

## Structure and scope

- **Main Results** declares the target statements and their conventions. When a common convention
  applies, place it before the statements that adopt it. Optional numbered context blocks each
  start with a convention. Conventions accumulate along the Main Results, with no retroactive
  changes, overrides or shadowing.
- **Detailed Proofs** has one root per target in Main Results order. Open a root with
  `\MSnode{statement-id}{N}`, where `N` counts all Main Results conventions adopted
  at the target’s declaration. Open a child with `\MSnode{statement-id}{}` to inherit
  the context of its own declaration. End each node with `\MSendnode`.
- Within a node, declare at most one local convention first, followed by the new child
  statements in order, then that node’s paired proof. After the proof, expand the
  child nodes in declaration order. Give each dependency a single statement/proof
  pair. Place new lemmas under the first direct proof that uses them, and reference
  previously closed results by stable labels. A local convention passes to descendants
  and has no effect on sibling nodes or a target’s mathematical meaning.
- Use `\MScomponent{ID}{type}{path}{pair}{kind}{title}` for conventions and proofs.
  Declare a statement with `\MSstatement{ID}{path}{paired-proof-ID}{kind}{title}`.
  The component types remain `convention`, `statement` and `proof`. Supply a
  reciprocal paired ID for statements and proofs, and a theorem kind for a statement.
  The title is optional. Paths are relative to `main.tex`. Declare every component in a
  separate visible TeX file and keep assembly literal. Use `\ref{ms:ID}` for
  mathematical uses of statements. `\ref{proof:ID}` links to a paired proof; use a
  proof ID there. The assembly prints each statement's proof locator from the paired
  labels and gives each proof node a depth-specific section number.
- Put exactly one `\begin{MSresult}...\end{MSresult}` in a statement file.
  Put the formal result inside it and any needed lead-in or following exposition
  outside it in the same file. The assembly opens the theorem environment at
  `MSresult`, assigns its result label there, and prints the proof locator
  immediately after the environment. The entire file is one review component
  and one game level. Do not add a prose heading such as bold `Statement.`
  to delimit the result. Existing `\MScomponent{ID}{statement}...` declarations
  remain readable as files whose entire body is typeset inside the theorem.
  To move surrounding prose in an existing statement, use the current template's
  statement macros and convert the declaration and component together.
- Keep branch prose in its components so the source and associated resources can be
  excluded if that branch retires. Active nodes can refer to declared results once
  the required proof has closed in tree order. Use explicit references for mathematical
  dependencies, rather than relying on earlier appearance.

The components of the dependency union are the targets, reciprocal statement/proof
pairs, transitive referenced interfaces and applicable conventions. The calculator
checks declaration order, first direct use, scope and cycles in the visible structure.
It cannot find a mathematical dependency left implicit in the text or determine
whether a proof establishes its paired statement. Reviewers check those questions.

The initial author and the Fixer choose how to organize their working drafts.
The decomposition Reviewer looks for a nontrivial intermediate conclusion that the
submitted Proof establishes explicitly or implicitly. The existing derivation must
support a separate statement and proof of that conclusion, and a later step in the
same argument must use it directly. [Proof gates in order](workers.md#proof-gates-in-order)

## Repairing legacy theorem layout

When a Reviewer finds prose inside a legacy theorem, the Fixer can use
`python3 scripts/manuscript.py migrate-statement STAGED/main.tex --component ID --formal-lines FIRST LAST`.
Select the inclusive source lines after reading the component. Keep the setup
that is part of the mathematical claim, even if it precedes a bold heading.
The command removes standalone bold `Statement.` and `Comment.` headings and
installs the current statement macros for a recognized legacy template.
Apply the result through the normal staged candidate, compilation and fresh review.

## External interfaces and compile checks

Write any used definition, normalization, hypotheses, parameter domain and exact
conclusion locally. Cite the exact publication or preprint and location. An externally
proved existence specification can live in a convention; fix one witness when multiple
consumers need the same one. A separately invoked external result is a labelled
theorem-like interface inside a convention. Give nontrivial transfer arguments their
own statements and proofs. Keep inline amsrefs bibliographic records in `main.tex`,
including confirmed zbMATH identifiers as nonprinting comments. Use literal local
paths for figures and TeX support files.

Run the helpers relative to the installed skill, supplying the project path:

```sh
python3 scripts/manuscript.py inspect /path/to/main.tex
python3 scripts/manuscript.py verify-pdf /path/to/main.tex
```

Compile the actual source associated with structural edits, and check its rendered
numbering and references. The verification helper compiles a private copy of the
active assembly with local TeX, checks unresolved cross-references and compares
the extracted PDF text to the real proof levels and adoption locations. It needs
`pdftotext` or Python's `pypdf`. A TeX failure reports the component path and line
when the engine provides them. Compilation checks the rendering and references.
Mathematical and route verdicts come from the verification workflow.

## Runtime interfaces

- `parse(main)` yields a public structural dictionary and a full dictionary with
  private TeX body and transition excerpts. `targets`, `main_results`, `cone`
  and `open_obligations` are ordered component ID lists. The digest covers the
  current assembly, component bodies and declared local rendering resources.
- `review_payload(main, component, gate)` prepares a detached packet for the
  current review gate. The coordinator supplies its dispatch/worker binding and
  attaches sources only for the source and reuse gates. A convention's opening
  packet uses only its first nonempty paragraph, local heading and adoption,
  inherited conventions, and explicitly cited prior statement interfaces.
- `materialize_snapshot(main, empty_directory)` atomically creates the filtered
  `main.tex` and its TeX/graphics resources. It preserves the working sources,
  removes inactive inputs and subtrees, and prunes inline bibliography entries
  without retained citations. Apply the review/route eligibility checks before
  producing a delivery snapshot. Give it to the game exporter and the public
  referee Writer when applicable. For an unpublished paper, provide it as part of
  the [Writer's verified script materials](writer.md#complete-paper).
  The game website links to the DOI or stable official record of each cited edition.

## Proof authority and provenance

Rewrite the target mathematics as the script's own Statement/Proof argument, independently reviewed. Do not cite target inputs in the script body or bibliography, including earlier versions, same-work formats, verified aliases and companion formalizations of the same result. Do not cite Lean code, declarations or formalizations or use them as proof authority. Private Lean checks are allowed; present the mathematical argument itself. Internal component references and independent eligible mathematical publications remain valid, including publications whose results also have Lean proofs. Preserve exact originals and provenance privately. Required public-game landing-page title, authors and version and the independent public-route comparison remain available.
