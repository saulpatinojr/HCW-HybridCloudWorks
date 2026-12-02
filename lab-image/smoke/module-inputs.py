#!/usr/bin/env python3
"""
Print the inputs one module block of a Terraform file passes, for smoke.sh.

    python3 module-inputs.py <file.tf> <module name>

smoke.sh validates each builder module twice: once inside the builder-shaped
payload (smoke/terraform-validate-payload/main.tf) and once from a root it
generates for that module alone. Both need the inputs the module's vendored
release requires. They used to be two hand-written lists, and the weekly
update only knew about the payload: when connectivity 0.18.2 made `location`
required, the payload gained it and the generated root did not, so the image
build failed (#2005). Now the payload's block is the one list, and this
prints its lines for the generated root. The weekly update adds a newly
required input to that block (AVM_REQUIRED_INPUTS in
frontend/src/lib/landingZone/avmVersions.js), and
scripts/lab-smoke-payload-pins.test.mjs holds the block to that table.

Prints every line of the block for `Azure/<module name>/azurerm` (or
`/azure`) except its `source` and `version` lines and blank lines, as
written. Exits 1, with the reason on stderr, when the file has no such block
or more than one: a root generated from a guess would prove nothing.

The block walk is the image's own (lib/tf_rewrite.py, at /usr/local/lib/hcw
in the image; HCW_LIB overrides that for a harness), so this reads a block
exactly as hcw-terraform-validate does.
"""

import os
import sys

sys.path.insert(0, os.environ.get("HCW_LIB", "/usr/local/lib/hcw"))

from tf_rewrite import MODULE_HEADER, REGISTRY_SOURCE, SOURCE_LINE, scan_block  # noqa: E402


def blocks_for(lines, module):
    """Yield (start, end, source index, version index) of each block calling the module."""
    i = 0
    while i < len(lines):
        if not MODULE_HEADER.match(lines[i]):
            i += 1
            continue
        end, source_at, version_at = scan_block(lines, i)
        src = SOURCE_LINE.match(lines[source_at]) if source_at is not None else None
        reg = REGISTRY_SOURCE.match(src.group(4).strip()) if src else None
        if reg and reg.group(1) == module and not reg.group(3):
            yield i, end, source_at, version_at
        i = end


def main(argv):
    if len(argv) != 3:
        print("usage: module-inputs.py <file.tf> <module name>", file=sys.stderr)
        return 2
    path, module = argv[1], argv[2]
    with open(path, encoding="utf-8") as handle:
        lines = handle.read().split("\n")
    found = list(blocks_for(lines, module))
    if len(found) != 1:
        print(
            f"module-inputs: {path} calls Azure/{module} {len(found)} times, not once",
            file=sys.stderr,
        )
        return 1
    start, end, source_at, version_at = found[0]
    # `end` is the line after the block's closing brace.
    for index in range(start + 1, end - 1):
        if index in (source_at, version_at) or not lines[index].strip():
            continue
        print(lines[index])
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv))
