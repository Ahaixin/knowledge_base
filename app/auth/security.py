"""密码哈希与 JWT 签发/校验。"""

from __future__ import annotations

from datetime import datetime, timedelta, timezone
from typing import Any

import jwt
from jwt import InvalidTokenError
from pwdlib import PasswordHash
from pwdlib.exceptions import HashVerificationError, UnknownHashError

from app.auth.config import auth_config

_password_hash = PasswordHash.recommended()
# 登录失败时执行一次假校验，抹平「用户不存在」与「密码错误」的耗时差
_DUMMY_HASH = _password_hash.hash("dummy-password-for-timing-equalization")


def hash_password(password: str) -> str:
    return _password_hash.hash(password)


def verify_password(password: str, hashed_password: str | None) -> bool:
    try:
        return _password_hash.verify(password, hashed_password or _DUMMY_HASH)
    except (UnknownHashError, HashVerificationError, TypeError):
        return False


def verify_dummy_password(password: str) -> None:
    """用户不存在时也走一遍 Argon2 校验，抵御时序侧信道。"""
    try:
        _password_hash.verify(password, _DUMMY_HASH)
    except (UnknownHashError, HashVerificationError, TypeError):
        pass


def create_access_token(
    subject: str,
    extra_claims: dict[str, Any] | None = None,
    expires_delta: timedelta | None = None,
) -> str:
    now = datetime.now(timezone.utc)
    expire = now + (expires_delta or timedelta(minutes=auth_config.access_token_expire_minutes))
    payload: dict[str, Any] = {
        "sub": str(subject),
        "iss": auth_config.jwt_issuer,
        "iat": now,
        "exp": expire,
    }
    if extra_claims:
        payload.update(extra_claims)
    return jwt.encode(payload, auth_config.jwt_secret_key, algorithm=auth_config.jwt_algorithm)


def decode_access_token(token: str) -> dict[str, Any]:
    """解码并验证 JWT；失败抛出 InvalidTokenError。"""
    return jwt.decode(
        token,
        auth_config.jwt_secret_key,
        algorithms=[auth_config.jwt_algorithm],
        issuer=auth_config.jwt_issuer,
        options={"require": ["sub", "exp", "iss"]},
    )


__all__ = [
    "InvalidTokenError",
    "create_access_token",
    "decode_access_token",
    "hash_password",
    "verify_dummy_password",
    "verify_password",
]
