import hashlib
import hmac
from datetime import UTC, datetime, timedelta

import bcrypt
import jwt
from fastapi import Depends, HTTPException, status
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer
from jwt import InvalidTokenError
from sqlalchemy import select
from sqlalchemy.orm import Session

from .config import get_settings
from .database import get_db
from .models import User

bearer = HTTPBearer(auto_error=False)


def hash_password(password: str) -> str:
    digest = hashlib.sha256(password.encode("utf-8")).digest()
    return bcrypt.hashpw(digest, bcrypt.gensalt(rounds=12)).decode("ascii")


def verify_password(password: str, password_hash: str) -> bool:
    digest = hashlib.sha256(password.encode("utf-8")).digest()
    return bcrypt.checkpw(digest, password_hash.encode("ascii"))


def _password_version(password_hash: str) -> str:
    return hmac.new(get_settings().secret_key.encode(), password_hash.encode(), hashlib.sha256).hexdigest()


def create_access_token(user_id: str, password_hash: str) -> str:
    settings = get_settings()
    now = datetime.now(UTC)
    payload = {
        "sub": user_id,
        "iat": now,
        "exp": now + timedelta(minutes=settings.access_token_minutes),
        "type": "access",
        "iss": "clicko-api",
        "aud": "clicko-api",
        "pwd": _password_version(password_hash),
    }
    return jwt.encode(payload, settings.secret_key, algorithm="HS256")


def get_current_user(
    credentials: HTTPAuthorizationCredentials | None = Depends(bearer),
    db: Session = Depends(get_db),
) -> User:
    unauthorized = HTTPException(
        status_code=status.HTTP_401_UNAUTHORIZED,
        detail="Invalid or expired access token",
        headers={"WWW-Authenticate": "Bearer"},
    )
    if not credentials:
        raise unauthorized
    try:
        payload = jwt.decode(
            credentials.credentials, get_settings().secret_key, algorithms=["HS256"],
            issuer="clicko-api", audience="clicko-api", options={"require": ["exp", "iat", "sub", "pwd"]},
        )
        user_id = payload.get("sub")
        if not user_id or payload.get("type") != "access":
            raise unauthorized
    except InvalidTokenError as exc:
        raise unauthorized from exc
    user = db.scalar(select(User).where(User.id == user_id, User.is_active.is_(True)))
    if (
        not user or not isinstance(payload.get("pwd"), str)
        or not hmac.compare_digest(payload["pwd"], _password_version(user.password_hash))
    ):
        raise unauthorized
    return user
