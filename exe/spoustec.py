"""Spouštěč aplikace Potřebná vybavenost pro samostatný .exe.

Aplikace je webová stránka. Exe v sobě nese její soubory, pustí je přes malý
místní server (jen na tomto počítači) a otevře je ve výchozím prohlížeči.
Pevný port drží uložené projekty v prohlížeči mezi spuštěními.
"""
import functools
import http.server
import os
import sys
import webbrowser

PORT = 8765
ROOT = getattr(sys, "_MEIPASS", os.path.dirname(os.path.abspath(__file__)))
APP = os.path.join(ROOT, "app")


class Handler(http.server.SimpleHTTPRequestHandler):
    # Windows někdy hlásí pro .js špatný typ, proto napevno.
    extensions_map = {
        **http.server.SimpleHTTPRequestHandler.extensions_map,
        ".js": "text/javascript", ".css": "text/css", ".html": "text/html",
        ".json": "application/json", ".svg": "image/svg+xml", ".pdf": "application/pdf",
        ".xlsx": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    }

    def log_message(self, *args):
        pass


def start_server():
    handler = functools.partial(Handler, directory=APP)
    try:
        return http.server.ThreadingHTTPServer(("127.0.0.1", PORT), handler)
    except OSError:
        # Port je obsazený, třeba už běží jiné okno aplikace: vezme se volný.
        return http.server.ThreadingHTTPServer(("127.0.0.1", 0), handler)


def main():
    server = start_server()
    url = f"http://127.0.0.1:{server.server_address[1]}/index.html"
    print("Potřebná vybavenost běží na", url)
    print("Aplikace se otevřela v prohlížeči. Zavřením tohoto okna ji ukončíte.")
    webbrowser.open(url)
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        pass


if __name__ == "__main__":
    main()
