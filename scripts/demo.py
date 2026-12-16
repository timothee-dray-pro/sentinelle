"""Fill a running stack with demo activity: benign traffic, then every attack scenario.

Usage: python scripts/demo.py [--simulator http://127.0.0.1:5001] [--minutes 45] [--pause 1.5]
Only the local simulator is called: it writes synthetic log lines, nothing is sent to any other host.
"""

from __future__ import annotations

import argparse
import json
import time
import urllib.request
from urllib.parse import urlparse

SCENARIOS = [
    ("directory-scan", "default"),
    ("sql-injection", "default"),
    ("path-traversal", "default"),
    ("brute-force", "ssh"),
    ("password-spraying", "default"),
    ("success-after-failures", "default"),
    ("exfiltration", "default"),
]


def post(base: str, path: str, body: dict[str, object]) -> dict[str, object]:
    request = urllib.request.Request(
        f"{base}{path}",
        data=json.dumps(body).encode(),
        headers={"Content-Type": "application/json"},
        method="POST",
    )
    with urllib.request.urlopen(request, timeout=10) as response:  # noqa: S310 - local simulator URL checked below
        result: dict[str, object] = json.load(response)
        return result


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--simulator", default="http://127.0.0.1:5001")
    parser.add_argument("--minutes", type=int, default=45, help="minutes of benign background traffic")
    parser.add_argument("--pause", type=float, default=1.5, help="seconds between scenarios")
    args = parser.parse_args()
    host = urlparse(args.simulator).hostname
    if host not in {"127.0.0.1", "localhost", "::1"}:
        parser.error("the demo only talks to a simulator on the local machine")

    benign = post(args.simulator, "/traffic/benign", {"minutes": args.minutes})
    print(f"benign traffic: {benign['lines']} lines")
    for scenario, variant in SCENARIOS:
        time.sleep(args.pause)
        run = post(args.simulator, f"/scenarios/{scenario}/run", {"variant": variant})
        print(f"{scenario:<24} {variant:<8} {run['attacker_ip']:<16} {run['lines']} lines")


if __name__ == "__main__":
    main()
