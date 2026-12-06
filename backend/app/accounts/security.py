import os
import re
from dataclasses import dataclass
from functools import lru_cache
from threading import Lock
from typing import Annotated

import firebase_admin
from fastapi import Depends, HTTPException
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer
from firebase_admin import auth, exceptions
from google.auth.exceptions import GoogleAuthError

from ..config import get_settings, local_firebase_emulator

bearer = HTTPBearer(auto_error=False)
app_lock = Lock()


@dataclass(frozen=True)
class FirebaseIdentity:
    uid: str
    mobile: str | None
    email: str | None = None


@lru_cache
def firebase_app(project_id: str):
    with app_lock:
        try:
            return firebase_admin.get_app(project_id)
        except ValueError:
            return firebase_admin.initialize_app(options={"projectId": project_id}, name=project_id)


def verify_firebase_identity(
    credentials: Annotated[HTTPAuthorizationCredentials | None, Depends(bearer)],
) -> FirebaseIdentity:
    if credentials is None:
        raise HTTPException(401, "Sign in with Google or your mobile number.", headers={"WWW-Authenticate": "Bearer"})

    return verify_firebase_token(credentials.credentials)


def verify_firebase_token(token: str) -> FirebaseIdentity:
    if not 1 <= len(token) <= 8192:
        raise HTTPException(401, "Sign in again to verify your account.", headers={"WWW-Authenticate": "Bearer"})
    settings = get_settings()
    emulator = os.getenv("FIREBASE_AUTH_EMULATOR_HOST")
    project = settings.firebase_project_id
    if not project or ((emulator or project.startswith("demo-")) and not local_firebase_emulator(settings, emulator)):
        raise HTTPException(503, "Firebase sign-in is not configured.")

    try:
        claims = auth.verify_id_token(
            token, app=firebase_app(project), check_revoked=True
        )
    except auth.CertificateFetchError as exc:
        raise HTTPException(503, "Sign-in verification is temporarily unavailable.") from exc
    except (auth.InvalidIdTokenError, auth.UserDisabledError, auth.UserNotFoundError, ValueError) as exc:
        raise HTTPException(401, "Sign in again to verify your account.", headers={"WWW-Authenticate": "Bearer"}) from exc
    except (exceptions.FirebaseError, GoogleAuthError) as exc:
        raise HTTPException(503, "Sign-in verification is temporarily unavailable.") from exc

    uid = claims.get("uid")
    provider = claims.get("firebase")
    method = provider.get("sign_in_provider") if isinstance(provider, dict) else None
    if not isinstance(uid, str) or not 1 <= len(uid) <= 128 or method not in ("phone", "google.com"):
        raise HTTPException(403, "Use Google sign-in or verify an Indian mobile number.")

    raw_mobile = claims.get("phone_number")
    mobile = raw_mobile if isinstance(raw_mobile, str) and re.fullmatch(r"\+91[6-9][0-9]{9}", raw_mobile) else None
    identities = provider.get("identities")
    linked_google = isinstance(identities, dict) and bool(identities.get("google.com"))
    raw_email = claims.get("email")
    email = None
    if (
        (method == "google.com" or linked_google) and claims.get("email_verified") is True
        and isinstance(raw_email, str) and len(raw_email) <= 254
        and re.fullmatch(r"[^@\s\x00-\x1f\x7f]+@[^@\s\x00-\x1f\x7f]+", raw_email)
    ):
        email = raw_email
    if (method == "phone" and not mobile) or (method == "google.com" and not email):
        raise HTTPException(403, "Use Google sign-in or verify an Indian mobile number.")
    return FirebaseIdentity(uid, mobile, email)


VerifiedIdentity = Annotated[FirebaseIdentity, Depends(verify_firebase_identity)]
