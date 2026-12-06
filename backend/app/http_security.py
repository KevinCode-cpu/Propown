from collections import OrderedDict
from collections.abc import Mapping
from threading import Lock
from time import monotonic

from starlette.datastructures import MutableHeaders
from starlette.responses import JSONResponse
from starlette.types import ASGIApp, Message, Receive, Scope, Send

from .rate_limits import write_methods

api_prefix = "/api/v1/"
ip_limits = {"read": 600, "write": 120, "socket": 60}
window_seconds = 60


class RequestProtection:
    """Bound requests per client and worker before allocating database resources."""

    def __init__(self, app: ASGIApp, limits: Mapping[str, int] = ip_limits, socket_limit: int = 16):
        self.app = app
        self.limits = limits
        self.socket_limit = socket_limit
        self.buckets: OrderedDict[tuple[str, str], tuple[int, int]] = OrderedDict()
        self.connections: dict[str, int] = {}
        self.max_buckets = 16384
        self.lock = Lock()

    def admit(self, address: str, kind: str) -> bool:
        window = int(monotonic()) // window_seconds
        key = (address, kind)
        with self.lock:
            previous, used = self.buckets.get(key, (window, 0))
            used = used if previous == window else 0
            active = self.connections.get(address, 0)
            if used >= self.limits[kind] or (kind == "socket" and active >= self.socket_limit):
                return False
            self.buckets[key] = (window, used + 1)
            self.buckets.move_to_end(key)
            if len(self.buckets) > self.max_buckets:
                self.buckets.popitem(last=False)
            if kind == "socket":
                self.connections[address] = active + 1
        return True

    def release_socket(self, address: str) -> None:
        with self.lock:
            remaining = self.connections[address] - 1
            if remaining:
                self.connections[address] = remaining
            else:
                del self.connections[address]

    async def __call__(self, scope: Scope, receive: Receive, send: Send):
        kind = scope["type"]
        path = scope.get("path", "")
        if kind not in ("http", "websocket") or not path.startswith(api_prefix):
            return await self.app(scope, receive, send)
        address = (scope.get("client") or ("unknown",))[0]
        if kind == "websocket":
            if not self.admit(address, "socket"):
                await send({"type": "websocket.close", "code": 1013})
                return
            try:
                return await self.app(scope, receive, send)
            finally:
                self.release_socket(address)

        async def with_headers(message: Message):
            if message["type"] == "http.response.start":
                headers = MutableHeaders(scope=message)
                headers.setdefault("X-Content-Type-Options", "nosniff")
                headers.setdefault("X-Frame-Options", "DENY")
                headers.setdefault("Referrer-Policy", "no-referrer")
                headers.setdefault("Cache-Control", "no-store")
            await send(message)

        method = scope["method"]
        exempt = method == "OPTIONS" or path.rstrip("/") in (
            "/api/v1/health", "/api/v1/ready", "/api/v1/payments/razorpay/webhook",
        )
        if exempt or self.admit(address, "write" if method in write_methods else "read"):
            return await self.app(scope, receive, with_headers)
        response = JSONResponse(
            {"detail": "Too many requests. Try again in a minute."}, status_code=429, headers={"Retry-After": "60"},
        )
        return await response(scope, receive, with_headers)
