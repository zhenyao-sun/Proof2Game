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

    def test_proof_expression_gate_does_not_replace_mathematics_gate(self):
        expression = review_dispatch.build_packet(self.main, self.action("main-proof", "expression"), cutoff=CUTOFF)
        prompt = review_dispatch.worker_prompt(expression, self.scratch / "gate.json", "sha256")
        self.assertIn("Decide readability and presentation at this gate, not proof correctness.", prompt)
        self.assertIn("belongs to the mathematics gate", prompt)
        mathematics = review_dispatch.build_packet(self.main, self.action("main-proof", "mathematics"), cutoff=CUTOFF)
        math_prompt = review_dispatch.worker_prompt(mathematics, self.scratch / "gate.json", "sha256")
        self.assertNotIn("Decide readability and presentation at this gate, not proof correctness.", math_prompt)
        self.assertIn("Check every nontrivial inference", math_prompt)

    def test_source_authority_policy_keeps_target_context_out_of_ordinary_review(self):
        packet = review_dispatch.build_packet(self.main, self.action("main", "sources"), cutoff=CUTOFF)
        prompt = review_dispatch.worker_prompt(packet, self.scratch / "gate.json", "sha256")
        for rule in ("earlier versions", "companion formalizations", "Lean code", "Judge actual semantic use",
                     "not excluded merely because it also has formalized proofs", "grants no access to target inputs"):
            self.assertIn(rule, prompt)
        self.assertNotIn("TARGET_FILE_CANARY", json.dumps(packet))
        for gate in ("self_contained", "mathematics"):
            blind = review_dispatch.build_packet(self.main, self.action("main", gate), cutoff=CUTOFF)
            self.assertTrue(blind["source_blind"])
            self.assertNotIn("source_kind", blind)
            self.assertNotIn("target_relation", blind)

    def test_proof_can_use_hypotheses_from_its_paired_statement(self):
        for gate in ("self_contained", "mathematics"):
            with self.subTest(gate=gate):
                packet = review_dispatch.build_packet(self.main, self.action("main-proof", gate), cutoff=CUTOFF)
                prompt = review_dispatch.worker_prompt(packet, self.scratch / "gate.json", "sha256")
                self.assertIn("paired Statement's quantified variables and explicit hypotheses", prompt)
                self.assertIn("does not need to be restated or proved", prompt)
                self.assertIn("Establish the conclusions without assuming them", prompt)
                self.assertIn("justify its hypotheses for that application", prompt)

    def test_statement_and_convention_expression_do_not_replace_mathematics(self):
        for cid in ("main", "setting"):
            for gate in ("expression", "mathematics"):
                packet = review_dispatch.build_packet(self.main, self.action(cid, gate), cutoff=CUTOFF)
                prompt = review_dispatch.worker_prompt(packet, self.scratch / "gate.json", "sha256")
                boundary = "A readable but potentially false formula or invalid mathematical inference belongs to the mathematics gate"
                if gate == "expression":
                    self.assertIn(boundary, prompt)
                else:
                    self.assertNotIn(boundary, prompt)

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
                self.assertIn("Run the binder now; it requires no prior host binding.", message)
                self.assertIn("before accepting the saved receipt into the ledger.", message)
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
        self.assertIn("If adjacent_proof marks an omitted immediately preceding proof", message)
        self.assertIn("Otherwise use the supplied preceding material", message)
        self.assertIn("parameter qualification to the self_contained gate", message)
        self.assertIn("missing orientation prevents reading", message)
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

    def test_binder_receipt_is_atomic_and_read_only_even_with_stdout_redirection(self):
        packet = {"token": "tok", "snapshot_digest": "fixture", "component": "main-proof", "gate": "mathematics"}
        path = self.scratch / "gate.json"
        raw = review_dispatch.packet_bytes(packet)
        path.write_bytes(raw)
        digest = hashlib.sha256(raw).hexdigest()
        cmd = [sys.executable, "-c", review_dispatch.FORMAT_RECEIPT, str(path), digest]
        verdict = {"verdict": "pass", "evidence": "Synthetic check"}
        dest = path.with_name("receipt.json")
        with dest.open("w") as accidentally_redirected_stdout:
            subprocess.run(cmd, input=json.dumps(verdict), text=True, stdout=accidentally_redirected_stdout, check=True)
            # Simulate an accidental trailing write to the redirected old inode.
            accidentally_redirected_stdout.write("\\n")
        first = dest.read_bytes()
        self.assertEqual(json.loads(first)["evidence"], verdict["evidence"])
        self.assertEqual(dest.stat().st_mode & 0o777, 0o400)
        invalid = subprocess.run(cmd, input=json.dumps({"verdict": "pass"}), text=True, capture_output=True)
        self.assertNotEqual(invalid.returncode, 0)
        self.assertEqual(dest.read_bytes(), first)
        rerun = subprocess.run(cmd, input=json.dumps({**verdict, "evidence": "Corrected evidence"}), text=True,
                               capture_output=True, check=True)
        self.assertEqual(dest.read_bytes(), first)
        variant = dest.with_name("receipt." + hashlib.sha256(rerun.stdout.encode()).hexdigest() + ".json")
        self.assertEqual(variant.read_text(), rerun.stdout)
        self.assertIn(str(variant), rerun.stderr)
        self.assertIn(f"Return this link: [receipt.json](<{variant}>)", rerun.stderr)
        self.assertIn(f"Return this receipt identifier: {variant.parent.name}/{variant.name} "
                      f"(SHA-256 {hashlib.sha256(variant.read_bytes()).hexdigest()})", rerun.stderr)
        validate = next(line.removeprefix("Validate with: ") for line in rerun.stderr.splitlines()
                        if line.startswith("Validate with: "))
        self.assertEqual(shlex.split(validate), ["python3", "-m", "json.tool", str(variant)])
        self.assertEqual(dest.stat().st_mode & 0o777, 0o400)
        self.assertEqual(variant.stat().st_mode & 0o777, 0o400)
        repeated = subprocess.run(cmd, input=json.dumps({**verdict, "evidence": "Corrected evidence"}),
                                  text=True, capture_output=True, check=True)
        self.assertEqual(repeated.stdout, rerun.stdout)
        self.assertEqual(dest.read_bytes(), first)
        self.assertEqual(variant.read_text(), rerun.stdout)
        self.assertEqual(len(list(self.scratch.glob("receipt*.json"))), 2)

    def test_binder_requires_top_level_evidence_before_a_receipt(self):
        packet = {"token": "tok", "snapshot_digest": "fixture", "component": "main-proof", "gate": "mathematics"}
        path = self.scratch / "gate.json"
        raw = review_dispatch.packet_bytes(packet)
        path.write_bytes(raw)
        digest = hashlib.sha256(raw).hexdigest()
        cmd = [sys.executable, "-c", review_dispatch.FORMAT_RECEIPT, str(path), digest]
        for invalid, message in (
                ({}, "top-level evidence"),
                ({"evidence": " "}, "top-level evidence"),
                ({"evidence": {"details": "synthetic"}}, "top-level evidence"),
                ({"verdict": "invalid", "evidence": "Synthetic"}, "verdict must be"),
                ({"verdict": "nonpass", "evidence": "Synthetic", "location": "§1"}, "nonempty issue"),
                ({"verdict": "nonpass", "evidence": "Synthetic", "issue": "Synthetic"}, "nonempty location"),
                ({"verdict": "waiting-source", "evidence": "Synthetic"}, "only sources and reuse")):
            bad = subprocess.run(cmd, input=json.dumps({"verdict": "pass", **invalid}), text=True, capture_output=True)
            self.assertNotEqual(bad.returncode, 0)
            self.assertIn(message, bad.stderr)
            self.assertFalse(path.with_name("receipt.json").exists())
        good = subprocess.run(cmd, input=json.dumps({"verdict": "pass", "evidence": "Synthetic check"}),
                              text=True, capture_output=True, check=True)
        self.assertEqual(path.with_name("receipt.json").read_text(), good.stdout)

    def test_binder_rejects_terminal_control_characters_before_saving(self):
        packet = {"token": "tok", "snapshot_digest": "fixture", "component": "main-proof", "gate": "reuse"}
        path = self.scratch / "gate.json"
        raw = review_dispatch.packet_bytes(packet)
        path.write_bytes(raw)
        command = [sys.executable, "-c", review_dispatch.FORMAT_RECEIPT, str(path), hashlib.sha256(raw).hexdigest()]
        verdict = {"verdict": "pass", "evidence": "First line\nSecond\tline with literal \\u001b", "sources": []}
        for updates, code in (
                ({"evidence": "Synthetic \x1b[?xx? evidence"}, "U+001B"),
                ({"evidence": "Incorrectly encoded " + "\bar w"}, "U+0008"),
                ({"sources": [{"locators": {"Synthetic\x9b locator": [1]}}]}, "U+009B")):
            result = subprocess.run(command, input=json.dumps({**verdict, **updates}), text=True, capture_output=True)
            self.assertNotEqual(result.returncode, 0)
            self.assertIn(f"control character {code}", result.stderr)
            self.assertEqual(list(self.scratch.glob("receipt*.json")), [])
        result = subprocess.run(command, input=json.dumps(verdict), text=True, capture_output=True, check=True)
        self.assertEqual(json.loads(result.stdout)["evidence"], verdict["evidence"])

    def test_concurrent_corrected_receipts_preserve_both_outputs(self):
        packet = {"token": "tok", "snapshot_digest": "fixture", "component": "main-proof", "gate": "mathematics"}
        path = self.scratch / "gate.json"
        raw = review_dispatch.packet_bytes(packet)
        path.write_bytes(raw)
        digest = hashlib.sha256(raw).hexdigest()
        cmd = [sys.executable, "-c", review_dispatch.FORMAT_RECEIPT, str(path), digest]
        workers = [subprocess.Popen(cmd, stdin=subprocess.PIPE, stdout=subprocess.PIPE, stderr=subprocess.PIPE, text=True)
                   for _ in range(2)]
        for i, worker in enumerate(workers):
            worker.stdin.write(json.dumps({"verdict": "pass", "evidence": f"Evidence {i}"}))
            worker.stdin.close()
            worker.stdin = None
        outputs = []
        for worker in workers:
            stdout, stderr = worker.communicate(timeout=10)
            self.assertEqual(worker.returncode, 0, stderr)
            outputs.append(stdout)
        receipts = list(self.scratch.glob("receipt*.json"))
        self.assertEqual(len(receipts), 2)
        self.assertCountEqual([x.read_text() for x in receipts], outputs)
        self.assertTrue(all(path.stat().st_mode & 0o777 == 0o400 for path in receipts))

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

    def test_binder_rejects_gate_specific_fields_before_immutable_save(self):
        cases = (
            ("external_theorems", "pass", {"theorems": [], "theorem_uses": []}, "sources pass"),
            ("external_theorems", "pass", {"theorems": [], "sources": []}, "sources and reuse"),
            ("external_theorems", "pass", {"theorems": [], "theorem_finding": {}}, "requires nonpass"),
            ("external_theorems", "nonpass", {"theorems": []}, "specific theorem issue"),
            ("mathematics", "pass", {"theorems": []}, "external_theorems gate"),
            ("reuse", "pass", {"sources": [], "theorem_uses": []}, "sources pass"),
            ("sources", "nonpass", {"theorem_uses": []}, "sources pass"),
        )
        path = self.scratch / "gate.json"
        for gate, verdict, fields, message in cases:
            with self.subTest(gate=gate, verdict=verdict, fields=fields):
                packet = {"token": "tok", "snapshot_digest": "fixture", "component": "main-proof", "gate": gate}
                raw = review_dispatch.packet_bytes(packet)
                path.write_bytes(raw)
                cmd = [sys.executable, "-c", review_dispatch.FORMAT_RECEIPT, str(path), hashlib.sha256(raw).hexdigest()]
                result = subprocess.run(cmd, input=json.dumps({"verdict": verdict, "evidence": "Synthetic",
                                                               "issue": "Synthetic", "location": "§1", **fields}),
                                        text=True, capture_output=True)
                self.assertNotEqual(result.returncode, 0)
                self.assertIn(message, result.stderr)
                self.assertFalse(path.with_name("receipt.json").exists())
        packet = {"token": "tok", "snapshot_digest": "fixture", "component": "main-proof",
                  "gate": "external_theorems", "theorem_uses": []}
        raw = review_dispatch.packet_bytes(packet)
        path.write_bytes(raw)
        cmd = [sys.executable, "-c", review_dispatch.FORMAT_RECEIPT, str(path), hashlib.sha256(raw).hexdigest()]
        result = subprocess.run(cmd, input=json.dumps({"verdict": "pass", "evidence": "Synthetic", "theorems": []}),
                                text=True, capture_output=True, check=True)
        self.assertEqual(path.with_name("receipt.json").read_text(), result.stdout)
        self.assertNotIn("theorem_uses", json.loads(result.stdout))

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
                self.assertIn("versioned project reference ID from references/<id>/source.json", message)
                self.assertIn("source (stable project work key)", message)
                self.assertIn('{"Theorem 2": [8], "Lemma 3": [9, 10]}', message)
                if gate == "sources":
                    self.assertIn("Manuscript-local references do not require an external PDF", message)
                else:
                    self.assertIn("no concrete reuse opportunity", message)
                    self.assertIn("Distinguish an attribution or relationship issue from an opportunity to remove a proof", message)
                    self.assertIn("specific unresolved defect", message)
                    self.assertIn("do not require replacing that work by the source proof", message)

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
        status = {"stale": False, "pending_write": False, "actions": [action],
                  "state": {"target": {"cutoff": CUTOFF}, "revision": 8}}
        with patch.object(review_dispatch.state, "transact", return_value={**status, "pending_write": True}):
            with self.assertRaisesRegex(ValueError, "candidate write interrupted"):
                review_dispatch.prepare(self.task, action["token"])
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
            for filename, exact in (("read_packet.py", review_dispatch.READ_CHUNK), ("save_receipt.py", review_dispatch.FORMAT_RECEIPT)):
                helper = path.with_name(filename)
                self.assertEqual(helper.stat().st_mode & 0o777, 0o400)
                self.assertEqual(helper.read_text(encoding="utf-8"), f"PACKET_SHA256 = {result['sha256']!r}\n{exact}")
                self.assertNotIn(str(self.task), helper.read_text(encoding="utf-8"))
            commands = [shlex.split(line) for line in result["message"].splitlines() if line.startswith("python3 ")]
            self.assertEqual(len(commands), 2)
            self.assertEqual(commands[0], ["python3", str(path.with_name("read_packet.py")), "0"])
            command = [sys.executable, *commands[0][1:]]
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
            if end < len(expected):
                next_command = shlex.split(result.stderr.splitlines()[-1])
                self.assertEqual(next_command, ["python3", str(path.with_name("read_packet.py")), str(path), digest, str(end)])
            else:
                self.assertEqual(result.stderr, "")
        # Omitting the digest while advancing the offset is an argument error,
        # not a hash-integrity failure. Still produce no decoded packet content.
        missing_digest = subprocess.run([*command[:-1], "12000"], capture_output=True, text=True)
        self.assertNotEqual(missing_digest.returncode, 0)
        self.assertIn("PACKET SHA256 OFFSET", missing_digest.stderr)
        self.assertIn("change only OFFSET", missing_digest.stderr)
        self.assertFalse(missing_digest.stdout)
        path.write_text(data + " ", encoding="utf-8")
        rejected = subprocess.run([*command, "0"], capture_output=True, text=True)
        self.assertNotEqual(rejected.returncode, 0)
        self.assertIn("review packet SHA-256 mismatch", rejected.stderr)
        self.assertFalse(rejected.stdout)
        self.assertNotIn("After reading this chunk", rejected.stderr)

    def test_prompt_formats_a_receipt_from_the_verified_detached_packet(self):
        action = self.action("main", "sources")
        packet = review_dispatch.build_packet(self.main, action, cutoff=CUTOFF)
        with patch.object(review_dispatch.tempfile, "gettempdir", return_value=str(self.scratch)):
            dispatched = review_dispatch.detach(self.main, packet)
        self.assertTrue(dispatched["message"].endswith("\n"))
        # The assignment is often read with another shell command such as pwd.
        # That output cannot concatenate onto the supplied command.
        rendered = dispatched["message"] + str(self.scratch) + "\n"
        command = shlex.split(rendered.splitlines()[-2])
        path = Path(dispatched["path"])
        self.assertEqual(command, ["python3", str(path.with_name("save_receipt.py"))])
        command = [sys.executable, *command[1:]]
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
        missing_digest = subprocess.run([*command, str(path)], input=json.dumps(verdict), capture_output=True, text=True)
        self.assertNotEqual(missing_digest.returncode, 0)
        self.assertIn("PACKET SHA256", missing_digest.stderr)
        self.assertFalse(missing_digest.stdout)
        path = Path(dispatched["path"])
        path.chmod(0o600)
        path.write_bytes(path.read_bytes() + b" ")
        result = subprocess.run(command, input=json.dumps(verdict),
                                capture_output=True, text=True)
        self.assertNotEqual(result.returncode, 0)
        self.assertIn("review packet SHA-256 mismatch", result.stderr)

    def test_detached_reader_printed_commands_traverse_all_chunks(self):
        packet = review_dispatch.build_packet(self.main, self.action("main", "expression"), cutoff=CUTOFF)
        packet["current_text"] += "\n" + "α" * 8200
        scratch = self.scratch / "scratch with spaces"
        scratch.mkdir()
        with patch.object(review_dispatch.tempfile, "gettempdir", return_value=str(scratch)):
            dispatched = review_dispatch.detach(self.main, packet)
        path = Path(dispatched["path"])
        command = shlex.split(next(line for line in dispatched["message"].splitlines() if line.startswith("python3 ")))
        offset = 0
        chunks = []
        while True:
            self.assertEqual(command, ["python3", str(path.with_name("read_packet.py")), str(offset)])
            result = subprocess.run(command, check=True, capture_output=True, text=True)
            header, body = result.stdout.split("\n", 1)
            self.assertTrue(header.startswith(f"packet characters [{offset},"))
            chunks.append(body)
            if not result.stderr:
                self.assertTrue(header.endswith(f") of {sum(map(len, chunks))}"))
                break
            offset += len(body)
            self.assertIn(f"replace only its final offset with {offset}", result.stderr)
            next_command = shlex.split(result.stderr.splitlines()[-1])
            self.assertEqual(next_command, [*command[:-1], str(offset)])
            command = next_command
            self.assertLess(len(chunks), 20)
        self.assertGreaterEqual(len(chunks), 3)
        self.assertIn("α" * 8200, "".join(chunks))
        path.chmod(0o600)
        path.write_bytes(path.read_bytes() + b" ")
        rejected = subprocess.run([sys.executable, str(path.with_name("read_packet.py")), "0"],
                                  capture_output=True, text=True)
        self.assertNotEqual(rejected.returncode, 0)
        self.assertIn("review packet SHA-256 mismatch", rejected.stderr)
        self.assertFalse(rejected.stdout)


if __name__ == "__main__":
    unittest.main()
