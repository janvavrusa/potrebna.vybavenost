/*
 * Uloží hotové analýzy území pro hlavní aplikaci:
 *   default-area.js    výchozí území (Kamechy), načte se při prvním otevření
 *   sample-places.js   vzorová místa z tlačítka „Vzorová místa“
 * Data vznikají stejně jako po stisku tlačítka „Propíš do aplikace“, skript jen mapu
 * otevře, nastaví hranici a výsledek zapíše. Texty a nastavení míst jsou v sample-places-ui.js.
 *
 * Spuštění po změně mapy nebo dat:  node build_default_area.js
 * Potřebuje Node 22+ a Google Chrome (jinou cestu zadejte v proměnné CHROME).
 */
"use strict";
const { spawn } = require("node:child_process");
const fs = require("node:fs");
const http = require("node:http");
const os = require("node:os");
const path = require("node:path");

const ROOT = path.join(__dirname, "..");
const CHROME = process.env.CHROME || "C:/Program Files/Google/Chrome/Application/chrome.exe";
const TYPES = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".json": "application/json" };
/** Vzorová místa podle názvu obce nebo městské části v RÚIAN. Kamechy mají vlastní hranici v mapě. */
const SAMPLES = [["center", "Brno-střed"], ["town", "Šlapanice"], ["village", "Rozdrojovice"], ["limits", "Modřice"]];
const wait = (time) => new Promise((resolve) => { setTimeout(resolve, time); });

function serve() {
  const server = http.createServer((request, response) => {
    const file = path.join(ROOT, decodeURIComponent(new URL(request.url, "http://localhost").pathname));
    fs.readFile(file, (error, body) => {
      response.writeHead(error ? 404 : 200, { "content-type": TYPES[path.extname(file)] || "application/octet-stream" });
      response.end(error ? undefined : body);
    });
  });
  return new Promise((resolve) => { server.listen(0, "127.0.0.1", () => resolve(server)); });
}

async function connect(profile) {
  const portFile = path.join(profile, "DevToolsActivePort");
  for (let attempt = 0; attempt < 100 && !fs.existsSync(portFile); attempt += 1) await wait(200);
  const port = fs.readFileSync(portFile, "utf8").split("\n")[0];
  const pages = await (await fetch(`http://127.0.0.1:${port}/json`)).json();
  const socket = new WebSocket(pages.find(({ type }) => type === "page").webSocketDebuggerUrl);
  await new Promise((resolve) => { socket.onopen = resolve; });
  const waiting = new Map();
  let lastId = 0;
  socket.onmessage = ({ data }) => {
    const message = JSON.parse(data);
    waiting.get(message.id)?.(message);
    waiting.delete(message.id);
  };
  return (method, params = {}) => new Promise((resolve) => {
    lastId += 1;
    waiting.set(lastId, resolve);
    socket.send(JSON.stringify({ id: lastId, method, params }));
  });
}

async function main() {
  const server = await serve();
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), "default-area-"));
  const chrome = spawn(CHROME, ["--headless=new", "--remote-debugging-port=0", `--user-data-dir=${profile}`,
    "--no-first-run", "--window-size=1500,1000", "about:blank"], { stdio: "ignore" });
  try {
    const send = await connect(profile);
    const evaluate = async (expression) => {
      const { result } = await send("Runtime.evaluate", { expression, awaitPromise: true, returnByValue: true });
      if (result.exceptionDetails) throw new Error(result.exceptionDetails.exception?.description);
      return result.result.value;
    };
    await send("Page.navigate", {
      url: `http://127.0.0.1:${server.address().port}/oblastni-kapacity-prototype/export-map.html` });
    const isReady = `Boolean(window.inventoryMap && !window.inventoryRefreshInProgress && !window.technicalDataPending
      && document.querySelector("[data-inventory-push]") && !document.querySelector(".map-source-status.orange"))`;
    const capture = async () => {
      let calm = 0;
      for (let attempt = 0; attempt < 360 && calm < 8; attempt += 1) {
        await wait(500);
        calm = await evaluate(isReady) ? calm + 1 : 0;
      }
      if (calm < 8) throw new Error("Mapa nedokončila načítání.");
      const failed = await evaluate('document.querySelectorAll(".map-source-status.red").length');
      if (failed) throw new Error(`Nenačetlo se ${failed} zdrojů, snímek by byl neúplný.`);
      const payload = await evaluate(`new Promise((resolve) => {
        window.addEventListener("inventory-capacity-push", ({detail}) => resolve(detail), {once:true});
        document.querySelector("[data-inventory-push]").click();
      })`);
      if (!payload?.rows?.length || !(payload.territory?.residents > 0)) throw new Error("Analýza je prázdná.");
      const boundary = await evaluate("window.inventoryEditableBoundary.map((point) => point.map((value) => Math.round(value * 1e6) / 1e6))");
      console.log(`${payload.territory.place}: ${payload.rows.length} položek, ${payload.territory.residents} obyvatel.`);
      return { created: new Date().toISOString().slice(0, 10), boundary, ...payload };
    };
    const save = (file, name, data) => fs.writeFileSync(path.join(__dirname, file),
      `/* Vytváří build_default_area.js, ručně neupravovat. */\nwindow.${name} = ${JSON.stringify(data)};\n`);
    save("default-area.js", "DEFAULT_AREA", { name: "Kamechy", ...await capture() });
    const samples = {};
    for (const [key, name] of SAMPLES) {
      await evaluate(`(() => {
        const area = window.administrativeAreas.find((candidate) => candidate.name === ${JSON.stringify(name)});
        window.showInventoryTerritory(area.ring, area.name);
      })()`);
      await wait(1500);
      samples[key] = { name, ...await capture() };
    }
    save("sample-places.js", "SAMPLE_PLACES", samples);
  } finally {
    chrome.kill();
    server.close();
    await wait(800);
    fs.rmSync(profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 400 });
  }
}

main().then(() => process.exit(0), (error) => { console.error(error.message); process.exit(1); });
