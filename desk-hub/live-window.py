"""Temporary loopback-only live capture of the fixture's own window."""
import json
import subprocess
import sys
import time
import tkinter as tk
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from threading import Thread

TITLE = "DeskHub Live Fixture"
HTML = Path(__file__).with_name("live-window.html")
RESULT = Path(sys.argv[1])
PORT = 8804

class Handler(BaseHTTPRequestHandler):
    def do_GET(self):
        if self.path == "/":
            self.send_response(200)
            self.send_header("Content-Type", "text/html; charset=utf-8")
            self.send_header("Cache-Control", "no-store")
            self.end_headers()
            self.wfile.write(HTML.read_bytes())
        elif self.path == "/clock":
            self.send_response(200)
            self.send_header("Cache-Control", "no-store")
            self.end_headers()
            self.wfile.write(json.dumps(time.time_ns() // 1_000_000).encode())
        elif self.path == "/stream":
            self.stream()
        else:
            self.send_error(404)

    def stream(self):
        self.send_response(200)
        self.send_header("Content-Type", "video/mp4")
        self.send_header("Cache-Control", "no-store")
        self.end_headers()
        command = [
            "ffmpeg", "-nostdin", "-v", "error", "-f", "gdigrab",
            "-draw_mouse", "0", "-framerate", "20", "-i", "title=" + TITLE,
            "-vf", "scale=640:360", "-t", "14", "-an", "-c:v", "libx264",
            "-preset", "ultrafast", "-tune", "zerolatency", "-profile:v", "baseline",
            "-level:v", "3.0", "-pix_fmt", "yuv420p", "-g", "10", "-threads", "2",
            "-movflags", "empty_moov+default_base_moof+frag_keyframe", "-f", "mp4", "pipe:1",
        ]
        with RESULT.with_suffix(".stderr.txt").open("wb") as errors:
            encoder = subprocess.Popen(command, stdout=subprocess.PIPE, stderr=errors,
                                       creationflags=subprocess.CREATE_NO_WINDOW)
            try:
                while chunk := encoder.stdout.read1(32768):
                    self.wfile.write(chunk)
                    self.wfile.flush()
            except (BrokenPipeError, ConnectionResetError):
                pass
            finally:
                encoder.stdout.close()
                if encoder.poll() is None:
                    encoder.terminate()
                encoder.wait(timeout=5)

    def do_POST(self):
        size = int(self.headers.get("Content-Length", 0))
        if self.path != "/result" or not 0 < size < 8000:
            self.send_error(400)
            return
        result = json.loads(self.rfile.read(size))
        with RESULT.open("a", encoding="utf-8") as report:
            report.write(json.dumps(result) + "\n")
        self.send_response(200)
        self.end_headers()

def main():
    window = tk.Tk()
    window.title(TITLE)
    window.geometry("640x360+70+90")
    window.resizable(False, False)
    canvas = tk.Canvas(window, bg="#172637", highlightthickness=0)
    canvas.pack(fill="both", expand=True)
    canvas.create_rectangle(20, 22, 38, 50, fill="red", width=0)
    bits = [canvas.create_rectangle(38+12*i, 22, 50+12*i, 50, width=0) for i in range(24)]
    marker = canvas.create_rectangle(40, 120, 110, 240, fill="#5bb1c9", width=0)
    clock_label = canvas.create_text(320, 302, fill="white", font=("Consolas", 26))
    def paint():
        epoch = time.time_ns() // 1_000_000
        for i, rect in enumerate(bits):
            canvas.itemconfigure(rect, fill="white" if epoch & (1 << (23-i)) else "black")
        x = 40 + (epoch // 10) % 450
        canvas.coords(marker, x, 120, x+75, 240)
        canvas.itemconfigure(clock_label, text=f"JANELA   {epoch % 1000000:06d}")
        window.after(50, paint)
    host = ThreadingHTTPServer(("127.0.0.1", PORT), Handler)
    Thread(target=host.serve_forever, daemon=True).start()
    paint()
    try:
        window.mainloop()
    finally:
        host.shutdown()
        host.server_close()

if __name__ == "__main__":
    main()
