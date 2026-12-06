import asyncio
from uuid import UUID

from fastapi import APIRouter, HTTPException, WebSocket, WebSocketDisconnect
from pydantic import ValidationError
from sqlalchemy.exc import OperationalError
from starlette.concurrency import run_in_threadpool

from ..accounts.security import verify_firebase_token
from ..config import get_settings
from ..database import get_engine
from .repository import revision
from .schemas import SocketAuth

router = APIRouter()
_poll_seconds = 1
_connection_seconds = 60


def current_revision(uid: str, conversation_id: str) -> tuple[int, int, int, int]:
    database_url = get_settings().database_url
    if not database_url:
        raise HTTPException(503)
    with get_engine(database_url).connect() as database:
        return revision(database, uid, conversation_id)


@router.websocket("/conversations/{conversation_id}/ws")
async def subscribe(websocket: WebSocket, conversation_id: UUID) -> None:
    # Browsers supply Origin without the user's token. Require a configured
    # frontend origin before accepting, and receive the ID token in a frame.
    if websocket.headers.get("origin") not in get_settings().cors_origins:
        await websocket.close(code=1008)
        return
    await websocket.accept()
    try:
        frame = await asyncio.wait_for(websocket.receive(), timeout=5)
        if frame["type"] == "websocket.disconnect":
            return
        authentication = SocketAuth.model_validate_json(frame.get("text") or "")
        identity = await run_in_threadpool(verify_firebase_token, authentication.token)
        thread_id = str(conversation_id)
        previous = await run_in_threadpool(current_revision, identity.uid, thread_id)
        await websocket.send_json({"type": "ready"})
        expires = asyncio.get_running_loop().time() + _connection_seconds
        while asyncio.get_running_loop().time() < expires:
            try:
                frame = await asyncio.wait_for(websocket.receive(), timeout=_poll_seconds)
            except TimeoutError:
                current = await run_in_threadpool(current_revision, identity.uid, thread_id)
                if current != previous:
                    await websocket.send_json({"type": "changed"})
                    previous = current
            else:
                if frame["type"] != "websocket.disconnect":
                    await websocket.close(code=1008)
                return
        await websocket.close(code=1000)
    except (TimeoutError, ValidationError):
        await websocket.close(code=1008)
    except HTTPException as error:
        await websocket.close(code=1013 if error.status_code == 503 else 1008)
    except OperationalError:
        await websocket.close(code=1013)
    except WebSocketDisconnect:
        return
