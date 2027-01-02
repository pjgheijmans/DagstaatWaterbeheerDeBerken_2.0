#!/usr/bin/env python3
"""qualify — draai de autotest-suites; schrijf de TAR alleen op aanvraag (#126).

  Snel — na ELKE codewijziging, zonder de trage browsertests:
      python test/qualify.py --fast
      -> backend-unit + backend-integratie + frontend (jsdom) + ESLint

  Volledig — alle testen incl. de trage Playwright-E2E:
      python test/qualify.py
      -> het bovenstaande + Playwright-E2E (incl. de trage ST-9)
      Voeg --destructive toe om ook ST-8 (volledige DB-reset) mee te draaien.

  TAR schrijven (op aanvraag) — voeg --tar toe aan de volledige run:
      python test/qualify.py --tar
      -> draait alles én schrijft docs/tar/TAR-<datum>.md

Geen enkele modus overschrijft de TAR zonder --tar. Vereist de draaiende Docker-stack;
qualify start die zo nodig (`docker compose up -d`).
"""

import argparse
import datetime
import json
import os
import re
import subprocess
import sys
import tempfile
import time
import urllib.request

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
TAR_DIR = os.path.join(ROOT, "docs", "tar")
TPS_PAD = os.path.join(ROOT, "docs", "TPS.md")
APP_URL = os.environ.get("E2E_BASE_URL", "http://localhost:8888")

# Map van E2E-specbestand -> ST-nummer (voor de TAR §4).
E2E_MP = {
    "st1-dagstaat": "ST-1",
    "st2-coordinator": "ST-2",
    "st3-actie": "ST-3",
    "st4-limieten": "ST-4",
    "st6-csv": "ST-6",
    "st7-rbac": "ST-7",
    "st8-db-reset": "ST-8",
    "st9-sessie-timeout": "ST-9",
}


class Suite:
    def __init__(self, naam, command):
        self.naam = naam
        self.command = command
        self.tests = self.passed = self.failed = self.skipped = 0
        self.ok = False
        self.raw = ""


def _run(cmd, cwd=ROOT, env=None):
    # shell=True met een stringcommando: nodig op Windows (npm/npx/docker zijn .cmd).
    print(f"\n-> {cmd}")
    res = subprocess.run(cmd, cwd=cwd, env=env, capture_output=True, text=True, shell=True)
    uit = (res.stdout or "") + (res.stderr or "")
    print(uit)
    return res.returncode, uit


def _docker_up():
    print("-> Zorgen dat de Docker-stack draait (docker compose up -d) ...")
    subprocess.run("docker compose up -d", cwd=ROOT, check=False, shell=True)


def _wacht_op_app(timeout=180):
    print(f"-> Wachten tot de app antwoordt op {APP_URL} ...")
    einde = time.time() + timeout
    while time.time() < einde:
        try:
            with urllib.request.urlopen(f"{APP_URL}/api/versie", timeout=5) as r:
                if r.status == 200:
                    print("   app is bereikbaar")
                    return True
        except Exception:
            pass
        time.sleep(3)
    return False


def _parse_phpunit(suite, uit):
    m = re.search(r"OK \((\d+) test", uit)
    if m:
        suite.tests = suite.passed = int(m.group(1))
        return
    # Mislukt of met skips: "Tests: N, Assertions: .., Failures: X, Errors: Y, Skipped: Z"
    t = re.search(r"Tests:\s*(\d+)", uit)
    if t:
        suite.tests = int(t.group(1))
    for veld, attr in [("Failures", "failed"), ("Errors", "_err"), ("Skipped", "skipped")]:
        mm = re.search(rf"{veld}:\s*(\d+)", uit)
        if mm:
            if attr == "_err":
                suite.failed += int(mm.group(1))
            else:
                setattr(suite, attr, getattr(suite, attr) + int(mm.group(1)))
    suite.passed = max(suite.tests - suite.failed - suite.skipped, 0)


def _parse_jest(suite, uit):
    m = re.search(
        r"Tests:\s*(?:(\d+) failed,\s*)?(?:(\d+) skipped,\s*)?(?:(\d+) todo,\s*)?(\d+) passed,\s*(\d+) total",
        uit,
    )
    if m:
        suite.failed = int(m.group(1) or 0)
        suite.skipped = int(m.group(2) or 0)
        suite.passed = int(m.group(4) or 0)
        suite.tests = int(m.group(5) or 0)


def run_phpunit(naam, composer_script):
    s = Suite(naam, f"docker compose exec web composer {composer_script}")
    code, uit = _run(f"docker compose exec -T web composer {composer_script}")
    s.raw = uit
    _parse_phpunit(s, uit)
    s.ok = code == 0
    return s


def run_jest():
    s = Suite("Frontend (Jest + jsdom)", "npm test")
    code, uit = _run("npm test")
    s.raw = uit
    _parse_jest(s, uit)
    s.ok = code == 0
    return s


def run_lint():
    s = Suite("ESLint", "npm run lint")
    code, _ = _run("npm run lint")
    s.ok = code == 0
    s.tests = 1
    s.passed = 1 if s.ok else 0
    s.failed = 0 if s.ok else 1
    return s


def run_e2e(destructive):
    """Draai Playwright met JSON-reporter; geef (Suite, per-ST-resultaten) terug."""
    s = Suite("E2E (Playwright)", "npm run test:e2e")
    env = dict(os.environ, E2E_SLOW="1")
    if destructive:
        env["E2E_DESTRUCTIVE"] = "1"
    jsonpad = os.path.join(tempfile.gettempdir(), "qualify-playwright.json")
    env["PLAYWRIGHT_JSON_OUTPUT_NAME"] = jsonpad
    code, uit = _run("npx playwright test --reporter=json", env=env)
    s.ok = code == 0
    mp = {}
    try:
        with open(jsonpad, encoding="utf-8") as fh:
            data = json.load(fh)
        st = data.get("stats", {})
        s.passed = st.get("expected", 0)
        s.failed = st.get("unexpected", 0)
        s.skipped = st.get("skipped", 0)
        flaky = st.get("flaky", 0)
        s.passed += flaky  # flaky = uiteindelijk geslaagd na retry
        s.tests = s.passed + s.failed + s.skipped

        def loop(suites):
            for su in suites:
                for spec in su.get("specs", []):
                    bestand = os.path.basename(su.get("file") or spec.get("file") or "")
                    mpnr = E2E_MP.get(re.sub(r"\.spec\.ts$", "", bestand))
                    if mpnr:
                        statussen = [
                            res.get("status")
                            for t in spec.get("tests", [])
                            for res in t.get("results", [])
                        ]
                        if statussen and all(st == "skipped" for st in statussen):
                            mp[mpnr] = "SKIPPED"
                        elif spec.get("ok"):
                            mp[mpnr] = "PASS"
                        else:
                            mp[mpnr] = "FAIL"
                loop(su.get("suites", []))

        loop(data.get("suites", []))
    except Exception as e:
        print(f"   (kon Playwright-JSON niet lezen: {e})")
    return s, mp


def controleer_tps_dekking():
    """Controleer dat élk testbestand in docs/TPS.md §4 staat. Geeft (ok, totaal,
    ontbrekend) terug. Zo blijft de test-spec meegroeien met de tests."""
    import glob

    bestanden = (
        glob.glob(os.path.join(ROOT, "backend", "test", "**", "*Test.php"), recursive=True)
        + glob.glob(os.path.join(ROOT, "test", "unit", "frontend", "*.test.ts"))
        + glob.glob(os.path.join(ROOT, "test", "e2e", "*.spec.ts"))
    )
    try:
        with open(TPS_PAD, encoding="utf-8") as fh:
            tps = fh.read()
    except Exception as e:
        print(f"-> TPS-dekking: kan {TPS_PAD} niet lezen ({e})")
        return False, 0, []
    ontbrekend = sorted(
        {re.sub(r"\.(php|ts)$", "", os.path.basename(b)) for b in bestanden}
        - {s for s in re.findall(r"[\w.-]+", tps)}
    )
    if ontbrekend:
        print(f"-> TPS-dekking: {len(ontbrekend)} testbestand(en) NIET in docs/TPS.md: "
              + ", ".join(ontbrekend))
    else:
        print(f"-> TPS-dekking: alle {len(bestanden)} testbestanden staan in docs/TPS.md.")
    return not ontbrekend, len(bestanden), ontbrekend


def _git(*args):
    try:
        return subprocess.run(["git", *args], cwd=ROOT, capture_output=True, text=True).stdout.strip()
    except Exception:
        return ""


def _versie():
    try:
        with open(os.path.join(ROOT, "package.json"), encoding="utf-8") as fh:
            return str(json.load(fh).get("version", "0"))
    except Exception:
        return "0"


def schrijf_tar(suites, mp_resultaten, destructive, tps_info=(True, 0, [])):
    os.makedirs(TAR_DIR, exist_ok=True)
    nu = datetime.datetime.now()
    pad = os.path.join(TAR_DIR, f"TAR-{nu.strftime('%Y-%m-%d_%H%M')}.md")
    commit = _git("rev-parse", "--short", "HEAD")
    branch = _git("rev-parse", "--abbrev-ref", "HEAD")
    versie = _versie()
    totaal = {k: sum(getattr(s, k) for s in suites) for k in ("tests", "passed", "failed", "skipped")}
    alles_ok = all(s.ok for s in suites) and tps_info[0]

    mp_namen = {
        "ST-1": "Daily water log + 409 (W1)",
        "ST-2": "Coordinator round (W2)",
        "ST-3": "Resolve an action (W3)",
        "ST-4": "Adjust limits (W4)",
        "ST-5": "Deployment smoke test (shared host)",
        "ST-6": "CSV export / import",
        "ST-7": "Role-based access matrix",
        "ST-8": "Full database reset",
        "ST-9": "Session idle time-out",
    }

    def rij(s):
        return f"| {s.naam} | `{s.command}` | {s.tests} | {s.passed} | {s.failed} | {s.skipped} |"

    regels = []
    regels.append("# Test Analysis Report (TAR)")
    regels.append("")
    regels.append(f"**Gegenereerd door `qualify.py` op {nu.strftime('%Y-%m-%d %H:%M')}.** "
                  "Automatische momentopname van de TPS-uitvoering; niet handmatig bijwerken "
                  "(genereer een nieuwe).")
    regels.append("")
    regels.append(f"- **Versie:** {versie}")
    regels.append(f"- **Git commit:** {commit}  |  **Branch:** {branch}")
    regels.append(f"- **Omgeving:** lokale Docker-stack ({APP_URL}), MySQL 8, PHP 8.0")
    regels.append(f"- **Eindoordeel suites:** {'PASS' if alles_ok else 'FAIL'}")
    regels.append("")
    regels.append("## Geautomatiseerde testresultaten")
    regels.append("")
    regels.append("| Suite | Command | Tests | Pass | Fail | Skipped |")
    regels.append("| ----- | ------- | ----- | ---- | ---- | ------- |")
    for s in suites:
        regels.append(rij(s))
    regels.append(f"| **Totaal** | | {totaal['tests']} | {totaal['passed']} | "
                  f"{totaal['failed']} | {totaal['skipped']} |")
    regels.append("")
    tps_ok, tps_totaal, tps_ontbrekend = tps_info
    if tps_ok:
        regels.append(f"**TPS-dekking:** PASS — alle {tps_totaal} testbestanden staan in `docs/TPS.md` §4.")
    else:
        regels.append(f"**TPS-dekking:** FAIL — niet in `docs/TPS.md`: {', '.join(tps_ontbrekend)}.")
    regels.append("")
    if mp_resultaten:
        regels.append("## Systeem- / E2E-tests (ST-…)")
        regels.append("")
        regels.append("| ST | Procedure | Resultaat |")
        regels.append("| -- | --------- | --------- |")
        for nr in sorted(mp_namen):
            res = mp_resultaten.get(nr)
            if nr == "ST-5":
                res = "HANDMATIG"  # deploy-smoke op de host, niet geautomatiseerd
            regels.append(f"| {nr} | {mp_namen[nr]} | {res or '—'} |")
        if not destructive and mp_resultaten.get("ST-8") is None:
            regels.append("")
            regels.append("> ST-8 (destructief) niet gedraaid — start qualify met `--destructive`.")
        regels.append("")
    regels.append("## Anomalieën")
    regels.append("")
    if alles_ok:
        regels.append("Geen — alle gedraaide suites zijn geslaagd.")
    else:
        regels.append("Zie de gefaalde suites hierboven (fail-count > 0). Onderzoek via de "
                      "suite-uitvoer / het Playwright-rapport.")
    regels.append("")
    regels.append("_Einde rapport._")

    with open(pad, "w", encoding="utf-8") as fh:
        fh.write("\n".join(regels) + "\n")
    return pad


def main():
    # Windows-console is vaak cp1252; forceer UTF-8 zodat accenten/tekens niet crashen.
    for stroom in (sys.stdout, sys.stderr):
        try:
            stroom.reconfigure(encoding="utf-8", errors="replace")
        except Exception:
            pass

    p = argparse.ArgumentParser(description="Draai de autotest-suites; schrijf op aanvraag een TAR.")
    p.add_argument("--fast", action="store_true",
                   help="alleen snelle suites (unit + integratie + frontend + lint); geen E2E, geen TAR")
    p.add_argument("--destructive", action="store_true",
                   help="ook ST-8 (volledige DB-reset) meedraaien (alleen wegwerp-DB)")
    p.add_argument("--tar", action="store_true", help="schrijf óók een TAR-rapport in docs/tar/ (alleen volledige modus)")
    args = p.parse_args()

    # TPS-dekkingscontrole (pure tekst/bestandscheck; geen stack nodig).
    tps_ok, tps_totaal, tps_ontbrekend = controleer_tps_dekking()

    _docker_up()

    suites = []
    suites.append(run_phpunit("Backend unit (PHPUnit)", "test"))
    suites.append(run_phpunit("Backend integration (PHPUnit)", "test:integration"))
    suites.append(run_jest())
    suites.append(run_lint())

    mp_resultaten = {}
    if not args.fast:
        if not _wacht_op_app():
            print("\nApp kwam niet omhoog; E2E overgeslagen.")
            e2e = Suite("E2E (Playwright)", "npm run test:e2e")
            suites.append(e2e)
        else:
            e2e, mp_resultaten = run_e2e(args.destructive)
            suites.append(e2e)

    # Samenvatting
    print("\n================ qualify: samenvatting ================")
    for s in suites:
        vlag = "OK  " if s.ok else "FAIL"
        print(f"  [{vlag}] {s.naam:32} tests={s.tests} pass={s.passed} fail={s.failed} skip={s.skipped}")
    print(f"  [{'OK  ' if tps_ok else 'FAIL'}] {'TPS-dekking (alle tests in §4)':32} "
          + (f"{tps_totaal} bestanden beschreven" if tps_ok else f"{len(tps_ontbrekend)} ontbreken"))
    alles_ok = all(s.ok for s in suites) and tps_ok

    if not args.fast and args.tar:
        pad = schrijf_tar(suites, mp_resultaten, args.destructive, (tps_ok, tps_totaal, tps_ontbrekend))
        print(f"\n-> TAR geschreven: {pad}")

    print("\n" + ("ALLE SUITES GESLAAGD" if alles_ok else "ER ZIJN GEFAALDE SUITES"))
    sys.exit(0 if alles_ok else 1)


if __name__ == "__main__":
    main()
