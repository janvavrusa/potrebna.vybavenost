"""Tisk mapy: výřez, měřítko a soubory PDF, ZIP a PNG.

Spouští skutečný kód map-print.js; vyžaduje Node.js.
"""
import io
import json
import re
import shutil
import struct
import subprocess
import unittest
import zipfile
import zlib
from pathlib import Path

PROTOTYPE = Path(__file__).resolve().parents[1]
SOURCE = (PROTOTYPE / "map-print.js").read_text(encoding="utf-8")

# Nejmenší náhrada mapy: kód potřebuje jen projekci a plátno na měření textu.
STUBS = """
const R = 256 / (2 * Math.PI);
const L = {latLng:(lat, lng) => ({lat, lng}), point:(x, y) => ({x, y}), CRS:{EPSG3857:{
  latLngToPoint:({lat, lng}) => ({x:(lng + 180) / 360 * 256,
    y:128 - R * Math.log(Math.tan(Math.PI / 4 + lat * Math.PI / 360))}),
  pointToLatLng:({x, y}) => ({lng:x / 256 * 360 - 180,
    lat:(2 * Math.atan(Math.exp((128 - y) / R)) - Math.PI / 2) * 180 / Math.PI})}}};
const bounds = {getNorth:() => 49.21, getSouth:() => 49.20, getWest:() => 16.50, getEast:() => 16.53};
const window = {inventoryMap:{getBounds:() => bounds}, mapSourceVisibility:{}};
const document = {createElement:() => ({getContext:() => ({measureText:text => ({width:text.length * 5})})}),
  documentElement:{dataset:{}}};
const selectedPopulationAreas = () => ({includes:[[[49.20, 16.50], [49.21, 16.50], [49.21, 16.53]]], excludes:[]});
"""


@unittest.skipUnless(shutil.which("node"), "Node.js není nainstalovaný.")
class MapPrintTests(unittest.TestCase):
    def run_js(self, expression: str):
        # Okno tisku potřebuje skutečný prohlížeč, testuje se jen část nad ním.
        logic, _ = SOURCE.split("  /* ---- Okno tisku ---- */")
        script = f"{STUBS}{logic}\n  (async () => console.log(JSON.stringify(await ({expression}))))();\n}})();"
        result = subprocess.run(["node", "-"], input=script, capture_output=True,
                                text=True, encoding="utf-8", check=False)
        self.assertEqual(result.returncode, 0, result.stderr)
        return json.loads(result.stdout)

    def test_every_layer_has_its_own_icon(self):
        ids = set(re.findall(r'^    \{id:"(\w+)", name:', SOURCE, re.M))
        block = SOURCE[SOURCE.index("const MENU_LAYERS"):SOURCE.index("const layerIcon")]
        self.assertGreater(len(ids), 10)
        self.assertEqual([name for name in sorted(ids) if not re.search(rf"\b{name}:['\"]", block)], [])

    def test_page_holds_the_whole_area_and_turns_with_it(self):
        area, view = self.run_js("(() => { const box = areaBox(), view = viewFor(box);"
                                 " return [box, [view.x, view.y, view.w, view.h, view.content.w, view.content.h]]; })()")
        x, y, w, h, width, height = view
        self.assertGreater(width, height)
        self.assertAlmostEqual(w / h, width / height, places=6)
        self.assertLessEqual(x, area["x"] + 1e-9)
        self.assertLessEqual(y, area["y"] + 1e-9)
        self.assertGreaterEqual(x + w, area["x"] + area["w"] - 1e-9)
        self.assertGreaterEqual(y + h, area["y"] + area["h"] - 1e-9)

    def test_fixed_scale_is_exact_on_paper(self):
        for scale in (1000, 5000, 25000):
            self.assertAlmostEqual(self.run_js(
                f"(options.scale = {scale}, scaleDenominator(viewFor(areaBox())))"), scale, places=3)

    def test_pdf_keeps_layers_and_czech_letters(self):
        codes = self.run_js("""(async () => {
          const pdf = new PdfPainter({w:281, h:194, margin:8});
          for (const name of ["Budovy", "Zeleň"]) {
            pdf.beginLayer(name);
            pdf.shape([[[0, 0], [10, 0], [10, 10]]], {fill:"#ffffff", stroke:"#111111"});
            pdf.text("Měřítko ČÚZK", 5, 5, 8, "#111111");
            pdf.endLayer();
          }
          return [...new Uint8Array(await (await pdf.finish()).arrayBuffer())]; })()""")
        data = bytes(codes)
        self.assertTrue(data.startswith(b"%PDF-1.6"))
        self.assertEqual(data.count(b"/Type /OCG /Name"), 2)
        self.assertIn("Zeleň".encode("utf-16-be").hex().encode(), data.lower())
        self.assertIn(b"/ccaron", data)
        start = int(re.search(rb"startxref\n(\d+)", data).group(1))
        offsets = [int(row) for row in re.findall(rb"(\d{10}) 00000 n", data[start:])]
        for index, offset in enumerate(offsets, 1):
            self.assertTrue(data[offset:].startswith(b"%d 0 obj" % index), index)
        content = zlib.decompress(re.search(rb"<< /Filter /FlateDecode /Length \d+ >>\nstream\n(.*?)\nendstream",
                                            data, re.S).group(1))
        self.assertEqual(content.count(b"BDC"), content.count(b"EMC"))
        self.assertEqual(len(re.findall(rb"(?m)^q\b|(?<=\s)q(?=\s)", content)), len(re.findall(rb"\bQ\b", content)))

    def test_layers_are_saved_as_a_valid_zip(self):
        codes = self.run_js("""(async () => [...new Uint8Array(await zip([
          {name:"01-mapa.png", bytes:bytesOf("první".normalize("NFD").replace(/[^a-z]/g, ""))},
          {name:"02-zeleň.png", bytes:bytesOf("druha")}]).arrayBuffer())])()""")
        with zipfile.ZipFile(io.BytesIO(bytes(codes))) as archive:
            self.assertIsNone(archive.testzip())
            self.assertEqual(archive.namelist(), ["01-mapa.png", "02-zeleň.png"])
            self.assertEqual(archive.read("02-zeleň.png"), b"druha")

    def test_image_carries_its_print_resolution(self):
        header = [0] * 33
        chunk = bytes(self.run_js(f"(options.dpi = 300, [...withDensity(Uint8Array.from({header}), 'image/png')])"))[33:]
        self.assertEqual(struct.unpack(">I4sIIB", chunk[:17]), (9, b"pHYs", 11811, 11811, 1))
        self.assertEqual(struct.unpack(">I", chunk[17:21])[0], zlib.crc32(chunk[4:17]))


if __name__ == "__main__":
    unittest.main()
