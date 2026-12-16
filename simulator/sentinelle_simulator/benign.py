"""Legitimate background traffic, including the tricky-but-benign behaviours used to measure false alerts."""

from __future__ import annotations

import random
from dataclasses import dataclass, field
from datetime import datetime, timedelta
from urllib.parse import quote_plus

from sentinelle_simulator import catalog as cat
from sentinelle_simulator.formats import app_line, auth_line, sudo_line, web_line
from sentinelle_simulator.model import LabeledLine, SourceType

TRICKY_KINDS = ("forgetful_user", "service_retry", "shared_nat", "link_checker")


@dataclass
class BenignGenerator:
    rng: random.Random
    start: datetime
    end: datetime
    used_ips: set[str] = field(default_factory=set)
    lines: list[LabeledLine] = field(default_factory=list)

    # ------------------------------------------------------------------ helpers
    def _emit(self, kind: str, source: SourceType, ts: datetime, text: str) -> None:
        if self.start <= ts <= self.end:
            self.lines.append(LabeledLine(source=source, timestamp=ts, text=text, is_attack=False, benign_kind=kind))

    def _ip(self) -> str:
        ip = cat.random_ip(self.rng, self.rng.choice(cat.BENIGN_NETWORKS), exclude=self.used_ips)
        self.used_ips.add(ip)
        return ip

    def _random_time(self, margin_end: float = 0) -> datetime:
        span = (self.end - self.start).total_seconds() - margin_end
        return self.start + timedelta(seconds=self.rng.uniform(0, max(1.0, span)))

    # ------------------------------------------------------------------ regular behaviour
    def browsing(self, sessions_per_hour: int) -> None:
        hours = (self.end - self.start).total_seconds() / 3600
        customers = [f"client-{n:04d}" for n in range(1, 400)]
        for _ in range(int(sessions_per_hour * hours)):
            ts = self._random_time()
            ip, agent = self._ip(), self.rng.choice(cat.BROWSER_AGENTS)
            user = self.rng.choice(customers) if self.rng.random() < 0.45 else None
            if user is not None:
                self._login(ts, ip, user, typos=1 if self.rng.random() < 0.06 else 0, kind="browsing")
            referer = "-"
            for _ in range(self.rng.randint(3, 12)):
                ts += timedelta(seconds=self.rng.uniform(4, 45))
                path, status = self._page()
                self._emit(
                    "browsing",
                    "web",
                    ts,
                    web_line(
                        ts,
                        ip,
                        "GET",
                        path,
                        status,
                        self.rng.randint(800, 48000) if status == 200 else 153,
                        referer=referer,
                        agent=agent,
                    ),
                )
                referer = f"https://shop.example.com{path}"
                if status == 200 and self.rng.random() < 0.5:
                    for asset in self.rng.sample(cat.STATIC, self.rng.randint(1, 3)):
                        at = ts + timedelta(milliseconds=self.rng.randint(30, 400))
                        code = 304 if self.rng.random() < 0.4 else 200
                        self._emit(
                            "browsing",
                            "web",
                            at,
                            web_line(
                                at, ip, "GET", asset, code, 0 if code == 304 else 5120, referer=referer, agent=agent
                            ),
                        )
            if user is not None and self.rng.random() < 0.15:
                ts += timedelta(seconds=self.rng.uniform(5, 30))
                self._emit("browsing", "web", ts, web_line(ts, ip, "POST", "/api/commandes", 201, 220, agent=agent))
                target, dest = self.rng.choice(cat.PUBLIC_TARGETS)
                self._emit(
                    "integration",
                    "app",
                    ts,
                    app_line(
                        ts,
                        cat.APP_HOST,
                        "outbound_request",
                        user=user,
                        ip=ip,
                        url=target,
                        dest_ip=dest,
                        bytes=self.rng.randint(300, 4000),
                        outcome="success",
                        feature="payment",
                    ),
                )

    def _page(self) -> tuple[str, int]:
        roll = self.rng.random()
        if roll < 0.35:
            return self.rng.choice(cat.PAGES), 200
        if roll < 0.55:
            return "/recherche?q=" + quote_plus(self.rng.choice(cat.SEARCH_TERMS)), 200
        product = self.rng.randint(100, 999)
        return (f"/produits/{product}", 404) if self.rng.random() < 0.02 else (f"/produits/{product}", 200)

    def _login(
        self, ts: datetime, ip: str, user: str, *, typos: int, kind: str, gap: tuple[float, float] = (5, 20)
    ) -> datetime:
        agent = self.rng.choice(cat.BROWSER_AGENTS)
        for _ in range(typos):
            self._emit(kind, "web", ts, web_line(ts, ip, "POST", "/api/login", 401, 64, agent=agent))
            self._emit(
                kind,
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
            ts += timedelta(seconds=self.rng.uniform(*gap))
        self._emit(kind, "web", ts, web_line(ts, ip, "POST", "/api/login", 200, 512, agent=agent))
        self._emit(
            kind, "app", ts, app_line(ts, cat.APP_HOST, "login", user=user, ip=ip, outcome="success", path="/api/login")
        )
        return ts

    def monitoring(self, every_seconds: float = 30) -> None:
        ip = "192.0.2.250"
        self.used_ips.add(ip)
        ts = self.start
        while ts <= self.end:
            self._emit(
                "monitoring",
                "web",
                ts,
                web_line(ts, ip, "GET", "/health", 200, 15, agent="Uptime-Checker/2.0 (+https://status.example.com)"),
            )
            ts += timedelta(seconds=every_seconds)

    def admins(self, logins_per_hour: float = 3) -> None:
        hours = (self.end - self.start).total_seconds() / 3600
        commands = [
            "/usr/bin/systemctl restart nginx",
            "/usr/bin/apt update",
            "/usr/bin/journalctl -u app",
            "/usr/bin/tail -n 100 /var/log/nginx/error.log",
        ]
        for _ in range(max(1, int(logins_per_hour * hours))):
            ts, admin, ip = self._random_time(), self.rng.choice(cat.ADMINS), self._ip()
            pid = self.rng.randint(2000, 60000)
            self._emit(
                "admin",
                "auth",
                ts,
                auth_line(
                    ts,
                    cat.WEB_HOST,
                    "sshd",
                    pid,
                    f"Accepted publickey for {admin} from {ip} port "
                    f"{self.rng.randint(32768, 60999)} ssh2: ED25519 SHA256:k3y",
                ),
            )
            ts += timedelta(milliseconds=80)
            self._emit(
                "admin",
                "auth",
                ts,
                auth_line(
                    ts,
                    cat.WEB_HOST,
                    "sshd",
                    pid,
                    f"pam_unix(sshd:session): session opened for user {admin}(uid=1000) by (uid=0)",
                ),
            )
            for command in self.rng.sample(commands, self.rng.randint(0, 2)):
                ts += timedelta(seconds=self.rng.uniform(10, 120))
                self._emit("admin", "auth", ts, sudo_line(ts, cat.WEB_HOST, admin, command))

    def cron(self) -> None:
        ts = self.start + timedelta(minutes=1)
        while ts <= self.end:
            self._emit(
                "cron",
                "auth",
                ts,
                auth_line(
                    ts,
                    cat.WEB_HOST,
                    "CRON",
                    self.rng.randint(2000, 60000),
                    "pam_unix(cron:session): session opened for user root(uid=0) by (uid=0)",
                ),
            )
            ts += timedelta(minutes=10)

    def crawler(self) -> None:
        ip, ts = "198.51.100.77", self._random_time(margin_end=900)
        self.used_ips.add(ip)
        for index in range(30):
            ts += timedelta(seconds=self.rng.uniform(10, 25))
            path, status = (f"/ancienne-page-{index}", 404) if index % 5 == 0 else (self.rng.choice(cat.PAGES), 200)
            self._emit(
                "crawler",
                "web",
                ts,
                web_line(
                    ts,
                    ip,
                    "GET",
                    path,
                    status,
                    153 if status == 404 else 9000,
                    agent="ExampleBot/1.0 (+https://bot.example.org)",
                ),
            )

    # ------------------------------------------------------------------ tricky-but-benign behaviour
    def forgetful_user(self) -> None:
        """A real user failing 5 or 6 times before succeeding: the expected false positive of T1078."""
        ts, ip = self._random_time(margin_end=600), self._ip()
        self._login(
            ts, ip, self.rng.choice(cat.EMPLOYEES), typos=self.rng.randint(5, 6), kind="forgetful_user", gap=(8, 20)
        )

    def service_retry(self) -> None:
        """A monitoring probe with an expired password retrying every ~4 s: the expected false positive of T1110."""
        ts, ip = self._random_time(margin_end=600), self._ip()
        pid = self.rng.randint(2000, 60000)
        for _ in range(12):
            ts += timedelta(seconds=self.rng.uniform(3.5, 4.5))
            self._emit(
                "service_retry",
                "auth",
                ts,
                auth_line(
                    ts,
                    cat.WEB_HOST,
                    "sshd",
                    pid,
                    f"Failed password for monitoring from {ip} port {self.rng.randint(32768, 60999)} ssh2",
                ),
            )
            pid += 1

    def shared_nat(self) -> None:
        """Office behind one NAT address: four colleagues mistype once each (below every threshold)."""
        ts, ip = self._random_time(margin_end=600), self._ip()
        for user in self.rng.sample(cat.EMPLOYEES, 4):
            ts += timedelta(seconds=self.rng.uniform(20, 60))
            self._login(ts, ip, user, typos=1, kind="shared_nat")

    def link_checker(self) -> None:
        """Broken-link checker after a site migration: 15 distinct 404 in under a minute (scan threshold is 20)."""
        ts, ip = self._random_time(margin_end=600), self._ip()
        for index in range(15):
            ts += timedelta(seconds=self.rng.uniform(1, 3.5))
            self._emit(
                "link_checker",
                "web",
                ts,
                web_line(
                    ts,
                    ip,
                    "GET",
                    f"/2019/articles/{index}-archive",
                    404,
                    153,
                    agent="LinkChecker/10.2 (+https://checker.example.org)",
                ),
            )


def generate_benign(
    rng: random.Random,
    start: datetime,
    end: datetime,
    *,
    sessions_per_hour: int = 90,
    tricky: dict[str, int] | None = None,
    used_ips: set[str] | None = None,
) -> list[LabeledLine]:
    generator = BenignGenerator(rng, start, end, used_ips=used_ips if used_ips is not None else set())
    generator.monitoring()
    generator.cron()
    generator.admins()
    generator.crawler()
    generator.browsing(sessions_per_hour)
    for kind, count in (tricky or {}).items():
        if kind not in TRICKY_KINDS:
            raise ValueError(f"unknown tricky behaviour {kind!r}")
        for _ in range(count):
            getattr(generator, kind)()
    return generator.lines
