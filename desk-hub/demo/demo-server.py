"""Desk Hub: servidor de DEMONSTRAÇÃO (só em 127.0.0.1). Serve a interface Alpha com dados INVENTADOS, sem agente, sem celular e sem conta nenhuma.
Serve para ver o painel no navegador e para gerar as imagens do repositório sem expor nada pessoal.

Uso:  python desk-hub/demo/demo-server.py [--port 8811]   e abra  http://127.0.0.1:8811/  (janela de 640x360 px, escala 2x = 1280x720)
Tudo aqui é fictício: jogos, músicas, manchetes, tarefas, compromissos e números."""
import argparse, calendar as calmod, json, math, sys, time
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import parse_qs, urlsplit

ROOT = Path(__file__).resolve().parents[2] / "android/app/src/main/assets/www/alpha"
START = time.time()
MIN = 60_000
OFFSET = 0.0   # segundos: --clock HH:MM faz o "agora" do painel ser essa hora de hoje (imagens mais bonitas)


def tnow():
    return time.time() + OFFSET


def now_ms():
    return int(tnow() * 1000)


def wave(period, lo, hi, phase=0.0):
    x = (math.sin((time.time() - START) / period * 2 * math.pi + phase) + 1) / 2
    return lo + (hi - lo) * x


GAMES = [  # tudo fictício
    ("1001", "Neon Drift", "#ff5fa2", "#5b2bd9", 61.4, 0),
    ("1002", "Skyforge Online", "#5fd0ff", "#1d4ed8", 48.9, 6 * 3600),
    ("1003", "Hollow Garden", "#7ee2a8", "#065f46", 12.3, 30 * 3600),
    ("1004", "Pocket Racer", "#ffd166", "#b45309", 3.8, 52 * 3600),
    ("1005", "Starlit Tactics", "#c4b5fd", "#4338ca", 27.5, 90 * 3600),
    ("1006", "Ember Keep", "#fb923c", "#7f1d1d", 38.2, 140 * 3600),
]


def cover_svg(game_id):
    for gid, name, c1, c2, *_ in GAMES:
        if gid == game_id:
            words = name.split()
            lines = "".join(f'<text x="300" y="{560 + i * 78}" text-anchor="middle" font-family="Sora,Segoe UI,Arial" font-weight="700" font-size="64" fill="#fff">{w}</text>' for i, w in enumerate(words))
            return (f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 600 900"><defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="{c1}"/><stop offset="1" stop-color="{c2}"/></linearGradient></defs>'
                    f'<rect width="600" height="900" fill="url(#g)"/><circle cx="430" cy="230" r="170" fill="#fff" fill-opacity=".14"/><circle cx="170" cy="360" r="90" fill="#000" fill-opacity=".18"/>{lines}</svg>')
    return None


def art_svg():
    return ('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 300 300"><defs><linearGradient id="a" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#2a6f97"/><stop offset=".6" stop-color="#4c3a8a"/><stop offset="1" stop-color="#c26a5a"/></linearGradient></defs>'
            '<rect width="300" height="300" fill="url(#a)"/><circle cx="210" cy="90" r="46" fill="#fff" fill-opacity=".25"/><path d="M0 230 Q75 170 150 215 T300 195 V300 H0Z" fill="#0b1120" fill-opacity=".55"/></svg>')


def weather():
    n = time.localtime(tnow())
    base = time.strftime("%Y-%m-%dT%H:00", n)
    t0 = time.mktime(time.struct_time((n.tm_year, n.tm_mon, n.tm_mday, 0, 0, 0, 0, 0, -1)))
    hours = [time.strftime("%Y-%m-%dT%H:00", time.localtime(t0 + i * 3600)) for i in range(168)]
    days = [time.strftime("%Y-%m-%d", time.localtime(t0 + i * 86400)) for i in range(7)]
    temps = [24 + 6 * math.sin((i % 24 - 9) / 24 * 2 * math.pi) for i in range(168)]
    return {"latitude": -23.55, "longitude": -46.63, "utc_offset_seconds": -10800, "timezone": "America/Sao_Paulo", "timezone_abbreviation": "-03",
            "current": {"time": base, "interval": 900, "temperature_2m": 26.4, "apparent_temperature": 27.9, "weather_code": 2, "is_day": 1 if 6 <= n.tm_hour < 18 else 0},
            "hourly": {"time": hours, "temperature_2m": [round(x, 1) for x in temps], "weather_code": [2 if (i // 6) % 3 else 61 for i in range(168)],
                       "precipitation_probability": [10 + (i * 7) % 40 for i in range(168)], "is_day": [1 if 6 <= i % 24 < 18 else 0 for i in range(168)]},
            "daily": {"time": days, "weather_code": [2, 3, 61, 80, 2, 1, 0], "temperature_2m_max": [29.1, 27.6, 25.3, 24.8, 28.0, 30.2, 31.0], "temperature_2m_min": [19.8, 19.1, 18.4, 17.9, 18.7, 20.1, 21.0],
                      "precipitation_probability_max": [20, 35, 70, 80, 25, 10, 5], "sunrise": [d + "T05:47" for d in days], "sunset": [d + "T18:12" for d in days],
                      "daylight_duration": [44700] * 7, "uv_index_max": [8.1, 6.4, 4.2, 3.9, 7.5, 9.0, 9.4]}}


def game_stats():
    hist = [round(wave(40, 96, 134, i / 5) + (i % 7) * 1.5, 1) for i in range(100)]
    return {"on": True, "front": True, "t": now_ms(), "err": None, "fps": round(wave(9, 104, 132)), "ft": round(wave(9, 7.4, 9.6), 1), "low1": 78, "low01": 64, "avg": 118, "max": 144, "min": 88,
            "api": "DX12", "hist": hist, "cpu": round(wave(30, 24, 41)), "ram": 14.2,
            "g": {"n": "Neon Drift", "exe": "NeonDrift", "store": "Steam", "appid": "1001", "img": None, "icon": None},
            "today": 7800, "week": [{"n": "Neon Drift", "sec": 21600}, {"n": "Skyforge Online", "sec": 9000}],
            "recent": [{"n": g[1], "start": now_ms() - g[5] * 1000, "sec": 3000 + i * 900, "avg": 96 + i * 4, "low1": 55 + i * 3, "img": None} for i, g in enumerate(GAMES[:4])],
            "last": {"n": "Neon Drift", "exe": "NeonDrift", "appid": "1001", "store": "Steam", "start": now_ms() - 3600000, "end": now_ms() - 60000, "sec": 3540, "avg": 118.4, "low1": 70.2, "img": None}}


HEADLINES_WORLD = [("Cúpula do clima fecha acordo para ampliar energia solar", "Jornal Exemplo"), ("Cidade inaugura a maior biblioteca pública do país", "Agência Demo"),
                   ("Cientistas medem o gelo marinho com satélites mais baratos", "Revista Teste"), ("Festival de cinema abre inscrições para curtas independentes", "Portal Amostra"),
                   ("Metrô terá linha noturna aos fins de semana", "Diário Fictício"), ("Pesquisa mostra aumento do uso de bicicletas nas capitais", "Notícias Demo")]
HEADLINES_AI = [("Nova ferramenta de código aberto resume reuniões em segundos", "Blog de IA Demo"), ("Modelos menores rodam no celular sem internet", "Revista Tech Teste"),
                ("Estudo compara assistentes de programação em tarefas reais", "Portal IA Exemplo"), ("Startup lança editor de vídeo guiado por texto", "Agência Demo"),
                ("Laboratório publica guia de uso responsável de IA", "Jornal Exemplo")]


def feeds():
    items = []
    for i, (t, s) in enumerate(HEADLINES_WORLD):
        items.append({"id": f"w{i}", "title": t, "source": s, "published": now_ms() - (20 + i * 35) * MIN, "category": "Mundo", "openable": True})
    for i, (t, s) in enumerate(HEADLINES_AI):
        items.append({"id": f"a{i}", "title": t, "source": s, "published": now_ms() - (40 + i * 50) * MIN, "category": "IA", "openable": True})
    return {"items": items, "updated": now_ms(), "errors": [], "canOpen": True}


def calendar():
    base = tnow() * 1000
    def ev(title, start_min, dur_min, loc="", color="#60a5fa", all_day=False):
        s = int(base + start_min * MIN)
        return {"title": title, "start": s, "end": s + dur_min * MIN, "allDay": all_day, "location": loc or None, "calendar": "Demo", "color": color}
    today = time.localtime(tnow())
    d0 = calmod.timegm((today.tm_year, today.tm_mon, today.tm_mday + 1, 0, 0, 0)) * 1000   # dia inteiro (UTC) de amanhã, como o agente entrega
    evs = [ev("Reunião de alinhamento", -10, 50, "Sala virtual", "#34d399"), ev("Almoço com o time", 150, 60, "Restaurante Demo", "#f59e0b"), ev("Revisão do projeto", 420, 45, "", "#60a5fa"),
           ev("Aula de violão", 1500, 60, "Estúdio Demo", "#c084fc"), ev("Entrega do relatório", 1700, 30, "", "#f472b6"), ev("Dentista", 2900, 45, "Clínica Demo", "#34d399")]
    evs.append({"title": "Aniversário da Ana (exemplo)", "start": d0, "end": d0 + 86400000, "allDay": True, "location": None, "calendar": "Demo", "color": "#f472b6"})
    return {"events": sorted(evs, key=lambda e: e["start"]), "updated": now_ms(), "errors": [], "sources": 1}


def notion():
    tasks = [("Revisar a proposta do cliente", False), ("Comprar café e filtros", False), ("Marcar o dentista", False), ("Atualizar o currículo", False), ("Pagar as contas do mês", False), ("Enviar o relatório semanal", True), ("Backup das fotos", True)]
    return {"connected": True, "tasks": [{"id": f"00000000-0000-4000-8000-{i:012d}", "title": t, "done": d} for i, (t, d) in enumerate(tasks)], "updated": now_ms(), "error": None}


def state():
    cpu = round(wave(23, 18, 42), 1)
    gpu = {"name": "GPU de demonstração", "util": round(wave(17, 38, 74)), "temp": round(wave(31, 55, 66)), "power": round(wave(19, 88, 132)), "powerLimit": 180, "vramUsed": 6400, "vramTotal": 12288,
           "fan": 41, "clock": 2610, "vendor": "demo", "source": "demo", "integrated": False, "hotSpot": None, "memTemp": None, "memClock": 13800, "sharedUsed": 0, "sharedTotal": 0,
           "powerPct": 60, "fanRpm": 1450, "tempMax": 83, "driver": "demo"}
    return {"update": None, "ts": now_ms(), "host": "PC-DEMO", "os": "windows", "cfgVersion": "1", "pushVersion": 1, "evSeq": 1, "events": [],
            "pc": {"cpu": cpu, "cpuTemp": None, "cpuName": "CPU de demonstração (8 núcleos)", "ramUsedGb": round(wave(40, 13.2, 15.4), 1), "ramTotalGb": 32.0, "gpu": gpu, "gpus": [gpu],
                   "netDownBps": round(wave(7, 1.2e6, 6.8e6)), "netUpBps": round(wave(11, 8e4, 6e5)), "disks": [{"name": "C:", "usedGb": 412, "totalGb": 931}, {"name": "D:", "usedGb": 1204, "totalGb": 1862}],
                   "uptimeSec": 86400 + int(time.time() - START), "cpuPower": None, "seq": 1, "runId": "demo"}, "media": None}


def media():
    dur = 214000
    pos = int((time.time() - START) * 1000) % dur
    return {"media": {"app": "YT Music", "title": "Aurora Boreal", "artist": "Banda de Demonstração", "album": "Noites de Verão", "playing": True, "posMs": pos, "durMs": dur, "artId": 1,
                      "canSeek": True, "estimated": False, "ageMs": 0}}


def controls():
    out = lambda i, n, v, d=False: {"id": f"out{i}", "name": n, "direction": "output", "default": d, "volume": v, "muted": False, "peak": 0, "channels": 2, "canControl": True, "channelVolumes": [v, v]}
    ses = lambda i, n, v, p=0.0: {"id": f"application:{n.lower()}", "name": n, "pid": 100 + i, "deviceId": "out2", "volume": v, "muted": False, "peak": p, "processName": n.lower(), "active": True}
    return {"platform": "windows", "audio": {"available": True, "error": None, "devices": [out(1, "Fones de ouvido (demo)", 42), out(2, "Alto-falantes (demo)", 78, True), out(3, "Monitor (demo)", 100)],
                                              "sessions": [ses(1, "Navegador", 100, 0.2), ses(2, "Discord", 100), ses(3, "Jogo", 64, 0.35)], "defaults": {"output:0": "out2", "output:1": "out2", "output:2": "out2"}},
            "media": [], "mediaError": None, "monitors": [], "powerPlans": [], "midi": [], "hardwareLoading": False, "actions": [],
            "shortcuts": [{"id": "calc", "name": "Calculadora", "kind": "app", "state": None, "available": True, "rev": None}]}


def quotas():
    lim = lambda label, pct, hours, window, sev="normal": {"label": label, "percent": pct, "resetsAt": now_ms() + int(hours * 3600 * 1000), "windowSec": window, "severity": sev, "resetDescription": None, "deltaPercent": None, "expectedPercent": None, "paceOnTrack": None}
    return {"providers": [{"id": "claude", "name": "Claude", "plan": "Plano de exemplo", "limits": [lim("Sessão de 5 horas", 38, 2.4, 18000), lim("Semanal", 52, 70, 604800)], "extra": None, "updatedAt": now_ms(), "error": None, "codex": None, "source": "demo"},
                          {"id": "codex", "name": "Codex", "plan": "Plano de exemplo", "limits": [lim("5 horas", 12, 3.9, 18000), lim("Semanal", 81, 40, 604800, "warning")], "extra": None, "updatedAt": now_ms(), "error": None, "codex": None, "source": "demo"}], "overview": None}


def work():
    s = lambda i, tool, name, proj, status: {"id": f"{tool}:demo{i}", "tool": tool, "name": name, "project": proj, "status": status, "waitingFor": None, "since": now_ms() - 240000, "startedAt": now_ms() - 3600000, "pid": 4000 + i,
                                              "model": None, "effort": None, "totalTokens": None, "inputTokens": None, "outputTokens": None, "cachedInputTokens": None, "reasoningTokens": None, "lastInputTokens": None, "contextWindow": None,
                                              "turnStartedAt": None, "outcome": None, "lastTool": None, "title": None}
    return {"sessions": [s(1, "claude", "App de exemplo", "app-exemplo", "busy"), s(2, "codex", "Site de demonstração", "site-demo", "idle"), s(3, "claude", "Scripts de apoio", "scripts", "waiting")],
            "github": {"user": None, "notifications": 0, "reviewRequests": [], "myPrs": [], "updatedAt": None, "error": None}}


def approvals():
    return {"items": [{"id": "demo1", "source": "Claude Code", "tool": "Bash", "description": "Executar: npm test", "detail": "npm test", "expiresAt": now_ms() + 90000}]}


def config():
    sc = lambda i, label, icon, color="#6b7280": {"id": i, "label": label, "icon": icon, "color": color, "iconSize": None, "toggle": False, "hold": False, "cycle": False, "iconRev": 1, "iconUpload": False}
    return {"version": "1", "config": {"weather": {"city": "São Paulo", "lat": -23.55, "lon": -46.63, "unit": "celsius", "model": ""},
                                        "pages": [{"id": "gaming", "widgets": [{"id": "steam-library", "type": "steam-library", "options": {"allowLaunch": False}}]}],
                                        "shortcuts": [sc("calc", "Calculadora", "deck"), sc("files", "Arquivos", "folder"), sc("term", "Terminal", "terminal"), sc("lock", "Bloquear", "lock"), sc("mute", "Silenciar", "mute"),
                                                      sc("shot", "Captura", "camera"), sc("mon", "Monitor", "monitor"), sc("music", "Música", "media")]}}


def library():
    return {"enabled": True, "found": True, "error": None, "running": "1001",
            "games": [{"id": g[0], "name": g[1], "lastPlayed": int(tnow()) - g[5], "sizeGb": g[4], "state": "ready", "progress": None, "cover": True, "icon": None, "other": False, "avgFps": None} for g in GAMES]}


def push():
    return {"version": 1, "items": {"game": {"data": game_stats(), "at": now_ms(), "expiresAt": None},
                                    "claude-news": {"data": {"updatedAt": now_ms(), "language": "pt", "world": [{"title": t, "source": s, "published": now_ms() - 3600000} for t, s in HEADLINES_WORLD[:3]],
                                                             "ia": [{"title": t, "source": s, "published": now_ms() - 7200000} for t, s in HEADLINES_AI[:3]]}, "at": now_ms(), "expiresAt": now_ms() + 86400000}}}


def ytm_state():
    return {"connected": True, "playing": True, "ad": False, "title": "Aurora Boreal", "artist": "Banda de Demonstração", "album": "Noites de Verão", "id": "demo", "secs": 214, "pos": 0, "thumb": "", "playlistId": "p1", "shuffle": False,
            "queue": {"at": now_ms(), "items": [], "mix": []}, "waiting": False}


def playlists():
    names = ["Foco profundo", "Treino", "Jantar tranquilo", "Estrada", "Clássicos de verão", "Instrumentais", "Noite de jogos", "Acústico"]
    return {"connected": True, "playlists": [{"id": f"p{i}", "title": n, "thumb": None} for i, n in enumerate(names)]}


ROUTES = {"/state": state, "/media": media, "/steam/library": library, "/push": push, "/controls/state": controls, "/controls/spotify/state": lambda: {"connected": False, "error": "demo"}, "/quotas": quotas, "/work": work,
          "/approvals": approvals, "/calendar": calendar, "/feeds": feeds, "/notion/tasks": notion, "/weather": weather, "/config": config, "/ytm/state": ytm_state, "/ytm/playlists": playlists,
          "/simpmusic/state": lambda: {"playlists": []}}
PUBLIC = {"/", "/index.html", "/app.js", "/icons.js", "/data.js", "/patch.js", "/quotes.js", "/visual.css", "/alpha-native.css", "/fonts/sora-latin.woff2"}


def make_handler(port):
    allowed = {f"127.0.0.1:{port}", f"localhost:{port}"}

    class Demo(SimpleHTTPRequestHandler):
        def log_message(self, *a):
            pass

        def _send(self, body, ctype, code=200):
            data = body if isinstance(body, bytes) else body.encode("utf-8")
            self.send_response(code)
            self.send_header("Content-Type", ctype)
            self.send_header("Content-Length", str(len(data)))
            self.send_header("Cache-Control", "no-store")
            self.end_headers()
            self.wfile.write(data)

        def do_HEAD(self):
            self.send_error(405)

        def do_POST(self):   # os botões "fazem de conta" no modo demonstração
            if self.headers.get("Host") not in allowed:
                return self.send_error(403)
            self._send(json.dumps({"ok": True}), "application/json")

        def do_GET(self):
            if self.headers.get("Host") not in allowed:
                return self.send_error(403)
            parts = urlsplit(self.path)
            path = parts.path
            if path in PUBLIC:
                return super().do_GET()
            if not path.startswith("/hub-api/"):
                return self.send_error(404)
            api = path[8:]
            if api == "/art":
                return self._send(art_svg(), "image/svg+xml")
            if api == "/steam/cover":
                svg = cover_svg(parse_qs(parts.query).get("id", [""])[0])
                return self._send(svg, "image/svg+xml") if svg else self.send_error(404)
            if api == "/demo-offset":
                return self._send(json.dumps({"offsetMs": int(OFFSET * 1000)}), "application/json")
            fn = ROUTES.get(api)
            if fn is None:
                return self._send("{}", "application/json", 404)
            self._send(json.dumps(fn(), ensure_ascii=False), "application/json")

    return Demo


if __name__ == "__main__":
    ap = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    ap.add_argument("--port", type=int, default=8811)
    ap.add_argument("--clock", default="", help="HH:MM: faz o relógio do painel mostrar essa hora de hoje (só para as imagens)")
    args = ap.parse_args()
    if args.port == 8765 or not 1024 <= args.port <= 65535:
        sys.exit(f"porta inválida ou do PhoneBox oficial: {args.port}")
    if args.clock:
        hh, mm = (int(x) for x in args.clock.split(":"))
        n = time.localtime()
        OFFSET = time.mktime((n.tm_year, n.tm_mon, n.tm_mday, hh, mm, 0, 0, 0, -1)) - time.time()
    with ThreadingHTTPServer(("127.0.0.1", args.port), partial(make_handler(args.port), directory=ROOT)) as server:
        print(f"Demonstração em http://127.0.0.1:{args.port}/  (dados inventados; Ctrl+C para sair)")
        server.serve_forever()
