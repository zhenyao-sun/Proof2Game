"""Focused Writer regressions using synthetic math, real TeX builds and Markdown rendering."""
import base64
from contextlib import redirect_stderr, redirect_stdout
import hashlib
from io import StringIO
import json
from pathlib import Path
import shutil
from tempfile import TemporaryDirectory
import unittest
from unittest.mock import patch

import humanizer
import manuscript
import referee_markdown
import writer


ASSETS = Path(__file__).resolve().parent.parent / "assets"


class WriterTests(unittest.TestCase):
    def setUp(self):
        self.workspace = TemporaryDirectory(prefix="proof2game-writer-test-")
        self.addCleanup(self.workspace.cleanup)
        self.task = Path(self.workspace.name)
        self.snapshot = self.task / "snapshot"
        self.snapshot.mkdir()
        self.main = self.snapshot / "main.tex"
        self.main.write_text(
            r"""
\documentclass{article}
\begin{document}
\section{Main Results}
\MScomponent{plus-zero}{statement}{target.tex}{proof-plus-zero}{Theorem}{Additive identity}
\MScomponent{zero-plus}{statement}{other.tex}{proof-zero-plus}{Theorem}{Left identity}
\section{Detailed Proofs}
\MSnode{plus-zero}{0}
\MScomponent{proof-plus-zero}{proof}{proof.tex}{plus-zero}{}{}
\MSendnode
\MSnode{zero-plus}{0}
\MScomponent{proof-zero-plus}{proof}{other-proof.tex}{zero-plus}{}{}
\MSendnode
\end{document}
""",
            encoding="utf-8",
        )
        for name, body in {
            "target.tex": r"For every real number $x$, one has $x + 0 = x$.",
            "other.tex": r"For every real number $x$, one has $0 + x = x$.",
            "proof.tex": "Use the defining property of the additive identity.",
            "other-proof.tex": "Use commutativity and the defining property of the additive identity.",
        }.items():
            (self.snapshot / name).write_text(body, encoding="utf-8")
        self.snap, _ = manuscript.parse(self.main)
        self.approval = {
            "schema": 1, "snapshot_digest": self.snap["snapshot_digest"],
            "components": self.snap["cone"], "project_type": "unpublished",
            "cutoff": None, "math_review": "pass", "proof_obligations": "closed",
            "route_review": "pass",
        }
        self.approval_path = self.snapshot / "approval.json"
        self.write(self.approval_path, self.approval)
        self.draft = self.task / "draft"
        self.draft.mkdir()
        self.bundle = self.task / "bundle"
        self.run_dir = self.task / "run"
        self.guide = humanizer.Guide("v9.1.0", "a" * 40, b"---\nname: humanizer\n---\nSynthetic editorial guide.\n")
        cache_patch = patch.object(humanizer, "USER_CACHE", self.task / "host-cache")
        cache_patch.start()
        self.addCleanup(cache_patch.stop)
        self.checks_path = self.task / "checks.json"

    def start_writer(self, read_inputs):
        with patch.object(humanizer, "latest", return_value=self.guide):
            return writer.start_delivery(self.run_dir, read_inputs())

    def write(self, path, record):
        path.write_text(json.dumps(record), encoding="utf-8")

    def public_input(self):
        target = self.task / "target.json"
        original = self.task / "original.tex"
        original.write_text("Equation (1) asserts that every real is positive.", encoding="utf-8")
        report = self.task / "report.md"
        report.write_text("Original Eq. (1): set x = -1, which is real and not positive.", encoding="utf-8")
        original_digest = writer.digest(original.read_bytes())
        self.write(target, {
            "project_type": "public", "version": "v2",
            "public_date": "2024-01-02", "original_path": original.name, "sha256": original_digest,
        })
        self.approval.update(
            project_type="public", cutoff="2024-01-02", original_sha256=original_digest,
            report_sha256=writer.digest(report.read_bytes()), report_findings=[{
                "id": "F1", "location": "p. 1, equation (1)",
                "original_conclusion": "Every real is positive.",
                "evidence": "At x=-1 the hypothesis holds and the conclusion fails.",
                "verification": "Synthetic fixture: substitution into original Eq. (1).",
            }],
        )
        self.write(self.approval_path, self.approval)
        return target, report

    def draft_document(self, kind, body):
        name = f"writer-{kind}.tex"
        tex = self.draft / "main.tex"
        template = (ASSETS / name).read_text(encoding="utf-8").replace(r"\PaperTitle", "Two additive identities")
        tex.write_text(
            template.replace(r"\end{document}", body + "\n" + r"\end{document}"),
            encoding="utf-8",
        )
        return tex

    def self_check(self, candidate, **extra):
        bindings = ("input_digest", "source_digest", "pdf_sha256")
        if candidate["schema"] == 4:
            extra = {"paper_title": "Two additive identities", "title_render": "Above the first paragraph on p. 1.",
                     "proof_endings": "Synthetic fixture: inspected the proof locations given below.", **extra}
        if candidate["kind"] == "referee" and candidate["schema"] in writer.REFEREE_MARKDOWN_SCHEMAS:
            bindings = ("input_digest", "artifact_sha256")
            extra = {
                "openings": {key: paragraph.partition(". ")[0].rstrip(".") + "."
                             for key, paragraph in candidate["opening_paragraphs"].items()},
                "opening_judgment": "Read the contribution and the mathematical appraisal independently.",
                "italics": "Compared the original excerpts with the Markdown preview.",
                **extra,
            }
            extra["openings"]["major_count"] = candidate["issue_counts"]["major"]
        return {
            **{key: candidate[key] for key in bindings},
            "worker_session": "synthetic-test-session",
            "model": "gpt-6.2-sol", "effort": "ultra",
            "render": "Synthetic test evidence, PDF page 1.",
            "references": "Synthetic test evidence, references checked with stable TeX labels.",
            "humanizer": "Synthetic comparison: removed repeated wording and retained the identity's quantifier.",
            **extra,
        }

    def referee_document(self, summary, assessment, major, minor):
        path = self.draft / "referee.md"
        sections = zip(referee_markdown.SECTIONS, (summary, assessment, major, minor))
        path.write_text("# Referee report\n\n" + "\n\n".join(f"## {h}\n\n{body}" for h, body in sections))
        return path

    def test_each_new_writer_start_checks_upstream_and_returns_its_own_guide(self):
        paper = ["--kind", "paper", "--main", str(self.main)]
        newer = humanizer.Guide("v9.2.0", "b" * 40, self.guide.data + b"Another editing example.\n")
        with patch.object(humanizer, "latest", side_effect=[self.guide, newer]) as latest:
            for name, guide in (("initial", self.guide), ("revision", newer)):
                run = self.task / name
                with redirect_stdout(StringIO()) as output:
                    self.assertEqual(writer.main(["start", *paper, "--run", str(run)]), 0)
                writing_guide = json.loads(output.getvalue())["writing_guide"]
                self.assertEqual(writing_guide["version"], guide.version)
                self.assertEqual(Path(writing_guide["path"]).read_bytes(), guide.data)
            with redirect_stderr(StringIO()):
                self.assertEqual(writer.main(["start", *paper, "--run", str(run)]), 1)
            self.assertEqual(latest.call_count, 2)
        selected = (self.task / "initial" / "selected" / "SKILL.md").read_bytes()
        self.assertEqual(selected, self.guide.data)

    def test_upstream_failure_offers_verified_versions_and_waits_for_selection(self):
        inputs = ["--kind", "paper", "--main", str(self.main), "--run", str(self.run_dir)]
        cached = self.guide
        humanizer.remember(cached, self.run_dir)
        damaged = next((self.task / ".humanizer-cache").glob("*.json"))
        damaged.write_text(damaged.read_text().replace("Synthetic editorial", "Different"), encoding="utf-8")
        local = ["--use-local", cached.key, "--confirmation", "Use the cached release."]
        with patch.object(humanizer, "latest", side_effect=humanizer.Unverified("offline")) as latest:
            with redirect_stderr(StringIO()):
                self.assertEqual(writer.main(["start", *inputs, *local]), 1)
            with redirect_stdout(StringIO()) as output:
                self.assertEqual(writer.main(["start", *inputs]), 2)
            result = json.loads(output.getvalue())
            self.assertEqual(result["status"], "user_choice_required")
            self.assertEqual(set(result["available"]), {cached.key, f"{humanizer.BUNDLED_TAG}@{humanizer.BUNDLED_COMMIT}"})
            self.assertEqual(result["available"][cached.key]["selection"], "cached")
            self.assertFalse((self.run_dir / "selected").exists())
            with redirect_stderr(StringIO()):
                self.assertEqual(writer.main(["start", *inputs, *local[:2]]), 1)
            with redirect_stdout(StringIO()) as output:
                self.assertEqual(writer.main(["start", *inputs, *local]), 0)
            self.assertEqual(latest.call_count, 1)
        selected = json.loads(output.getvalue())["writing_guide"]
        self.assertEqual(selected["selection"], "cached")
        self.assertEqual(Path(selected["path"]).read_bytes(), cached.data)
        self.assertEqual(writer.read_record(self.run_dir / "selected/start.json")["confirmation"], local[-1])

    def test_lookup_resolves_a_formal_release_to_its_exact_git_blob(self):
        guide = self.guide
        tag = "b" * 40
        ref = f"refs/tags/{guide.version}"
        blob = f"blob {len(guide.data)}\0".encode("ascii") + guide.data
        file = {"type": "file", "path": "SKILL.md", "encoding": "base64",
                "content": base64.encodebytes(guide.data).decode("ascii"), "sha": hashlib.sha1(blob).hexdigest()}
        release = {"tag_name": guide.version, "draft": False, "prerelease": False}
        replies = {
            "/releases/latest": release,
            f"/git/ref/tags/{guide.version}": {"ref": ref, "object": {"type": "tag", "sha": tag}},
            f"/git/tags/{tag}": {"object": {"type": "commit", "sha": guide.commit}},
            f"/contents/SKILL.md?ref={guide.commit}": file,
        }
        with patch.object(humanizer, "get_json", side_effect=replies.__getitem__) as get_json:
            self.assertEqual(humanizer.latest(), guide)
            self.assertEqual([call.args[0] for call in get_json.call_args_list], list(replies))
            file["sha"] = "c" * 40
            with self.assertRaisesRegex(humanizer.Unverified, "differs from its Git blob"):
                humanizer.latest()
            release["prerelease"] = True
            with self.assertRaisesRegex(humanizer.Unverified, "not a formal release"):
                humanizer.latest()

    def test_paper_inspect_lists_only_sources_cited_in_the_snapshot(self):
        (self.snapshot / "proof.tex").write_text(r"Use \cite{alpha,beta}. % \cite{comment}")
        main = self.main.read_text().replace(r"\section{Main Results}", r"\cite{intro}\section{Main Results}")
        self.main.write_text(main.replace(r"\end{document}", r"""
\begin{bibdiv}\begin{biblist}
\bib{unused}{article}{title={A reference to \cite{unused-source}}}
\end{biblist}\end{bibdiv}\end{document}"""))
        clean, _ = manuscript.parse(self.main)
        self.write(self.approval_path, self.approval | {"snapshot_digest": clean["snapshot_digest"]})
        with redirect_stdout(StringIO()) as output:
            self.assertEqual(writer.main(["inspect", "--kind", "paper", "--main", str(self.main)]), 0)
        inspected = json.loads(output.getvalue())
        self.assertEqual(inspected["cited_keys"], ["alpha", "beta", "intro"])
        self.assertNotIn("writing_guide", inspected)
        self.assertNotIn("template", inspected)

    def test_requires_current_filtered_approval(self):
        self.assertEqual(writer.applicable_inputs("paper", self.main)["targets"], ["plus-zero", "zero-plus"])
        (self.snapshot / "target.tex").write_text("Changed theorem.", encoding="utf-8")
        with self.assertRaisesRegex(writer.Rejected, "does not match"):
            writer.applicable_inputs("paper", self.main)

    def test_writer_gets_confirmed_targets_without_treating_a_root_dependency_as_a_target(self):
        self.write(self.approval_path, {**self.approval, "targets": ["zero-plus"]})
        with self.assertRaisesRegex(ValueError, "beyond the confirmed target dependencies"):
            writer.approved_snapshot(self.main)
        proof = self.snapshot / "other-proof.tex"
        proof.write_text(proof.read_text() + r" Now apply Theorem~\ref{ms:plus-zero}.")
        snapshot, _ = manuscript.parse(self.main)
        self.write(self.approval_path, {**self.approval, "snapshot_digest": snapshot["snapshot_digest"],
                                         "targets": ["zero-plus"]})
        self.assertEqual(writer.approved_snapshot(self.main)[1], ["zero-plus"])

    def test_legacy_public_findings_remain_bound_and_public_cannot_write_paper(self):
        target, report = self.public_input()
        self.assertEqual(writer.applicable_inputs("referee", self.main, target)["report_findings"][0]["id"], "F1")
        with self.assertRaisesRegex(writer.Rejected, "unpublished project"):
            writer.applicable_inputs("paper", self.main)
        self.approval["report_findings"] = []
        self.write(self.approval_path, self.approval)
        with self.assertRaisesRegex(writer.Rejected, "approved manuscript comparison"):
            writer.applicable_inputs("referee", self.main, target)
        self.approval["report_findings"] = [{
            "id": "test", "location": "line 1", "original_conclusion": "all reals positive",
            "evidence": "x=-1", "verification": "substitution",
        }]
        self.write(self.approval_path, self.approval)
        report.write_text("Unverified change.", encoding="utf-8")
        with self.assertRaisesRegex(writer.Rejected, "differs"):
            writer.applicable_inputs("referee", self.main, target)

    def test_public_comparison_without_findings_binds_both_inputs_and_the_markdown(self):
        target, report = self.public_input()
        original = self.task / "original.tex"
        original.write_text("The two additive identities are x+0=x and 0+x=x.", encoding="utf-8")
        original_record = writer.read_record(target)
        original_record["sha256"] = writer.digest(original.read_bytes())
        self.write(target, original_record)
        self.approval.update(referee_comparison=True, report_findings=[], report_sha256=None,
                             original_sha256=original_record["sha256"])
        self.write(self.approval_path, self.approval)
        report.rename(report.with_name("unrelated-notes.md"))
        read_inputs = lambda: writer.applicable_inputs("referee", self.main, target)
        self.assertEqual(read_inputs()["report_findings"], [])
        md = self.referee_document("Version v2 gives the two additive identities.",
                                    "The use of commutativity makes the second argument easy to follow.",
                                    "No major issues.", "No minor issues.")
        args = ["--kind", "referee", "--main", str(self.main), "--target", str(target)]
        with patch.object(humanizer, "latest", return_value=self.guide), redirect_stdout(StringIO()):
            self.assertEqual(writer.main(["start", *args, "--run", str(self.run_dir)]), 0)
        with redirect_stdout(StringIO()) as output:
            result = writer.main(["prepare", *args, "--run", str(self.run_dir),
                                  "--markdown", str(md), "--bundle", str(self.bundle)])
        self.assertEqual(result, 0)
        candidate = json.loads(output.getvalue())
        self.assertEqual((self.bundle / "referee.md").read_bytes(), md.read_bytes())
        comparison = {"plus-zero": {"original": "line 1, first identity", "script": "target.tex and proof.tex",
                                    "report": "p. 1, Assessment"}}
        checks = self.self_check(candidate, scope="Both results were compared with the original.",
                                 comparison=comparison, findings={}, issues={"major": [], "minor": []},
                                 diagnosis_only="Both lists explicitly record that there are no issues.")
        self.write(self.checks_path, checks)
        with self.assertRaisesRegex(writer.Rejected, "Compare every approved target"):
            writer.finish_delivery("referee", self.bundle, self.checks_path, read_inputs)
        comparison["zero-plus"] = {"original": "line 1, second identity", "script": "other.tex and other-proof.tex",
                                   "report": "p. 1, Assessment"}
        self.write(self.checks_path, checks)
        finished = writer.finish_delivery("referee", self.bundle, self.checks_path, read_inputs)
        self.assertEqual(finished["humanizer"], self.guide.provenance("upstream"))
        self.assertEqual(finished, writer.verify_delivery("referee", self.bundle, read_inputs))
        self.assertEqual(finished, writer.finish_delivery("referee", self.bundle, self.checks_path, read_inputs))
        legacy_bundle = self.task / "legacy-markdown"
        legacy_bundle.mkdir()
        (legacy_bundle / "referee.md").write_bytes(md.read_bytes())
        legacy = candidate | {"schema": 3, "humanizer": writer.LEGACY_HUMANIZER,
                              "input_digest": writer.record_digest(read_inputs())}
        self.write(legacy_bundle / "candidate.json", legacy)
        self.write(legacy_bundle / "receipt.json", legacy | {"checks": checks | {"input_digest": legacy["input_digest"]}})
        self.assertEqual(writer.verify_delivery("referee", legacy_bundle, read_inputs)["schema"], 3)
        replacement_guide = humanizer.Guide("v9.2.0", "b" * 40, self.guide.data + b"Additional guidance.\n")
        replacement_run = self.task / "replacement-run"
        replacement_bundle = self.task / "replacement"
        with patch.object(humanizer, "latest", return_value=replacement_guide), redirect_stdout(StringIO()):
            self.assertEqual(writer.main(["start", *args, "--run", str(replacement_run)]), 0)
        replacement = writer.prepare_report(md, replacement_bundle, read_inputs, replacement_run)
        self.assertNotEqual(replacement["input_digest"], finished["input_digest"])
        self.assertEqual(replacement["humanizer"], replacement_guide.provenance("upstream"))
        guide = self.bundle / "humanizer.md"
        guide.write_bytes(self.guide.data + b"A different guide.\n")
        with self.assertRaisesRegex(humanizer.Unverified, "retained guide"):
            writer.verify_delivery("referee", self.bundle, read_inputs)
        guide.write_bytes(self.guide.data)
        (self.bundle / "referee.md").write_bytes(md.read_bytes() + b"\nChanged.")
        with self.assertRaisesRegex(writer.Rejected, "Markdown file has changed"):
            writer.verify_delivery("referee", self.bundle, read_inputs)
        (self.bundle / "referee.md").write_bytes(md.read_bytes())
        script = self.snapshot / "other-proof.tex"
        unchanged = script.read_bytes()
        script.write_text("Changed proof.", encoding="utf-8")
        with self.assertRaisesRegex(writer.Rejected, "does not match"):
            writer.verify_delivery("referee", self.bundle, read_inputs)
        script.write_bytes(unchanged)
        original.write_text("A different original.", encoding="utf-8")
        with self.assertRaisesRegex(writer.Rejected, "bytes differ"):
            writer.verify_delivery("referee", self.bundle, read_inputs)

    @unittest.skipUnless(shutil.which("latexmk") and shutil.which("kpsewhich"), "TeX tools unavailable")
    def test_independent_paper_build_checks_files_without_writer_self_check(self):
        tex = self.draft / "main.tex"
        tex.write_text(r"""
\documentclass{article}
\title{An unrelated exposition}
\author{A. Example}
\begin{document}
\maketitle
\input{discussion}
\bibliographystyle{plain}
\bibliography{sources}
\end{document}
""", encoding="utf-8")
        (self.draft / "discussion.tex").write_text(r"An independent discussion citing \cite{sample}.", encoding="utf-8")
        (self.draft / "sources.bib").write_text(
            "@article{sample, author={Sample, A.}, title={Sample reference}, journal={Example}, year={2020}}",
            encoding="utf-8",
        )
        read_inputs = lambda: writer.applicable_inputs("paper", self.main)
        with self.assertRaisesRegex(writer.Rejected, "before dispatching Writer"):
            writer.compile_delivery("paper", tex, self.bundle, "pdflatex", read_inputs, self.run_dir)
        self.start_writer(read_inputs)
        candidate = writer.compile_delivery("paper", tex, self.bundle, "pdflatex", read_inputs, self.run_dir)
        self.assertEqual(candidate["schema"], writer.PAPER_SCHEMA)
        self.assertEqual(set(candidate["source_files"]), {"main.tex", "discussion.tex", "sources.bib"})
        self.assertEqual(candidate["humanizer"], self.guide.provenance("upstream"))
        import pymupdf
        with pymupdf.open(self.bundle / "paper.pdf") as paper:
            visible = "".join(page.get_text() for page in paper)
        self.assertIn("A. Example", visible)
        self.assertIn("Sample reference", visible)
        args = ["--kind", "paper", "--main", str(self.main), "--bundle", str(self.bundle)]
        with redirect_stdout(StringIO()) as output:
            self.assertEqual(writer.main(["finish", *args]), 0)
        receipt = json.loads(output.getvalue())
        self.assertEqual(candidate, receipt)
        self.assertEqual(receipt, writer.verify_delivery("paper", self.bundle, read_inputs))
        self.assertEqual(receipt, writer.finish_delivery("paper", self.bundle, None, read_inputs))
        (self.bundle / "source/discussion.tex").write_text("Changed after compiling.", encoding="utf-8")
        with self.assertRaisesRegex(writer.Rejected, "sources have changed"):
            writer.verify_delivery("paper", self.bundle, read_inputs)

    def test_public_last_target_withdrawal_uses_preserved_evidence_without_snapshot(self):
        target, _ = self.public_input()
        withdrawal = self.task / "withdrawal.json"
        authorization = self.approval | {
            "snapshot_digest": None, "kind": "referee", "reason": "last-target-withdrawn",
            "withdrawal": {
                "targets": ["thm:positivity"], "counterexample": "$x=-1$",
                "evidence": "Substitute into the original Eq. (1)",
                "user_confirmation": "Synthetic user confirmation of the final target withdrawal.",
            },
        }
        authorization["report_findings"][0]["confirmed_revision"] = {
            "new_conclusion": "A strictly smaller set of reals meets the property.",
            "user_confirmation": "Verified revision in synthetic private approval.",
        }
        self.write(withdrawal, authorization)
        read_inputs = lambda: writer.applicable_inputs("referee", target=target, withdrawal=withdrawal)
        md = self.referee_document("Version v2 makes a claim about positive real numbers.",
                                   "One major issue invalidates the claim in equation (1).",
                                   "1. Page 1, equation (1).\n\n   > *Every real is positive.*\n\n"
                                   "   The real number $-1$ is negative.", "No minor issues.")
        self.start_writer(read_inputs)
        candidate = writer.prepare_report(md, self.bundle, read_inputs, self.run_dir)
        self.assertIsNone(candidate["snapshot_digest"])
        checks = self.self_check(
            candidate, scope="Only the original conclusion and counterexample are discussed.",
            findings={"F1": {"original_location": "Major Issues, item 1, equation (1)",
                             "evidence": "Major Issues, item 1, the value -1"}},
            withdrawal="page 1, Major Issues, item 1",
            diagnosis_only="The item ends at the counterexample to the quoted assertion.",
            issues={"major": [{"location": "p. 1, equation (1)", "quotation": "every real is positive",
                               "problem": "The assertion fails at -1."}], "minor": []},
        )
        checks.pop("humanizer")
        for missing in ("diagnosis_only", "issues", "openings", "opening_judgment", "italics"):
            with self.subTest(missing=missing), self.assertRaises(writer.Rejected):
                writer.check_evidence({k: v for k, v in checks.items() if k != missing}, read_inputs(), candidate)
        for invalid in ({"major": [], "minor": []}, {"major": [{"location": "p. 1"}], "minor": []}):
            with self.subTest(invalid=invalid), self.assertRaises(writer.Rejected):
                writer.check_evidence(checks | {"issues": invalid}, read_inputs(), candidate)
        for field in ("original_location", "evidence"):
            incomplete = {k: v for k, v in checks["findings"]["F1"].items() if k != field}
            with self.subTest(field=field), self.assertRaisesRegex(writer.Rejected, field):
                writer.check_evidence(checks | {"findings": {"F1": incomplete}}, read_inputs(), candidate)
        for conflict in ({"major_count": 2}, {"summary": "The paper gives a result."}):
            with self.subTest(conflict=conflict), self.assertRaises(writer.Rejected):
                writer.check_evidence(checks | {"openings": checks["openings"] | conflict}, read_inputs(), candidate)
        self.write(self.checks_path, checks)
        writer.finish_delivery("referee", self.bundle, self.checks_path, read_inputs)
        self.assertEqual(writer.verify_delivery("referee", self.bundle, read_inputs)["kind"], "referee")
        self.write(withdrawal, authorization | {"revoked": "Counterexample has a new material issue."})
        with self.assertRaisesRegex(writer.Rejected, "actual authorization"):
            writer.verify_delivery("referee", self.bundle, read_inputs)
        self.write(withdrawal, authorization)
        (self.task / "original.tex").write_text("Different version.", encoding="utf-8")
        with self.assertRaisesRegex(writer.Rejected, "bytes differ"):
            writer.verify_delivery("referee", self.bundle, read_inputs)

    @unittest.skipUnless(shutil.which("latexmk") and shutil.which("kpsewhich"), "TeX tools unavailable")
    def test_missing_required_source_file_stops_delivery(self):
        tex = self.draft_document("paper", r"\input{missing-source}")
        read_inputs = lambda: writer.applicable_inputs("paper", self.main)
        self.start_writer(read_inputs)
        with self.assertRaisesRegex(writer.Rejected, "Compilation failed"):
            writer.compile_delivery("paper", tex, self.bundle, "pdflatex", read_inputs, self.run_dir)
        self.assertFalse(self.bundle.exists())

    def test_visible_referee_sections_have_text_and_follow_the_required_order(self):
        target, _ = self.public_input()
        read_inputs = lambda: writer.applicable_inputs("referee", self.main, target)
        self.start_writer(read_inputs)
        md = self.referee_document("First.", "", "A major issue.", "No minor issues.")
        with self.assertRaisesRegex(ValueError, "Empty referee section: Assessment"):
            writer.prepare_report(md, self.bundle, read_inputs, self.run_dir)
        md = self.referee_document("First.", "Second.", "Third.", "Fourth.")
        md.write_text(md.read_text().replace("## Summary", "## First"))
        with self.assertRaisesRegex(ValueError, "in order"):
            writer.prepare_report(md, self.bundle, read_inputs, self.run_dir)

    def test_quote_styling_in_lists_and_elsewhere_in_the_report(self):
        for quote in ('"a naked quotation"', '“*partly* italic”', '> $x = 0$', '> *The equality* $x=0$.'):
            with self.subTest(quote=quote), self.assertRaisesRegex(ValueError, "Italicize"):
                md = self.referee_document("The passage reads\n\n" + quote, "Assessment.", "None.", "None.")
                referee_markdown.inspect(md.read_bytes())
        md = self.referee_document('The paper uses *“a short phrase”*.', 'One major issue affects the result.',
                                   '1. Equation (1).\n\n   > *$x=0$*\n\n   A counterexample exists.', 'None.')
        self.assertEqual(referee_markdown.inspect(md.read_bytes())["issue_counts"], {"major": 1, "minor": 0})
        for sentence, expected in (("Two major issues invalidate the first claim.", 1),
                                   ("The proof has an interesting structure.", 2)):
            self.assertFalse(referee_markdown.count_matches(sentence, expected))
        self.assertTrue(referee_markdown.count_matches("Twenty-one major issues undermine the estimate.", 21))
        self.assertTrue(referee_markdown.is_opening("Eq. (1) states the claim. Further details follow.",
                                                    "Eq. (1) states the claim."))
        displaced = "The paper is interesting. Two major issues undermine the proof."
        self.assertFalse(referee_markdown.is_opening(displaced, displaced))

    def legacy_pdf_candidate(self, kind, schema, inputs):
        from test_intake import make_pdf

        bundle = self.task / f"historical-{kind}-v{schema}"
        source = bundle / "source"
        source.mkdir(parents=True)
        (source / "main.tex").write_text(r"\documentclass{article}\begin{document}Historical draft.\end{document}")
        pdf = bundle / f"{kind}.pdf"
        make_pdf(pdf)
        manifest = {k: writer.digest(v) for k, v in writer.source_files(source).items()}
        candidate = {"schema": schema, "kind": kind, "snapshot_digest": inputs["snapshot_digest"],
                     "input_digest": writer.record_digest(inputs), "source_files": manifest,
                     "source_digest": writer.record_digest(manifest), "entrypoint": "main.tex",
                     "pdf": pdf.name, "pdf_sha256": writer.digest(pdf.read_bytes())}
        if schema in (2, 4):
            candidate["humanizer"] = writer.LEGACY_HUMANIZER
        return bundle, candidate

    def test_sealed_titleless_papers_remain_verifiable(self):
        inputs = writer.applicable_inputs("paper", self.main)
        for schema in (1, 2, 4):
            with self.subTest(schema=schema):
                bundle, candidate = self.legacy_pdf_candidate("paper", schema, inputs)
                checks = self.self_check(candidate, fidelity="Synthetic historical proof checked.",
                                         targets={t: {"statement": "p. 1", "proof": "p. 1"} for t in inputs["targets"]})
                if schema == 1:
                    checks.pop("humanizer")
                self.write(bundle / "candidate.json", candidate)
                self.write(self.checks_path, checks)
                with self.assertRaisesRegex(writer.Rejected, "unfinished legacy"):
                    writer.finish_delivery("paper", bundle, self.checks_path, lambda: inputs)
                self.write(bundle / "receipt.json", candidate | {"checks": checks})
                self.assertEqual(writer.verify_delivery("paper", bundle, lambda: inputs)["checks"], checks)
        bundle, compiled = self.legacy_pdf_candidate("paper", 5, inputs)
        self.write(bundle / "candidate.json", compiled)
        self.write(bundle / "receipt.json", compiled)
        self.assertEqual(writer.verify_delivery("paper", bundle, lambda: inputs), compiled)

    def test_legacy_checked_referee_pdfs_verify(self):
        target, _ = self.public_input()
        inputs = writer.applicable_inputs("referee", self.main, target)
        for schema in (1, 2):
            with self.subTest(schema=schema):
                bundle, candidate = self.legacy_pdf_candidate("referee", schema, inputs)
                checks = self.self_check(candidate, scope="Original compared.", findings={"F1": {
                    "original_location": "p. 1", "evidence": "p. 1", "affected_conclusion": "p. 1"}})
                if schema == 1:
                    checks.pop("humanizer")
                else:
                    checks.update(diagnosis_only="Diagnosis checked.", issues={"major": [
                        {"location": "eq. 1", "quotation": "positive", "problem": "Negative reals."}], "minor": []})
                self.write(bundle / "candidate.json", candidate)
                self.write(bundle / "receipt.json", candidate | {"checks": checks})
                self.assertEqual(writer.verify_delivery("referee", bundle, lambda: inputs)["schema"], schema)


if __name__ == "__main__":
    unittest.main()
