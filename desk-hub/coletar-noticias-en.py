"""Coleta as manchetes mais novas de fontes internacionais (RSS públicos, em inglês) para o Claude escolher, TRADUZIR para o
português e enviar ao Desk Hub (enviar-noticias.ps1). Só lê: não envia nada para lugar nenhum e não mexe no agente.

Uso: python coletar-noticias-en.py [--saida noticias-originais.json] [--horas 48] [--por-fonte 3] [--total 10]
Saída: {"coletadoEm": ms, "feeds": [{"nome","categoria","itens","erro"}], "world": [...], "ia": [...]}, cada item
{"title","source","published" (ms ou null),"idioma":"en"}. Ordenado do mais novo para o mais antigo; no máximo --por-fonte por fonte."""
import argparse
import json
import re
import sys
import time
import xml.etree.ElementTree as ET
from datetime import datetime, timezone
from email.utils import parsedate_to_datetime
from urllib.request import Request, urlopen

FEEDS = {
    "world": [
        ("BBC News", "https://feeds.bbci.co.uk/news/world/rss.xml"),
        ("The Guardian", "https://www.theguardian.com/world/rss"),
        ("NPR", "https://feeds.npr.org/1004/rss.xml"),
        ("Al Jazeera", "https://www.aljazeera.com/xml/rss/all.xml"),
        ("DW", "https://rss.dw.com/rdf/rss-en-world"),
    ],
    "ia": [
        ("The Verge", "https://www.theverge.com/rss/ai-artificial-intelligence/index.xml"),
        ("Ars Technica", "https://arstechnica.com/ai/feed/"),
        ("TechCrunch", "https://techcrunch.com/category/artificial-intelligence/feed/"),
        ("MIT Technology Review", "https://www.technologyreview.com/topic/artificial-intelligence/feed"),
        ("OpenAI", "https://openai.com/news/rss.xml"),
        ("Google DeepMind", "https://deepmind.google/blog/rss.xml"),
    ],
}
MAX_BYTES = 4 * 1024 * 1024


def local(tag: str) -> str:
    return tag.rsplit("}", 1)[-1]


def parse_time(text):
    text = (text or "").strip()
    if not text:
        return None
    try:  # RFC 822 (RSS)
        moment = parsedate_to_datetime(text)
    except (TypeError, ValueError):
        try:  # ISO 8601 (Atom, RDF)
            moment = datetime.fromisoformat(text.replace("Z", "+00:00"))
        except ValueError:
            return None
    if moment.tzinfo is None:
        moment = moment.replace(tzinfo=timezone.utc)
    return int(moment.timestamp() * 1000)


def read_feed(url: str):
    request = Request(url, headers={"User-Agent": "PhoneBox/1.0", "Accept": "application/rss+xml, application/atom+xml, application/xml, text/xml, */*"})
    chunks, size = [], 0
    with urlopen(request, timeout=15) as response:
        while chunk := response.read(65536):  # read(n) pode devolver menos que n (resposta em pedaços): lê até o fim
            size += len(chunk)
            if size > MAX_BYTES:
                raise ValueError("feed maior que 4 MB")
            chunks.append(chunk)
    body = b"".join(chunks)
    if b"<!ENTITY" in body:  # declarações de entidade não são necessárias em RSS e são o vetor de ataque do XML
        raise ValueError("feed com declaração de entidade recusado")
    items = []
    for element in ET.fromstring(body).iter():
        if local(element.tag) not in ("item", "entry"):
            continue
        title, dates = None, {}
        for child in element:
            name = local(child.tag)
            if name == "title" and title is None:
                title = re.sub(r"\s+", " ", child.text or "").strip()
            elif name in ("pubDate", "published", "date", "updated") and name not in dates:
                dates[name] = child.text
        when = next((parse_time(dates[name]) for name in ("pubDate", "published", "date", "updated") if name in dates and parse_time(dates[name])), None)
        if title:
            items.append((title, when))
    return items


def main():
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    parser.add_argument("--saida", default="noticias-originais.json")
    parser.add_argument("--horas", type=int, default=48, help="ignora matérias mais velhas que isto")
    parser.add_argument("--por-fonte", type=int, default=3)
    parser.add_argument("--total", type=int, default=10, help="máximo por categoria")
    args = parser.parse_args()
    sys.stdout.reconfigure(encoding="utf-8")
    now = int(time.time() * 1000)
    report = []
    result = {"coletadoEm": now, "feeds": report}
    for category, feeds in FEEDS.items():
        pool = []
        for name, url in feeds:
            try:
                items = [(title, when) for title, when in read_feed(url) if when is not None and now - when <= args.horas * 3600000]
                items.sort(key=lambda pair: -pair[1])
                pool += [{"title": title, "source": name, "published": when, "idioma": "en"} for title, when in items[: args.por_fonte]]
                report.append({"nome": name, "categoria": category, "itens": len(items), "erro": None})
            except Exception as error:  # uma fonte fora do ar não derruba as outras
                report.append({"nome": name, "categoria": category, "itens": 0, "erro": f"{type(error).__name__}: {error}"})
        pool.sort(key=lambda item: -item["published"])
        result[category] = pool[: args.total]
    with open(args.saida, "w", encoding="utf-8") as file:
        json.dump(result, file, ensure_ascii=False, indent=2)
    for line in report:
        print(f"{line['categoria']:5} {line['nome']:22} {line['itens']:3} itens {line['erro'] or ''}")
    print(f"gravado: {args.saida} ({len(result['world'])} world, {len(result['ia'])} ia)")
    return 0


if __name__ == "__main__":
    sys.exit(main())
