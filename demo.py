"""Run the local API and web workbench together. Stop with Ctrl+C."""
import os
import shutil
import socket
import subprocess
import sys
import time
from pathlib import Path

from dotenv import load_dotenv


ROOT = Path(__file__).resolve().parent


def main():
    load_dotenv(ROOT / ".env")
    node = shutil.which("node")
    next_cli = ROOT / "web/node_modules/next/dist/bin/next"
    if not node or not next_cli.exists():
        sys.exit("Run npm ci in the web folder first.")
    for port in (8000, 3000):
        try:
            with socket.socket() as probe:
                probe.bind(("127.0.0.1", port))
        except OSError:
            sys.exit(f"Port {port} is in use. Check the running service.")
    processes = []
    try:
        processes.append(subprocess.Popen([sys.executable, "-m", "uvicorn", "backend.main:app",
                                           "--host", "127.0.0.1", "--port", "8000"], cwd=ROOT))
        # Only the API process needs the secrets.
        web_env = {key: value for key, value in os.environ.items()
                   if not key.startswith(("ANTHROPIC_", "GUARDIAN_", "TELEGRAM_"))}
        web_env["NEXT_TELEMETRY_DISABLED"] = "1"
        processes.append(subprocess.Popen([node, str(next_cli), "dev", "--webpack", "--hostname",
                                           "127.0.0.1", "--port", "3000"], cwd=ROOT / "web", env=web_env))
        while all(p.poll() is None for p in processes):
            time.sleep(.3)
        return next((p.returncode for p in processes if p.returncode), 0)
    except KeyboardInterrupt:
        return 0
    finally:
        for p in processes:
            if p.poll() is None:
                p.terminate()
        for p in processes:
            try:
                p.wait(timeout=5)
            except subprocess.TimeoutExpired:
                p.kill()
                p.wait()


if __name__ == "__main__":
    sys.exit(main())
