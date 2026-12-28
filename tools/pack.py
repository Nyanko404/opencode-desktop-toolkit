"""把 plugins 打包成可直接安裝的壓縮檔。用法: python -I tools/pack.py --out dist"""
import argparse, fnmatch, hashlib, json, re, shutil, sys, zipfile
from pathlib import Path

NAME = "opencode-desktop-toolkit"
CONFIG = ["main-model", "usageboard", "workbench", "handy-tools", "project-sessions", "workbench-open-project"]
LOCAL = ["agent-parity", "project-tools"]
BANNED = ["auth", "service.json", ".env", "token", "credential"]
TEXT = {".ts", ".tsx", ".js", ".mjs", ".cjs", ".json", ".jsonc", ".py", ".toml", ".md", ".txt", ".svg", ".css", ".html", ".ps1", ".cmd", ".yml", ".yaml"}
SCAN = [
    ("個人路徑", re.compile(r"(?i)[A-Z]:[\\/]+Users[\\/]+\w")),
    ("email", re.compile(r"[A-Za-z0-9._%+-]+@[A-Za-z0-9-]+(\.[A-Za-z0-9-]+)*\.[A-Za-z]{2,}")),
    ("疑似金鑰", re.compile(r"\bsk-[A-Za-z0-9_-]{16,}|\bgh[pousr]_[A-Za-z0-9]{20,}|\bgithub_pat_\w{20,}|\bAIza[A-Za-z0-9_-]{30,}|Bearer\s+[A-Za-z0-9._~+/=-]{20,}")),
]
REPO = "https://github.com/Nyanko404/opencode-desktop-toolkit"
HERE = Path(__file__).resolve().parent

def skip(name):
    n = name.lower()
    return (n in ("__pycache__", "node_modules", ".git") or any(fnmatch.fnmatch(n, p) for p in ("*.pyc", "*.bak", "*.log"))
            or any(b in n for b in BANNED))

def copy_tree(src, dst, excluded):
    for p in sorted(src.iterdir()):
        if skip(p.name) or p.is_symlink() or p.is_junction():
            excluded.append(str(p))
        elif p.is_dir():
            copy_tree(p, dst / p.name, excluded)
        else:
            dst.mkdir(parents=True, exist_ok=True)
            shutil.copyfile(p, dst / p.name)

def scan(pkg):
    hits = []
    for p in sorted(pkg.rglob("*")):
        if p.is_file() and (p.suffix.lower() in TEXT or not p.suffix):
            text = p.read_bytes().decode("utf-8", "replace")
            for i, line in enumerate(text.splitlines(), 1):
                hits += [f"{p.relative_to(pkg).as_posix()}:{i} {kind}" for kind, rx in SCAN if rx.search(line)]
    return hits

def main():
    sys.stdout.reconfigure(encoding="utf-8"); sys.stderr.reconfigure(encoding="utf-8")
    ap = argparse.ArgumentParser()
    ap.add_argument("--out", required=True)
    ap.add_argument("--plugins", default=str(HERE.parent / "plugins"))
    ap.add_argument("--allow-missing", action="store_true")
    a = ap.parse_args()
    sources = [("config-plugins", n, Path(a.plugins) / n) for n in CONFIG] + [("local-plugins", n, Path(a.plugins) / n) for n in LOCAL]
    missing = [(g, n, s) for g, n, s in sources if not (s.is_dir() and any(s.iterdir()))]
    for g, n, s in missing:
        print(f"{'略過' if a.allow_missing else '錯誤'}：找不到外掛 {n}（{s}）", file=sys.stderr)
    if missing and not a.allow_missing:
        sys.exit(1)
    out = Path(a.out).resolve()
    pkg, zpath = out / NAME, out / (NAME + ".zip")
    if pkg.exists():
        if any(pkg.iterdir()) and not (pkg / "內容清單.json").exists() and not (pkg / "config-plugins").exists():
            sys.exit(f"錯誤：{pkg} 不像先前的輸出，不覆蓋")
        shutil.rmtree(pkg)
    zpath.unlink(missing_ok=True)
    pkg.mkdir(parents=True)
    excluded = []
    for m in missing: sources.remove(m)
    for g, n, s in sources:
        copy_tree(s, pkg / g / n, excluded)
    # 選用的瀏覽器擴充，使用者自己從 OpenCode 的 Browser settings 加入。
    copy_tree(HERE.parent / "extras" / "ime-plain", pkg / "ime-plain-extension", excluded)
    # 說明檔的相對連結離開專案就會失效，改成連到 GitHub。
    for p in pkg.glob("*/*/README.md"):
        text = p.read_text(encoding="utf-8").replace("](../../docs/", f"]({REPO}/raw/main/docs/").replace("](../../", f"]({REPO}/blob/main/")
        p.write_text(text, encoding="utf-8", newline="\n")
    ps = (HERE.parent / "install.ps1").read_text(encoding="utf-8-sig")
    (pkg / "install.ps1").write_bytes(ps.replace("\r\n", "\n").replace("\n", "\r\n").encode("utf-8-sig"))
    (pkg / "安裝.cmd").write_bytes(b'@echo off\r\npowershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0install.ps1"\r\npause\r\n')
    (pkg / "使用說明.txt").write_bytes((HERE / "使用說明.txt").read_text(encoding="utf-8-sig").replace("\r\n", "\n").replace("\n", "\r\n").encode("utf-8-sig"))
    for n in ("LICENSE", "THIRD_PARTY_NOTICES.md"):
        shutil.copyfile(HERE.parent / n, pkg / n)
    for e in excluded:
        print("已排除：" + e)
    hits = scan(pkg)
    if hits:
        print("打包中止，下列位置含個人資料或疑似金鑰：", file=sys.stderr)
        print("\n".join(hits), file=sys.stderr)
        shutil.rmtree(pkg)
        sys.exit(2)
    files = [{"path": p.relative_to(pkg).as_posix(), "sha256": hashlib.sha256(p.read_bytes()).hexdigest()} for p in sorted(pkg.rglob("*")) if p.is_file()]
    manifest = {"plugins": [{"group": g, "name": n} for g, n, _ in sources], "files": files}
    (pkg / "內容清單.json").write_text(json.dumps(manifest, ensure_ascii=False, indent=2), encoding="utf-8")
    with zipfile.ZipFile(zpath, "w", zipfile.ZIP_DEFLATED) as z:
        for p in sorted(pkg.rglob("*")):
            if p.is_file():
                z.write(p, (Path(NAME) / p.relative_to(pkg)).as_posix())
    print(f"完成：{zpath}（{len(files)} 個檔案）")

if __name__ == "__main__":
    main()
