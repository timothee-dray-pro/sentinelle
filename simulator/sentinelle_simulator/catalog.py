"""Fictitious vocabularies: users, paths, payloads. Everything uses example.com / RFC 5737 ranges."""

from __future__ import annotations

import random
from ipaddress import IPv4Address, IPv4Network

BENIGN_NETWORKS = (IPv4Network("192.0.2.0/24"), IPv4Network("198.51.100.0/24"))
ATTACKER_NETWORK = IPv4Network("203.0.113.0/24")
DOCUMENTATION_NETWORKS = (*BENIGN_NETWORKS, ATTACKER_NETWORK)

WEB_HOST = "web-01"
APP_HOST = "app-01"

EMPLOYEES = [
    "alice",
    "bob",
    "carol",
    "dave",
    "erin",
    "frank",
    "grace",
    "heidi",
    "ivan",
    "judy",
    "mallory",
    "niaj",
    "olivia",
    "peggy",
    "rupert",
    "sybil",
    "trent",
    "victor",
    "walter",
    "yvonne",
    "zoe",
    "amelie",
    "basile",
    "chloe",
    "damien",
    "elsa",
    "fabien",
    "gaelle",
    "hugo",
    "ines",
]
ADMINS = ["alice", "bob"]
SERVICE_ACCOUNTS = ["deploy", "backup", "jenkins", "monitoring"]
SSH_TARGETS = ["root", "admin", "ubuntu", "oracle", "postgres", "test", "user", "git"]

SEARCH_TERMS = [
    "pull col roulé",
    "chaussures d'hiver",
    "l'or blanc",
    "bonnet laine",
    "O'Neill veste",
    "sac à dos",
    "gants tactiles",
    "écharpe",
    "l'été indien",
    "parapluie",
    "montre",
    "jean brut",
]
PAGES = [
    "/",
    "/catalogue",
    "/panier",
    "/compte",
    "/aide/livraison",
    "/aide/retours",
    "/blog",
    "/blog/2026/12/retour-sur-l-annee--partie-1",
    "/contact",
    "/promotions",
]
STATIC = ["/assets/app.4f2a9c.js", "/assets/app.4f2a9c.css", "/assets/logo.svg", "/favicon.ico"]
SCAN_WORDLIST = [
    "/admin",
    "/administrator",
    "/wp-login.php",
    "/wp-admin/",
    "/.git/config",
    "/.env",
    "/backup.zip",
    "/backup.sql",
    "/db.sql",
    "/phpmyadmin/",
    "/server-status",
    "/config.php",
    "/config.yml",
    "/.DS_Store",
    "/old/",
    "/test/",
    "/dev/",
    "/api/v1/",
    "/api/swagger.json",
    "/actuator/env",
    "/console",
    "/debug",
    "/login.aspx",
    "/cgi-bin/test.cgi",
    "/.htaccess",
    "/.htpasswd",
    "/install.php",
    "/setup.php",
    "/temp/",
    "/uploads/",
    "/private/",
    "/secret/",
    "/backup/",
    "/logs/",
    "/staging/",
    "/web.config",
    "/sitemap.xml.bak",
    "/index.php.bak",
    "/admin.php",
    "/user/login",
    "/manager/html",
    "/jmx-console/",
    "/solr/",
    "/.svn/entries",
    "/.well-known/security.txt",
    "/robots.txt.old",
    "/info.php",
    "/phpinfo.php",
    "/database/",
    "/export/",
    "/dump/",
    "/archive.tar.gz",
    "/site.zip",
    "/wp-content/debug.log",
    "/vendor/",
    "/node_modules/",
    "/package.json",
    "/composer.json",
    "/Dockerfile",
    "/docker-compose.yml",
    "/id_rsa",
    "/.aws/credentials",
    "/.bash_history",
    "/error_log",
    "/storage/logs/laravel.log",
    "/elmah.axd",
    "/trace.axd",
    "/graphql",
    "/graphiql",
]
SQLI_PAYLOADS = [
    "' OR '1'='1",
    "' OR 1=1-- ",
    "admin'--",
    "1' AND SLEEP(5)-- -",
    "1 UNION SELECT username, password FROM users",
    "1' UNION ALL SELECT NULL,NULL,version()-- -",
    "' or 'a'='a",
    "1; DROP TABLE orders",
    "1' AND benchmark(5000000,md5(1))#",
    "x' AND 1=2 --",
]
TRAVERSAL_PAYLOADS = [
    "/download?file=../../../../etc/passwd",
    "/static/..%2f..%2f..%2fetc%2fshadow",
    "/%2e%2e/%2e%2e/%2e%2e/etc/hosts",
    "/images?name=....//....//....//etc/passwd",
    "/export?path=..\\..\\..\\windows\\win.ini",
    "/files/%252e%252e/%252e%252e/etc/passwd",
    "/view?page=../../../../proc/self/environ",
    "/assets/..%5c..%5c..%5cboot.ini",
]
INTERNAL_TARGETS = [
    ("http://169.254.169.254/latest/meta-data/iam/security-credentials/", "169.254.169.254", 2048),
    ("http://169.254.169.254/latest/user-data", "169.254.169.254", 4096),
    ("http://10.0.0.12:9200/_cat/indices", "10.0.0.12", 8192),
    ("http://10.0.0.12:9200/customers/_search?size=10000", "10.0.0.12", 1_843_200),
    ("http://192.168.10.5/admin/export.csv", "192.168.10.5", 2_621_440),
    ("http://172.16.0.8:6379/", "172.16.0.8", 512),
    ("http://127.0.0.1:8500/v1/kv/?recurse", "127.0.0.1", 65_536),
]
PUBLIC_TARGETS = [
    ("https://api.payments.example.com/v2/charges", "192.0.2.200"),
    ("https://geo.example.org/v1/lookup", "198.51.100.200"),
    ("https://cdn.example.com/catalogue/feed.json", "192.0.2.201"),
]
ATTACK_AGENTS = [
    "sqlmap/1.8.11#stable (https://sqlmap.org)",
    "gobuster/3.6",
    "Fuzz Faster U Fool v2.1.0",
    "python-requests/2.32.3",
    "curl/8.5.0",
    "Mozilla/5.0 (compatible; Nmap Scripting Engine)",
]
BROWSER_AGENTS = [
    "Mozilla/5.0 (X11; Linux x86_64; rv:133.0) Gecko/20100101 Firefox/133.0",
    "Mozilla/5.0 (Macintosh; Intel Mac OS X 14_6) AppleWebKit/605.1.15 (KHTML, like Gecko) Safari/17.6",
    "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0",
    "Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 Mobile/15E148",
]


def random_ip(rng: random.Random, network: IPv4Network, *, exclude: set[str] | None = None) -> str:
    hosts = int(network.num_addresses) - 2
    for _ in range(1000):
        candidate = str(IPv4Address(int(network.network_address) + rng.randint(1, hosts)))
        if not exclude or candidate not in exclude:
            return candidate
    raise RuntimeError(f"no free address left in {network}")


def is_documentation_ip(value: str) -> bool:
    try:
        address = IPv4Address(value)
    except ValueError:
        return False
    return any(address in network for network in DOCUMENTATION_NETWORKS)
