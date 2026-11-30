"""Regression tests for detached and progressive Reviewer inputs."""

import hashlib
import json
from pathlib import Path
import shlex
import shutil
import subprocess
import sys
import tempfile
import unittest
from unittest.mock import patch

import manuscript
import review_dispatch


ASSETS = Path(__file__).resolve().parents[1] / "assets"
CUTOFF = "2023-05-15"


class ReviewDispatchTest(unittest.TestCase):
    def setUp(self):
        temporary = tempfile.TemporaryDirectory()
        self.addCleanup(temporary.cleanup)
        root = Path(temporary.name)
        self.task = root / ".proof2game" / "task"
        self.task.mkdir(parents=True)
        self.scratch = root / "packets"
        self.scratch.mkdir()
        self.main = self.task / "main.tex"
        shutil.copyfile(ASSETS / "script-template.tex", self.main)
        shutil.copytree(ASSETS / "script-example", self.task / "components")

    def append_component(self, filename, text):
        with (self.task / "components" / filename).open("a", encoding="utf-8") as handle:
            handle.write("\n\n" + text + "\n")

    def action(self, component, gate):
        return {
            "role": "reviewer", "token": "pending-gate", "waiting": None,
            "component": component, "gate": gate,
            "snapshot_digest": manuscript.parse(self.main)[0]["snapshot_digest"],
            "source_blind": gate not in manuscript.LITERATURE_GATES,
            "independent_of_target": True, "identity": None,
            "model": "gpt-6-luna", "effort": "high", "tool_release": "installed-release",
            "prior_findings": "PREVIOUS_FINDING_CANARY",
            "theorem_uses": None,
            "prior_theorem_judgments": [{"reason": "EXACT_THEOREM_JUDGMENT_CANARY"}],
            "confirmed_theorem_defects": [],
            "supplemental": False,
            "target_path": "TARGET_FILE_CANARY.pdf",
            "source_resolution": {
                "source": "EXTERNAL_CITATION_CANARY", "required": False,
                "location": "source location", "status": "waived",
                "evidence": "USER_REPLY_CANARY",
            },
        }

    def test_statement_remains_blind_until_sources(self):
        self.append_component("main-proof.tex", "PAIRED_PROOF_CANARY")
        self.append_component("setting.tex", "% UNPUBLISHED_WORKER_NOTE_CANARY")
        for gate in ("expression", "self_contained", "mathematics"):
            with self.subTest(gate=gate):
                packet = review_dispatch.build_packet(self.main, self.action("main", gate), cutoff=CUTOFF)
                serialized = json.dumps(packet)
                self.assertTrue(packet["source_blind"])
                self.assertTrue(packet["target_independent"])
                for forbidden in ("PAIRED_PROOF_CANARY", "TARGET_FILE_CANARY", "PREVIOUS_FINDING_CANARY",
                                  "EXTERNAL_CITATION_CANARY", "UNPUBLISHED_WORKER_NOTE_CANARY",
                                  "EXACT_THEOREM_JUDGMENT_CANARY", CUTOFF):
                    self.assertNotIn(forbidden, serialized)
                self.assertIn("current_text", packet)
                message = review_dispatch.worker_prompt(packet, self.scratch / "gate.json", "sha256")
                self.assertIn("Omit the sources field entirely", message)
                self.assertNotIn("waiting-source", message)
                self.assertNotIn("source_version", message)
                self.assertIn("nonempty English evidence string", message)
                self.assertIn("separate nonempty top-level strings", message)
                if gate == "expression":
                    self.assertEqual(packet["statement_navigation"]["proof_location"], "2.1")

        packet = review_dispatch.build_packet(self.main, self.action("main", "sources"), cutoff=CUTOFF)
        serialized = json.dumps(packet)
        self.assertFalse(packet["source_blind"])
        self.assertNotIn("PAIRED_PROOF_CANARY", serialized)
        self.assertNotIn("paired_proof_limited_application_check", packet)
        self.assertEqual(packet["source_cutoff"], CUTOFF)
        self.assertIn("EXTERNAL_CITATION_CANARY", serialized)
        self.assertNotIn("USER_REPLY_CANARY", serialized)
        self.assertNotIn("TARGET_FILE_CANARY", serialized)

    def test_statement_source_packet_only_exposes_relevant_proof_passages(self):
        self.append_component("main.tex", r"The Statement invokes \cite{visible}.")
        self.append_component("main-proof.tex", r"APPLICATION_CANARY verifies \cite{visible} here.")
        self.append_component("main-proof.tex", r"UNRELATED_CANARY uses \cite{proof-only}.")
        for gate in manuscript.LITERATURE_GATES:
            with self.subTest(gate=gate):
                packet = review_dispatch.build_packet(self.main, self.action("main", gate), cutoff=CUTOFF)
                proof = packet["paired_proof_limited_application_check"]["text"]
                self.assertIn("APPLICATION_CANARY", proof)
                self.assertNotIn("UNRELATED_CANARY", proof)
                self.assertNotIn("proof-only", proof)
        proof = review_dispatch.build_packet(self.main, self.action("main-proof", "sources"), cutoff=CUTOFF)
        self.assertIn("UNRELATED_CANARY", proof["current_text"])

    def test_only_theorem_gate_allows_later_judgment_material_and_prior_judgments(self):
        gate = manuscript.EXTERNAL_THEOREM_GATE
        action = self.action("main", gate)
        action["theorem_uses"] = [{"statement": "THEOREM_STATEMENT_CANARY", "use": "SCRIPT_USE_CANARY"}]
        verified = [{"id": "exact-paper", "version": "v4", "pdf_path": "VERIFIED_PDF_CANARY.pdf"}]
        packet = review_dispatch.build_packet(self.main, action, cutoff=CUTOFF, theorem_sources=verified)
        serialized = json.dumps(packet)
        self.assertEqual(packet["script_reference_cutoff"], CUTOFF)
        self.assertNotIn("source_cutoff", packet)
        self.assertNotIn("source_resolution", packet)
        for field in ("EXACT_THEOREM_JUDGMENT_CANARY", "THEOREM_STATEMENT_CANARY", "SCRIPT_USE_CANARY",
                      "VERIFIED_PDF_CANARY"):
            self.assertIn(field, serialized)
        for field in ("TARGET_FILE_CANARY", "PREVIOUS_FINDING_CANARY"):
            self.assertNotIn(field, serialized)
        prompt = review_dispatch.worker_prompt(packet, self.scratch / "gate.json", "sha256")
        self.assertIn("Choose your own methods, tools", prompt)
        self.assertIn("corrections or independent proofs are allowed", prompt)
        self.assertIn("gives a materially faulty proof is a nonpass", prompt)
        self.assertIn("one-sentence reason", prompt)
        self.assertNotIn("Exclude results, arguments and corrections", prompt)
        reuse = review_dispatch.build_packet(self.main, self.action("main", "reuse"), cutoff=CUTOFF)
        self.assertEqual(reuse["source_cutoff"], CUTOFF)
        self.assertNotIn("prior_theorem_judgments", reuse)
        self.assertNotIn("theorem_sources", reuse)

    def test_statement_expression_explains_blank_adjacent_prose(self):
        packet = review_dispatch.build_packet(self.main, self.action("main", "expression"), cutoff=CUTOFF)
        self.assertFalse(packet["adjacent_prose"].strip())
        self.assertEqual(packet["preceding_component"]["id"], "setting")
        message = review_dispatch.worker_prompt(packet, self.scratch / "gate.json", "sha256")
        self.assertIn("A blank adjacent_prose field means no intervening prose is written", message)
        self.assertIn("Use the supplied preceding_component or preceding_proof_transition_excerpt", message)
        self.assertIn("Flag a missing transition only if the manuscript needs one", message)
        self.assertIn("Request only a precise excerpt", message)
        self.assertEqual(packet["statement_layout"], {"mode": "explicit_result", "embedded_headings": []})

    def test_legacy_packet_reports_actual_layout_without_requiring_legacy_conversion(self):
        self.main.write_text(self.main.read_text().replace(r"\MSstatement{main}", r"\MScomponent{main}{statement}"))
        path = self.task / "components/main.tex"
        path.write_text(r"If \(x\ge0\), then \(x^2+x+1\ge1\)." "\n")
        packet = review_dispatch.build_packet(self.main, self.action("main", "expression"), cutoff=CUTOFF)
        self.assertEqual(packet["statement_layout"], {"mode": "whole_component", "embedded_headings": []})
        self.append_component("main.tex", r"\noindent\textup{\textbf{Comment.}}" "\nAn application follows.")
        packet = review_dispatch.build_packet(self.main, self.action("main", "expression"), cutoff=CUTOFF)
        self.assertEqual(packet["statement_layout"]["embedded_headings"], [{"line": 4, "heading": "Comment."}])
        message = review_dispatch.worker_prompt(packet, self.scratch / "gate.json", "sha256")
        self.assertIn("even without headings", message)
        self.assertIn("A clean legacy body", message)

    def test_nested_statement_navigation_separates_the_enclosing_proof(self):
        packet = review_dispatch.build_packet(self.main, self.action("lower-bound", "expression"), cutoff=CUTOFF)
        self.assertNotIn("heading", packet)
        self.assertEqual(packet["surrounding_heading"], "Positivity: Proof of Theorem main")
        self.assertEqual(packet["statement_navigation"],
                         {"kind": "Lemma", "title": "A nonnegative square", "proof_location": "2.1.1"})
        message = review_dispatch.worker_prompt(packet, self.scratch / "gate.json", "sha256")
        self.assertIn("surrounding_heading names the enclosing section or proof node", message)
        self.assertIn("statement_navigation describes this Statement", message)

    def test_decomposition_dispatch_limits_review_to_the_submitted_argument(self):
        self.append_component("lower-bound-proof.tex", "DEPENDENCY_PROOF_CANARY")
        packet = review_dispatch.build_packet(self.main, self.action("main-proof", "decomposition"), cutoff=CUTOFF)
        self.assertTrue(packet["source_blind"])
        self.assertEqual(packet["paired_statement"]["id"], "main")
        self.assertEqual([row["id"] for row in packet["direct_statement_interfaces"]], ["lower-bound"])
        for excluded in ("DEPENDENCY_PROOF_CANARY", "EXTERNAL_CITATION_CANARY", "PREVIOUS_FINDING_CANARY",
                         "TARGET_FILE_CANARY", "EXACT_THEOREM_JUDGMENT_CANARY", CUTOFF):
            self.assertNotIn(excluded, json.dumps(packet))
        message = review_dispatch.worker_prompt(packet, self.scratch / "gate.json", "sha256")
        rubric = (Path(review_dispatch.__file__).resolve().parent.parent / "references" / "decomposition.md").read_text(encoding="utf-8").strip()
        self.assertIn(rubric, message)
        worker_rules = (Path(review_dispatch.__file__).resolve().parent.parent / "references" / "workers.md").read_text(encoding="utf-8")
        self.assertGreaterEqual(worker_rules.count("(decomposition.md)"), 2)
        for instruction in ("independent nontrivial mathematical proof obligation", "Merely being separately expressible", "explicit or implicit", "proved using the existing derivation",
                            "in evidence identify the later step that directly uses it",
                            "If you identify no such conclusion, return pass", "several substantive inferences",
                            "would arise only from rewriting the proof or taking a different route",
                            "Use only the detached packet", "A chain of routine direct steps is still routine",
                            "finite expectation of a nonnegative quantity", "positive minimum",
                            "ordinary tower-property identity", "beyond composing routine facts and immediate hypothesis checks"):
            self.assertIn(instruction, message)

    def test_binder_requires_top_level_evidence_before_a_receipt(self):
        packet = {"token": "tok", "snapshot_digest": "fixture", "component": "main-proof", "gate": "mathematics"}
        path = self.scratch / "gate.json"
        raw = review_dispatch.packet_bytes(packet)
        path.write_bytes(raw)
        digest = hashlib.sha256(raw).hexdigest()
        cmd = [sys.executable, "-c", review_dispatch.FORMAT_RECEIPT, str(path), digest]
        for invalid in ({}, {"evidence": " "}, {"evidence": {"details": "synthetic"}}):
            bad = subprocess.run(cmd, input=json.dumps({"verdict": "pass", **invalid}), text=True, capture_output=True)
            self.assertNotEqual(bad.returncode, 0)
            self.assertIn("top-level evidence", bad.stderr)
            self.assertFalse(path.with_name("receipt.json").exists())
        good = subprocess.run(cmd, input=json.dumps({"verdict": "pass", "evidence": "Synthetic check"}),
                              text=True, capture_output=True, check=True)
        self.assertEqual(path.with_name("receipt.json").read_text(), good.stdout)

    def test_binder_checks_literal_source_locator_and_saves_exact_receipt(self):
        packet = {"token": "tok", "snapshot_digest": "fixture", "component": "main-proof", "gate": "sources"}
        path = self.scratch / "gate.json"
        raw = review_dispatch.packet_bytes(packet)
        path.write_bytes(raw)
        digest = hashlib.sha256(raw).hexdigest()
        cmd = [sys.executable, "-c", review_dispatch.FORMAT_RECEIPT, str(path), digest]
        source = {"id": "src", "sha256": "sha", "locators": {"Proposition 12(a) (weighted transition)": [18]}}
        use = {"id": "src", "sha256": "sha", "locator": "Proposition 12(a)", "statement": "Claim", "use": "Application"}
        verdict = {"verdict": "pass", "evidence": "Synthetic", "sources": [source], "theorem_uses": [use]}
        bad = subprocess.run(cmd, input=json.dumps(verdict), text=True, capture_output=True)
        self.assertNotEqual(bad.returncode, 0)
        self.assertIn("exact literal key", bad.stderr)
        self.assertFalse(path.with_name("receipt.json").exists())
        use["locator"] = next(iter(source["locators"]))
        good = subprocess.run(cmd, input=json.dumps(verdict), text=True, capture_output=True, check=True)
        self.assertEqual(path.with_name("receipt.json").read_text(), good.stdout)
        self.assertEqual(json.loads(good.stdout)["token"], "tok")

    def test_binder_requires_exact_external_theorem_coverage(self):
        use = {"id": "src", "sha256": "sha", "locator": "Theorem 2 (exact)"}
        packet = {"token": "tok", "snapshot_digest": "fixture", "component": "main-proof",
                  "gate": "external_theorems", "theorem_uses": [use]}
        path = self.scratch / "gate.json"
        raw = review_dispatch.packet_bytes(packet)
        path.write_bytes(raw)
        digest = hashlib.sha256(raw).hexdigest()
        cmd = [sys.executable, "-c", review_dispatch.FORMAT_RECEIPT, str(path), digest]
        verdict = {"verdict": "pass", "evidence": "Synthetic"}
        valid = {**use, "reason": "Verified"}
        for invalid in ({}, {"theorems": []}, {"theorems": [{**valid, "locator": "Theorem 2"}]},
                        {"theorems": [use]}, {"theorems": [valid, valid]}):
            bad = subprocess.run(cmd, input=json.dumps({**verdict, **invalid}), text=True, capture_output=True)
            self.assertNotEqual(bad.returncode, 0)
        good = subprocess.run(cmd, input=json.dumps({**verdict, "theorems": [valid]}), text=True,
                              capture_output=True, check=True)
        self.assertEqual(path.with_name("receipt.json").read_text(), good.stdout)

    def test_external_gates_distinguish_local_proofs_from_external_interfaces(self):
        for gate in ("sources", "external_theorems", "reuse"):
            packet = review_dispatch.build_packet(self.main, self.action("main-proof", gate), cutoff=CUTOFF)
            message = review_dispatch.worker_prompt(packet, self.scratch / "gate.json", "sha256")
            self.assertIn("Use supplied manuscript-local Statement interfaces as premises", message)
            self.assertIn("Do not recursively re-audit a citation", message)
            self.assertIn("interface that is itself an externally established result", message)
            self.assertIn("even if it has a manuscript label", message)
            self.assertIn("Ambient citations alone are not theorem uses", message)
            self.assertIn("Routine mathematical background may need no citation", message)

    def test_external_lookup_requires_a_gate_specific_reason(self):
        for gate in ("sources", "reuse"):
            with self.subTest(gate=gate):
                action = self.action("main-proof", gate)
                action.pop("source_resolution")
                packet = review_dispatch.build_packet(self.main, action, cutoff=CUTOFF)
                message = review_dispatch.worker_prompt(packet, self.scratch / "gate.json", "sha256")
                self.assertIn("return pass with sources:[] without a lookup", message)
                self.assertIn("concrete external source needed at this gate", message)
                self.assertIn("verify the eligible original PDF directly", message)
                self.assertIn("requires a source wait", message)
                self.assertIn("omit it if unknown", message)
                self.assertIn("Identify the missing external work and its use in evidence", message)
                self.assertIn('{"Theorem 2": [8], "Lemma 3": [9, 10]}', message)
                if gate == "sources":
                    self.assertIn("Manuscript-local references do not require an external PDF", message)
                else:
                    self.assertIn("no concrete reuse opportunity", message)

    def test_convention_opening_omits_rest_and_its_references(self):
        self.append_component("main.tex", "VISIBLE_PRIOR_INTERFACE_CANARY")
        self.append_component("lower-bound-proof.tex", "UNRELATED_PRIOR_PROOF_CANARY")
        source = self.main.read_text(encoding="utf-8")
        source = source.replace(
            "\\section{Detailed Proofs}",
            "\\MScomponent{other}{statement}{components/other.tex}{other-proof}{Theorem}{}\n"
            "\\section{Detailed Proofs}",
        ).replace(
            "\\begin{bibdiv}",
            "\\MSnode{other}{1}\n\\MScomponent{local}{convention}{components/local.tex}{}{}{}\n"
            "\\MScomponent{other-proof}{proof}{components/other-proof.tex}{other}{}{}\n"
            "\\MSendnode\n\\begin{bibdiv}",
        )
        self.main.write_text(source, encoding="utf-8")
        components = self.task / "components"
        (components / "other.tex").write_text("Let $y\\in\\mathbb R$. Then $y^2\\geq 0$.")
        (components / "other-proof.tex").write_text("Apply the square bound to $y$.")
        (components / "local.tex").write_text(
            "OPENING_CANARY. We fix a real variable here.\n\n"
            "LATER_CONVENTION_CANARY. The needed bound is Theorem~\\ref{ms:main}.\n"
        )
        packet = review_dispatch.build_packet(self.main, self.action("local", "opening"), cutoff=CUTOFF)
        serialized = json.dumps(packet)
        self.assertIn("OPENING_CANARY", packet["current_text"])
        self.assertEqual(packet["direct_statement_interfaces"], [])
        self.assertEqual(packet["ambient"][0]["id"], "setting")
        for forbidden in ("LATER_CONVENTION_CANARY", "VISIBLE_PRIOR_INTERFACE_CANARY", "UNRELATED_PRIOR_PROOF_CANARY"):
            self.assertNotIn(forbidden, serialized)

        packet = review_dispatch.build_packet(self.main, self.action("local", "expression"), cutoff=CUTOFF)
        self.assertIn("LATER_CONVENTION_CANARY", packet["current_text"])
        self.assertIn("VISIBLE_PRIOR_INTERFACE_CANARY", packet["direct_statement_interfaces"][0]["text"])
        self.assertNotIn("UNRELATED_PRIOR_PROOF_CANARY", json.dumps(packet))

    def test_convention_correctness_distinguishes_external_results_from_transfer_arguments(self):
        self.append_component("setting.tex", r"""
\begin{Proposition}\label{ext:fixture}
Let $E$ be the closed unit disk in $\mathbb R^2$. Every continuous map $F:E\to E$ has a fixed point.
See \cite{fixture}, Proposition 1.
\end{Proposition}
""")
        action = self.action("setting", "mathematics")
        packet = review_dispatch.build_packet(self.main, action, cutoff=CUTOFF)
        prompt = review_dispatch.worker_prompt(packet, self.scratch / "gate.json", "sha256")
        self.assertIn("directly cited external result, even if its proof is nontrivial", prompt)
        self.assertIn("provisional premise here", prompt)
        self.assertIn("scope and applicability at the sources gate", prompt)
        self.assertIn("manuscript claim or nontrivial transfer argument that needs its own Statement and Proof", prompt)
        self.assertIn("Defer all reads of external sources", prompt)
        self.assertTrue(packet["source_blind"])
        self.assertNotIn("source_resolution", packet)

    def test_reject_changed_snapshot_inapplicable_gate_and_waiting_action(self):
        action = self.action("main", "expression")
        self.append_component("main.tex", "NEW_STATEMENT_VERSION")
        with self.assertRaisesRegex(ValueError, "differs"):
            review_dispatch.build_packet(self.main, action, cutoff=CUTOFF)
        with self.assertRaisesRegex(ValueError, "inapplicable"):
            review_dispatch.build_packet(self.main, self.action("main", "opening"), cutoff=CUTOFF)
        action = self.action("main", "sources")
        action["waiting"] = {"source": "Unavailable paper"}
        with self.assertRaisesRegex(ValueError, "available"):
            review_dispatch.build_packet(self.main, action, cutoff=CUTOFF)

    def test_current_assignment_and_exact_detached_transport(self):
        action = self.action("main", "expression")
        status = {"stale": False, "actions": [action], "state": {"target": {"cutoff": CUTOFF}, "revision": 8}}
        with patch.object(review_dispatch.state, "transact", return_value=status), \
             patch.object(review_dispatch.tempfile, "gettempdir", return_value=str(self.scratch)):
            result = review_dispatch.prepare(self.task, action["token"])
            self.assertEqual(result["operation"], "fresh")
            self.assertEqual(result["revision"], 8)
            self.assertIn("must not influence your mathematical judgment", result["message"])
            self.assertIn("Defer all reads of external sources", result["message"])
            path = Path(result["path"])
            self.assertEqual(path.stat().st_mode & 0o777, 0o400)
            self.assertFalse(path.is_relative_to(self.task))
            self.assertEqual(hashlib.sha256(path.read_bytes()).hexdigest(), result["sha256"])
            self.assertFalse(str(self.task) in result["message"])
            self.assertFalse(str(self.task) in path.read_text(encoding="utf-8"))
            command = [sys.executable, "-c", review_dispatch.READ_CHUNK, str(path), result["sha256"], "0"]
            read = subprocess.run(command, check=True, capture_output=True, text=True)
            self.assertIn(f"[token]\n{action['token']}\n", read.stdout)
            action["identity"] = {"session": "continued-session"}
            previous_location = self.task.parent.parent / ".mathgrove" / self.task.name
            continued = review_dispatch.prepare(previous_location, action["token"])
            self.assertEqual(continued["operation"], "continue")
            self.assertEqual(continued["session"], "continued-session")
            with self.assertRaisesRegex(ValueError, "current assignment"):
                review_dispatch.prepare(self.task, "expired-token")
            status["stale"] = True
            with self.assertRaisesRegex(ValueError, "ledger differ"):
                review_dispatch.prepare(self.task, action["token"])


    def test_review_reader_preserves_tex_line_break_and_genuine_macro(self):
        current = r"\qquad" + "\n" + r"u_{\kappa,v}=c,\quad\nu\in\mathbb N."
        long_proof = "α" * 4050
        data = json.dumps({"current_text": current, "ambient": [{"text": long_proof}], "sources": []})
        path = self.scratch / "gate.json"
        path.write_text(data, encoding="utf-8")
        digest = hashlib.sha256(path.read_bytes()).hexdigest()
        command = [sys.executable, "-c", review_dispatch.READ_CHUNK, str(path), digest]
        expected = f"[current_text]\n{current}\n\n[ambient / 1 / text]\n{long_proof}\n\n[sources]\n[]"
        for start in range(0, len(expected), 4000):
            end = min(start + 4000, len(expected))
            result = subprocess.run([*command, str(start)], check=True, capture_output=True, text=True)
            header = f"packet characters [{start},{end}) of {len(expected)}\n"
            self.assertEqual(result.stdout, header + expected[start:end])
        path.write_text(data + " ", encoding="utf-8")
        rejected = subprocess.run([*command, "0"], capture_output=True, text=True)
        self.assertNotEqual(rejected.returncode, 0)
        self.assertIn("review packet SHA-256 mismatch", rejected.stderr)

    def test_prompt_formats_a_receipt_from_the_verified_detached_packet(self):
        action = self.action("main", "sources")
        packet = review_dispatch.build_packet(self.main, action, cutoff=CUTOFF)
        with patch.object(review_dispatch.tempfile, "gettempdir", return_value=str(self.scratch)):
            dispatched = review_dispatch.detach(self.main, packet)
        command = shlex.split(dispatched["message"].rsplit("\npython3 -c ", 1)[1])
        command = [sys.executable, "-c", *command]
        verdict = {"verdict": "pass", "evidence": "Synthetic evidence α.", "sources": []}
        completed = subprocess.run(command, input=json.dumps(verdict),
                                   check=True, capture_output=True, text=True)
        binding = {key: action[key] for key in ("token", "snapshot_digest", "component", "gate")}
        self.assertEqual(json.loads(completed.stdout),
                         {**verdict, **binding, "packet_sha256": dispatched["sha256"]})
        for invalid in ([], {**verdict, "token": "wrong"}, {**verdict, "session": "unverified"}):
            result = subprocess.run(command, input=json.dumps(invalid),
                                    capture_output=True, text=True)
            self.assertNotEqual(result.returncode, 0)
            self.assertFalse(result.stdout)
        path = Path(dispatched["path"])
        path.chmod(0o600)
        path.write_bytes(path.read_bytes() + b" ")
        result = subprocess.run(command, input=json.dumps(verdict),
                                capture_output=True, text=True)
        self.assertNotEqual(result.returncode, 0)
        self.assertIn("review packet SHA-256 mismatch", result.stderr)


if __name__ == "__main__":
    unittest.main()
