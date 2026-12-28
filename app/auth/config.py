"""鉴权配置：从环境变量读取，系统环境变量优先于 .env。"""

from __future__ import annotations

import os
from dataclasses import dataclass

from dotenv import load_dotenv

load_dotenv()


@dataclass(frozen=True)
class AuthConfig:
    jwt_secret_key: str
    jwt_algorithm: str = "HS256"
    access_token_expire_minutes: int = 480
    jwt_issuer: str = "knowledge-base"
    cors_origins: tuple[str, ...] = ("http://127.0.0.1",)

    @classmethod
    def from_env(cls) -> "AuthConfig":
        secret = os.getenv("JWT_SECRET_KEY", "").strip()
        if not secret:
            raise RuntimeError(
                "JWT_SECRET_KEY 未配置：请在 .env 或系统环境变量中设置高熵随机签名密钥"
            )
        try:
            expire_minutes = int(os.getenv("ACCESS_TOKEN_EXPIRE_MINUTES", "480"))
        except ValueError as exc:
            raise RuntimeError("ACCESS_TOKEN_EXPIRE_MINUTES 必须为整数") from exc
        origins_raw = os.getenv("CORS_ORIGINS", "http://127.0.0.1")
        origins = tuple(o.strip() for o in origins_raw.split(",") if o.strip())
        return cls(
            jwt_secret_key=secret,
            jwt_algorithm=os.getenv("JWT_ALGORITHM", "HS256").strip() or "HS256",
            access_token_expire_minutes=expire_minutes,
            jwt_issuer=os.getenv("JWT_ISSUER", "knowledge-base").strip() or "knowledge-base",
            cors_origins=origins,
        )


auth_config = AuthConfig.from_env()
