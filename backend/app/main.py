from fastapi import FastAPI, HTTPException
from fastapi.middleware.cors import CORSMiddleware

from .accounts.router import Database, router as account_router
from .accounts.buyer_activity import router as buyer_activity_router
from .admin.cases import router as cases_router
from .admin.router import router as admin_router
from .catalog.router import router as catalog_router
from .chat.router import router as chat_router
from .chat.socket import router as chat_socket
from .config import get_settings
from .deals.router import router as deal_router
from .deployment import database_ready
from .http_security import RequestProtection
from .interest.router import router as interest_router
from .payments.router import router as payments_router
from .payments.manual_upi import router as manual_upi_router
from .refunds.router import router as refunds_router
from .availability.router import router as availability_router
from .lifespan import lifespan
from .seller.router import public_router as public_photos, router as seller_router

app = FastAPI(title="Propown API", version="0.1.0", lifespan=lifespan)
app.add_middleware(RequestProtection)
app.add_middleware(
    CORSMiddleware,
    allow_origins=get_settings().cors_origins,
    allow_methods=["GET", "POST", "PUT", "PATCH", "DELETE"],
    allow_headers=["Authorization", "Content-Type"],
)


@app.get("/api/v1/health", tags=["Health"])
def health() -> dict[str, str]:
    return {"status": "ok"}


@app.get("/api/v1/ready", tags=["Health"])
def readiness(database: Database) -> dict[str, str]:
    if not database_ready(database):
        raise HTTPException(503, "Database is not ready.")
    return {"status": "ready"}


app.include_router(catalog_router, prefix="/api/v1")
app.include_router(account_router, prefix="/api/v1")
app.include_router(buyer_activity_router, prefix="/api/v1")
app.include_router(cases_router, prefix="/api/v1")
app.include_router(admin_router, prefix="/api/v1")
app.include_router(seller_router, prefix="/api/v1")
app.include_router(public_photos, prefix="/api/v1")
app.include_router(chat_router, prefix="/api/v1")
app.include_router(deal_router, prefix="/api/v1")
app.include_router(refunds_router, prefix="/api/v1")
app.include_router(payments_router, prefix="/api/v1")
app.include_router(manual_upi_router, prefix="/api/v1")
app.include_router(availability_router, prefix="/api/v1")
app.include_router(interest_router, prefix="/api/v1")
app.include_router(chat_socket, prefix="/api/v1")
