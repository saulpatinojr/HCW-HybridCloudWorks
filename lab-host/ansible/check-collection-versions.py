#!/usr/bin/env python3
"""Check that the installed collections are the ones requirements.yml names.

CI installs from requirements-ci.yml, which names commits; the lab host
installs from requirements.yml, which names versions. This compares what was
installed with requirements.yml, so the two files cannot drift apart. Run it
from lab-host/ansible, after the install. It exits 1 and lists each
difference when one is missing, extra or at another version.
"""

import json
import subprocess
import sys
from pathlib import Path

import yaml


def wanted_versions() -> dict[str, str]:
    """The name and exact version of each collection in requirements.yml."""
    path = Path(__file__).with_name("requirements.yml")
    entries = yaml.safe_load(path.read_text(encoding="utf-8"))["collections"]
    return {entry["name"]: str(entry["version"]) for entry in entries}


def installed_versions() -> dict[str, str]:
    """The name and version of each collection Ansible finds.

    One collection can be installed in two folders. Every version found is
    named, so a second copy at another version is a difference too.
    """
    result = subprocess.run(
        ["ansible-galaxy", "collection", "list", "--format", "json"],
        check=True,
        stdout=subprocess.PIPE,
        text=True,
    )
    found: dict[str, set[str]] = {}
    for collections in json.loads(result.stdout).values():
        for name, details in collections.items():
            found.setdefault(name, set()).add(details["version"])
    return {name: " and ".join(sorted(versions)) for name, versions in found.items()}


def main() -> int:
    wanted = wanted_versions()
    installed = installed_versions()
    problems = [
        f"{name}: requirements.yml has {wanted.get(name, 'no entry')}, "
        f"installed is {installed.get(name, 'missing')}"
        for name in sorted(wanted.keys() | installed.keys())
        if wanted.get(name) != installed.get(name)
    ]
    for problem in problems:
        print(f"::error::{problem}")
    if problems:
        print("Make requirements-ci.yml give the same versions as requirements.yml.")
        return 1
    print(f"{len(wanted)} collections installed, at the versions in requirements.yml.")
    return 0


if __name__ == "__main__":
    sys.exit(main())
