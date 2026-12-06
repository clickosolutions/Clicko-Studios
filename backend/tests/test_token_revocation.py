from datetime import UTC, datetime, timedelta

import jwt
from conftest import register

from app.config import get_settings


def test_password_change_revokes_all_existing_python_api_tokens(client):
    token, _ = register(client, "revocation-fixture@example.com")
    second = client.post(
        "/api/v1/auth/login", json={"email": "revocation-fixture@example.com", "password": "senha-segura-123"}
    ).json()["accessToken"]
    headers = {"Authorization": f"Bearer {token}"}
    assert client.get("/api/v1/auth/me", headers=headers).status_code == 200
    assert (
        client.post(
            "/api/v1/auth/change-password",
            headers=headers,
            json={"currentPassword": "senha-segura-123", "newPassword": "new-controlled-password-456"},
        ).status_code
        == 204
    )
    for previous in [token, second]:
        assert client.get("/api/v1/auth/me", headers={"Authorization": f"Bearer {previous}"}).status_code == 401
    new = client.post(
        "/api/v1/auth/login",
        json={"email": "revocation-fixture@example.com", "password": "new-controlled-password-456"},
    ).json()["accessToken"]
    assert client.get("/api/v1/auth/me", headers={"Authorization": f"Bearer {new}"}).status_code == 200


def test_legacy_or_wrong_audience_tokens_are_never_accepted(client):
    token, _ = register(client, "token-purpose-fixture@example.com")
    claims = jwt.decode(token, options={"verify_signature": False})
    now = datetime.now(UTC)
    legacy = jwt.encode(
        {"sub": claims["sub"], "type": "access", "iat": now, "exp": now + timedelta(minutes=1)},
        get_settings().secret_key,
        algorithm="HS256",
    )
    wrong = jwt.encode(claims | {"aud": "clicko-finance"}, get_settings().secret_key, algorithm="HS256")
    for rejected in [legacy, wrong]:
        assert client.get("/api/v1/auth/me", headers={"Authorization": f"Bearer {rejected}"}).status_code == 401
