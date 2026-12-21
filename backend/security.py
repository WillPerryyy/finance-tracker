"""
Keeps the local API private to the app.

The backend listens on this computer only, but any web page open in a browser on the same machine
can still send requests to it. Three checks stop that:

  * Host must be localhost. This defeats DNS rebinding, where an outside domain is pointed at
    127.0.0.1 so that its requests look local.
  * A request that says it comes from another site (Origin or Sec-Fetch-Site) is refused. No CORS
    headers are ever sent, so browsers won't share responses either.
  * When the desktop app starts the backend it passes a random token in FT_API_TOKEN, and every
    /api request must carry it. Only the app's own window has it. Without a token (running from
    source) the first two checks still apply.
"""
import hmac
import json
import os
from urllib.parse import urlsplit

TOKEN_HEADER = "x-ft-token"
LOCAL_HOSTS = {"localhost", "127.0.0.1", "::1"}


def _hostname(value: str) -> str | None:
    try:
        return urlsplit(value if "://" in value else f"//{value}").hostname
    except ValueError:
        return None


class LocalOnlyMiddleware:
    def __init__(self, app, token: str | None = None):
        self.app = app
        self.token = token if token is not None else os.environ.get("FT_API_TOKEN", "")

    def refusal(self, scope) -> str | None:
        """Why this request should be refused, or None to let it through."""
        headers: dict[str, str] = {}
        for key, value in scope["headers"]:
            headers.setdefault(key.decode("latin-1").lower(), value.decode("latin-1"))

        host = headers.get("host", "")
        if _hostname(host) not in LOCAL_HOSTS:
            return "This address isn't allowed."

        origin = headers.get("origin")
        if origin is not None:
            # With a token the only page that should be calling is the one this server served.
            # From source, the Vite dev server runs on another local port, so any local page is allowed.
            allowed = urlsplit(origin).netloc == host if self.token else _hostname(origin) in LOCAL_HOSTS
            if not allowed:
                return "Requests from other sites aren't allowed."
        if headers.get("sec-fetch-site") == "cross-site" and scope["path"].startswith("/api"):
            return "Requests from other sites aren't allowed."

        if self.token and scope["path"].startswith("/api"):
            if not hmac.compare_digest(headers.get(TOKEN_HEADER, "").encode(), self.token.encode()):
                return "This request didn't come from the app."
        return None

    async def __call__(self, scope, receive, send):
        if scope["type"] == "websocket":
            return  # the app doesn't use websockets
        if scope["type"] == "http":
            reason = self.refusal(scope)
            if reason:
                body = json.dumps({"detail": reason}).encode()
                await send({"type": "http.response.start", "status": 403, "headers": [
                    (b"content-type", b"application/json"), (b"content-length", str(len(body)).encode())]})
                await send({"type": "http.response.body", "body": body})
                return
        await self.app(scope, receive, send)
