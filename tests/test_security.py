"""Nothing outside the app can read or change data."""
import asyncio

import pytest

from backend.security import LocalOnlyMiddleware

EVIL = "https://some-website.example"


def test_other_sites_are_refused(client):
    assert client.get("/api/accounts").status_code == 200
    for method, path in [("GET", "/api/accounts"), ("DELETE", "/api/accounts/x"), ("POST", "/api/profiles/default/activate")]:
        r = client.request(method, path, headers={"Origin": EVIL})
        assert r.status_code == 403
        assert "access-control-allow-origin" not in r.headers


def test_preflight_is_refused(client):
    r = client.options("/api/accounts/x", headers={"Origin": EVIL, "Access-Control-Request-Method": "DELETE"})
    assert r.status_code == 403
    assert not [h for h in r.headers if h.startswith("access-control")]


def test_cross_site_request_without_origin_is_refused(client):
    assert client.get("/api/accounts", headers={"Sec-Fetch-Site": "cross-site"}).status_code == 403


def test_outside_domain_pointed_at_this_computer_is_refused(client):
    assert client.get("/api/accounts", headers={"Host": "rebind.example:8200"}).status_code == 403


def test_no_api_docs(client):
    assert "openapi" not in client.get("/openapi.json").text


def ask(token, headers, path="/api/accounts"):
    async def app(scope, receive, send):
        await send({"type": "http.response.start", "status": 200, "headers": []})

    sent = []

    async def send(m):
        sent.append(m)

    scope = {"type": "http", "path": path, "headers": [(k.lower().encode(), v.encode()) for k, v in headers.items()]}
    asyncio.run(LocalOnlyMiddleware(app, token)(scope, None, send))
    return sent[0]["status"]


@pytest.mark.parametrize("headers,status", [
    ({}, 403),
    ({"X-FT-Token": "wrong"}, 403),
    ({"X-FT-Token": "secret"}, 200),
    ({"X-FT-Token": "secret", "Origin": "http://localhost:8200"}, 200),
    ({"X-FT-Token": "secret", "Origin": "http://localhost:3000"}, 403),
    ({"X-FT-Token": "secret", "Origin": "null"}, 403),
])
def test_desktop_app_needs_its_token(headers, status):
    assert ask("secret", {"Host": "localhost:8200", **headers}) == status


def test_page_itself_loads_without_the_token():
    assert ask("secret", {"Host": "localhost:8200"}, "/index.html") == 200


def test_combined_forecast_only_reads_profiles(client, tmp_path):
    outside = tmp_path.parent / "elsewhere"
    outside.mkdir(exist_ok=True)
    (outside / "accounts.json").write_text('{"accounts": [{"id": "x", "value": 999}]}')
    r = client.post("/api/projections/combined-forecast", json={"extra_data_dirs": [str(outside)]})
    assert r.json()["current_total"] == 0
