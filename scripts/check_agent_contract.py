"""Check that the assistant contract is the same on both sides and that its docs are current.

    python scripts/check_agent_contract.py           # check, exit 1 on any difference
    python scripts/check_agent_contract.py --write   # regenerate the generated parts of the docs

Compared: enums (const arrays), LIMITS, CONTRACT_VERSION and the field names of every model,
between api/agent/schemas.py (source of truth) and web/src/lib/agentTypes.ts. The example
stream and the request of docs/agent-contract-cases.json are validated against the models.
"""

from __future__ import annotations

import json
import re
import sys
from pathlib import Path
from typing import Any, get_args

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))

from api.agent import schemas as S  # noqa: E402

TS_FILE = ROOT / "web" / "src" / "lib" / "agentTypes.ts"
DOC_FILE = ROOT / "docs" / "agent-contract.md"
CASES_FILE = ROOT / "docs" / "agent-contract-cases.json"


# ---------- TypeScript side ----------


def _strip_comments(src: str) -> str:
    src = re.sub(r"/\*.*?\*/", "", src, flags=re.S)
    return re.sub(r"(?m)^\s*//.*$", "", src)


def ts_enums(src: str) -> dict[str, list[str]]:
    out = {}
    for m in re.finditer(r"export const (\w+) = \[(.*?)\] as const;", src, flags=re.S):
        out[m.group(1)] = re.findall(r'"([^"]*)"', m.group(2))
    return out


def ts_limits(src: str) -> dict[str, int]:
    m = re.search(r"export const LIMITS = \{(.*?)\} as const;", src, flags=re.S)
    return {k: int(v) for k, v in re.findall(r"(\w+):\s*(\d+)", m.group(1))} if m else {}


def ts_version(src: str) -> str | None:
    m = re.search(r'export const CONTRACT_VERSION = "([^"]+)"', src)
    return m.group(1) if m else None


def ts_interfaces(src: str) -> dict[str, set[str]]:
    raw: dict[str, tuple[list[str], set[str]]] = {}
    for m in re.finditer(r"export interface (\w+)(?: extends ([\w, ]+))? \{(.*?)\n\}", src, flags=re.S):
        bases = [b.strip() for b in (m.group(2) or "").split(",") if b.strip()]
        fields = set(re.findall(r"(?m)^\s+(\w+)\??:", m.group(3)))
        raw[m.group(1)] = (bases, fields)

    def resolve(name: str) -> set[str]:
        bases, fields = raw[name]
        out = set(fields)
        for b in bases:
            out |= resolve(b) if b in raw else set()
        return out

    return {name: resolve(name) for name in raw}


# ---------- comparison ----------


def compare() -> list[str]:
    src = _strip_comments(TS_FILE.read_text(encoding="utf-8"))
    problems: list[str] = []

    if ts_version(src) != S.CONTRACT_VERSION:
        problems.append(f"CONTRACT_VERSION : TS {ts_version(src)} != Python {S.CONTRACT_VERSION}")

    if ts_limits(src) != S.LIMITS:
        problems.append(f"LIMITS : TS {ts_limits(src)} != Python {S.LIMITS}")

    enums = ts_enums(src)
    for name, lit in S.ENUMS.items():
        py = list(get_args(lit))
        if name not in enums:
            problems.append(f"enum {name} absent de agentTypes.ts")
        elif enums[name] != py:
            problems.append(f"enum {name} : TS {enums[name]} != Python {py}")

    interfaces = ts_interfaces(src)
    for model in S.MODELS:
        name = model.__name__
        py_fields = set(model.model_fields)
        if name not in interfaces:
            problems.append(f"interface {name} absente de agentTypes.ts")
            continue
        ts_fields = interfaces[name]
        if ts_fields != py_fields:
            problems.append(
                f"{name} : en trop côté TS {sorted(ts_fields - py_fields)}, "
                f"manquants côté TS {sorted(py_fields - ts_fields)}"
            )

    # Tool registries cover every tool name, and only those.
    tools = set(get_args(S.ToolName))
    for reg_name, reg in [("TOOL_ARGS", S.TOOL_ARGS), ("TOOL_KIND", S.TOOL_KIND), ("TOOL_LABELS_FR", S.TOOL_LABELS_FR)]:
        if set(reg) != tools:
            problems.append(f"{reg_name} ne couvre pas exactement ToolName")
    if set(S.UI_TOOL_ACTION.values()) != set(get_args(S.UiActionType)):
        problems.append("UI_TOOL_ACTION ne couvre pas exactement UiActionType")
    events = {m.model_fields["event"].default for m in S.MODELS if "event" in m.model_fields}
    if events != set(get_args(S.EventName)):
        problems.append("les modèles Ev* ne couvrent pas exactement EventName")
    if set(S.ERROR_MESSAGES_FR) != set(get_args(S.ErrorCode)):
        problems.append("ERROR_MESSAGES_FR ne couvre pas exactement ErrorCode")

    problems += check_cases()

    expected = render_docs(DOC_FILE.read_text(encoding="utf-8"))
    if expected != DOC_FILE.read_text(encoding="utf-8"):
        problems.append("docs/agent-contract.md n'est pas à jour : lancer avec --write")
    return problems


def check_cases() -> list[str]:
    problems = []
    cases = json.loads(CASES_FILE.read_text(encoding="utf-8"))
    if cases.get("version") != S.CONTRACT_VERSION:
        problems.append("agent-contract-cases.json : version différente du contrat")
    flux = cases["exemple_flux"]
    try:
        S.ChatRequest.model_validate(flux["requete"])
    except Exception as e:  # noqa: BLE001
        problems.append(f"exemple de requête invalide : {e}")
    for key in ("evenements", "erreur"):
        for i, ev in enumerate(flux[key]):
            try:
                S.AGENT_EVENT_ADAPTER.validate_python(ev)
            except Exception as e:  # noqa: BLE001
                problems.append(f"exemple {key}[{i}] invalide : {e}")
    for case in cases["screen"]["cas"]:
        try:
            S.FilterSpec.model_validate(case["filtre"])
        except Exception as e:  # noqa: BLE001
            problems.append(f"cas de filtre « {case['nom']} » invalide : {e}")
    return problems


# ---------- generated parts of the docs ----------


def _fields(model: Any) -> str:
    parts = []
    for name, f in model.model_fields.items():
        parts.append(f"`{name}`" if f.is_required() else f"`{name}?`")
    return ", ".join(parts)


def _gen_tools() -> str:
    lines = ["| Outil | Nature | Libellé de la trace | Arguments (`?` : facultatif) |", "|---|---|---|---|"]
    for name, model in S.TOOL_ARGS.items():
        lines.append(f"| `{name}` | {S.TOOL_KIND[name]} | {S.TOOL_LABELS_FR[name]} | {_fields(model)} |")
    return "\n".join(lines)


def _gen_enums() -> str:
    lines = ["| Nom (TS) | Valeurs |", "|---|---|"]
    for name, lit in S.ENUMS.items():
        lines.append(f"| `{name}` | " + ", ".join(f"`{v}`" for v in get_args(lit)) + " |")
    lines += ["", "| Limite | Valeur |", "|---|---|"]
    lines += [f"| `{k}` | {v} |" for k, v in S.LIMITS.items()]
    return "\n".join(lines)


def _gen_events() -> str:
    lines = ["| Événement | Champs |", "|---|---|"]
    for m in S.MODELS:
        if "event" in m.model_fields:
            ev = m.model_fields["event"].default
            lines.append(f"| `{ev}` | {_fields(m).replace('`event?`, ', '')} |")
    return "\n".join(lines)


def _gen_example() -> str:
    flux = json.loads(CASES_FILE.read_text(encoding="utf-8"))["exemple_flux"]
    body = json.dumps(flux["requete"], ensure_ascii=False, indent=2)
    frames = "".join(S.sse(S.AGENT_EVENT_ADAPTER.validate_python(ev)) for ev in flux["evenements"])
    err = "".join(S.sse(S.AGENT_EVENT_ADAPTER.validate_python(ev)) for ev in flux["erreur"])
    return (
        "Requête `POST /agent/chat` :\n\n```json\n" + body + "\n```\n\n"
        "Réponse (`text/event-stream`), un commentaire `: ping` peut s'intercaler toutes les 15 s :\n\n"
        "```text\n" + frames.rstrip("\n") + "\n```\n\n"
        "Flux en erreur (quota atteint) :\n\n```text\n" + err.rstrip("\n") + "\n```"
    )


def _gen_schema() -> str:
    # One line per schema (valid JSON overall): short to read in a diff.
    schemas = S.json_schemas()
    tools = schemas.pop("tools")
    flat = {**schemas, **{f"tool:{k}": v for k, v in tools.items()}}
    compact = {"ensure_ascii": False, "separators": (",", ":")}
    dump = "{\n" + ",\n".join(f"  {json.dumps(k)}: {json.dumps(v, **compact)}" for k, v in flat.items()) + "\n}"
    return "<details>\n<summary>JSON Schema complet (généré)</summary>\n\n```json\n" + dump + "\n```\n\n</details>"


GENERATORS = {"outils": _gen_tools, "enums": _gen_enums, "evenements": _gen_events,
              "exemple": _gen_example, "schema": _gen_schema}


NBSP = chr(0xA0)
NBSP_ESCAPE = "\\" + "u00a0"  # the docs carry no invisible character: JSON escape instead


def render_docs(text: str) -> str:
    for name, gen in GENERATORS.items():
        start, end = f"<!-- debut:{name} -->", f"<!-- fin:{name} -->"
        pattern = re.compile(re.escape(start) + r".*?" + re.escape(end), flags=re.S)
        if not pattern.search(text):
            raise SystemExit(f"marqueurs {start} / {end} absents de {DOC_FILE.name}")
        block = gen().replace(NBSP, NBSP_ESCAPE)
        text = pattern.sub(lambda _m, b=block: f"{start}\n{b}\n{end}", text)
    return text


def main(argv: list[str]) -> int:
    if "--write" in argv:
        text = render_docs(DOC_FILE.read_text(encoding="utf-8"))
        DOC_FILE.write_text(text, encoding="utf-8", newline="\n")
        print(f"{DOC_FILE.relative_to(ROOT)} régénéré")
    problems = compare()
    for p in problems:
        print("ECART", p)
    if not problems:
        print("contrat cohérent : schemas.py, agentTypes.ts, docs et cas d'exemple")
    return 1 if problems else 0


if __name__ == "__main__":
    raise SystemExit(main(sys.argv[1:]))
