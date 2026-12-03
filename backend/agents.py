import os

import anthropic


class Claude:
    def __init__(self, key: str):
        # The address is fixed so that a proxy set for another tool never receives this key.
        self.client = anthropic.AsyncAnthropic(api_key=key, base_url="https://api.anthropic.com", timeout=90,
                                               max_retries=1)
        self.model = os.getenv("ANTHROPIC_MODEL") or "claude-opus-5-5"


def configured_agents() -> Claude | None:
    """None without a key. Nothing stands in for the model then."""
    key = (os.getenv("ANTHROPIC_API_KEY") or "").strip()
    return Claude(key) if key else None
