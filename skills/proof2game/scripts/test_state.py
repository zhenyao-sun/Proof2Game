"""Deterministic ledger regressions. All worker returns here are synthetic fixtures."""
import hashlib
import json
import subprocess
import sys
from pathlib import Path
import shutil
import tempfile
import unittest
from unittest.mock import patch
from zipfile import ZipFile

import game_developer
import intake
import project_package
import review_dispatch
import state
from test_intake import make_pdf, source_data


ASSETS = Path(__file__).resolve().parents[1] / "assets"


class Ledger(unittest.TestCase):
    def setUp(self):
        self.temporary = tempfile.TemporaryDirectory(prefix="proof2game-ledger-")
        self.addCleanup(self.temporary.cleanup)
        self.project = Path(self.temporary.name).resolve()
        self.task = self.project / ".proof2game" / "target-a"
        self.task.mkdir(parents=True)
        shutil.copyfile(ASSETS / "script-template.tex", self.task / "main.tex")
        shutil.copytree(ASSETS / "script-example", self.task / "components")
        (self.task / "original.md").write_text("Fixture manuscript\n")
        self.serial = 0

    def scope(self, *ids):
        snapshot = state.manuscript.parse(self.task / "main.tex")[0] if not ids else None
        return {"targets": [{"id": cid, "number": cid, "statement": "Synthetic theorem " + cid}
                            for cid in (ids or snapshot["targets"])],
                "confirmation": "Synthetic user confirmed the exact theorem list."}

    def init(self, entry="verify", kind="unpublished", *, legacy=False, **overrides):
        target = {"id": self.task.name, "project_type": kind, "original_path": "original.md",
                  "sha256": state.file_digest(self.task / "original.md"),
                  "cutoff": "2023-01-01" if kind == "public" else None,
                  "public_date": "2023-01-01" if kind == "public" else None}
        (self.task / "target.json").write_bytes(state.json_bytes(target))
        request = {
            "op": "init", "entry": entry, "tool_release": "fixture-release",
            "coordinator": {"session": "fixture-main", "model": "gpt-6.2-sol", "effort": "medium",
                            "evidence": "synthetic coordinator fixture"},
            "goal": {"id": "fixture-goal", "evidence": "synthetic Goal fixture"},
            **({"scope": self.scope()} if entry != "refactor" and "scope" not in overrides else {}),
            **({"deliveries": {"game": "requested", "referee" if kind == "public" else "paper": "requested"}}
               if entry == "guided" else {}),
            **overrides,
        }
        if request["goal"] is None and entry != "refactor":
            request.setdefault("goal_fallback", {"reason": "unavailable", "evidence": "Synthetic ledger-only host"})
        self.data = state.transact(self.task, request)
        if legacy:
            ledger = self.data["state"]
            for key in ("scope", "verification", "delivery_requests", "goal_fallback"):
                ledger.pop(key, None)
            ledger["snapshot"] = state.manuscript.parse(self.task / "main.tex")[0]
            (self.task / state.STATE_FILE).write_bytes(state.json_bytes(ledger))
            self.data = state.transact(self.task, {"op": "status"})

    def change(self, op, **fields):
        self.data = state.transact(self.task, {"op": op, "expected_revision": self.data["state"]["revision"], **fields})
        return self.data["state"]

    def finish_and_open_delivery(self):
        sealed = self.change("advance")
        self.assertEqual(sealed["phase"], "complete")
        self.assertEqual(sealed["verification"]["outcome"], "verified")
        if sealed["goal"]:
            self.change("goal-complete", goal_id=sealed["goal"]["id"], evidence="Synthetic actual Goal closure")
        return self.change("advance")

    def add_other_target(self):
        main = self.task / "main.tex"
        assembly = main.read_text()
        assembly = assembly.replace(
            r"\section{Detailed Proofs}",
            "\\MSstatement{other}{components/other.tex}{other-proof}{Theorem}{Separate result}\n"
            r"\section{Detailed Proofs}",
        )
        assembly = assembly.replace(
            r"\begin{bibdiv}",
            "\\MSnode{other}{1}\n"
            "\\MScomponent{other-proof}{proof}{components/other-proof.tex}{other}{}{}\n"
            "\\MSendnode\n\n" + r"\begin{bibdiv}",
        )
        main.write_text(assembly)
        (self.task / "components/other.tex").write_text(r"\begin{MSresult}The number two is positive.\end{MSresult}")
        (self.task / "components/other-proof.tex").write_text(r"\MSgap{Independent task}")

    def test_confirmed_setup_precedes_build_and_only_selected_targets_finish(self):
        self.add_other_target()
        original = self.task / "main.tex"
        deferred = self.task / "unassembled.txt"
        original.rename(deferred)
        confirmed = self.scope("main")
        with self.assertRaisesRegex(state.Rejected, "confirm the target theorem list"):
            self.init("guided", op="begin", scope=None, goal=None, goal_fallback=None)
        self.init("guided", op="begin", scope=confirmed, goal=None, goal_fallback=None, deliveries={})
        self.assertEqual(self.data["state"]["phase"], "setup")
        self.assertFalse(self.data["stale"])
        original_text = deferred.read_bytes()
        deferred.rename(original)
        with self.assertRaisesRegex(state.Rejected, "native Goal or its fallback"):
            self.change("init")
        self.change("track-goal", goal={"id": "new-native-goal", "evidence": "Synthetic host response"})
        self.change("init")
        self.assertEqual(self.change("advance")["snapshot"]["targets"], ["main"])
        self.assertEqual({action["component"] for action in self.actions()}, {"main", "setting"})
        self.assertEqual(self.evaluate(), "route")
        self.result(self.action(role="simplification"), "no-simplification")
        finished = self.change("advance")
        self.assertEqual(finished["phase"], "complete")
        self.assertIsNone(finished["delivery"])
        certificate = self.task / finished["verification"]["approval_path"]
        self.assertEqual(state.read_json(certificate)["targets"], ["main"])
        sealed, _ = state.manuscript.parse(certificate.with_name("main.tex"))
        self.assertEqual(sealed["targets"], ["main"])
        self.assertFalse((certificate.parent / "components/other-proof.tex").exists())
        self.assertEqual(original.read_bytes(), original_text)
        self.change("request-delivery", deliveries={"game": "Synthetic user now asks for export."})
        with self.assertRaisesRegex(state.Rejected, "close the verification Goal"):
            self.change("advance")
        self.change("goal-complete", goal_id="new-native-goal", evidence="Synthetic host reports completion.")
        self.assertEqual(set(self.change("advance")["delivery"]["products"]), {"game"})

    def test_scope_change_keeps_goal_and_still_bound_completed_reviews(self):
        self.add_other_target()
        self.init(scope=self.scope("main"))
        self.change("advance")
        self.pass_component("main")
        previous = self.data["state"]
        self.change("set-scope", scope=self.scope("main", "other"))
        self.assertEqual(self.data["state"]["goal"], previous["goal"])
        self.assertEqual(self.data["state"]["counters"], previous["counters"])
        self.assertIn("main", self.data["state"]["safe"])
        self.change("advance")
        self.assertEqual({action["component"] for action in self.actions()}, {"setting", "other"})

    def test_last_target_withdrawal_closes_goal_without_a_successful_verification(self):
        self.init("guided", deliveries={})
        self.change("pause", kind="refactor", evidence="Synthetic reason to withdraw.")
        self.change("refactor-decision", decision="withdraw-last", targets=["main"],
                    confirmation="Synthetic user withdraws the last target.", evidence="Synthetic counterevidence.")
        finished = self.change("advance")
        self.assertEqual(finished["phase"], "complete")
        self.assertEqual(finished["verification"]["outcome"], "withdrawn")
        self.assertIsNone(finished["delivery"])
        self.change("goal-complete", goal_id="fixture-goal", evidence="Synthetic recorded withdrawal closure")
        self.assertEqual(self.data["state"]["history"][-1]["outcome"], "withdrawn")
        self.assertIsNone(self.change("advance")["delivery"])

    def test_guided_review_starts_and_resumes_without_goal(self):
        self.init(entry="guided", goal=None)
        self.assertIsNone(self.data["state"]["goal"])
        self.change("advance")
        reviewer = self.action(role="reviewer")
        self.result(reviewer, "pass")
        before = self.change("pause", kind="user", evidence="synthetic pause")
        for session in ("fixture-main", "new-main"):
            request = {
                "coordinator": {**before["coordinator"], "session": session},
                "confirmation": "synthetic authorization",
                "goal_fallback": before["goal_fallback"],
            }
            if session == "fixture-main":
                with self.assertRaisesRegex(state.Rejected, "new coordinator session"):
                    self.change("takeover", **request)
            else:
                after = self.change("takeover", **request)
        self.assertIsNone(after["goal"])
        self.assertEqual(after["round"], before["round"])
        self.assertEqual(after["actions"], before["actions"])
        self.change("refactor-decision", decision="resume", confirmation="synthetic resume")
        self.assertEqual(self.data["state"]["phase"], before["pause"]["resume"])
        self.assertEqual(self.data["state"]["round"], before["round"])
        with self.assertRaisesRegex(state.Rejected, "Goal is not ready"):
            state.operation(self.task, {"phase": "complete", "goal": None, "history": []},
                            {"op": "goal-complete", "goal_id": "fabricated"})

    def test_standalone_verification_from_refactor_without_goal(self):
        self.init(entry="refactor", goal=None, reason="synthetic refactor")
        self.change("start", abandon_evidence="synthetic confirmation", entry="verify",
                    coordinator=self.data["state"]["coordinator"], tool_release="fixture-release", scope=self.scope(),
                    goal_fallback={"reason": "declined", "evidence": "Synthetic user declined a Goal."})
        self.assertIsNone(self.data["state"]["goal"])
        self.change("advance")
        self.action(role="reviewer")

    def test_malformed_optional_goal_receipt_is_rejected(self):
        for goal in ({}, "", {"id": "only-id"}, {"id": None, "evidence": "fixture"}):
            with self.assertRaisesRegex(state.Rejected, "Goal"):
                self.init(goal=goal)
            self.assertFalse((self.task / "state.json").exists())

    def test_compact_cli_projects_response_and_preserves_full_ledger(self):
        self.init()
        self.change("advance")
        reviewer = self.action(role="reviewer")
        # Binding is a ledger-only operation; it must not copy the entire history.
        with patch.object(state.copy, "deepcopy", side_effect=AssertionError("unneeded full ledger copy")):
            reviewer = self.bind(reviewer)
        full = state.transact(self.task, {"op": "status"})
        cmd = [sys.executable, str(Path(state.__file__)), "--task", str(self.task), "--status"]
        normal = json.loads(subprocess.check_output(cmd, text=True))
        compact = json.loads(subprocess.check_output([*cmd, "--compact"], text=True))
        self.assertEqual(normal, full)
        self.assertEqual(compact, state.compact_display(full))
        self.assertNotIn("history", compact["state"])
        self.assertEqual(compact["actions"], full["actions"])
        self.assertEqual(compact["state"]["snapshot"]["snapshot_digest"], full["state"]["snapshot"]["snapshot_digest"])
        dispatch = review_dispatch.prepare(self.task, reviewer["token"])
        packet = state.read_json(Path(dispatch["path"]))
        receipt = {key: packet[key] for key in ("component", "gate", "token", "snapshot_digest")}
        receipt.update(packet_sha256=dispatch["sha256"], verdict="pass", evidence="Synthetic check")
        rc = [sys.executable, str(Path(review_dispatch.__file__)), "--task", str(self.task), "--token", reviewer["token"],
              "--session", reviewer["identity"]["session"], "--receipt", "-", "--compact"]
        rejected = subprocess.run(rc, input=json.dumps({**receipt, "packet_sha256": "wrong"}), text=True, capture_output=True)
        self.assertNotEqual(rejected.returncode, 0)
        self.assertEqual(state.transact(self.task, {"op": "status"}), full)
        recorded = json.loads(subprocess.check_output(rc, input=json.dumps(receipt), text=True))
        durable = state.transact(self.task, {"op": "status"})
        self.assertEqual(recorded, state.compact_display({**durable, "stale": None}))
        self.assertEqual(durable["state"]["revision"], full["state"]["revision"] + 1)
        self.assertEqual(durable["state"]["history"][-1]["result"]["evidence"], "Synthetic check")
        self.assertEqual(durable["state"]["history"][:-1], full["state"]["history"])

    def test_takeover_preserves_paused_round_and_receipts(self):
        self.init()
        self.change("advance")
        reviewer = self.action(role="reviewer")
        self.result(reviewer, "pass")
        self.change("pause", kind="user", evidence="synthetic pause")
        before = self.data["state"]
        request = {
            "goal": {"id": "new-goal", "evidence": "synthetic active Goal"},
            "previous_goal_end": {"id": before["goal"]["id"], "evidence": "Synthetic host ended the old Goal."},
            "coordinator": {"session": "new-main", "model": "gpt-6.2-sol", "effort": "medium",
                            "evidence": "synthetic host metadata"},
            "confirmation": "synthetic user authorization",
        }
        with self.assertRaisesRegex(state.Rejected, "closure of the previous Goal"):
            self.change("takeover", **{**request, "previous_goal_end": None})
        after = self.change("takeover", **request)
        self.assertEqual(after["goal"], request["goal"])
        self.assertEqual(after["coordinator"], request["coordinator"])
        self.assertEqual(after["history"][:-1], before["history"])
        self.assertEqual(after["history"][-1]["previous_goal"], before["goal"])
        for key in ("round", "actions", "pause", "safe", "snapshot", "counters"):
            self.assertEqual(after[key], before[key])
        self.change("refactor-decision", decision="resume", confirmation="synthetic resume")
        self.assertEqual(self.data["state"]["round"], before["round"])
        self.assertEqual(self.data["state"]["actions"], before["actions"])

    def test_batch_preparation_and_binding_match_individual_review_assignments(self):
        self.init()
        self.change("advance")
        actions = self.actions(role="reviewer")[:2]
        tokens = [action["token"] for action in actions]
        self.assertEqual(len(tokens), 2)
        before = state.transact(self.task, {"op": "status"})
        command = [sys.executable, str(Path(review_dispatch.__file__)), "--task", str(self.task),
                   "--batch-tokens", "-"]
        prepared = json.loads(subprocess.check_output(command, input=json.dumps(tokens), text=True))
        self.assertEqual([row["token"] for row in prepared], tokens)
        for token, row in zip(tokens, prepared):
            individual = review_dispatch.prepare(self.task, token)
            self.assertEqual(row["sha256"], individual["sha256"])
            self.assertEqual(Path(row["path"]).read_bytes(), Path(individual["path"]).read_bytes())
        with self.assertRaisesRegex(ValueError, "distinct"):
            review_dispatch.prepare_batch(self.task, [tokens[0], tokens[0]])
        with patch.object(review_dispatch, "detach") as detach:
            with self.assertRaisesRegex(ValueError, "no current assignment"):
                review_dispatch.prepare_batch(self.task, [tokens[0], "unrecognized"])
            detach.assert_not_called()
        self.assertEqual(state.transact(self.task, {"op": "status"}), before)

        first, second = [{**{key: row[key] for key in ("token", "snapshot_digest", "model", "effort")},
                          "session": f"fixture-batch-reviewer-{index}", "evidence": "synthetic host identity"}
                         for index, row in enumerate(prepared)]
        for invalid, reason in ((first, "already bound"),
                                ({**second, "session": first["session"]}, "fresh independent"),
                                ({**second, "snapshot_digest": "stale"}, "stale or missing")):
            with self.subTest(reason=reason):
                with self.assertRaisesRegex(ValueError, reason):
                    self.change("review-bindings", bindings=[first, invalid])
                self.assertEqual(state.transact(self.task, {"op": "status"}), before)

        self.change("review-bindings", bindings=[first, second])
        self.assertEqual(self.data["state"]["revision"], before["state"]["revision"] + 1)
        self.assertEqual(self.data["state"]["history"], before["state"]["history"])
        for row in (first, second):
            action = self.action(token=row["token"])
            self.assertEqual(action["identity"]["session"], row["session"])
            review = self.data["state"]["round"]["reviews"][action["component"]]
            self.assertEqual(review["identity"], action["identity"])

    def test_batch_review_receipts_write_once_and_reject_partial_progress(self):
        self.init()
        self.change("advance")
        rows = []
        for reviewer in self.actions(role="reviewer")[:2]:
            reviewer = self.bind(reviewer)
            detached = review_dispatch.prepare(self.task, reviewer["token"])
            receipt = {key: reviewer[key] for key in ("token", "snapshot_digest", "component", "gate")}
            receipt.update(packet_sha256=detached["sha256"], verdict="pass", evidence="Synthetic check")
            rows.append({"session": reviewer["identity"]["session"], "receipt": receipt})
        self.assertEqual(len(rows), 2)
        first, second = rows
        before = state.transact(self.task, {"op": "status"})
        invalid_batches = (
            ([first, {**second, "session": first["session"]}], "bound Reviewer session"),
            ([first, {**second, "receipt": {**second["receipt"], "packet_sha256": "wrong"}}], "review packet"),
            ([first, first], "distinct current Reviewer actions"),
            ([first, {**second, "receipt": {**second["receipt"], "evidence": ""}}], "evidence"),
        )
        for invalid_rows, reason in invalid_batches:
            with self.subTest(reason=reason):
                with self.assertRaisesRegex(ValueError, reason):
                    review_dispatch.accept_receipts(self.task, invalid_rows)
                self.assertEqual(state.transact(self.task, {"op": "status"}), before)
        command = [sys.executable, str(Path(review_dispatch.__file__)), "--task", str(self.task),
                   "--batch-receipts", "-", "--compact"]
        recorded = json.loads(subprocess.check_output(command, input=json.dumps(rows), text=True))
        durable = state.transact(self.task, {"op": "status"})
        self.assertEqual(recorded, state.compact_display({**durable, "stale": None}))
        self.assertEqual(durable["state"]["revision"], before["state"]["revision"] + 1)
        previous_history = before["state"]["history"]
        self.assertEqual(durable["state"]["history"][:len(previous_history)], previous_history)
        results = durable["state"]["history"][len(previous_history):]
        self.assertEqual([event["kind"] for event in results], ["worker-result", "worker-result"])
        self.assertEqual([event["result"]["session"] for event in results], [row["session"] for row in rows])
        for row in rows:
            next_action = next(action for action in durable["actions"]
                               if action["component"] == row["receipt"]["component"])
            self.assertNotEqual(next_action["token"], row["receipt"]["token"])
            self.assertEqual(next_action["identity"]["session"], row["session"])

    def actions(self, **query):
        return [action for action in self.data["actions"] if all(action.get(key) == value for key, value in query.items())]

    def action(self, **query):
        return next(iter(self.actions(**query)))

    def bind(self, action):
        if not action["identity"]:
            self.serial += 1
            self.change("bind", token=action["token"], snapshot_digest=action["snapshot_digest"],
                        session=f"fixture-session-{self.serial}", model=action["model"], effort=action["effort"],
                        evidence="synthetic independent role fixture")
        return next(item for item in self.data["actions"] if item["token"] == action["token"])

    def result(self, action, verdict, **fields):
        action = self.bind(action)
        if action["role"] == "reviewer" and verdict == "pass":
            if action["gate"] in ("sources", "reuse"):
                fields.setdefault("sources", [])
                review = self.data["state"]["round"]["reviews"][action["component"]]
                if action["gate"] == "sources" and state.EXTERNAL_THEOREM_GATE in review.get("gate_plan", []):
                    fields.setdefault("theorem_uses", [
                        {"id": ref, "sha256": digest, "locator": location,
                         "statement": "Synthetic theorem statement.", "use": "Fixture proof dependency."}
                        for ref, digest, location in sorted(state.source_theorem_keys(fields["sources"]))
                    ])
            elif action["gate"] == state.EXTERNAL_THEOREM_GATE:
                uses = action["theorem_uses"]
                keys = (sorted(state.source_theorem_keys(action["theorem_sources"])) if uses is None
                        else [state.theorem_key(row) for row in uses])
                fields.setdefault("theorems", [
                    {"id": ref, "sha256": digest, "locator": location, "reason": "Synthetic theorem judgment."}
                    for ref, digest, location in keys
                ])
        fields.setdefault("evidence", f"synthetic {verdict} fixture")
        return self.change("result", verdict=verdict, token=action["token"], snapshot_digest=action["snapshot_digest"],
                           session=action["identity"]["session"], **fields)

    def pass_component(self, cid):
        while self.actions(role="reviewer", component=cid):
            self.result(self.action(role="reviewer", component=cid), "pass")

    def evaluate(self, citations=None):
        citations = citations or {}
        for _ in range(70):
            phase = self.data["state"]["phase"]
            if phase == "dispatch":
                self.change("advance")
            elif phase == "review":
                action = self.action(role="reviewer")
                rows = citations.get((action["component"], action["gate"]))
                self.result(action, "pass", **({"sources": rows} if rows is not None else {}))
            elif phase == "explore":
                self.result(self.action(role="explorer"), "no-change")
            else:
                return phase
        self.fail("fixture failed to reach a route decision")

    def reference(self, ref_id="fixture-reference", public_date="2022-01-01"):
        pdf = self.project / f"{ref_id}.pdf"
        make_pdf(pdf)
        return intake.register_reference(self.project, {
            **source_data(public_date=public_date), "id": ref_id, "work_key": ref_id, "pdf": str(pdf),
        })

    def source_row(self, reference, locator="Theorem A"):
        return {"id": reference["id"], "sha256": reference["sha256"], "locators": {locator: [1]}}

    def theorem(self, reference, locator="Theorem A"):
        return {"id": reference["id"], "sha256": reference["sha256"], "locator": locator}

    def until_gate(self, component, gate):
        action = self.action(component=component)
        while action["gate"] != gate:
            self.result(action, "pass")
            action = self.action(component=component)
        return action

    def save_legacy_ledger(self):
        """Persist the shape of a ledger written before gate plans or theorem judgments."""
        ledger = self.data["state"]
        ledger.pop("external_theorem_results", None)
        if ledger["round"]:
            for review in ledger["round"]["reviews"].values():
                review.pop("gate_plan", None)
        for event in ledger["history"]:
            if event["kind"] == "round":
                for review in event["round"]["reviews"].values():
                    review.pop("gate_plan", None)
        for checkpoint in ledger["checkpoints"]:
            checkpoint["baseline"].pop("external_theorem_results", None)
        (self.task / "state.json").write_bytes(state.json_bytes(ledger))

    def staged(self, folder="edit"):
        output = self.task / "staging" / folder
        output.mkdir(parents=True)
        shutil.copyfile(self.task / "main.tex", output / "main.tex")
        shutil.copytree(self.task / "components", output / "components")
        return output

    def proposal(self, folder):
        snapshot, _ = state.parse_script(folder / "main.tex", self.data["state"])
        return {"candidate": str(folder.relative_to(self.task)), "candidate_digest": snapshot["snapshot_digest"]}

    def work_on_proof(self, staged):
        proof = staged / "components" / "main-proof.tex"
        proof.write_text(proof.read_text() + "\nThis follows by the stated calculation.\n")

    def test_verified_private_scope_snapshot_and_artifact_incident(self):
        self.init("guided")
        self.assertEqual(self.change("advance")["phase"], "review")
        self.assertEqual([item["component"] for item in self.actions()], ["setting", "main"])
        self.assertEqual(self.evaluate(), "route")
        self.result(self.action(role="simplification"), "no-simplification")
        approved = self.finish_and_open_delivery()
        product = approved["delivery"]
        self.assertEqual(set(product["products"]), {"game", "paper"})
        certificate = self.task / product["approval_path"]
        self.assertEqual(state.read_json(certificate)["route_review"], "pass")
        self.assertEqual(state.manuscript.parse(certificate.with_name("main.tex"))[0]["snapshot_digest"],
                         product["snapshot_digest"])
        paper_certificate = self.task / product["paper_approval_path"]
        self.assertEqual(state.read_json(paper_certificate)["purpose"], "paper-input")
        self.assertFalse((paper_certificate.parent / "original.md").exists())
        self.assertEqual(approved["models"]["paper_writer"], ["gpt-6.2-astra", "ultra"])
        self.change("pause", kind="user", evidence="fixture user temporarily paused delivery")
        self.assertEqual(self.change("refactor-decision", decision="resume", confirmation="fixture user resumed")["phase"],
                         "delivery")
        invalid_game = self.task / "deliveries" / "bad-site"
        invalid_game.mkdir()
        (invalid_game / "game.json").write_text("{}")
        with self.assertRaisesRegex(state.Rejected, "launch files"):
            self.change("deliverable", kind="game", snapshot_digest=product["snapshot_digest"], status="checked",
                        artifact="deliveries/bad-site", sha256="unused", evidence="fixture attempted substitution")
        main = certificate.with_name("main.tex")
        _, full = state.manuscript.parse(main)
        translation = game_developer.translation_input(product["snapshot_digest"], game_developer.resource_closure(main, full))
        substitutions = {
            "Throughout, the variables are real and inequalities use the usual order on the real numbers.": "全文变量均为实数，不等式按实数的通常顺序理解。",
            "If ": "若 ",
            ", then ": "，则 ",
            "The product of two nonnegative real numbers is nonnegative. Apply this to ": "两个非负实数的乘积非负。将此应用于 ",
            " and ": " 和 ",
            "By Lemma": "由引理",
            "Adding the three terms gives the claimed lower bound.": "将三项相加即得所述下界。",
        }
        for name, source in translation["files"].items():
            if name.startswith("components/"):
                for phrase, translated in substitutions.items():
                    source = source.replace(phrase, translated)
                translation["files"][name] = source
        game = self.task / "deliveries" / "example-site"
        export = game_developer.export(main, game, translation=translation)
        self.change("deliverable", kind="game", snapshot_digest=product["snapshot_digest"], status="checked",
                    artifact="deliveries/example-site", sha256=export["artifact_sha256"],
                    evidence="fixture game passed mechanical validation")
        launch = game / "browser-entry.mjs"
        original = launch.read_bytes()
        launch.write_bytes(original + b"\n")
        with self.assertRaisesRegex(state.Rejected, "changed before delivery|runtime.*changed"):
            self.change("deliverable", kind="game", snapshot_digest=product["snapshot_digest"], status="delivered",
                        evidence="fixture attempted a changed launch script")
        launch.write_bytes(original)
        self.change("deliverable", kind="game", snapshot_digest=product["snapshot_digest"], status="delivered",
                    evidence="synthetic chat delivery fixture")
        self.assertEqual(self.data["state"]["phase"], "delivery")
        self.change("deliverable", kind="paper", snapshot_digest=product["snapshot_digest"], status="blocked",
                    evidence="fixture: no worker available for this artifact")
        result = self.change("incident", kind="script", snapshot_digest=product["snapshot_digest"],
                             components=["main-proof"], evidence="fixture: credible mathematical concern")
        self.assertEqual(result["phase"], "dispatch")
        self.assertIn("main-proof", self.data["unsafe"])
        self.assertEqual(result["superseded"][0]["products"]["game"]["status"], "delivered")
        self.assertNotIn("paper", result["superseded"][0]["products"])
        self.assertEqual(result["independent_paper"]["products"]["paper"]["status"], "blocked")
        self.assertEqual(self.task / result["independent_paper"]["approval_path"], paper_certificate)
        self.assertEqual(state.read_json(paper_certificate)["route_review"], "pass")
        self.assertEqual(state.read_json(certificate)["route_review"], "invalidated")

        paper_pdf = self.task / "deliveries" / "paper.pdf"
        paper_pdf.write_bytes(b"Paper fixture with mocked Writer receipt")

        def checked_paper(kind, bundle, inputs):
            self.assertEqual(kind, "paper")
            self.assertEqual(bundle, paper_pdf.parent)
            self.assertEqual(inputs()["snapshot_digest"], product["snapshot_digest"])
            return {"pdf": "paper.pdf", "schema": 5}

        with patch("writer.verify_delivery", side_effect=checked_paper):
            with self.assertRaisesRegex(state.Rejected, "active delivery snapshot"):
                self.change("deliverable", kind="paper", snapshot_digest="unrelated snapshot", status="checked",
                            artifact="deliveries/paper.pdf", sha256=state.file_digest(paper_pdf),
                            evidence="fixture paper check")
            self.change("deliverable", kind="paper", snapshot_digest=product["snapshot_digest"], status="checked",
                        artifact="deliveries/paper.pdf", sha256=state.file_digest(paper_pdf),
                        evidence="fixture paper check")
            self.change("deliverable", kind="paper", snapshot_digest=product["snapshot_digest"], status="delivered",
                        evidence="fixture paper handoff")
        self.assertEqual(self.data["state"]["phase"], "dispatch")
        self.assertIsNone(self.data["state"]["goal"])
        self.assertIn("earlier-verification", [row["kind"] for row in self.data["state"]["history"]])
        self.change("track-goal", goal={"id": "revalidation-goal", "evidence": "Synthetic new Goal"})
        self.assertEqual(self.evaluate(), "route")
        self.result(self.action(role="simplification"), "no-simplification")
        replacement = self.finish_and_open_delivery()["delivery"]
        self.assertEqual(set(replacement["products"]), {"game"})
        self.assertEqual(self.data["state"]["independent_paper"]["products"]["paper"]["status"], "delivered")
        self.change("deliverable", kind="game", snapshot_digest=replacement["snapshot_digest"], status="checked",
                    artifact="deliveries/example-site", sha256=export["artifact_sha256"], evidence="fixture repaired game")
        self.assertEqual(self.change("deliverable", kind="game", snapshot_digest=replacement["snapshot_digest"],
                                     status="delivered", evidence="fixture repaired game handoff")["phase"], "complete")

    def test_completed_task_replaces_only_the_verified_referee_report(self):
        approval = {"snapshot_digest": "synthetic-snapshot"}
        (self.task / "approval.json").write_bytes(state.json_bytes(approval))
        for name, filename in (("original-report", "referee.pdf"), ("new-report", "referee.md")):
            bundle = self.task / name
            bundle.mkdir()
            (bundle / filename).write_text(name)
        previous = {"status": "delivered", "artifact": "original-report/referee.pdf",
                    "sha256": state.file_digest(self.task / "original-report/referee.pdf")}
        products = {"game": {"status": "delivered"}, "referee": previous.copy()}
        ledger = {"phase": "complete", "goal_complete": "previous handoff", "history": [],
                  "delivery": {"approval": approval, "approval_path": "approval.json",
                               "snapshot_digest": approval["snapshot_digest"], "products": products}}
        request = {"status": "replacement-delivered", "kind": "referee", "snapshot_digest": approval["snapshot_digest"],
                   "previous_sha256": previous["sha256"], "artifact": "new-report/referee.md",
                   "sha256": state.file_digest(self.task / "new-report/referee.md"),
                   "message_receipt": "Synthetic handoff", "evidence": "Synthetic receipt"}
        with self.assertRaisesRegex(state.Rejected, "currently delivered"):
            state.deliverable(self.task, ledger, request | {"previous_sha256": "stale"})
        with self.assertRaisesRegex(state.Rejected, "separate bundle"):
            state.deliverable(self.task, ledger, request | {"artifact": previous["artifact"]})
        with patch("writer.verify_delivery", return_value={"pdf": "referee.pdf", "schema": 2}):
            with self.assertRaisesRegex(state.Rejected, "current Writer"):
                state.deliverable(self.task, ledger, request)
        self.assertEqual(products["referee"], previous)
        with patch("writer.verify_delivery", return_value={"artifact": "referee.md", "schema": 3}):
            state.deliverable(self.task, ledger, request)
        self.assertEqual(ledger["phase"], "complete")
        self.assertEqual(ledger["goal_complete"], "previous handoff")
        self.assertEqual(products["game"], {"status": "delivered"})
        self.assertEqual(products["referee"]["artifact"], request["artifact"])
        self.assertEqual(ledger["history"][-2]["previous"], previous)

    def test_advancing_gate_keeps_continuing_reviewer_slot(self):
        self.init()
        self.change("advance")
        current = self.bind(self.action(component="main"))
        ledger = self.data["state"]
        actions = ledger["actions"]
        actions.pop(current["token"])
        for index in range(8):
            state.role_action(ledger, "reviewer", component=f"running-{index}")
        reviews = ledger["round"]["reviews"]
        ledger["round"]["reviews"] = {"queued-before-main": {"verdict": None}, **reviews}

        state.review_result(self.task, ledger, current, {"verdict": "pass", "evidence": "synthetic expression pass"})

        continued = next(action for action in actions.values() if action["component"] == "main")
        self.assertEqual(continued["gate"], "self_contained")
        self.assertEqual(continued["identity"], current["identity"])
        self.assertEqual(len(actions), 10)

    def test_nonpass_names_invalid_fields_and_keeps_gate_pending(self):
        self.init()
        self.change("advance")
        reviewer = self.bind(self.action(component="main"))
        before = self.data["state"]["revision"]
        malformed = [
            ({"issue": {"description": "unclear", "location": "first sentence"}},
             "location must be a nonempty string"),
            ({"issue": {"description": "unclear"}, "location": "first sentence"},
             "issue must be a nonempty string"),
        ]
        for fields, error in malformed:
            with self.subTest(fields=fields), self.assertRaisesRegex(state.Rejected, error):
                self.result(reviewer, "nonpass", **fields)
            status = state.transact(self.task, {"op": "status"})
            self.assertEqual(status["state"]["revision"], before)
            self.assertIn(reviewer, status["actions"])
        current = self.result(reviewer, "nonpass", issue="unclear", location="first sentence")
        self.assertEqual(current["round"]["issues"][reviewer["token"]]["issue"], "unclear")

    def test_legacy_statement_nonpass_enters_fixer_and_is_reviewed_again(self):
        main = self.task / "main.tex"
        main.write_text(main.read_text().replace(r"\MSstatement{main}", r"\MScomponent{main}{statement}"))
        body = self.task / "components/main.tex"
        body.write_text("We next explain the bound.\n\n"
                        r"\noindent\textup{\textbf{Statement.}}" "\n"
                        r"If \(x\geq0\), then \(x^2+x+1\geq1\)." "\n\n"
                        r"\noindent\textup{\textbf{Comment.}}" "\n"
                        "The next argument uses this bound.\n")
        self.init()
        self.change("advance")
        self.pass_component("setting")
        reviewer = self.bind(self.action(component="main", gate="expression"))
        self.assertEqual((reviewer["model"], reviewer["effort"]), ("gpt-6-luna", "high"))
        with self.assertRaisesRegex(state.Rejected, "cannot pass with a bold"):
            self.result(reviewer, "pass")
        self.result(reviewer, "nonpass", issue="Orientation and comments inside the formal result", location="lines 1–7")
        batcher = self.action(role="batcher")
        self.result(batcher, "complete", issue_ids=[reviewer["token"]])
        fixer = self.action(role="fixer")
        candidate = self.staged()
        migration = state.manuscript.migrate_statement(candidate / "main.tex", "main", 4, 4)
        self.assertEqual(migration["removed_heading_lines"], [3, 6])
        self.result(fixer, "candidate", **self.proposal(candidate),
                    issues={reviewer["token"]: {"status": "fixed", "evidence": "Moved only surrounding prose"}})
        self.change("apply-candidate",
                    changes={"main": {"meaning": "equivalent", "meaning_evidence": "Same assertion",
                                      "transition": "equivalent", "transition_evidence": "Same prose and order"},
                             "lower-bound": {"transition": "equivalent",
                                             "transition_evidence": "Preceding result was only re-typeset"}},
                    target_meaning_evidence="Unchanged mathematical scope")
        self.assertIn("main", self.data["unsafe"])
        self.change("advance")
        fresh = self.action(component="main", gate="expression")
        self.assertNotEqual(fresh["snapshot_digest"], reviewer["snapshot_digest"])
        self.assertIsNone(fresh["identity"])
        self.result(fresh, "pass")
        self.assertEqual(self.action(component="main")["gate"], "self_contained")

    def test_decomposition_receipts_for_terminal_deductions_and_an_implicit_split(self):
        main = self.task / "main.tex"
        main.write_text(main.read_text().replace("lower-bound", "kernel").replace("{Positivity}", "{Linear system}")
                        .replace("{A nonnegative square}", "{Kernel}"))
        bodies = self.task / "components"
        (bodies / "setting.tex").write_text(
            r"Let \(A\) be a real \(n\times n\) matrix with \(A^\top A=I_n\) and \(\det A=-1\). "
            r"Fix \(b\in\mathbb R^n\).")
        (bodies / "main.tex").write_text(r"\begin{MSresult}The system \(Ax=b\) has exactly one solution.\end{MSresult}")
        (bodies / "kernel.tex").write_text(r"\begin{MSresult}The kernel of \(A\) is trivial.\end{MSresult}")
        (bodies / "kernel-proof.tex").write_text(
            r"For \(Ax=0\), we have \(x=A^\top A x=A^\top 0=0\). "
            r"Independently, the determinant criterion applied to \(\det A=-1\) gives the same conclusion.")
        (bodies / "main-proof.tex").write_text(
            r"By rank--nullity and Lemma~\ref{ms:kernel}, expand \(b\) in the columns of \(A\). "
            r"Its coefficients solve the system, and the lemma gives uniqueness.")
        (self.task / "original.md").write_text(
            "An alternative proof first shows that every complex eigenvalue has modulus one.\n")

        self.init()
        self.change("advance")
        self.pass_component("setting")
        self.pass_component("main")
        self.change("advance")
        self.result(self.action(role="explorer"), "no-change")
        self.change("advance")
        self.pass_component("kernel")

        terminal = self.until_gate("kernel-proof", "decomposition")
        with patch.object(review_dispatch.tempfile, "gettempdir", return_value=str(self.project)):
            dispatch = review_dispatch.prepare(self.task, terminal["token"])
        packet = state.read_json(Path(dispatch["path"]))
        self.assertIn("determinant criterion", packet["current_text"])
        self.assertNotIn(b"eigenvalue", state.json_bytes(packet))
        self.assertEqual(dispatch["session"], terminal["identity"]["session"])
        receipt = {key: packet[key] for key in ("component", "gate", "token", "snapshot_digest")}
        receipt.update(packet_sha256=dispatch["sha256"], verdict="pass",
                       evidence="Both deductions establish the paired conclusion directly. "
                                "Neither supplies an intermediate result used by the other.")
        self.data = review_dispatch.accept_receipt(self.task, terminal["token"], dispatch["session"], receipt)
        self.assertEqual(self.action(component="kernel-proof")["gate"], "self_contained")
        self.pass_component("kernel-proof")

        reviewer = self.until_gate("main-proof", "decomposition")
        finding = {"location": "The invocation of rank-nullity in the first sentence of main-proof.",
                   "issue": "The columns of A span the codomain.",
                   "evidence": "Expanding the arbitrary right-hand side b in the columns directly uses that fact."}
        self.result(reviewer, "nonpass", **finding)
        self.assertFalse(self.actions(component="main-proof"))
        self.result(self.action(role="batcher"), "complete", issue_ids=[reviewer["token"]])
        issue = self.action(role="fixer")["issues"][reviewer["token"]]
        self.assertEqual({key: issue[key] for key in finding}, finding)

    def test_explicit_decomposition_finding_splits_a_chain_and_restarts_review(self):
        main = self.task / "main.tex"
        main.write_text(main.read_text().replace("{Positivity}", "{Extrema}")
                        .replace("{A nonnegative square}", "{Minimum}"))
        bodies = self.task / "components"
        (bodies / "setting.tex").write_text(
            r"Let \(K\subset\mathbb R\) be compact with \(0\in K\). "
            r"Let \(f:K\to[0,\infty)\) be continuous with \(f(0)=0\).")
        (bodies / "main.tex").write_text(r"\begin{MSresult}The function \(f\) attains both extrema.\end{MSresult}")
        (bodies / "lower-bound.tex").write_text(
            r"\begin{MSresult}The function \(f\) attains its minimum at zero.\end{MSresult}")
        (bodies / "lower-bound-proof.tex").write_text(r"For \(x\in K\), \(f(x)-f(0)=f(x)-0=f(x)\ge0\).")
        (bodies / "main-proof.tex").write_text(
            r"The continuous image \(f(K)\) is compact. "
            r"A nonempty compact subset of the line has a greatest element, so \(f\) attains a maximum. "
            r"Lemma~\ref{ms:lower-bound} supplies the minimum.")

        self.init()
        self.change("advance")
        self.pass_component("setting")
        self.pass_component("main")
        self.change("advance")
        self.result(self.action(role="explorer"), "no-change")
        self.change("advance")
        self.pass_component("lower-bound")
        calculation = self.until_gate("lower-bound-proof", "decomposition")
        self.result(calculation, "pass", evidence="Substituting f(0)=0 directly gives the minimum inequality.")
        self.pass_component("lower-bound-proof")

        reviewer = self.until_gate("main-proof", "decomposition")
        finding = {"location": "First sentence of main-proof", "issue": "Extract compactness of f(K).",
                   "evidence": "The second sentence uses compactness to obtain a greatest element."}
        self.result(reviewer, "nonpass", **finding)
        self.assertFalse(self.actions(component="main-proof"))
        issue_id = reviewer["token"]
        self.result(self.action(role="batcher"), "complete", issue_ids=[issue_id])
        fixer = self.action(role="fixer")
        for field, value in finding.items():
            self.assertEqual(fixer["issues"][issue_id][field], value)

        staged = self.staged()
        assembly = staged / "main.tex"
        maximum = r"\MSstatement{maximum}{components/maximum.tex}{maximum-proof}{Lemma}{}"
        subtree = r"""\MSnode{maximum}{}
\MSstatement{image}{components/image.tex}{image-proof}{Lemma}{}
\MScomponent{maximum-proof}{proof}{components/maximum-proof.tex}{maximum}{}{}
\MSnode{image}{}
\MScomponent{image-proof}{proof}{components/image-proof.tex}{image}{}{}
\MSendnode
\MSendnode
"""
        parent_proof = r"\MScomponent{main-proof}"
        root_end = "\\MSendnode\n\n\\begin{bibdiv}"
        declarations = assembly.read_text().replace(parent_proof, maximum + "\n" + parent_proof)
        assembly.write_text(declarations.replace(root_end, subtree + root_end))
        repairs = {
            "image": r"\begin{MSresult}The image \(f(K)\) is compact.\end{MSresult}",
            "image-proof": r"It is the continuous image of the compact space \(K\).",
            "maximum": r"\begin{MSresult}The function \(f\) attains its maximum.\end{MSresult}",
            "maximum-proof": r"By Lemma~\ref{ms:image}, the nonempty image is compact, so it has a greatest element.",
            "main-proof": r"Lemmas~\ref{ms:lower-bound} and~\ref{ms:maximum} give the two extrema.",
        }
        for cid, body in repairs.items():
            (staged / "components" / f"{cid}.tex").write_text(body)
        self.result(fixer, "candidate", **self.proposal(staged),
                    issues={issue_id: {"status": "fixed", "evidence": "Separated the image and maximum lemmas."}})
        self.change("apply-candidate", changes={"main-proof": {"meaning": "substantive",
                                                               "meaning_evidence": "Now combines two proved extrema."}},
                    target_meaning_evidence="The target still asserts attainment of both extrema.")
        snapshot = self.data["state"]["snapshot"]
        nodes = {node["target"]: node["parent"] for node in snapshot["nodes"]}
        self.assertEqual(nodes, {"main": None, "lower-bound": "main", "maximum": "main", "image": "maximum"})
        components = state.components(snapshot)
        for lemma in ("maximum", "image"):
            self.assertEqual(components[lemma]["paired"], f"{lemma}-proof")
            self.assertEqual(components[f"{lemma}-proof"]["paired"], lemma)
        self.assertEqual(components["maximum-proof"]["deps"], ["image"])
        pieces = {"maximum", "maximum-proof", "image", "image-proof"}
        self.assertTrue(pieces.isdisjoint(self.data["state"]["universe"]))
        self.assertEqual(self.data["unsafe"], ["main-proof"])

        self.change("advance")
        fresh = self.bind(self.action(component="main-proof", gate="expression"))
        self.assertNotEqual(fresh["identity"]["session"], reviewer["identity"]["session"])
        self.assertNotEqual(fresh["snapshot_digest"], reviewer["snapshot_digest"])
        self.result(fresh, "pass")
        gate = self.action(component="main-proof", gate="decomposition")
        self.assertEqual(gate["identity"], fresh["identity"])
        _, _, packet = review_dispatch.current_review(self.task, gate["token"])
        self.assertEqual([item["id"] for item in packet["direct_statement_interfaces"]], ["lower-bound", "maximum"])
        self.result(gate, "pass", evidence="The two cited lemmas supply the extrema directly.")
        self.pass_component("main-proof")
        self.change("advance")
        self.result(self.action(role="explorer"), "no-change")
        self.assertEqual(set(self.data["unsafe"]), pieces)
        self.change("advance")
        self.assertEqual({a["component"] for a in self.actions(gate="expression")}, pieces)
        self.assertEqual(self.evaluate(), "route")
        self.assertTrue(pieces <= set(self.data["state"]["safe"]))

    def test_prior_safe_statements_are_reopened_at_validation_boundary(self):
        self.init()
        self.assertEqual(self.evaluate(), "route")
        persisted = state.read_json(self.task / "state.json")
        persisted.pop("statement_expression_policy")
        (self.task / "state.json").write_bytes(state.json_bytes(persisted))
        self.result(self.action(role="simplification"), "no-simplification")
        self.assertEqual(self.data["state"]["phase"], "dispatch")
        safe = self.data["state"]["safe"]
        self.assertIn("setting", safe)
        self.assertIn("main-proof", safe)
        self.assertNotIn("main", safe)
        self.change("advance")
        self.assertEqual({(action["component"], action["gate"]) for action in self.actions()},
                         {("main", "expression"), ("lower-bound", "expression")})
        self.assertEqual(self.evaluate(), "route")
        self.result(self.action(role="simplification"), "no-simplification")
        self.assertEqual(self.change("advance")["phase"], "complete")

    def test_theorem_gate_uses_exact_source_and_keeps_later_evidence_out_of_citations(self):
        self.init(kind="public")
        original = self.reference()
        later = self.reference("later-study", public_date="2024-01-01")
        use = {**self.theorem(original), "statement": "The exact external theorem.",
               "use": "The first assertion of the statement."}
        self.change("advance")
        self.pass_component("setting")
        sources = self.bind(self.until_gate("main", "sources"))
        with self.assertRaisesRegex(state.Rejected, "list the actual theorem_uses"):
            self.change("result", token=sources["token"], snapshot_digest=sources["snapshot_digest"],
                        session=sources["identity"]["session"], verdict="pass",
                        sources=[self.source_row(original)], evidence="A source receipt without theorem uses.")
        self.result(sources, "pass", sources=[self.source_row(original)], theorem_uses=[use])
        reviewer = self.action(component="main", gate=state.EXTERNAL_THEOREM_GATE)
        self.assertEqual(reviewer["identity"], self.action(component="main")["identity"])
        self.assertNotEqual(reviewer["token"], sources["token"])
        self.assertEqual(reviewer["theorem_uses"], [use])
        _, _, packet = review_dispatch.current_review(self.task, reviewer["token"])
        self.assertEqual(packet["script_reference_cutoff"], "2023-01-01")
        self.assertNotIn("source_cutoff", packet)
        self.assertEqual(packet["theorem_sources"][0]["version"], original["version"])
        self.assertTrue(Path(packet["theorem_sources"][0]["pdf_path"]).is_file())
        with self.assertRaisesRegex(state.Rejected, "every external theorem"):
            self.result(reviewer, "pass", theorems=[])
        with self.assertRaisesRegex(state.Rejected, "verified sources locator"):
            self.result(reviewer, "pass", theorems=[{**use, "locator": "Wrong theorem", "reason": "Fixture."}])
        with self.assertRaisesRegex(state.Rejected, "record proof citations"):
            self.result(reviewer, "pass", sources=[self.source_row(later)])
        with self.assertRaisesRegex(state.Rejected, "only sources and reuse gates"):
            self.result(reviewer, "waiting-source", source="later-study", required=True, location="External theorem")
        current = self.action(component="main")
        judgment = {**self.theorem(original), "reason": "An independently proved equivalent form covers the complete claim.",
                    "materials": [{"source": later["source_url"] + " (2024 version)", "locator": "Theorem B, page 1"}]}
        digest = hashlib.sha256(review_dispatch.packet_bytes(packet)).hexdigest()
        result = review_dispatch.accept_receipt(self.task, reviewer["token"], current["identity"]["session"], {
            **{key: packet[key] for key in ("token", "snapshot_digest", "component", "gate")},
            "packet_sha256": digest, "verdict": "pass", "evidence": "Synthetic theorem assessment.",
            "theorems": [judgment],
        })
        self.data = result
        reuse = self.action(component="main", gate="reuse")
        with self.assertRaisesRegex(ValueError, "after the target version cutoff"):
            self.result(reuse, "pass", sources=[self.source_row(later)])
        self.result(reuse, "pass")
        recorded = self.data["state"]
        self.assertEqual(recorded["external_theorem_results"]["main"]["theorems"], [judgment])
        self.assertEqual(recorded["source_results"]["main"], [[self.source_row(original)], []])
        self.assertEqual(recorded["external_theorem_results"]["setting"]["theorems"], [])
        self.change("advance")
        self.result(self.action(role="explorer"), "no-change")
        self.change("advance")
        proof_sources = self.until_gate("main-proof", "sources")
        self.assertNotIn("prior_theorem_judgments", proof_sources)
        self.result(proof_sources, "pass", sources=[self.source_row(original)], theorem_uses=[use])
        self.assertEqual(self.action(component="main-proof")["prior_theorem_judgments"], [judgment])

    def test_theorem_gate_accepts_no_dependency_for_a_background_citation(self):
        self.init(kind="public")
        reference = self.reference()
        self.change("advance")
        self.result(self.until_gate("setting", "sources"), "pass",
                    sources=[self.source_row(reference)], theorem_uses=[])
        action = self.action(component="setting", gate=state.EXTERNAL_THEOREM_GATE)
        self.assertEqual(action["theorem_uses"], [])
        self.result(action, "pass", theorems=[])
        self.assertEqual(self.action(component="setting")["gate"], "reuse")

    def test_source_gate_rejects_target_alias_and_keeps_third_party_and_route(self):
        pdf = self.project / "synthetic-target.pdf"
        make_pdf(pdf)
        target = intake.init_target(self.project, {
            "input": str(pdf), "project_type": "public", "id": "synthetic-target",
            "version": "v1", "public_date": "2023-01-01",
            "source_url": "https://example.org/target/v1",
            "publication_evidence": "Synthetic target version record",
        })
        previous = self.task
        self.task = Path(target["directory"])
        shutil.copyfile(previous / "main.tex", self.task / "main.tex")
        shutil.copytree(previous / "components", self.task / "components")
        self.data = state.transact(self.task, {
            "op": "init", "entry": "verify", "host": "codex-cloud", "tool_release": "fixture-release",
            "coordinator": {"session": "synthetic-main", "model": "observed-main", "effort": "medium",
                            "evidence": "Synthetic host metadata"},
            "scope": self.scope(), "goal_fallback": {"reason": "unavailable", "evidence": "Synthetic host"},
        })
        alias = intake.register_reference(self.project, {
            **source_data("2023-01-01", version="v1"), "id": "target-alias", "work_key": "alias",
            "pdf": str(pdf), "source_url": target["source_url"],
        })
        self.change("advance")
        gate = self.bind(self.until_gate("setting", "sources"))
        before = (self.task / "state.json").read_bytes()
        with self.assertRaisesRegex(ValueError, "[Tt]arget input.*external"):
            self.result(gate, "pass", sources=[self.source_row(alias)])
        self.assertEqual((self.task / "state.json").read_bytes(), before)
        self.assertEqual(intake.checked_record(self.project, "target", target["id"])["sha256"], target["sha256"])
        third_party = self.project / "third-party.pdf"
        third_party.write_bytes(pdf.read_bytes() + b"\n% Synthetic independent publication\n")
        reference = intake.register_reference(self.project, {
            **source_data("2022-01-01"), "pdf": str(third_party),
        })
        self.result(gate, "pass", sources=[self.source_row(reference)])
        self.assertEqual(self.action(component="setting")["gate"], state.EXTERNAL_THEOREM_GATE)
        self.assertEqual(self.evaluate(), "route")
        self.assertEqual(self.action(role="public_route")["cutoff"], target["cutoff"])

    def test_upgrade_of_legacy_delivery_runs_only_the_new_gate_and_retains_old_approval(self):
        self.init("guided", "public", legacy=True)
        reference = self.reference()
        original_gates = {typ: tuple(gate for gate in plan if gate != state.EXTERNAL_THEOREM_GATE)
                          for typ, plan in state.GATES.items()}
        with patch.object(state, "GATES", original_gates), patch.object(state, "pending_theorem_reviews", return_value=set()):
            self.assertEqual(self.evaluate({("main", "sources"): [self.source_row(reference)],
                                            ("setting", "reuse"): [self.source_row(reference)]}), "route")
            self.result(self.action(role="public_route"), "pass")
            self.change("advance")
        self.save_legacy_ledger()
        previous = self.data["state"]
        product = previous["delivery"]
        with self.assertRaisesRegex(state.Rejected, "supplemental external theorem review before delivery"):
            self.change("deliverable", kind="game", status="blocked", snapshot_digest=product["snapshot_digest"],
                        evidence="A synthetic product check before the upgrade supplement.")
        self.change("select-release", schema=1, tool_release="new-fixture-release",
                    approval="Synthetic upgrade approval.", compatibility="Compatible schema.")
        self.change("advance")
        self.assertEqual([(row["component"], row["gate"]) for row in self.actions()],
                         [("main", state.EXTERNAL_THEOREM_GATE)])
        pending = self.action(component="main")
        self.assertTrue(pending["supplemental"])
        self.assertIsNone(pending["identity"])
        self.assertEqual(pending["theorem_sources"], previous["source_results"]["main"][0])
        with self.assertRaisesRegex(state.Rejected, "no active delivery approval"):
            self.change("deliverable", kind="referee", status="blocked", snapshot_digest=product["snapshot_digest"],
                        evidence="A supplemental round is still active.")
        self.result(pending, "pass")
        after_round = self.data["state"]
        self.assertEqual(after_round["safe"], previous["safe"])
        self.assertEqual(after_round["source_results"], previous["source_results"])
        self.assertEqual(after_round["history"][:len(previous["history"])], previous["history"])
        completed = after_round["history"][-1]["round"]["reviews"]["main"]
        self.assertEqual([gate["gate"] for gate in completed["gates"]], [state.EXTERNAL_THEOREM_GATE])
        self.assertEqual(after_round["counters"]["rounds"], previous["counters"]["rounds"] + 1)
        resumed = self.change("advance")
        self.assertEqual(resumed["phase"], "delivery")
        self.assertEqual(self.data["state"]["route"], previous["route"])
        self.assertEqual(self.data["state"]["delivery"], product)
        self.assertFalse(self.actions())
        self.assertEqual(self.data["theorem_supplements"], [])
        self.assertEqual(resumed["counters"]["loops"], previous["counters"]["loops"] + 1)
        self.assertEqual(self.change("advance")["counters"], resumed["counters"])

    def test_legacy_in_flight_reuse_reopens_only_after_failed_supplement(self):
        self.init(kind="public")
        reference = self.reference()
        original_gates = {typ: tuple(gate for gate in plan if gate != state.EXTERNAL_THEOREM_GATE)
                          for typ, plan in state.GATES.items()}
        with patch.object(state, "GATES", original_gates):
            self.change("advance")
            self.pass_component("setting")
            old_sources = self.until_gate("main", "sources")
            self.result(old_sources, "pass", sources=[self.source_row(reference)])
        legacy_reuse = self.bind(self.action(component="main", gate="reuse"))
        self.save_legacy_ledger()
        self.result(legacy_reuse, "pass")
        self.assertIn("main", self.data["state"]["safe"])
        self.change("advance")
        supplement = self.bind(self.action(component="main", gate=state.EXTERNAL_THEOREM_GATE))
        self.change("replace", token=supplement["token"], snapshot_digest=supplement["snapshot_digest"],
                    session=supplement["identity"]["session"], evidence="Synthetic review session disappeared.")
        supplement = self.action(component="main", gate=state.EXTERNAL_THEOREM_GATE)
        self.assertTrue(supplement["supplemental"])
        self.assertIsNone(supplement["identity"])
        self.result(supplement, "nonpass", issue="The source does not settle the uniform estimate.",
                    location="Statement, first cited estimate",
                    theorem_finding={**self.theorem(reference), "kind": "uncertain"})
        self.assertFalse(self.actions(gate="reuse"))
        self.result(self.action(role="batcher"), "complete", issue_ids=[supplement["token"]])
        self.result(self.action(role="fixer"), "no-change", issues={
            supplement["token"]: {"status": "resolved", "evidence": "A synthetic independent check calls for fresh review."},
        })
        self.assertIn("main", self.data["unsafe"])
        self.assertIn("setting", self.data["state"]["safe"])
        self.change("advance")
        self.assertEqual([(row["component"], row["gate"]) for row in self.actions()], [("main", "expression")])

    def test_legacy_scope_ignores_out_of_cone_safe_and_reuse_only_sources(self):
        main = self.task / "main.tex"
        source = main.read_text()
        main.write_text(source.replace(r"\MScomponent{main-proof}", (
            r"\MSstatement{retired}{components/retired.tex}{retired-proof}{Lemma}{}" + "\n"
            + r"\MScomponent{main-proof}"
        )).replace(r"\MSendnode" + "\n" + r"\MSendnode", (
            r"\MSendnode" + "\n" + r"\MSnode{retired}{}" + "\n"
            + r"\MScomponent{retired-proof}{proof}{components/retired-proof.tex}{retired}{}{}" + "\n"
            + r"\MSendnode" + "\n" + r"\MSendnode"
        )))
        (self.task / "components/retired.tex").write_text(
            "\\begin{MSresult}\nThe segregated fixture assertion.\n\\end{MSresult}\n")
        (self.task / "components/retired-proof.tex").write_text("A segregated fixture argument.\n")
        self.init(kind="public")
        reference = self.reference()
        ledger = self.data["state"]
        ledger["round_serial"] = 1
        ledger["universe"] = ["setting", "main", "retired"]
        ledger["safe"] = ["setting", "main", "retired"]
        ledger["source_results"] = {"setting": [[], [self.source_row(reference)]],
                                    "main": [[self.source_row(reference)], []],
                                    "retired": [[self.source_row(reference)], []]}
        self.assertNotIn("retired", ledger["snapshot"]["cone"])
        self.save_legacy_ledger()
        self.change("advance")
        self.assertEqual([(row["component"], row["gate"]) for row in self.actions()],
                         [("main", state.EXTERNAL_THEOREM_GATE)])

    def test_numbered_theorem_evidence_lookup_preserves_exact_binding(self):
        self.init(kind="public")
        reference = self.reference()
        confirmed = {**self.theorem(reference, "Theorem II.5.11(a),(c)"), "kind": "proof-error"}
        other = {**self.theorem(reference, "Theorem II.5.1"), "kind": "proof-error"}
        original_key = state.theorem_key(confirmed)
        current = self.theorem(reference, "Theorem II.5.11")
        current_key = state.theorem_key(current)
        self.assertNotEqual(original_key, current_key)
        self.assertTrue(state.related_theorem_evidence(original_key, current_key))
        self.assertFalse(state.related_theorem_evidence(state.theorem_key(other), current_key))
        self.assertFalse(state.related_theorem_evidence((current_key[0], "different-sha", current_key[2]), current_key))
        self.assertFalse(state.related_theorem_evidence((current_key[0], current_key[1], "Lemma II.5.11"), current_key))
        self.assertFalse(state.related_theorem_evidence((current_key[0], current_key[1], "Theorem II.5.11A"), current_key))
        self.change("advance")
        ledger = self.data["state"]
        # Exercise the real review_action path with an exact source row and historical
        # proof-error event, without inventing any ledger acceptance or safe verdict.
        review = ledger["round"]["reviews"]["main"]
        plan = state.gate_plan(ledger, "main", review)
        review["gate_position"] = plan.index(state.EXTERNAL_THEOREM_GATE)
        review["gates"] = [{"gate": "sources", "sources": [self.source_row(reference, "Theorem II.5.11")],
                            "theorem_uses": [{**current, "statement": "Current statement.", "use": "Current use."}]}]
        ledger["history"].extend([
            {"kind": "external-theorem-defect-confirmed", "finding": confirmed,
             "evidence": "Confirmed historical proof error.", "verification": "Independent evidence."},
            {"kind": "external-theorem-defect-confirmed", "finding": other,
             "evidence": "Different theorem.", "verification": "Independent evidence."},
        ])
        action = state.review_action(ledger, "main", review)
        self.assertEqual(action["theorem_uses"][0]["locator"], current["locator"])
        self.assertEqual([row["finding"] for row in action["confirmed_theorem_defects"]], [confirmed])
        self.assertNotEqual(state.theorem_key(action["theorem_uses"][0]), original_key)

    def test_confirmed_theorem_defect_reopens_matching_consumers_and_keeps_cutoff_for_fixes(self):
        self.init(kind="public")
        reference = self.reference()
        later = self.reference("late-proof", public_date="2024-02-17")
        self.change("advance")
        setting = self.until_gate("setting", "sources")
        self.result(setting, "pass", sources=[self.source_row(reference, "Other Theorem")])
        self.pass_component("setting")
        self.result(self.until_gate("main", "sources"), "pass", sources=[self.source_row(reference)])
        self.pass_component("main")
        self.change("advance")
        self.result(self.action(role="explorer"), "no-change")
        self.change("advance")
        self.pass_component("lower-bound")
        self.pass_component("lower-bound-proof")
        self.result(self.until_gate("main-proof", "sources"), "pass", sources=[self.source_row(reference)])
        reporter = self.action(component="main-proof", gate=state.EXTERNAL_THEOREM_GATE)
        issue = {**self.theorem(reference), "kind": "proof-error",
                 "materials": [{"source": "Independent 2024 proof", "locator": "Theorem A and erratum, page 2"}]}
        self.result(reporter, "nonpass", issue="The cited proof drops an essential hypothesis.",
                    location="The first paragraph of the proof", theorem_finding=issue)
        self.assertFalse(self.actions(gate="reuse"))
        self.assertIn("main", self.data["state"]["safe"])
        self.result(self.action(role="batcher"), "complete", issue_ids=[reporter["token"]])
        fixer = self.bind(self.action(role="fixer"))
        self.assertEqual(fixer["cutoff"], "2023-01-01")
        self.assertEqual(fixer["issues"][reporter["token"]]["theorem_finding"], issue)
        disposition = {"status": "resolved", "evidence": "Determine the affected dependency."}
        with self.assertRaisesRegex(state.Rejected, "must confirm or refute"):
            self.result(fixer, "no-change", issues={reporter["token"]: disposition})
        disposition["theorem_resolution"] = {"status": "confirmed", "evidence": "Located the missing hypothesis."}
        with self.assertRaisesRegex(ValueError, "after the target version cutoff"):
            self.result(fixer, "no-change", sources=[self.source_row(later)], issues={reporter["token"]: disposition})
        self.result(fixer, "no-change", issues={reporter["token"]: disposition})
        self.assertEqual(set(self.data["unsafe"]), {"main", "main-proof"})
        self.assertIn("setting", self.data["state"]["safe"])
        self.assertNotIn("main", self.data["state"]["external_theorem_results"])
        self.change("advance")
        self.assertEqual([(row["component"], row["gate"]) for row in self.actions()],
                         [("main", "expression"), ("main-proof", "expression")])
        self.result(self.until_gate("main", "sources"), "pass", sources=[self.source_row(reference)])
        followup = self.action(component="main", gate=state.EXTERNAL_THEOREM_GATE)
        self.assertEqual(followup["confirmed_theorem_defects"][0]["finding"], issue)

    def test_external_counterexample_suspends_delivery_before_fixers_confirmation(self):
        self.init("guided", "public")
        reference = self.reference()
        uses = {("main", "sources"): [self.source_row(reference)],
                ("main-proof", "sources"): [self.source_row(reference)],
                ("setting", "sources"): [self.source_row(reference, "Unrelated theorem")]}
        self.assertEqual(self.evaluate(uses), "route")
        self.result(self.action(role="public_route"), "pass")
        earlier = self.finish_and_open_delivery()
        delivery = earlier["delivery"]
        approval = self.task / delivery["approval_path"]
        issue = {**self.theorem(reference), "kind": "counterexample",
                 "materials": [{"source": "2024 corrigendum", "locator": "Example 4"}]}
        request = {"kind": "external-theorem", "theorem_finding": issue, "snapshot_digest": delivery["snapshot_digest"],
                   "components": ["main"], "evidence": "Synthetic purported counterexample to the full external theorem."}
        pending = self.change("incident", **request)
        self.assertEqual(pending["phase"], "incident-check")
        self.assertEqual(pending["safe"], earlier["safe"])
        with self.assertRaisesRegex(state.Rejected, "no active delivery approval"):
            self.change("deliverable", kind="game", snapshot_digest=delivery["snapshot_digest"],
                        status="blocked", evidence="Delivery is suspended.")
        self.result(self.action(role="fixer"), "refuted")
        self.assertEqual(self.data["state"]["phase"], "delivery")
        self.assertEqual(self.data["state"]["delivery"], delivery)
        self.assertEqual(state.read_json(approval), delivery["approval"])
        self.change("incident", **request)
        self.result(self.action(role="fixer"), "confirmed")
        self.assertEqual(self.data["state"]["phase"], "dispatch")
        self.assertEqual(set(self.data["unsafe"]), {"main", "main-proof"})
        self.assertEqual(state.read_json(approval)["math_review"], "invalidated")
        self.assertIsNone(self.data["state"]["delivery"])

    def test_policy_hotfix_archives_unapplied_round_and_preserves_classification(self):
        self.init()
        self.change("advance")
        self.pass_component("setting")
        self.change("pause", kind="refactor", evidence="Synthetic policy alignment.")
        old = self.data["state"]
        old_round = old["round"]
        upgraded = self.change("select-release", schema=1, tool_release="local-hotfix-fixture",
                               approval="Synthetic authorization.", compatibility="Schema verified.",
                               restart_review=True, restart_review_evidence="Change to review criterion.")
        self.assertEqual(upgraded["safe"], old["safe"])
        self.assertEqual(upgraded["counters"], old["counters"])
        self.assertIsNone(upgraded["round"])
        self.assertFalse(upgraded["actions"])
        self.assertEqual(upgraded["pause"]["resume"], "dispatch")
        archived = next(row for row in reversed(upgraded["history"]) if row["kind"] == "review-policy-restart")
        self.assertEqual(archived["round"], old_round)
        self.change("refactor-decision", decision="resume", confirmation="Synthetic aligned policy.")
        if self.data["state"]["phase"] == "dispatch":
            self.change("advance")
        self.assertEqual(self.data["state"]["phase"], "review")
        self.assertGreater(self.data["state"]["round"]["id"], old_round["id"])
        self.assertTrue(all(a["tool_release"] == "local-hotfix-fixture" for a in self.actions()))

    def test_missing_required_pdf_keeps_completed_peers_and_waits_for_a_review_verdict(self):
        self.init(kind="public")
        self.change("advance")
        self.pass_component("setting")
        primary = self.action(component="main")
        self.result(primary, "pass")
        self.change("select-release", schema=1, tool_release="approved-fixture-v2",
                    approval="synthetic user approval", compatibility="synthetic release schema confirmed")
        replacement = self.action(component="main")
        self.assertEqual(replacement["gate"], "expression")
        self.assertEqual(replacement["tool_release"], "approved-fixture-v2")
        self.assertFalse(self.actions(component="setting"))
        self.assertIsNone(replacement["identity"])
        for _ in range(3):
            self.result(self.action(component="main"), "pass")
        self.result(self.action(component="main"), "waiting-source", required=True, source="paper",
                    location="Proof application")
        waiting = self.action(component="main")
        self.change("source-resolve", token=waiting["token"], snapshot_digest=waiting["snapshot_digest"],
                    status="unavailable", evidence="fixture user confirmed inaccessible primary PDF")
        with self.assertRaisesRegex(state.Rejected, "resolve the source wait first"):
            self.result(self.action(component="main"), "pass")
        self.change("advance")
        self.assertEqual(self.data["state"]["phase"], "review")
        self.assertEqual(self.action(component="main")["token"], waiting["token"])
        self.assertFalse(self.actions(role="batcher"))
        self.assertFalse(self.actions(role="fixer"))
        self.assertEqual(self.data["state"]["counters"]["rounds"], 0)
        self.assertFalse(self.actions(component="setting"))
        self.change("source-resolve", token=waiting["token"], snapshot_digest=waiting["snapshot_digest"],
                    status="unavailable", user_confirmation="User cannot provide this PDF",
                    evidence="fixture confirmation")
        with self.assertRaisesRegex(state.Rejected, "missing indispensable evidence as nonpass"):
            self.result(self.action(component="main"), "pass")
        self.result(self.action(component="main"), "nonpass", issue="Cannot verify the application", location="Proof application")
        self.assertEqual(list(self.action(role="batcher")["issues"]), [waiting["token"]])

    def test_optional_pdf_waiver_finishes_review_before_one_handoff(self):
        self.init(kind="public")
        self.change("advance")
        for _ in range(3):
            self.result(self.action(component="main"), "pass")
        self.result(self.action(component="main"), "waiting-source", required=False, source="study", location="Optional reuse")
        waiting = self.action(component="main")
        setting = self.action(component="setting")
        self.result(setting, "nonpass", issue="Synthetic scope defect", location="Setting")
        self.assertFalse(self.actions(role="batcher"))
        self.assertFalse(self.actions(role="fixer"))
        self.assertIn(setting["token"], self.data["state"]["round"]["issues"])
        self.change("source-resolve", token=waiting["token"], snapshot_digest=waiting["snapshot_digest"],
                    status="waived", evidence="synthetic user intentionally waived optional reuse")
        self.assertEqual(self.data["state"]["phase"], "review")
        self.pass_component("main")
        batch = self.action(role="batcher")
        self.result(batch, "complete", issue_ids=[setting["token"]])
        self.assertIsNone(self.action(role="fixer")["waiting"])
        self.assertEqual(self.action(role="fixer")["order"], [setting["token"]])

    def test_batch_groups_preserve_accepted_evidence_and_complete_order(self):
        self.init(kind="public")
        self.change("advance")
        setting = self.action(component="setting")
        self.result(setting, "nonpass", issue="Synthetic scope defect", location="Setting")
        self.pass_component("main")
        batch = self.bind(self.action(role="batcher"))
        issue_id = setting["token"]
        original = {"id": issue_id, **batch["issues"][issue_id]}
        group = {"relationship": "Clarify the scope of the setting.",
                 "issue_ids": [issue_id], "findings": [original]}
        self.assertEqual(batch["pending_source_tokens"], [])
        with self.assertRaisesRegex(state.Rejected, "changed accepted finding evidence"):
            self.result(batch, "complete", issue_ids=[issue_id],
                        groups=[{**group, "findings": [{**original, "location": "Changed"}]}])
        with self.assertRaisesRegex(state.Rejected, "match the complete issue order"):
            self.result(batch, "complete", issue_ids=[issue_id], groups=[group, group])
        with self.assertRaisesRegex(state.Rejected, "preserve pending source tokens"):
            self.result(batch, "complete", issue_ids=[issue_id], groups=[group], pending_source_tokens=["invented"])
        self.result(batch, "complete", issue_ids=[issue_id], groups=[group], pending_source_tokens=[])
        fixer = self.action(role="fixer")
        self.assertEqual(fixer["issues"], batch["issues"])
        self.assertIsNone(fixer["waiting"])

    def test_waiting_fixer_progress_cannot_modify_round(self):
        self.init()
        self.change("advance")
        self.result(self.action(component="setting"), "nonpass", issue="Synthetic scope defect", location="Setting")
        self.pass_component("main")
        batch = self.action(role="batcher")
        self.result(batch, "complete", issue_ids=list(batch["issues"]))
        self.result(self.action(role="fixer"), "waiting-source", required=True, source="study", location="Repair")
        fixer = self.action(role="fixer")
        with self.assertRaisesRegex(state.Rejected, "resolve the source wait first"):
            self.change("fixer-progress", token=fixer["token"], snapshot_digest=fixer["snapshot_digest"],
                        session=fixer["identity"]["session"], issues={})
        self.change("source-resolve", token=fixer["token"], snapshot_digest=fixer["snapshot_digest"],
                    status="unavailable", evidence="synthetic unavailable PDF")
        self.assertEqual(self.action(role="fixer")["waiting"], fixer["waiting"])

    def test_unknown_source_version_can_resolve_existing_and_new_waits(self):
        self.init(kind="public")
        self.change("advance")
        self.pass_component("setting")
        for _ in range(3):
            self.result(self.action(component="main"), "pass")
        self.result(self.action(component="main"), "waiting-source", required=True,
                    source="needed-study", source_version="unknown", location="Required interface")
        waiting = self.action(component="main")
        self.assertIsNone(waiting["waiting"]["source_version"])
        self.assertFalse(self.actions(role="batcher"))
        self.assertEqual(self.data["state"]["phase"], "review")

        # Recreate a wait persisted by an earlier version of the runtime.
        ledger_path = self.task / "state.json"
        persisted = state.read_json(ledger_path)
        persisted["actions"][waiting["token"]]["waiting"]["source_version"] = "unknown"
        ledger_path.write_bytes(state.json_bytes(persisted))
        reference = {"complete": True, "public_date": "2022-01", "work_key": "needed-study",
                     "id": "needed-study-v2", "version": "v2", "sha256": "1" * 64}
        with patch.object(intake, "checked_record", return_value=reference):
            self.change("source-resolve", token=waiting["token"], snapshot_digest=waiting["snapshot_digest"],
                        status="available", reference_id=reference["id"], evidence="synthetic source receipt")
        current = self.action(component="main")
        self.assertIsNone(current["waiting"])
        self.assertIsNone(current["source_resolution"]["source_version"])
        self.assertEqual(current["source_resolution"]["reference_version"], "v2")
        self.assertEqual(self.data["state"]["phase"], "review")
        self.result(current, "nonpass", issue="Synthetic source does not support application", location="Required interface")
        self.assertEqual(len(self.action(role="batcher")["issues"]), 1)

    def test_required_source_wait_and_pass_bind_the_same_publication(self):
        self.init(kind="public")
        self.change("advance")
        self.pass_component("setting")
        for _ in range(3):
            self.result(self.action(component="main"), "pass")
        self.result(self.action(component="main"), "waiting-source", required=True,
                    source="needed-study", source_version="v2", location="Required interface")
        waiting = self.action(component="main")
        pdf = self.project / "fixture.pdf"
        make_pdf(pdf)

        def register(work_key, version):
            return intake.register_reference(self.project, {
                **source_data(public_date="2022-01-01", version=version),
                "id": f"{work_key}-{version}", "work_key": work_key, "pdf": str(pdf),
            })

        def resolve(reference):
            self.change("source-resolve", token=waiting["token"], snapshot_digest=waiting["snapshot_digest"],
                        status="available", reference_id=reference["id"], evidence="synthetic source receipt")

        unrelated = register("unrelated", "v2")
        with self.assertRaisesRegex(state.Rejected, "requested source work key"):
            resolve(unrelated)
        wrong_version = register("needed-study", "v1")
        with self.assertRaisesRegex(state.Rejected, "requested source version"):
            resolve(wrong_version)
        correct = register("needed-study", "v2")
        resolve(correct)
        current = self.action(component="main")
        self.assertEqual(current["source_resolution"]["reference_sha256"], correct["sha256"])
        with self.assertRaisesRegex(state.Rejected, "cite the resolved required source"):
            self.result(current, "pass", sources=[])
        with self.assertRaisesRegex(state.Rejected, "cite the resolved required source"):
            self.result(current, "pass", sources=[{
                "id": unrelated["id"], "sha256": unrelated["sha256"], "locators": {"Theorem A": [1]},
            }])
        with self.assertRaisesRegex(ValueError, "original's SHA-256"):
            self.result(current, "pass", sources=[{
                "id": correct["id"], "sha256": "0" * 64, "locators": {"Theorem A": [1]},
            }])
        self.result(current, "pass", sources=[{
            "id": correct["id"], "sha256": correct["sha256"], "locators": {"Theorem A": [1]},
        }])
        self.pass_component("main")
        self.assertIn("main", self.data["state"]["safe"])

    def test_user_can_select_an_eligible_alternative_edition_in_the_same_wait(self):
        self.init(kind="public")
        self.change("advance")
        self.pass_component("setting")
        for _ in range(3):
            self.result(self.action(component="main"), "pass")
        self.result(self.action(component="main"), "waiting-source", required=True,
                    source="needed-study", source_version="journal", location="Required interface")
        waiting = self.action(component="main")
        self.assertFalse(self.actions(role="batcher"))
        self.assertEqual(self.data["state"]["phase"], "review")
        chosen = {"complete": False, "public_date": "2022-01-01", "work_key": "needed-study",
                  "id": "needed-study-author", "version": "author-v1", "sha256": "1" * 64}
        approval = {"version": "author-v1", "user_confirmation": "Synthetic user chose author-v1."}

        def resolve(reference, **extra):
            with patch.object(intake, "checked_record", return_value=reference):
                return self.change("source-resolve", token=waiting["token"], snapshot_digest=waiting["snapshot_digest"],
                                   status="available", reference_id=reference["id"],
                                   evidence="Synthetic citation verification.", **extra)

        for reference, selection, error in (
            (chosen, {}, "requested source version"),
            (chosen, {"version_override": {"version": "author-v1"}}, "version_override.user_confirmation"),
            (chosen, {"version_override": {**approval, "version": "author-v2"}}, "selected source version"),
            ({**chosen, "work_key": "other"}, {"version_override": approval}, "requested source work key"),
            ({**chosen, "public_date": "2024-01-01"}, {"version_override": approval}, "eligible version"),
        ):
            with self.subTest(error=error), self.assertRaisesRegex(state.Rejected, error):
                resolve(reference, **selection)
            self.assertEqual(self.action(component="main"), waiting)

        resolve(chosen, version_override=approval)
        current = self.action(component="main")
        self.assertEqual(current["token"], waiting["token"])
        self.assertEqual(current["identity"], waiting["identity"])
        self.assertIsNone(current["waiting"])
        self.assertEqual(self.data["state"]["phase"], "review")
        resolution = current["source_resolution"]
        self.assertEqual(resolution["requested_source_version"], "journal")
        self.assertEqual(resolution["source_version"], "author-v1")
        self.assertEqual(resolution["version_override"], approval)
        self.assertEqual(resolution["reference_sha256"], chosen["sha256"])
        with self.assertRaisesRegex(state.Rejected, "cite the resolved required source"):
            self.result(current, "pass", sources=[])

    def test_public_nonpass_accepts_same_version_only_and_fresh_route(self):
        self.init(kind="public")
        self.assertEqual(self.evaluate(), "route")
        first = self.bind(self.action(role="public_route"))
        self.result(first, "nonpass", plan="Synthetic route repair.")
        candidate = self.staged()
        self.work_on_proof(candidate)
        self.result(self.action(role="refactor"), "candidate", **self.proposal(candidate))
        self.change("apply-candidate", changes={"main-proof": {"meaning": "substantive", "meaning_evidence": "synthetic new steps"}},
                    target_meaning_evidence="same target and context")
        self.assertIn("main-proof", self.data["unsafe"])
        self.assertIn("This follows", (self.task / "components" / "main-proof.tex").read_text())
        self.assertEqual(self.evaluate(), "route")
        latest = self.action(role="public_route")
        self.assertNotEqual(latest["snapshot_digest"], first["snapshot_digest"])
        with self.assertRaisesRegex(state.Rejected, "stale"):
            self.change("result", token=first["token"], snapshot_digest=first["snapshot_digest"],
                        session=first["identity"]["session"], verdict="pass", evidence="stale fixture")
        self.result(latest, "pass")
        self.assertEqual(self.change("advance")["phase"], "complete")

    def test_private_simplification_failure_rolls_back_and_retains_round_counts(self):
        self.assert_private_simplification_rollback()

    def test_rollback_keeps_review_evidence_at_recorded_path(self):
        with patch.object(state, "compile_script", return_value={"navigation_numbers": {}}):
            self.assert_private_simplification_rollback(add_evidence=True)

    def assert_private_simplification_rollback(self, *, add_evidence=False):
        self.init()
        self.assertEqual(self.evaluate(), "route")
        self.result(self.action(role="simplification"), "simplify", plan="Synthetic simplification.")
        baseline = state.file_digest(self.task / "components" / "main-proof.tex")
        initial_rounds = self.data["state"]["counters"]["rounds"]
        candidate = self.staged()
        self.work_on_proof(candidate)
        self.result(self.action(role="refactor"), "candidate", **self.proposal(candidate))
        self.change("apply-candidate", changes={"main-proof": {"meaning": "substantive", "meaning_evidence": "fixture simplification"}},
                    target_meaning_evidence="same target and context")
        self.assertEqual(self.evaluate(), "compare")
        self.result(self.action(role="simplification"), "worse")
        if add_evidence:
            comparison_path = "review-evidence/attempt-1/candidate.pdf"
            comparison = self.task / comparison_path
            comparison.parent.mkdir(parents=True)
            comparison.write_bytes(b"synthetic immutable comparison PDF bytes")
            digest = state.file_digest(comparison)
            # Same basename below a real asset directory is not reserved.
            discarded_path = "figures/review-evidence/route-only.csv"
            discarded_asset = self.task / discarded_path
            discarded_asset.parent.mkdir(parents=True)
            discarded_asset.write_bytes(b"discarded script asset")
        self.change("rollback", evidence=comparison_path if add_evidence else "fixture restored baseline route")
        if add_evidence:
            self.assertEqual(state.file_digest(comparison), digest)
            self.assertNotIn(comparison_path, state.live_files(self.task, self.data["state"]["target"]))
            self.assertFalse(discarded_asset.exists())
            archived = list((self.task / "staging" / ".discarded").glob(f"*/{discarded_path}"))
            self.assertEqual([path.read_bytes() for path in archived], [b"discarded script asset"])
        self.assertEqual(state.file_digest(self.task / "components" / "main-proof.tex"), baseline)
        self.assertGreater(self.data["state"]["counters"]["rounds"], initial_rounds)
        self.assertEqual(self.evaluate(), "route")
        self.assertTrue(self.action(role="simplification")["prior_attempts"])

    def test_external_edit_rejects_results(self):
        self.init()
        self.change("advance")
        before = self.data["state"]["revision"]
        (self.task / "main.tex").write_text((self.task / "main.tex").read_text() + "% drift\n")
        self.assertTrue(state.transact(self.task, {"op": "status"})["stale"])
        with self.assertRaisesRegex(state.Rejected, "outside the saved transaction"):
            self.change("advance")
        self.assertEqual(state.read_json(self.task / "state.json")["revision"], before)

    def test_legacy_task_keeps_active_review_and_git_checkpoint_at_original_path(self):
        current = self.task
        self.task = self.project / ".mathgrove" / current.name
        self.task.parent.mkdir()
        current.rename(self.task)
        self.init()
        self.change("advance")
        reviewer = self.bind(self.action(role="reviewer", component="main"))
        previous = (self.task / state.STATE_FILE).read_bytes()
        actual = state.transact(current, {"op": "status"})
        self.assertFalse(actual["stale"])
        self.assertEqual((self.task / state.STATE_FILE).read_bytes(), previous)
        self.assertFalse(current.exists())
        self.assertEqual(actual["state"]["actions"][reviewer["token"]]["identity"], reviewer["identity"])
        checkpoint = actual["state"]["checkpoints"][0]["commit"]
        stored = state.git(self.project, "show", f"{checkpoint}:.mathgrove/{self.task.name}/main.tex").stdout
        self.assertEqual(stored, (self.task / "main.tex").read_bytes())
        self.data = state.transact(current, {"op": "checkpoint", "expected_revision": actual["state"]["revision"]})
        self.assertEqual(self.data["state"]["checkpoints"][0]["commit"], checkpoint)
        self.assertFalse(current.exists())

    def test_cloud_fallback_requires_failed_launch_and_retains_session_across_gates(self):
        self.init(host="codex-cloud")
        self.change("advance")
        first = self.action(component="main")
        bind = {"token": first["token"], "snapshot_digest": first["snapshot_digest"],
                "session": "cloud-alternative", "model": "available-test-model", "effort": "medium",
                "evidence": "Synthetic observed Cloud session"}
        with self.assertRaisesRegex(state.Rejected, "failed requested launch"):
            self.change("bind", **bind)
        self.change("bind", **bind, model_fallback={"failure": "Synthetic host rejected requested model",
                                                  "comparison": "Comparable synthetic capability and cost"})
        self.result(self.action(component="main"), "pass")
        next_gate = self.action(component="main")
        self.assertEqual((next_gate["identity"]["session"], next_gate["model"], next_gate["effort"]),
                         (bind["session"], bind["model"], bind["effort"]))
        self.assertEqual(self.data["state"]["models"]["reviewer"], [first["model"], first["effort"]])
        self.assertEqual(len([row for row in self.data["state"]["history"]
                              if row["kind"] == "cloud-model-fallback"]), 1)

    def test_private_project_zip_recovers_in_an_independent_checkout(self):
        self.init(host="codex-cloud")
        self.change("advance")
        self.pass_component("setting")
        self.result(self.action(component="main"), "pass")
        old = self.data["state"]
        old_bytes = (self.task / state.STATE_FILE).read_bytes()
        (self.task / ".env").write_text("EXCLUDED=synthetic test value")
        sibling = self.task.with_name("other-target")
        sibling.mkdir()
        (sibling / "other.md").write_text("Other target")
        other = tempfile.TemporaryDirectory(prefix="proof2game-recipient-")
        self.addCleanup(other.cleanup)
        recipient = Path(other.name)
        archive = recipient / "project.zip"
        packaged = project_package.export_project(self.task, archive)
        self.assertTrue(all("other-target" not in name and ".git" not in name and ".env" not in name
                            for name in packaged["checkpoint"]["files"]))
        self.assertEqual((self.task / state.STATE_FILE).read_bytes(), old_bytes)
        hidden = self.task.with_name("inaccessible-sender-task")
        self.task.rename(hidden)

        alias = recipient / "workspace-alias"
        alias.symlink_to(recipient.resolve(), target_is_directory=True)
        destination = alias / "independent-project"
        receipt = project_package.import_project(archive, destination)
        restored = Path(receipt["task_directory"])
        self.assertEqual(Path(receipt["project"]), destination.resolve())
        self.assertEqual(project_package.import_project(archive, destination), receipt)
        self.assertFalse(state.git(destination, "remote", "-v").stdout)
        before = state.transact(restored, {"op": "status"})["state"]
        self.assertEqual(before, old)
        with self.assertRaisesRegex(state.Rejected, "adopt-package"):
            state.transact(restored, {"op": "advance", "expected_revision": before["revision"]})
        resumed = state.transact(restored, {
            "op": "adopt-package", "expected_revision": before["revision"], "tool_release": "new-test-release",
            "confirmation": "Synthetic receiving user requested continuation",
            "coordinator": {"session": "recipient-test-session", "model": "observed-main", "effort": "medium",
                            "evidence": "Synthetic receiving host metadata"},
            "goal_fallback": {"reason": "unavailable", "evidence": "Synthetic receiving host has no Goal"},
        })["state"]
        self.assertIsNone(resumed["goal"])
        self.assertEqual(resumed["history"][-2]["previous_goal"], old["goal"])
        self.assertEqual(resumed["counters"], old["counters"])
        self.assertEqual(resumed["round"]["reviews"]["setting"], old["round"]["reviews"]["setting"])
        self.assertEqual(resumed["round"]["reviews"]["main"]["gate_position"], 0)
        self.assertTrue(all(action["identity"] is None for action in resumed["actions"].values()))
        checkpoint = old["checkpoints"][0]
        self.assertNotEqual(state.git(destination, "cat-file", "-e", checkpoint["commit"], okay=True).returncode, 0)
        self.assertEqual(state.checkpoint_contents(restored, checkpoint, "main.tex"),
                         (restored / "main.tex").read_bytes())
        self.assertEqual((hidden / state.STATE_FILE).read_bytes(), old_bytes)

        tampered = recipient / "tampered.zip"
        with ZipFile(archive) as saved, ZipFile(tampered, "w") as modified:
            for name in saved.namelist():
                data = saved.read(name)
                if name.endswith("/main.tex"):
                    data = b"X" + data[1:]
                modified.writestr(name, data)
        broken = recipient / "broken-project"
        with self.assertRaisesRegex(ValueError, "member hash differs"):
            project_package.import_project(tampered, broken)
        self.assertFalse(broken.exists())

    def test_edit_during_compile_is_never_overwritten(self):
        self.init(kind="public")
        self.assertEqual(self.evaluate(), "route")
        self.result(self.action(role="public_route"), "nonpass", plan="Synthetic route repair.")
        candidate = self.staged()
        self.work_on_proof(candidate)
        self.result(self.action(role="refactor"), "candidate", **self.proposal(candidate))
        live_proof = self.task / "components" / "main-proof.tex"
        old = live_proof.read_text()

        def concurrent_edit(source, *, target_ids):
            self.assertEqual(source, candidate)
            live_proof.write_text(old + "\nUser edit during compile.\n")
            return {"navigation_numbers": {}}

        with patch.object(state, "compile_script", side_effect=concurrent_edit):
            with self.assertRaisesRegex(state.Rejected, "concurrent change"):
                self.change("apply-candidate",
                            changes={"main-proof": {"meaning": "substantive", "meaning_evidence": "fixture improvement"}},
                            target_meaning_evidence="same target and context")
        self.assertIn("User edit", live_proof.read_text())
        self.assertFalse((self.task / state.JOURNAL_FILE).exists())

    def test_replace_incident_fixer_without_an_open_round(self):
        self.init("guided", "public")
        self.assertEqual(self.evaluate(), "route")
        self.result(self.action(role="public_route"), "pass")
        approval = self.finish_and_open_delivery()["delivery"]
        self.assertEqual(set(approval["products"]), {"game", "referee"})
        self.assertTrue(approval["approval"]["referee_comparison"])
        self.assertEqual(approval["approval"]["report_findings"], [])
        self.assertIsNone(approval["approval"]["report_sha256"])
        self.change("incident", kind="counterexample", snapshot_digest=approval["snapshot_digest"],
                    evidence="recheck a potential public counterexample", components=["main-proof"])
        fixer = self.bind(self.action(role="fixer"))
        self.change("replace", token=fixer["token"], snapshot_digest=fixer["snapshot_digest"],
                    session=fixer["identity"]["session"], evidence="synthetic worker no longer available")
        new = self.action(role="fixer")
        self.assertNotEqual(new["token"], fixer["token"])
        self.assertEqual(new["purpose"], "incident")
        self.assertIsNone(new["identity"])


    def test_worker_cleanup_finds_only_completed_ledger_workers_still_running(self):
        self.init("guided")
        self.change("advance")
        opening = self.bind(self.action(component="setting"))
        self.result(opening, "pass")
        running = self.action(component="setting")["identity"]["session"]
        statement = self.bind(self.action(component="main"))
        completed = statement["identity"]["session"]
        self.result(statement, "nonpass", issue="synthetic issue", location="statement")
        inventory = {"agents": [
            {"agent_name": name, "agent_status": "running"} for name in
            (running, completed, "fixture-main", "unrelated-worker")
        ]}
        status = state.transact(self.task, {"op": "status"})
        plan = state.worker_cleanup(status, inventory)
        self.assertEqual(plan, {"revision": status["state"]["revision"], "running": 4, "retire": [completed]})
        inventory["agents"][1]["agent_status"] = {"completed": "finished"}
        self.assertEqual(state.worker_cleanup(status, inventory)["retire"], [])
        self.assertEqual(state.transact(self.task, {"op": "status"}), status)
        with self.assertRaisesRegex(state.Rejected, "current ledger"):
            state.worker_cleanup({**status, "pending_write": True}, inventory)

    def test_ready_source_resumes_a_reviewer_ahead_of_unbound_work(self):
        self.init()
        with patch.object(state, "REVIEW_LIMIT", 1):
            self.change("advance")
            for _ in range(4):
                self.result(self.action(component="setting"), "pass")
            self.result(self.action(component="setting"), "waiting-source", required=True,
                        source="needed-study", source_version="v2", location="Required interface")
            waiting = self.action(component="setting")
            queued = self.action(component="main")
            self.assertIsNone(queued["identity"])
            pdf = self.project / "fixture.pdf"
            make_pdf(pdf)
            reference = intake.register_reference(self.project, {
                **source_data(public_date="2022-01-01", version="v2"),
                "work_key": "needed-study", "pdf": str(pdf),
            })
            self.change("source-resolve", token=waiting["token"], snapshot_digest=waiting["snapshot_digest"],
                        status="available", reference_id=reference["id"], evidence="synthetic source receipt")
            resumed = self.action(component="setting")
            self.assertEqual(resumed["token"], waiting["token"])
            self.assertEqual(resumed["identity"], waiting["identity"])
            self.assertFalse(self.actions(component="main"))
            self.result(resumed, "pass", sources=[{
                "id": reference["id"], "sha256": reference["sha256"], "locators": {"Theorem A": [1]},
            }])
            self.pass_component("setting")
            fresh = self.action(component="main")
            self.assertNotEqual(fresh["token"], queued["token"])
            self.assertIsNone(fresh["identity"])


if __name__ == "__main__":
    unittest.main()
