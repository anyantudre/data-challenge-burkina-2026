"""French to Mooré machine translation on a local GPU (shared by the fiches, the UI strings and the
local service for the assistant).

The model repository is read from MOORE_MT_REPO and the token from HF_TOKEN, both set in the shell
(never written in the code). Runs in .venv-moore (transformers 5, torch with CUDA).

Numbers: the model sometimes rewrites digits as Mooré words, and sometimes wrongly. `traduire_protege`
swaps each number for a two-digit sentinel, checks that every sentinel comes back exactly once and
puts the original numbers back; a sentence whose sentinels do not come back is retried with another
sentinel set, then returned with `ok=False`.
"""

from __future__ import annotations

import os
import re
from dataclasses import dataclass

SRC_LANG = "fra_Latn"
TGT_LANG = "mos_Latn"
# Two-digit numbers the model copies as digits (checked on the fiche templates); several sets so a
# sentence can be retried.
SENTINELLES = [(37, 64, 41, 58), (52, 46, 71, 39), (64, 37, 58, 41), (41, 58, 37, 64)]
# Short place names the model copies unchanged, used the same way for proper names.
NOMS_SENTINELLES = [("Liptako", "Sirba", "Kaya"), ("Sirba", "Liptako", "Dori"), ("Kaya", "Dori", "Liptako")]
NOMBRE = re.compile(r"\d+(?:[.,]\d+)?")
MOORE_CHARS = set("ãẽĩõũɛɩʋƐƖƲ")


def repo() -> str:
    r = os.environ.get("MOORE_MT_REPO")
    if not r:
        raise SystemExit("MOORE_MT_REPO manque dans l'environnement du shell")
    return r


@dataclass
class Resultat:
    texte: str
    ok: bool
    essais: int


class Traducteur:
    def __init__(self, device: str | None = None, num_beams: int = 5, batch: int = 8):
        import torch
        from transformers import AutoModelForSeq2SeqLM, AutoTokenizer

        self.torch = torch
        self.device = device or ("cuda" if torch.cuda.is_available() else "cpu")
        token = os.environ.get("HF_TOKEN") or None
        # tokenizer_config.json defaults to mos -> fra: the source language must be given explicitly
        self.tok = AutoTokenizer.from_pretrained(repo(), src_lang=SRC_LANG, token=token)
        self.model = AutoModelForSeq2SeqLM.from_pretrained(repo(), dtype=torch.float32, token=token)
        self.model = self.model.to(self.device).eval()
        self.bos = self.tok.convert_tokens_to_ids(TGT_LANG)
        self.num_beams = num_beams
        self.batch = batch
        if self.device == "cuda":
            torch.cuda.reset_peak_memory_stats()

    def traduire(self, textes: list[str]) -> list[str]:
        """Plain translation, in batches."""
        out: list[str] = []
        for i in range(0, len(textes), self.batch):
            lot = textes[i:i + self.batch]
            enc = self.tok(lot, return_tensors="pt", padding=True, truncation=True, max_length=256).to(self.device)
            with self.torch.no_grad():
                gen = self.model.generate(
                    **enc, forced_bos_token_id=self.bos, num_beams=self.num_beams, no_repeat_ngram_size=3,
                    max_new_tokens=2 * enc["input_ids"].shape[1] + 16, use_cache=True,
                )
            out += [t.strip() for t in self.tok.batch_decode(gen, skip_special_tokens=True)]
        return out

    def memoire_max(self) -> float:
        """Peak GPU memory in GB since loading (0 on CPU)."""
        if self.device != "cuda":
            return 0.0
        return self.torch.cuda.max_memory_allocated() / 1e9

    def traduire_protege(self, textes: list[str]) -> list[Resultat]:
        """Translation with numbers replaced by sentinels and put back afterwards."""
        res: list[Resultat | None] = [None] * len(textes)
        todo = list(range(len(textes)))
        for essai, jeu in enumerate(SENTINELLES, start=1):
            if not todo:
                break
            srcs, maps = [], []
            for i in todo:
                src, m = proteger(textes[i], jeu)
                srcs.append(src)
                maps.append(m)
            outs = self.traduire(srcs)
            reste = []
            for i, o, m in zip(todo, outs, maps):
                back = restaurer(o, m)
                if back is None:
                    reste.append(i)
                    res[i] = Resultat(o, False, essai)
                else:
                    res[i] = Resultat(back, True, essai)
            todo = reste
        return [r for r in res if r is not None]


def proteger(texte: str, jeu: tuple[int, ...]) -> tuple[str, dict[str, str]]:
    """Replace each number by a sentinel of `jeu` (numbers beyond the set stay as they are)."""
    present = {int(n) for n in re.findall(r"\d+", texte)}
    libres = [s for s in jeu if s not in present]
    m: dict[str, str] = {}

    def sub(x: re.Match) -> str:
        if len(m) >= len(libres):
            return x.group(0)
        s = str(libres[len(m)])
        m[s] = x.group(0)
        return s

    return NOMBRE.sub(sub, texte), m


def restaurer(sortie: str, m: dict[str, str]) -> str | None:
    """Put the original numbers back; None when a sentinel is missing or repeated."""
    for s in m:
        if len(re.findall(rf"(?<![\d,.]){s}(?![\d,]|\.\d)", sortie)) != 1:
            return None
    if not m:
        return sortie
    pat = re.compile(r"(?<![\d,.])(" + "|".join(m) + r")(?![\d,]|\.\d)")
    return pat.sub(lambda x: m[x.group(1)], sortie)  # one pass: a restored number is never re-read


def a_du_moore(texte: str) -> bool:
    return any(c in MOORE_CHARS for c in texte)


def trigramme_repete(texte: str) -> bool:
    mots = re.findall(r"\w+", texte.lower())
    tri = [tuple(mots[i:i + 3]) for i in range(len(mots) - 2)]
    return len(tri) != len(set(tri))
