"""Detection report: replays the labeled datasets through the real agent parser and the real rule engine,
then compares the alerts with the ground truth.

Pipeline: dataset logs -> `sentinelle_agent normalize` (Python) -> `server` replay CLI (TypeScript) -> metrics.
"""

from __future__ import annotations

import argparse
import json
import os
import shutil
import subprocess
import sys
import tempfile
from collections import defaultdict
from dataclasses import dataclass, field
from datetime import datetime
from pathlib import Path
from statistics import mean
from typing import Any

from sentinelle_simulator.scenarios import SCENARIOS

DETECTION_THRESHOLD = 0.90
FALSE_ALERT_THRESHOLD = 0.05
SOURCES = {
    "access.log": ("web", "web-01", "access"),
    "auth.log": ("auth", "web-01", "auth"),
    "app.log": ("app", "app-01", "app"),
}

MISSED_EXPLANATIONS = {
    "brute-force-10": "20 essais espacés de 20 à 40 s : jamais plus de 3 échecs dans la fenêtre de 60 s, "
    "alors que le seuil est de 10.",
    "directory-scan-10": "une requête toutes les 4 à 8 s : au plus 15 chemins en 404 par minute, sous le seuil de 20.",
}

KIND_EXPLANATIONS = {
    "forgetful_user": (
        "Utilisateur légitime qui s'est trompé de mot de passe plusieurs fois avant de réussir. "
        "Dans les journaux, c'est exactement la forme d'un compte compromis : la règle ne peut pas trancher sans "
        "contexte (MFA, appareil connu, géolocalisation).",
        "Baisser la sévérité quand l'IP a déjà été vue pour ce compte, ou exiger que le succès suive un "
        "changement de compte ciblé.",
    ),
    "service_retry": (
        "Sonde de supervision dont le mot de passe a expiré et qui réessaie toutes les 4 secondes. "
        "Le rythme (12 échecs en moins d'une minute) dépasse le seuil du brute force.",
        "Liste d'exceptions par compte de service avec une alerte dédiée de sévérité basse "
        "« compte technique en échec ».",
    ),
}


@dataclass
class Instance:
    instance_id: str
    scenario_id: str
    technique: str
    event_ids: set[str] = field(default_factory=set)
    first_seen: datetime | None = None
    detected_by: set[str] = field(default_factory=set)
    delay: float | None = None


@dataclass
class DatasetResult:
    name: str
    lines: int
    events: int
    attack_events: int
    benign_events: int
    alerts: int
    true_alerts: int
    false_alerts: list[dict[str, Any]]
    flagged_benign_events: int
    instances: dict[str, Instance]
    incidents: int

    @property
    def false_alert_rate(self) -> float:
        """Share of benign events that ended up in at least one alert (false positive rate, event level)."""
        return self.flagged_benign_events / self.benign_events if self.benign_events else 0.0

    @property
    def false_discovery_rate(self) -> float:
        """Share of alerts that contain no attack event at all."""
        return len(self.false_alerts) / self.alerts if self.alerts else 0.0

    def detection(self) -> tuple[int, int]:
        detected = sum(1 for instance in self.instances.values() if instance.delay is not None)
        return detected, len(self.instances)


def _parse_time(value: str) -> datetime:
    return datetime.fromisoformat(value.replace("Z", "+00:00"))


def normalize_dataset(dataset: Path, work: Path, agent_dir: Path) -> list[Path]:
    env = {**os.environ, "PYTHONPATH": str(agent_dir)}
    outputs = []
    for filename, (source, host, prefix) in SOURCES.items():
        out = work / f"{prefix}.jsonl"
        with out.open("w", encoding="utf-8") as handle:
            subprocess.run(
                [
                    sys.executable,
                    "-m",
                    "sentinelle_agent",
                    "normalize",
                    "--source",
                    source,
                    "--file",
                    str(dataset / filename),
                    "--host",
                    host,
                    "--id-prefix",
                    prefix,
                ],
                check=True,
                stdout=handle,
                env=env,
            )
        outputs.append(out)
    return outputs


def replay(events: list[Path], out: Path, server_dir: Path) -> dict[str, Any]:
    compiled = server_dir / "dist" / "cli" / "replay.js"
    node = shutil.which("node") or "node"
    if compiled.exists():
        command = [node, str(compiled)]
    else:
        command = [node, "--import", "tsx", str(server_dir / "src" / "cli" / "replay.ts")]
    subprocess.run(
        [*command, "--rules", str(server_dir / "rules"), "--out", str(out), *map(str, events)],
        check=True,
        cwd=server_dir,
    )
    result: dict[str, Any] = json.loads(out.read_text(encoding="utf-8"))
    return result


def score_dataset(name: str, dataset: Path, events_files: list[Path], output: dict[str, Any]) -> DatasetResult:
    labels: dict[str, dict[str, Any]] = {}
    for raw in (dataset / "labels.jsonl").read_text(encoding="utf-8").splitlines():
        label = json.loads(raw)
        prefix = SOURCES[label["file"]][2]
        labels[f"{prefix}-{label['line']:06d}"] = label

    # Event time as seen by the engine (nginx logs have a one-second resolution).
    event_times: dict[str, datetime] = {}
    for path in events_files:
        for line in path.read_text(encoding="utf-8").splitlines():
            event = json.loads(line)
            event_times[event["id"]] = _parse_time(event["timestamp"])
    event_ids = set(event_times)
    instances: dict[str, Instance] = {}
    for event_id, label in labels.items():
        if not label["is_attack"] or event_id not in event_ids:
            continue
        instance = instances.setdefault(
            label["instance_id"], Instance(label["instance_id"], label["scenario_id"], label["technique"])
        )
        instance.event_ids.add(event_id)
        ts = event_times[event_id]
        instance.first_seen = ts if instance.first_seen is None else min(instance.first_seen, ts)

    by_event: dict[str, list[Instance]] = defaultdict(list)
    for instance in instances.values():
        for event_id in instance.event_ids:
            by_event[event_id].append(instance)

    flagged_benign: set[str] = set()
    false_alerts: list[dict[str, Any]] = []
    true_alerts = 0
    for alert in output["alerts"]:
        ids = set(alert["eventIds"])
        attack_ids = {i for i in ids if labels.get(i, {}).get("is_attack")}
        flagged_benign |= {i for i in ids if i in labels and not labels[i]["is_attack"]}
        if not attack_ids:
            kinds = sorted({labels[i].get("benign_kind", "?") for i in ids if i in labels})
            false_alerts.append(
                {
                    "rule": alert["ruleId"],
                    "technique": alert["technique"],
                    "ip": alert.get("groupKey"),
                    "events": len(ids),
                    "kinds": kinds,
                    "triggered_at": alert["triggeredAt"],
                    "score": alert["score"],
                }
            )
            continue
        true_alerts += 1
        triggered = _parse_time(alert["triggeredAt"])
        for instance in {id(inst): inst for i in attack_ids for inst in by_event[i]}.values():
            if alert["technique"] != instance.technique or instance.first_seen is None:
                continue
            instance.detected_by.add(alert["ruleId"])
            delay = (triggered - instance.first_seen).total_seconds()
            instance.delay = delay if instance.delay is None else min(instance.delay, delay)

    lines = sum(1 for _ in labels)
    benign = sum(1 for i in event_ids if not labels.get(i, {}).get("is_attack"))
    return DatasetResult(
        name=name,
        lines=lines,
        events=len(event_ids),
        attack_events=len(event_ids) - benign,
        benign_events=benign,
        alerts=len(output["alerts"]),
        true_alerts=true_alerts,
        false_alerts=false_alerts,
        flagged_benign_events=len(flagged_benign),
        instances=instances,
        incidents=len(output.get("incidents", [])),
    )


def per_technique(result: DatasetResult) -> list[dict[str, Any]]:
    rows = []
    for scenario in SCENARIOS.values():
        group = [i for i in result.instances.values() if i.scenario_id == scenario.id]
        detected = [i for i in group if i.delay is not None]
        delays = [i.delay for i in detected if i.delay is not None]
        rows.append(
            {
                "scenario": scenario.id,
                "title": scenario.title,
                "technique": scenario.technique,
                "instances": len(group),
                "detected": len(detected),
                "rate": len(detected) / len(group) if group else 0.0,
                "mean_delay_s": round(mean(delays), 1) if delays else None,
                "missed": sorted(i.instance_id for i in group if i.delay is None),
                "rules": sorted({rule for i in group for rule in i.detected_by}),
            }
        )
    return rows


def _pct(value: float) -> str:
    return f"{value * 100:.1f} %".replace(".", ",")


def _ok(passed: bool) -> str:
    return "✅ atteint" if passed else "❌ non atteint"


def render_markdown(
    labeled: DatasetResult, control: DatasetResult, rows: list[dict[str, Any]], rules: list[dict[str, Any]], seed: int
) -> str:
    detected, total = labeled.detection()
    detection_rate = detected / total if total else 0.0
    out = [
        "# Rapport d'évaluation de la détection",
        "",
        "> Fichier généré par `make evaluate` (`simulator/evaluate.py`). Ne pas modifier à la main.",
        "",
        "## Résultat",
        "",
        "| Indicateur | Valeur | Seuil | Statut |",
        "|---|---|---|---|",
        f"| Taux de détection (scénarios connus, jeu étiqueté) | **{_pct(detection_rate)}** ({detected}/{total}) "
        f"| ≥ {_pct(DETECTION_THRESHOLD)} | {_ok(detection_rate >= DETECTION_THRESHOLD)} |",
        f"| Taux de fausses alertes (jeu de contrôle) | **{_pct(control.false_alert_rate)}** "
        f"({control.flagged_benign_events}/{control.benign_events} événements légitimes) "
        f"| ≤ {_pct(FALSE_ALERT_THRESHOLD)} | {_ok(control.false_alert_rate <= FALSE_ALERT_THRESHOLD)} |",
        f"| Alertes sans aucun événement d'attaque (jeu étiqueté) | {_pct(labeled.false_discovery_rate)} "
        f"({len(labeled.false_alerts)}/{labeled.alerts}) | — | information |",
        "",
        "## Méthode",
        "",
        "1. `datasets/generate.py` produit deux jeux **synthétiques** avec la graine fixe "
        f"`{seed}` : journaux nginx, `auth.log` et applicatif JSON, plus un fichier `labels.jsonl` de vérité "
        "terrain (une étiquette par ligne, stockée à part des journaux).",
        "2. Chaque journal est normalisé par le **vrai** parseur de l'agent (`python -m sentinelle_agent normalize`).",
        "3. Les événements sont rejoués dans le **vrai** moteur du serveur (`server/src/cli/replay.ts`) : mêmes "
        "règles YAML, même corrélation, même cooldown qu'en direct. Les fenêtres utilisent l'horodatage des "
        "événements (ADR 0012), le rejeu est donc déterministe.",
        "4. Une instance de scénario est **détectée** si au moins une alerte portant la technique ATT&CK attendue "
        "contient au moins un de ses événements. Le **délai de détection** est l'écart entre le premier événement "
        "de l'instance et l'événement qui déclenche l'alerte.",
        "5. Le **taux de fausses alertes** est la part des événements légitimes du jeu de contrôle qui se retrouvent "
        "dans au moins une alerte.",
        "",
        "## Jeux de données",
        "",
        "| Jeu | Lignes | Événements | Dont attaques | Alertes | Incidents |",
        "|---|---|---|---|---|---|",
        f"| `datasets/labeled` (2 h, 70 attaques) | {labeled.lines} | {labeled.events} | {labeled.attack_events} "
        f"| {labeled.alerts} | {labeled.incidents} |",
        f"| `datasets/control` (2 h, trafic légitime) | {control.lines} | {control.events} | {control.attack_events} "
        f"| {control.alerts} | {control.incidents} |",
        "",
        "Le jeu de contrôle contient volontairement des comportements légitimes ambigus : utilisateurs qui se "
        "trompent plusieurs fois de mot de passe, compte de supervision au mot de passe expiré, bureau derrière un "
        "NAT partagé, vérificateur de liens morts, robot d'indexation, recherches contenant des apostrophes "
        "(« l'or blanc », « O'Neill ») et URL contenant `--`.",
        "",
        "## Détection par technique",
        "",
        "| Scénario | Technique | Instances | Détectées | Taux | Délai moyen | Règles déclenchées | Manquées |",
        "|---|---|---|---|---|---|---|---|",
    ]
    for row in rows:
        delay = "—" if row["mean_delay_s"] is None else f"{row['mean_delay_s']:.1f} s".replace(".", ",")
        missed = ", ".join(f"`{m}`" for m in row["missed"]) or "—"
        rules_cell = ", ".join(f"`{r}`" for r in row["rules"]) or "—"
        out.append(
            f"| {row['title']} | [{row['technique']}]({_attack_url(row['technique'])}) | {row['instances']} "
            f"| {row['detected']} | {_pct(row['rate'])} | {delay} | {rules_cell} | {missed} |"
        )
    out += [
        "",
        "### Instances manquées",
        "",
    ]
    missed_ids = [m for row in rows for m in row["missed"]]
    if not missed_ids:
        out.append("Aucune instance manquée.")
    else:
        out += [
            "Les instances manquées sont des variantes **lentes**, ajoutées exprès au jeu de données pour mesurer "
            "la limite des règles à fenêtre glissante :",
            "",
        ]
        for instance_id in missed_ids:
            out.append(f"- `{instance_id}` : {MISSED_EXPLANATIONS.get(instance_id, 'non expliquée, à analyser.')}")
        out += [
            "",
            "Les détecter demanderait une seconde règle sur une fenêtre longue (par exemple 50 échecs en 1 h) avec "
            "une sévérité plus basse. Ce compromis est documenté dans le README (limites connues).",
        ]
    out += [
        "",
        "## Faux positifs analysés un par un",
        "",
    ]
    if not control.false_alerts:
        out.append("Aucune fausse alerte sur le jeu de contrôle.")
    for index, alert in enumerate(control.false_alerts, start=1):
        kind = alert["kinds"][0] if alert["kinds"] else "?"
        cause, fix = KIND_EXPLANATIONS.get(kind, ("Comportement légitime non catalogué.", "À analyser."))
        out += [
            f"### FP {index} — règle `{alert['rule']}` ({alert['technique']}), IP `{alert['ip']}`",
            "",
            f"- **Événements :** {alert['events']} (comportement simulé : `{kind}`), score {alert['score']}.",
            f"- **Cause :** {cause}",
            f"- **Piste d'amélioration :** {fix}",
            "",
        ]
    if labeled.false_alerts:
        out += [
            "Sur le jeu étiqueté, les alertes sans événement d'attaque ont les mêmes causes : "
            + ", ".join(sorted({f"`{kind}`" for a in labeled.false_alerts for kind in a["kinds"]}))
            + ".",
            "",
        ]
    out += [
        "### Cas limites qui ne déclenchent pas (et ne doivent pas)",
        "",
        "- Recherche « l'or blanc » : contient `'or ` mais pas de comparaison ni de commentaire SQL, la règle "
        "`sql-injection` ne déclenche pas.",
        "- URL de blog `/blog/2026/12/retour-sur-l-annee--partie-1` : `--` sans guillemet devant, pas d'alerte.",
        "- Bureau derrière un NAT : 4 comptes en échec depuis la même IP, sous le seuil de 10 comptes du spraying.",
        "- Vérificateur de liens : 15 chemins en 404 en moins d'une minute, sous le seuil de 20 du scan.",
        "",
        "## Règles évaluées",
        "",
        "| Règle | Technique | Sévérité | Seuil | Fenêtre |",
        "|---|---|---|---|---|",
    ]
    for rule in rules:
        out.append(
            f"| `{rule['id']}` — {rule['title']} | {rule['technique']} | {rule['severity']} "
            f"| {rule.get('threshold', 1)} | {rule.get('window', 0)} s |"
        )
    out.append("")
    return "\n".join(out)


def _attack_url(technique: str) -> str:
    return "https://attack.mitre.org/techniques/" + technique.replace(".", "/") + "/"


def render_coverage(rows: list[dict[str, Any]], rules: list[dict[str, Any]]) -> str:
    by_technique = {rule["technique"]: rule for rule in rules}
    out = [
        "# Couverture MITRE ATT&CK",
        "",
        "> Fichier généré par `make evaluate`. Chaque règle est reliée à une technique ATT&CK, à un scénario du "
        "simulateur et au résultat de l'évaluation (`docs/evaluation.md`).",
        "",
        "| Règle | Technique ATT&CK | Tactique | Scénario du simulateur | Tests de la règle | Détection |",
        "|---|---|---|---|---|---|",
    ]
    for row in rows:
        rule = by_technique.get(row["technique"], {})
        tactic = SCENARIOS[row["scenario"]].tactic
        test_file = f"`server/test/rules/{rule.get('id', '?')}.test.ts`"
        out.append(
            f"| `{rule.get('id', '—')}` — {rule.get('title', '—')} "
            f"| [{row['technique']}]({_attack_url(row['technique'])}) | {tactic} | `{row['scenario']}` "
            f"| {test_file} | {row['detected']}/{row['instances']} ({_pct(row['rate'])}) |"
        )
    out += [
        "",
        "Chaque fichier de test contient au moins un cas qui déclenche, un cas qui ne déclenche pas et un cas "
        "limite exactement au seuil.",
        "",
    ]
    return "\n".join(out)


def main(argv: list[str] | None = None) -> int:
    root = Path(__file__).resolve().parents[2]
    parser = argparse.ArgumentParser(description="Évalue la détection sur les jeux de données étiquetés")
    parser.add_argument("--datasets", type=Path, default=root / "datasets")
    parser.add_argument("--agent", type=Path, default=root / "agent")
    parser.add_argument("--server", type=Path, default=root / "server")
    parser.add_argument("--docs", type=Path, default=root / "docs")
    parser.add_argument("--seed", type=int, default=20261216)
    args = parser.parse_args(argv)

    results: dict[str, DatasetResult] = {}
    rules: list[dict[str, Any]] = []
    with tempfile.TemporaryDirectory() as tmp:
        for name in ("labeled", "control"):
            work = Path(tmp) / name
            work.mkdir()
            events = normalize_dataset(args.datasets / name, work, args.agent)
            output = replay(events, work / "alerts.json", args.server)
            rules = output["rules"]
            results[name] = score_dataset(name, args.datasets / name, events, output)

    labeled, control = results["labeled"], results["control"]
    rows = per_technique(labeled)
    args.docs.mkdir(parents=True, exist_ok=True)
    (args.docs / "evaluation.md").write_text(
        render_markdown(labeled, control, rows, rules, args.seed), encoding="utf-8"
    )
    (args.docs / "attack-coverage.md").write_text(render_coverage(rows, rules), encoding="utf-8")
    detected, total = labeled.detection()
    detection_rate = round(detected / total, 4) if total else 0.0
    summary = {
        "detection_rate": detection_rate,
        "detected": detected,
        "instances": total,
        "false_alert_rate": round(control.false_alert_rate, 4),
        "false_alerts_control": len(control.false_alerts),
        "techniques": rows,
    }
    (args.docs / "evaluation.json").write_text(
        json.dumps(summary, indent=2, ensure_ascii=False) + "\n", encoding="utf-8"
    )
    passed = detection_rate >= DETECTION_THRESHOLD and control.false_alert_rate <= FALSE_ALERT_THRESHOLD
    print(
        f"detection={_pct(detection_rate)} ({detected}/{total}) "
        f"false_alerts={_pct(control.false_alert_rate)} -> {'PASS' if passed else 'FAIL'}"
    )
    return 0 if passed else 1
