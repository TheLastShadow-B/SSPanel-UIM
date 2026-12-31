"""Turns the reports of one run of the old test suite into a list of test names and results,
and compares that list with the baseline.

Usage: suite-results.py <directory of the run> <baseline.json>
Reads list.txt and *.junit.xml, writes results.json. Exit code 0 when both lists are equal.
"""
import json
import pathlib
import sys
import xml.etree.ElementTree as ET

run, baseline = map(pathlib.Path, sys.argv[1:])

tests = {}
reported = {}  # class -> number of results
for report in sorted(run.glob("*.junit.xml")):
    if not report.stat().st_size:
        continue
    for case in ET.parse(report).iter("testcase"):
        if case.find("error") is not None or case.find("failure") is not None:
            result = "failed"
        elif case.find("skipped") is not None:
            result = "skipped"
        else:
            result = "passed"
        name = f"{case.get('class')}: {case.get('name')}"
        if name in tests:
            sys.exit(f"two tests have the same name: {name}")
        tests[name] = result
        reported[case.get("class")] = reported.get(case.get("class"), 0) + 1

# The suite's own list of its tests tells which ones left no result.
listed = {}
for line in (run / "list.txt").read_text().splitlines():
    if line.startswith(" - P\\"):
        name = line.removeprefix(" - P\\").split("::", 1)
        listed.setdefault(name[0], []).append(name[1].removeprefix("__pest_evaluable_"))
for name, methods in listed.items():
    if name not in reported:
        tests.update({f"{name}: {method}": "no result" for method in methods})
    elif reported[name] != len(methods):
        sys.exit(f"{name} has {len(methods)} tests, but {reported[name]} results")

counts = {kind: list(tests.values()).count(kind) for kind in ("passed", "failed", "skipped", "no result")}
(run / "results.json").write_text(
    json.dumps({"counts": counts, "tests": dict(sorted(tests.items()))}, indent=1, ensure_ascii=False) + "\n"
)

expected = json.loads(baseline.read_text())["tests"] if baseline.exists() else {}
different = sorted(name for name in tests.keys() | expected.keys() if tests.get(name) != expected.get(name))
for name in different[:20]:
    print(f"  {name}: baseline {expected.get(name, 'does not have it')}, this run {tests.get(name, 'does not have it')}")
print("suite:", ", ".join(f"{n} {kind}" for kind, n in counts.items()) + f"; {len(different)} different from the baseline")
sys.exit(1 if different or not tests else 0)
