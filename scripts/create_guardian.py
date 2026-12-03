"""Creates a fresh Fuji-only wallet for the guardian and saves its key in .env. Prints only the address.

Usage: python scripts/create_guardian.py
"""
import re
import sys
from pathlib import Path

from eth_account import Account

ENV = Path(__file__).resolve().parent.parent / ".env"
text = ENV.read_text(encoding="utf-8") if ENV.exists() else ""
if re.search(r"^GUARDIAN_PRIVATE_KEY=[ \t]*\S", text, re.M):
    sys.exit("GUARDIAN_PRIVATE_KEY is already set in .env. Nothing was changed.")
account = Account.create()
text = re.sub(r"^GUARDIAN_PRIVATE_KEY=.*\n?", "", text, flags=re.M)
if text and not text.endswith("\n"):
    text += "\n"
key = bytes(account.key).hex()
ENV.write_text(f"{text}GUARDIAN_PRIVATE_KEY=0x{key}\n", encoding="utf-8")
print(f"Guardian wallet: {account.address}")
print("Send it about 0.05 test AVAX on Fuji, then restart demo.py. Never send real funds to it.")
