from uuid import uuid4

import pytest
from fastapi import HTTPException
from fastapi.testclient import TestClient
from starlette.websockets import WebSocketDisconnect

from app.accounts.security import FirebaseIdentity
from app.chat import socket
from app.config import get_settings
from app.main import app


def test_socket_requires_allowed_origin_and_participant(monkeypatch):
    path = f"/api/v1/conversations/{uuid4()}/ws"
    def deny(_uid, _conversation_id):
        raise HTTPException(404)

    monkeypatch.setattr(socket, "verify_firebase_token", lambda token: FirebaseIdentity(token, "+916000000001"))
    monkeypatch.setattr(socket, "current_revision", deny)
    with TestClient(app) as client:
        with pytest.raises(WebSocketDisconnect) as wrong_origin:
            with client.websocket_connect(path, headers={"Origin": "https://example.invalid"}):
                pass
        assert wrong_origin.value.code == 1008
        headers = {"Origin": get_settings().cors_origins[0]}
        with client.websocket_connect(path, headers=headers) as ws:
            ws.send_json({"token": "another-account"})
            with pytest.raises(WebSocketDisconnect) as denied:
                ws.receive_json()
            assert denied.value.code == 1008


def test_socket_signals_changes_without_exposing_message_text(monkeypatch):
    path = f"/api/v1/conversations/{uuid4()}/ws"
    states = iter([(0, 0, 0, 0), (0, 0, 0, 1)])
    monkeypatch.setattr(socket, "_poll_seconds", 0.01)
    monkeypatch.setattr(socket, "verify_firebase_token", lambda token: FirebaseIdentity(token, "+916000000001"))
    monkeypatch.setattr(socket, "current_revision", lambda _uid, _id: next(states, (0, 0, 0, 1)))
    with TestClient(app) as client:
        with client.websocket_connect(path, headers={"Origin": get_settings().cors_origins[0]}) as ws:
            ws.send_json({"token": "participant"})
            assert ws.receive_json() == {"type": "ready"}
            assert ws.receive_json() == {"type": "changed"}
