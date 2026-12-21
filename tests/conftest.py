import sys
from pathlib import Path

import pytest

sys.path.insert(0, str(Path(__file__).parent.parent))


@pytest.fixture
def client(tmp_path, monkeypatch):
    """The API on an empty data folder, with no network."""
    from fastapi.testclient import TestClient

    from backend import config, main
    from backend.api import profiles

    monkeypatch.setattr(config.settings, "data_dir", tmp_path)
    monkeypatch.setattr(config, "_active_data_dir", None)
    monkeypatch.setattr(profiles, "_ROOT", None)

    async def rates():
        return {"base": "USD", "rates": {"USD": 1.0, "GBP": 0.8, "EUR": 0.9}, "last_updated": "2026-01-01"}

    monkeypatch.setattr(main, "fetch_exchange_rates", rates)
    with TestClient(main.app, base_url="http://localhost:8200") as c:
        c.data_dir = tmp_path
        yield c
