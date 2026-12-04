"""Retrieve and retain the official Humanizer guide used by Writer."""

import base64
from dataclasses import dataclass
import hashlib
from http.client import HTTPException
import json
import os
from pathlib import Path
import re
import tempfile
from urllib.parse import quote
from urllib.request import Request, urlopen


REPOSITORY = "https://github.com/blader/humanizer"
API = "https://api.github.com/repos/blader/humanizer"
USER_CACHE = Path.home() / "Library/Caches/Proof2Game/humanizer"
BUNDLED_TAG = "v4.0.0"
BUNDLED_COMMIT = "b48c832f0f809c1b5658edbb838c2521b72f2413"
BUNDLED_SHA256 = "804a119e924ac30295b298213e0b71b3e38b2667b8ef4fb7b69e9246369b9045"


class Unverified(ValueError):
    """A Humanizer release or local copy could not be verified."""


@dataclass(frozen=True)
class Guide:
    version: str
    commit: str
    data: bytes

    def __post_init__(self):
        if not isinstance(self.version, str) or not re.fullmatch(r"[A-Za-z0-9][A-Za-z0-9._/+\-]{0,127}", self.version):
            raise Unverified("Invalid Humanizer release tag.")
        if not isinstance(self.commit, str) or not re.fullmatch(r"[a-f0-9]{40}", self.commit):
            raise Unverified("Invalid Humanizer commit.")
        if not self.data.decode("utf-8").startswith(("---\n", "---\r\n")):
            raise Unverified("Humanizer SKILL.md is missing its front matter.")

    @property
    def key(self):
        return f"{self.version}@{self.commit}"

    def provenance(self, selection):
        return {
            "version": self.version,
            "commit": self.commit,
            "source": f"{REPOSITORY}/blob/{self.commit}/SKILL.md",
            "sha256": hashlib.sha256(self.data).hexdigest(),
            "selection": selection,
        }


def get_json(path):
    request = Request(API + path, headers={
        "Accept": "application/vnd.github+json",
        "User-Agent": "Proof2Game-Writer",
        "Cache-Control": "no-cache",
    })
    with urlopen(request, timeout=10) as response:
        data = response.read(2_000_001)
    if len(data) > 2_000_000:
        raise Unverified("The Humanizer release lookup returned more than 2 MB.")
    return json.loads(data)


def latest():
    try:
        release = get_json("/releases/latest")
        version = release["tag_name"]
        if release["draft"] is not False or release["prerelease"] is not False:
            raise Unverified("The upstream release is not a formal release.")
        ref = get_json(f"/git/ref/tags/{quote(version, safe='/')}")
        if ref["ref"] != f"refs/tags/{version}":
            raise Unverified("The Git ref differs from the upstream release tag.")
        target = ref["object"]
        seen = set()
        while target["type"] == "tag":
            tag_object = target["sha"]
            if not re.fullmatch(r"[a-f0-9]{40}", tag_object) or tag_object in seen:
                raise Unverified("Invalid annotated Humanizer tag.")
            seen.add(tag_object)
            target = get_json(f"/git/tags/{tag_object}")["object"]
        commit = target["sha"]
        if target["type"] != "commit" or not re.fullmatch(r"[a-f0-9]{40}", commit):
            raise Unverified("The Humanizer release tag does not resolve to a commit.")
        file = get_json(f"/contents/SKILL.md?ref={commit}")
        if (file["type"], file["path"], file["encoding"]) != ("file", "SKILL.md", "base64"):
            raise Unverified("The Humanizer release has no readable SKILL.md.")
        data = base64.b64decode("".join(file["content"].split()), validate=True)
        blob = b"blob " + str(len(data)).encode("ascii") + b"\0" + data
        if hashlib.sha1(blob).hexdigest() != file["sha"]:
            raise Unverified("The Humanizer guide differs from its Git blob.")
        return Guide(version, commit, data)
    except (OSError, HTTPException, ValueError, KeyError, TypeError, AttributeError) as error:
        raise Unverified(str(error)) from error


def checked_guide(provenance, data):
    if not isinstance(provenance, dict) or provenance.get("selection") not in ("upstream", "cached", "bundled"):
        raise Unverified("Invalid Humanizer provenance.")
    selection = provenance["selection"]
    guide = Guide(provenance["version"], provenance["commit"], data)
    if provenance != guide.provenance(selection):
        raise Unverified("Humanizer provenance differs from the retained guide.")
    return guide


def cache_paths(run):
    return run.parent / ".humanizer-cache", USER_CACHE


def remember(guide, run):
    record = {"guide": guide.provenance("cached"), "text": guide.data.decode("utf-8")}
    filename = hashlib.sha256(guide.key.encode("utf-8")).hexdigest() + ".json"
    for cache in cache_paths(run):
        try:
            cache.mkdir(parents=True, exist_ok=True)
            with tempfile.TemporaryDirectory(dir=cache) as tmp:
                staged = Path(tmp) / filename
                staged.write_text(json.dumps(record, ensure_ascii=False), encoding="utf-8")
                os.replace(staged, cache / filename)
        except OSError:
            # Cache permissions are independent of the private per-job record.
            continue


def available(run):
    options = {}
    for cache in cache_paths(run):
        try:
            records = sorted(cache.glob("*.json"))
        except OSError:
            continue
        for path in records:
            try:
                record = json.loads(path.read_text(encoding="utf-8"))
                guide = checked_guide(record["guide"], record["text"].encode("utf-8"))
                if record["guide"]["selection"] == "cached":
                    options.setdefault(guide.key, (guide, "cached"))
            except (OSError, ValueError, KeyError, TypeError, AttributeError):
                continue
    path = Path(__file__).resolve().parents[1] / "references/humanizer/SKILL.md"
    try:
        guide = Guide(BUNDLED_TAG, BUNDLED_COMMIT, path.read_bytes())
        if guide.provenance("bundled")["sha256"] == BUNDLED_SHA256:
            options.setdefault(guide.key, (guide, "bundled"))
    except (OSError, ValueError):
        pass
    return options
