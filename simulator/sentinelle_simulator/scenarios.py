"""The seven attack scenarios. Each one only *writes log lines*; nothing is ever sent over the network."""

from __future__ import annotations

import random
from collections.abc import Callable
from dataclasses import dataclass
from datetime import datetime, timedelta
from urllib.parse import quote, quote_plus

from sentinelle_simulator import catalog as cat
from sentinelle_simulator.formats import app_line, auth_line, sudo_line, web_line
from sentinelle_simulator.model import LabeledLine, SourceType

RawLine = tuple[SourceType, datetime, str]


@dataclass(frozen=True)
class ScenarioContext:
    rng: random.Random
    start: datetime
    attacker_ip: str
    variant: str = "default"


@dataclass(frozen=True)
class Scenario:
    id: str
    title: str
    technique: str
    tactic: str
    description: str
    variants: tuple[str, ...]
    build: Callable[[ScenarioContext], list[RawLine]]


class _Clock:
    """Advances by random steps: keeps generated timelines realistic and strictly increasing."""

    def __init__(self, ctx: ScenarioContext) -> None:
        self.now = ctx.start
        self.rng = ctx.rng

    def tick(self, low: float, high: float) -> datetime:
        self.now += timedelta(seconds=self.rng.uniform(low, high))
        return self.now


def _brute_force(ctx: ScenarioContext) -> list[RawLine]:
    rng, clock, ip = ctx.rng, _Clock(ctx), ctx.attacker_ip
    lines: list[RawLine] = []
    if ctx.variant == "web":
        target = rng.choice(["admin", "contact", "support"])
        for _ in range(rng.randint(20, 35)):
            ts = clock.tick(0.8, 2.5)
            lines.append(("web", ts, web_line(ts, ip, "POST", "/api/login", 401, 64, agent="python-requests/2.32.3")))
            lines.append(
                (
                    "app",
                    ts,
                    app_line(
                        ts,
                        cat.APP_HOST,
                        "login",
                        "warn",
                        user=target,
                        ip=ip,
                        outcome="failure",
                        path="/api/login",
                        reason="bad_password",
                    ),
                )
            )
        return lines
    slow = ctx.variant == "slow"
    attempts = 20 if slow else rng.randint(20, 40)
    targets = rng.sample(cat.SSH_TARGETS, 2)
    pid = rng.randint(2000, 60000)
    for attempt in range(attempts):
        ts = clock.tick(20, 40) if slow else clock.tick(0.8, 2.8)
        if attempt % 3 == 0:
            pid += rng.randint(1, 40)
        user = rng.choice(targets)
        invalid = "" if user == "root" else "invalid user "
        port = rng.randint(32768, 60999)
        lines.append(
            (
                "auth",
                ts,
                auth_line(
                    ts, cat.WEB_HOST, "sshd", pid, f"Failed password for {invalid}{user} from {ip} port {port} ssh2"
                ),
            )
        )
    return lines


def _password_spraying(ctx: ScenarioContext) -> list[RawLine]:
    rng, clock, ip = ctx.rng, _Clock(ctx), ctx.attacker_ip
    lines: list[RawLine] = []
    for user in rng.sample(cat.EMPLOYEES, rng.randint(15, 25)):
        for _ in range(2 if rng.random() < 0.1 else 1):
            ts = clock.tick(3, 10)
            lines.append(
                (
                    "web",
                    ts,
                    web_line(ts, ip, "POST", "/api/login", 401, 64, agent="Mozilla/5.0 (Windows NT 10.0; Win64; x64)"),
                )
            )
            lines.append(
                (
                    "app",
                    ts,
                    app_line(
                        ts,
                        cat.APP_HOST,
                        "login",
                        "warn",
                        user=user,
                        ip=ip,
                        outcome="failure",
                        path="/api/login",
                        reason="bad_password",
                    ),
                )
            )
    return lines


_FORBIDDEN = {"/.htaccess", "/.htpasswd", "/server-status", "/private/", "/secret/"}


def _directory_scan(ctx: ScenarioContext) -> list[RawLine]:
    rng, clock, ip = ctx.rng, _Clock(ctx), ctx.attacker_ip
    agent = rng.choice(cat.ATTACK_AGENTS[1:3])
    slow = ctx.variant == "slow"
    lines: list[RawLine] = []
    # Never ask for more paths than the wordlist holds (random.sample would raise).
    count = min(rng.randint(40, 70), len(cat.SCAN_WORDLIST))
    for path in rng.sample(cat.SCAN_WORDLIST, count):
        ts = clock.tick(4, 8) if slow else clock.tick(0.05, 0.4)
        if path in _FORBIDDEN:
            status, size = 403, 153
        elif path == "/.well-known/security.txt":
            status, size = 200, 412
        else:
            status, size = 404, 153
        lines.append(("web", ts, web_line(ts, ip, "GET", path, status, size, agent=agent)))
    return lines


_SQLI_ENDPOINTS = ["/search?q=", "/produits?id=", "/api/orders?sort=", "/compte/factures?annee="]


def _encode_payload(rng: random.Random, payload: str) -> str:
    style = rng.choice(["percent", "plus", "partial"])
    if style == "percent":
        return quote(payload, safe="")
    if style == "plus":
        return quote_plus(payload)
    return payload.replace(" ", "%20").replace("#", "%23")


def _sql_injection(ctx: ScenarioContext) -> list[RawLine]:
    rng, clock, ip = ctx.rng, _Clock(ctx), ctx.attacker_ip
    agent = rng.choice([cat.ATTACK_AGENTS[0], cat.BROWSER_AGENTS[0]])
    lines: list[RawLine] = []
    for payload in rng.sample(cat.SQLI_PAYLOADS, rng.randint(5, 9)):
        ts = clock.tick(1, 4)
        path = rng.choice(_SQLI_ENDPOINTS) + _encode_payload(rng, payload)
        status = rng.choice([200, 500, 500])
        lines.append(("web", ts, web_line(ts, ip, "GET", path, status, 0 if status == 500 else 1840, agent=agent)))
        if status == 500:
            lines.append(
                (
                    "app",
                    ts,
                    app_line(
                        ts,
                        cat.APP_HOST,
                        "db_error",
                        "error",
                        ip=ip,
                        path=path.split("?")[0],
                        outcome="error",
                        error='syntax error at or near "\'"',
                    ),
                )
            )
    return lines


def _path_traversal(ctx: ScenarioContext) -> list[RawLine]:
    rng, clock, ip = ctx.rng, _Clock(ctx), ctx.attacker_ip
    agent = rng.choice(cat.ATTACK_AGENTS[3:5])
    lines: list[RawLine] = []
    for path in rng.sample(cat.TRAVERSAL_PAYLOADS, rng.randint(4, 7)):
        ts = clock.tick(1, 5)
        status, size = rng.choice([(400, 0), (404, 153), (200, 2311)])
        lines.append(("web", ts, web_line(ts, ip, "GET", path, status, size, agent=agent)))
    return lines


def _success_after_failures(ctx: ScenarioContext) -> list[RawLine]:
    rng, clock, ip = ctx.rng, _Clock(ctx), ctx.attacker_ip
    user = rng.choice(cat.SERVICE_ACCOUNTS[:3])
    pid = rng.randint(2000, 60000)
    lines: list[RawLine] = []
    for _ in range(rng.randint(5, 8)):
        ts = clock.tick(2, 6)
        lines.append(
            (
                "auth",
                ts,
                auth_line(
                    ts,
                    cat.WEB_HOST,
                    "sshd",
                    pid,
                    f"Failed password for {user} from {ip} port {rng.randint(32768, 60999)} ssh2",
                ),
            )
        )
        pid += 1
    ts = clock.tick(2, 6)
    port = rng.randint(32768, 60999)
    lines.append(
        (
            "auth",
            ts,
            auth_line(ts, cat.WEB_HOST, "sshd", pid, f"Accepted password for {user} from {ip} port {port} ssh2"),
        )
    )
    ts = clock.tick(0.05, 0.2)
    lines.append(
        (
            "auth",
            ts,
            auth_line(
                ts,
                cat.WEB_HOST,
                "sshd",
                pid,
                f"pam_unix(sshd:session): session opened for user {user}(uid=1001) by (uid=0)",
            ),
        )
    )
    if rng.random() < 0.6:
        ts = clock.tick(5, 30)
        lines.append(("auth", ts, sudo_line(ts, cat.WEB_HOST, user, "/usr/bin/cat /etc/shadow")))
    return lines


def _exfiltration(ctx: ScenarioContext) -> list[RawLine]:
    rng, clock, ip = ctx.rng, _Clock(ctx), ctx.attacker_ip
    user = rng.choice(cat.EMPLOYEES)
    count = rng.randint(4, 7)
    targets = [cat.INTERNAL_TARGETS[0], *rng.sample(cat.INTERNAL_TARGETS[1:], count - 1)]
    lines: list[RawLine] = []
    for url, dest_ip, size in targets:
        ts = clock.tick(2, 8)
        path = "/api/preview?url=" + quote(url, safe="")
        lines.append(("web", ts, web_line(ts, ip, "GET", path, 200, size, user=user, agent="curl/8.5.0")))
        lines.append(
            (
                "app",
                ts + timedelta(milliseconds=40),
                app_line(
                    ts + timedelta(milliseconds=40),
                    cat.APP_HOST,
                    "outbound_request",
                    user=user,
                    ip=ip,
                    url=url,
                    dest_ip=dest_ip,
                    bytes=size,
                    outcome="success",
                    feature="link_preview",
                ),
            )
        )
    return lines


SCENARIOS: dict[str, Scenario] = {
    s.id: s
    for s in [
        Scenario(
            "brute-force",
            "Brute force SSH / web",
            "T1110",
            "Credential Access",
            "Rafale d'échecs d'authentification depuis une même IP sur un ou deux comptes.",
            ("ssh", "web", "slow"),
            _brute_force,
        ),
        Scenario(
            "password-spraying",
            "Password spraying",
            "T1110.003",
            "Credential Access",
            "Un essai (rarement deux) sur 15 à 25 comptes différents depuis une même IP.",
            ("default",),
            _password_spraying,
        ),
        Scenario(
            "directory-scan",
            "Scan de répertoires",
            "T1595.003",
            "Reconnaissance",
            "Énumération de chemins sensibles par liste de mots ; majorité de réponses 404.",
            ("default", "slow"),
            _directory_scan,
        ),
        Scenario(
            "sql-injection",
            "Injection SQL",
            "T1190",
            "Initial Access",
            "Charges utiles SQL (tautologies, UNION, sleep) dans les paramètres, encodées de plusieurs façons.",
            ("default",),
            _sql_injection,
        ),
        Scenario(
            "path-traversal",
            "Traversée de chemin",
            "T1083",
            "Discovery",
            "Séquences ../ en clair, encodées (%2e%2e, %2f) et doublement encodées.",
            ("default",),
            _path_traversal,
        ),
        Scenario(
            "success-after-failures",
            "Succès après échecs multiples",
            "T1078",
            "Defense Evasion",
            "Plusieurs échecs sur un compte de service puis une connexion réussie depuis la même IP.",
            ("default",),
            _success_after_failures,
        ),
        Scenario(
            "exfiltration",
            "Exfiltration via requête interne (SSRF)",
            "T1090",
            "Command and Control",
            "Le service d'aperçu de liens est détourné pour lire la métadonnée cloud et des services internes.",
            ("default",),
            _exfiltration,
        ),
    ]
}


def run_scenario(
    scenario_id: str,
    rng: random.Random,
    start: datetime,
    attacker_ip: str,
    *,
    variant: str = "default",
    instance_id: str | None = None,
) -> list[LabeledLine]:
    """Generate the labeled lines of one scenario instance."""
    scenario = SCENARIOS[scenario_id]
    if variant == "default":
        variant = scenario.variants[0]
    if variant not in scenario.variants:
        raise ValueError(f"unknown variant {variant!r} for {scenario_id}")
    if not cat.is_documentation_ip(attacker_ip):
        raise ValueError("attacker_ip must belong to an RFC 5737 documentation range")
    raw = scenario.build(ScenarioContext(rng, start, attacker_ip, variant))
    instance = instance_id or f"{scenario_id}-{start.strftime('%Y%m%dT%H%M%S')}"
    return [
        LabeledLine(
            source=source,
            timestamp=ts,
            text=text,
            is_attack=True,
            scenario_id=scenario_id,
            instance_id=instance,
            technique=scenario.technique,
        )
        for source, ts, text in raw
    ]
