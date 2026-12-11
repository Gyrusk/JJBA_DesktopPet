"""One command from the raw downloads to a runnable Stand Pet.

    python -I tools/setup.py [--mugen "<Made In Mugen (publicar) folder>"] [--amarimono "<products-main folder>"]

Defaults expect the packs where they were unpacked next to this repo:
    Made In Mugen/Made In Mugen (publicar)/   (eddinebl's Made in MUGEN build)
    products-main/                            (amarimono's characters)

Steps: decode every SFF/SND/AIR into assets/library (PNG + WAV + JSON), convert loose PCX/FNT, index the
library, build the roster (pets.json), wire Stands for everyone (stands_auto.json), rebuild the roster
with them, pick stage backdrops (stages.json) and draw the app icon. Pure standard library.
"""
import os, sys, subprocess, time

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), ".."))
TOOLS = os.path.join(ROOT, "tools")

def arg(name, default):
    return os.path.abspath(sys.argv[sys.argv.index(name) + 1]) if name in sys.argv else default

def run(*cmd):
    t = time.time()
    print("\n>>", " ".join(os.path.basename(c) if c.endswith(".py") else c for c in cmd[2:]), flush=True)
    subprocess.run([sys.executable, "-I", *cmd[2:]], check=True, cwd=ROOT)
    print(f"   done in {time.time() - t:.0f}s", flush=True)

def main():
    mugen = arg("--mugen", os.path.join(ROOT, "Made In Mugen", "Made In Mugen (publicar)"))
    amari = arg("--amarimono", os.path.join(ROOT, "products-main"))
    lib = os.path.join(ROOT, "assets", "library")
    packs = [(mugen, os.path.join(lib, "made_in_mugen")), (amari, os.path.join(lib, "amarimono"))]
    missing = [p for p, _ in packs if not os.path.isdir(p)]
    if missing:
        sys.exit("Pack folder not found:\n  " + "\n  ".join(missing) + "\nPass --mugen / --amarimono with the right paths.")
    os.environ["STANDPET_MUGEN"], os.environ["STANDPET_AMARIMONO"] = mugen, amari
    py = lambda name: os.path.join(TOOLS, name)
    for src, dst in packs:
        run(sys.executable, "-I", py("extract_all.py"), src, dst)
    run(sys.executable, "-I", py("extract_leftovers.py"))
    run(sys.executable, "-I", py("library_index.py"))
    run(sys.executable, "-I", py("build_pets.py"))
    run(sys.executable, "-I", py("assign_stands.py"))
    run(sys.executable, "-I", py("build_pets.py"))
    run(sys.executable, "-I", py("build_stages.py"))
    run(sys.executable, "-I", py("build_icon.py"))
    print("\nReady. Now:  cd stand-pet  &&  npm install  &&  npm start")

if __name__ == "__main__":
    main()
