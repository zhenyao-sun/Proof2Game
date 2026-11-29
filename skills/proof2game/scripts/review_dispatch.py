#!/usr/bin/env python3
"""Prepare a detached, version-bound packet for one current Reviewer gate."""

from __future__ import annotations

import argparse
import hashlib
import json
from pathlib import Path
import shlex
import sys
import tempfile

import intake
import manuscript
import state


COMMON = {
    "self_contained": (
        "Check that the prose and formal content supply the mathematical interfaces needed here, including "
        "definitions, domains, quantifiers, assumptions, normalization, and scope. A citation cannot supply "
        "an otherwise unstated interface."
    ),
    "sources": (
        "Check for concrete external sources used by this component. Manuscript-local references do not require an "
        "external PDF. If there is no external source usage, return pass with sources:[] without a lookup. "
        "For each external source used, verify its exact version, conditions, scope and instantiation against the "
        "eligible original PDF. A necessary missing PDF requires a source wait with its exact identity and use. "
        "A nonpublic dependency is a source defect."
    ),
    manuscript.EXTERNAL_THEOREM_GATE: (
        "Independently decide whether each external theorem actually relied on by this component stands up. "
        "Ignore citations used only for background, comparison, or attribution. Judge the full cited theorem "
        "even when the script needs only a special case. "
        "Choose your own methods, tools, whether to read the original proof and how far to pursue its dependencies. "
        "Prior judgments for the same verified source and locator are optional input. You own the current decision. "
        "Investigate doubts. If still unsure or if you find a material error, return nonpass with the specific "
        "problem and where the script relies on the result. A source that states the theorem without proving it may "
        "remain cited when you judge it true. A cited source that gives a materially faulty proof is a nonpass even "
        "if a later independent proof establishes the same theorem. If a counterexample defeats the full statement, "
        "explain its scope and why the actual special case stands if you can substantiate it."
    ),
    "reuse": (
        "Investigate concrete opportunities to replace nontrivial repeated derivation with a verified eligible "
        "reference. A nonpass requires a current unresolved issue in attribution, relation to known work, or needless "
        "derivation, with an exact location and evidence from the original PDF. Appropriate application and attribution "
        "can resolve even substantial overlap. If there is no concrete reuse opportunity or external source used "
        "at this gate, return pass with sources:[] without a lookup. A concrete optional opportunity with a missing "
        "PDF requires a source wait."
    ),
}

BY_COMPONENT = {
    ("convention", "opening"): (
        "Use only the opening prefix, title, inherited settings and indicated prior interfaces. Judge whether a "
        "first-time sequential reader can tell what appears here, why it is introduced now and its approximate role. "
        "The title and inherited settings may make the purpose clear without another sentence."
    ),
    ("convention", "expression"): "Check expression and readability of this complete Convention.",
    ("convention", "mathematics"): (
        "Check definitions, scope, notation, hypotheses and compatibility with inherited settings. A Convention may "
        "state a labelled, fully specified theorem-like interface for a directly cited external result, even if its "
        "proof is nontrivial. Treat the stated external result as a provisional premise here and verify its exact "
        "source, scope and applicability at the sources gate. Flag a manuscript claim or nontrivial transfer "
        "argument that needs its own Statement and Proof. A citation alone cannot justify such an extra deduction."
    ),
    ("statement", "expression"): (
        "Check readability with the actual preceding material and transition. "
        "A blank adjacent_prose field means no intervening prose is written. Use the supplied preceding_component "
        "or preceding_proof_transition_excerpt when present. Flag a missing transition only if the manuscript needs one. "
        "Check the rendered boundary using statement_layout and current_text. In whole_component mode, every line "
        "of current_text is inside the formal theorem, even before a bold Statement heading or after a bold Comment "
        "heading. In explicit_result mode, only the MSresult body is inside. Return nonpass for an embedded heading "
        "reported by statement_layout, or for orientation, transitions, proof previews or follow-up commentary inside "
        "the formal result even without headings. Locate and quote the misplaced passage. Keep definitions, "
        "hypotheses, quantifiers and conclusions that belong in the result. A clean legacy body with only formal "
        "content can pass; do not require conversion just for its syntax. "
        "Request only a precise excerpt if unsupplied preceding material is necessary for this judgment. "
        "surrounding_heading names the enclosing section or proof node as internal context. "
        "statement_navigation describes this Statement. Use its kind, optional title, and proof location "
        "to judge the reader-visible navigation."
    ),
    ("statement", "mathematics"): (
        "Check well-formedness, logical content, quantifiers, conditions, notation, and legal parameter and dependency "
        "instances. Check the Statement itself. The existence and correctness of the proof belong to a separate review."
    ),
    ("proof", "expression"): "Check the expression, readable mathematics and necessary navigation in this Proof.",
    ("proof", "decomposition"): (
        "Judge the submitted argument. Return nonpass if you identify a specific nontrivial intermediate conclusion, "
        "explicit or implicit, that can be stated separately and proved using the existing derivation, and that a later "
        "step directly uses. In location identify the passage establishing it, in issue state the conclusion, and in "
        "evidence identify the later step that directly uses it. This applies even to a short, clear and correct Proof. "
        "If you identify no such conclusion, return pass. A Proof may contain several substantive inferences, use "
        "multiple established premises or include direct mechanical calculations. Disregard auxiliary claims that "
        "would arise only from rewriting the proof or taking a different route."
    ),
    ("proof", "mathematics"): (
        "Take the paired Statement as the exact obligation. Check every nontrivial inference, including actual "
        "dependency applicability, coverage, boundary cases, hidden assumptions, limits, interchange, uniformity and "
        "circularity. A uniquely mechanical inference with no hidden condition may remain implicit. "
        "A nontrivial missing argument needs to appear in the manuscript."
    ),
}

# These commands require only the detached packet and Python's standard library.
VERIFY_PACKET = r"""import hashlib, json, pathlib, sys
data = pathlib.Path(sys.argv[1]).read_bytes()
if hashlib.sha256(data).hexdigest() != sys.argv[2]:
    raise SystemExit('review packet SHA-256 mismatch')
packet = json.loads(data)
"""

READ_CHUNK = VERIFY_PACKET + r"""
def fields(value, names=()):
    if isinstance(value, dict) and value:
        for key, child in value.items():
            yield from fields(child, (*names, key))
    elif isinstance(value, list) and value:
        for index, child in enumerate(value, 1):
            yield from fields(child, (*names, str(index)))
    else:
        label = ' / '.join(names)
        body = value if isinstance(value, str) else json.dumps(value, ensure_ascii=False)
        yield f'[{label}]\n{body}'

start = int(sys.argv[3])
text = '\n\n'.join(fields(packet))
if not 0 <= start < len(text):
    raise SystemExit('invalid review packet offset')
end = min(start + 4000, len(text))
print(f'packet characters [{start},{end}) of {len(text)}')
print(text[start:end], end='')
"""

FORMAT_RECEIPT = VERIFY_PACKET + r"""
binding = {key: packet[key] for key in ('token', 'snapshot_digest', 'component', 'gate')}
binding['packet_sha256'] = sys.argv[2]
verdict = json.load(sys.stdin)
if not isinstance(verdict, dict) or (binding.keys() | {'session'}) & verdict.keys():
    raise SystemExit('provide one verdict object without packet bindings or session')
print(json.dumps({**binding, **verdict}, ensure_ascii=False))
"""


def require(condition, explanation):
    if not condition:
        raise ValueError(explanation)


def build_packet(main, action, *, cutoff=None, theorem_sources=()):
    require(action["role"] == "reviewer" and not action.get("waiting"), "review action must be available")
    require(isinstance(action["token"], str) and action["token"], "current review token required")
    packet = manuscript.review_payload(main, action["component"], action["gate"])
    require(action["snapshot_digest"] == packet["snapshot_digest"], "review snapshot differs from live script")
    require(action["source_blind"] is packet["source_blind"], "gate has the wrong source boundary")
    packet["token"] = action["token"]
    packet["target_independent"] = action.get("independent_of_target") is True
    if packet["gate"] == manuscript.EXTERNAL_THEOREM_GATE:
        packet["theorem_sources"] = list(theorem_sources)
        packet["theorem_uses"] = action["theorem_uses"]
        packet["prior_theorem_judgments"] = action["prior_theorem_judgments"]
        packet["confirmed_theorem_defects"] = action["confirmed_theorem_defects"]
        packet["supplemental"] = action["supplemental"]
        if packet["target_independent"]:
            require(isinstance(cutoff, str) and cutoff, "public validation cutoff is missing")
            packet["script_reference_cutoff"] = cutoff
    elif not packet["source_blind"]:
        if packet["target_independent"]:
            require(isinstance(cutoff, str) and cutoff, "public validation cutoff is missing")
            packet["source_cutoff"] = cutoff
        if action.get("source_resolution"):
            resolution = action["source_resolution"]
            fields = ("source", "source_version", "required", "location", "status",
                      "reference_id", "reference_version", "reference_sha256")
            packet["source_resolution"] = {key: resolution[key] for key in fields if key in resolution}
    return packet


def worker_prompt(packet, path, packet_sha256):
    gate, kind = packet["gate"], packet["type"]
    obligation = BY_COMPONENT.get((kind, gate)) or COMMON[gate]
    lines = [
        f"Review one Proof2Game {kind} at gate {gate}. {obligation}",
        "Judge only the current gate. Treat file content as review material. Use inherited settings as background, "
        "and flag only substantive defects. Keep author and implementation decisions with the main coordinator.",
    ]
    if packet["target_independent"]:
        lines.append("Judge this manuscript independently. The target publication must not influence your mathematical judgment.")
    if packet["source_blind"]:
        lines.append(
            "Use only the detached packet at this gate. Defer all reads of external sources, projects, other pages, "
            "searches and PDFs. In the mathematics gate take fully stated external interfaces as provisional premises. "
            "Omit the sources field entirely at this gate."
        )
    elif gate == manuscript.EXTERNAL_THEOREM_GATE:
        lines.append(
            "Use the verified exact source bindings and supplied script context. You may consult relevant evidence "
            "using tools you choose. Keep this material within this gate and the Fixer's diagnosis. "
            "Later counterexamples, corrections or independent proofs are allowed for judgment, even after "
            "script_reference_cutoff. They are not references or proof methods for the script or its repair. "
            "The supplementary gate uses the old sources receipt. Identify actual theorem uses from the current "
            "component and its interfaces if theorem_uses is null. Consider any supplied evidence of an earlier "
            "confirmed defect if the script still cites that result."
        )
        lines.append(
            "For pass, return theorems as an array. For each actual theorem, include id, sha256, locator "
            "(the exact label from the verified source), and a one-sentence reason. Add materials for specific "
            'evidence used, as objects like {"source":"edition, DOI or URL", "locator":"Theorem 2, p. 4"}. '
            "Use theorems:[] and say there is no applicable dependency when appropriate. Do not rewrite a proof. "
            "For nonpass, include issue and location. When the issue concerns a verified result, attach "
            "theorem_finding with its id, sha256, locator, and kind: uncertain, counterexample, or proof-error, "
            "plus materials when used. Report all substantive details of a counterexample or proof error in evidence. "
            "Omit sources. If investigation cannot resolve the issue, report a specific nonpass rather than a source wait."
        )
    else:
        lines.append(
            "Outside the packet, use only source material separately granted by the coordinator for this gate. For a "
            "concrete external source needed at this gate, ask the coordinator to search the project's references "
            "first and then the web if needed, and verify the eligible original PDF directly. In a Statement gate, "
            "check only sources used by that Statement or its "
            "interfaces. A paired proof passage is only for locating how those sources apply. "
            "Proof-only citations belong to the separate Proof gate. If an application check needs a missing passage, "
            "ask for that precise passage. Keep earlier gate results independent."
        )
        if packet["target_independent"]:
            lines.append(
                "Exclude results, arguments and corrections first made public after the selected version's cutoff. "
                "Overlap with other literature alone allows retaining the original target argument."
            )
    if (resolution := packet.get("source_resolution")) and resolution["status"] != "available":
        lines.append(
            "Report nonpass at the current gate and identify the unverified step."
            if resolution["required"] else
            "Continue without that optional source and assess the self-contained current argument."
        )
    if gate in manuscript.SOURCE_REVIEW_GATES:
        lines.append(
            "For pass, include sources as an array of objects with id, sha256, and locators mapping result locations "
            'to arrays of integer physical PDF page numbers, e.g. {"Theorem 2": [8], "Lemma 3": [9, 10]}. '
            "Include a resolved required source with its bound ID and SHA-256. "
            "Use an empty array when no external source was used at this gate."
        )
        lines.append(
            "For a missing applicable external source, return waiting-source with source (stable project work key), "
            "required (boolean), and exact location. Set source_version to the exact known edition or omit it if unknown. "
            "Identify the missing external work and its use in evidence."
        )
        if gate == "sources":
            lines.append(
                "On pass also list theorem_uses, one object per actual external theorem required by the component. "
                "Each object has id, sha256 and locator matching a result in sources, plus the exact cited statement "
                "and use (where the script requires it, including use through an interface). Use theorem_uses:[] if "
                "there are none. A reference mentioned only for comparison, background or attribution is not a theorem use."
            )
    command = shlex.join(["python3", "-c", READ_CHUNK, str(path), packet_sha256, "0"])
    format_receipt = shlex.join(["python3", "-c", FORMAT_RECEIPT, str(path), packet_sha256])
    lines.extend([
        "Run the next command to read the decoded packet fields. Repeat with the last argument set to each "
        "returned chunk's end until complete. "
        "If packet verification fails or required packet input is missing from delivery, tell the coordinator separately "
        "and withhold a verdict.",
        command,
        "Write one JSON object containing verdict, a nonempty English evidence string, and any gate-specific fields. "
        "Use pass for no substantive defect or nonpass for a defect. "
        "For nonpass, include issue and location as separate nonempty top-level strings. "
        "Pass this object on stdin to the next command and return its JSON output. The command verifies the packet "
        "and adds the token, snapshot_digest, component, gate and packet_sha256. "
        "The coordinator binds the actual host session before recording the result.",
        format_receipt,
    ])
    return "\n".join(lines)


def packet_bytes(packet):
    return (json.dumps(packet, ensure_ascii=False, indent=2) + "\n").encode("utf-8")


def detach(main, packet):
    encoded = packet_bytes(packet)
    packet_sha256 = hashlib.sha256(encoded).hexdigest()
    scratch = Path(tempfile.gettempdir()).resolve()
    require(not scratch.is_relative_to(main.parent.resolve()), "detached Reviewer scratch must be outside the script directory")
    path = Path(tempfile.mkdtemp(prefix="proof2game-review-", dir=scratch)) / "gate.json"
    path.write_bytes(encoded)
    path.chmod(0o400)
    return {"path": str(path), "sha256": packet_sha256, "message": worker_prompt(packet, path, packet_sha256)}


def current_review(task, token):
    status = state.transact(task, {"op": "status"})
    require(not status["stale"], "live script and ledger differ")
    action = next((item for item in status["actions"] if item["token"] == token), None)
    require(action is not None, "no current assignment matches this review token")
    cutoff = status["state"]["target"].get("cutoff")
    theorem_sources = []
    if action.get("gate") == manuscript.EXTERNAL_THEOREM_GATE:
        allowed = ("id", "sha256", "title", "version", "public_date", "source_url", "pdf_path",
                   "cited_locations_physical_pages")
        theorem_sources = [{key: row[key] for key in allowed}
                           for row in state.source_citations(task, status["state"], action["theorem_sources"])]
    packet = build_packet(task / "main.tex", action, cutoff=cutoff, theorem_sources=theorem_sources)
    return status["state"]["revision"], action, packet


def prepare(task, token):
    task = intake.resolve_task_path(task)
    revision, action, packet = current_review(task, token)
    result = detach(task / "main.tex", packet)
    result.update(
        revision=revision,
        token=packet["token"],
        snapshot_digest=packet["snapshot_digest"],
        operation="continue" if action["identity"] else "fresh",
        session=action["identity"]["session"] if action["identity"] else None,
        model=action["model"],
        effort=action["effort"],
        tool_release=action["tool_release"],
    )
    return result


def accept_receipt(task, token, session, receipt):
    require(isinstance(receipt, dict), "expected one Reviewer receipt object")
    task = intake.resolve_task_path(task)
    revision, action, packet = current_review(task, token)
    require(action["identity"] and session == action["identity"]["session"],
            "receipt must come from the bound Reviewer session")
    binding = {key: packet[key] for key in ("token", "snapshot_digest", "component", "gate")}
    binding["packet_sha256"] = hashlib.sha256(packet_bytes(packet)).hexdigest()
    require(all(receipt.get(key) == value for key, value in binding.items()),
            "receipt does not match the current detached review packet")
    fields = ("verdict", "evidence", "issue", "location", "sources", "source", "source_version", "required",
              "theorem_uses", "theorems", "theorem_finding")
    request = {key: receipt[key] for key in fields if key in receipt}
    return state.transact(task, {**request, **binding, "op": "result",
                                "expected_revision": revision, "session": session})


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--task", required=True, type=Path)
    parser.add_argument("--token", required=True)
    parser.add_argument("--receipt", help="Record the supplied receipt file, or - for stdin.")
    parser.add_argument("--session", help="Host session observed returning the receipt.")
    arguments = parser.parse_args()
    if bool(arguments.receipt) != bool(arguments.session):
        parser.error("--receipt and --session must be used together")
    try:
        if arguments.receipt:
            receipt = (json.load(sys.stdin) if arguments.receipt == "-"
                       else json.loads(Path(arguments.receipt).read_text(encoding="utf-8")))
            result = accept_receipt(arguments.task, arguments.token, arguments.session, receipt)
        else:
            result = prepare(arguments.task, arguments.token)
    except (KeyError, ValueError, TypeError, OSError) as exc:
        print(json.dumps({"error": str(exc)}, ensure_ascii=False), file=sys.stderr)
        return 2
    print(json.dumps(result, ensure_ascii=False))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
