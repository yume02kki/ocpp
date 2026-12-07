#!/usr/bin/env python3
"""Package the Chrome extension (Manifest V3) as dist/openshift-console-qol-<version>.zip.
Install unpacked from the repo folder for development, or upload the zip to the Chrome Web Store."""
import json, os, zipfile

HERE = os.path.dirname(os.path.abspath(__file__))
FILES = ["manifest.json", "content.js", "page.js", "page.css", "popup.html", "popup.js",
         "icons/icon16.png", "icons/icon32.png", "icons/icon48.png", "icons/icon128.png"]

def main():
    ver = json.load(open(os.path.join(HERE, "manifest.json")))["version"]
    os.makedirs(os.path.join(HERE, "dist"), exist_ok=True)
    out = os.path.join(HERE, "dist", f"openshift-console-qol-{ver}.zip")
    with zipfile.ZipFile(out, "w", zipfile.ZIP_DEFLATED) as z:
        for f in FILES:
            z.write(os.path.join(HERE, f), f)
    print(f"{os.path.relpath(out, HERE)}  {os.path.getsize(out)} bytes")

if __name__ == "__main__":
    main()
