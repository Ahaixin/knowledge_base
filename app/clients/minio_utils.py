"""MinIO 客户端封装：桶私有化与短时效预签名 URL。"""

import io
import os
from datetime import timedelta

from minio import Minio

from app.conf.minio_config import minio_config
from app.core.logger import logger

minio_client = None

try:
    minio_client = Minio(
        endpoint=minio_config.endpoint,
        access_key=minio_config.access_key,
        secret_key=minio_config.secret_key,
        secure=bool(minio_config.minio_secure),
    )
    bucket_name = minio_config.bucket_name

    if not minio_client.bucket_exists(bucket_name):
        logger.info(f"MinIO存储桶[{bucket_name}]不存在，开始创建")
        minio_client.make_bucket(bucket_name)
        logger.info(f"MinIO存储桶[{bucket_name}]创建成功")
    else:
        logger.info(f"MinIO存储桶[{bucket_name}]已存在，无需重复创建")

    # 企业权限改造：确保桶无公网只读策略，禁止匿名直读对象
    minio_client.delete_bucket_policy(bucket_name=bucket_name)
    logger.info(f"MinIO存储桶[{bucket_name}]已保持私有策略，匿名访问被禁止")

except Exception as e:
    logger.error(f"MinIO客户端初始化失败，错误信息：{str(e)}", exc_info=True)
    minio_client = None


def get_minio_client():
    """获取全局初始化的MinIO客户端实例。"""
    return minio_client


_presign_client: Minio | None = None


def _get_presign_client() -> Minio | None:
    """返回用于生成预签名 URL 的客户端。

    容器内部访问 MinIO 用 MINIO_ENDPOINT（如 kb-minio:9000），但预签名 URL 会返回给浏览器，
    主机名必须浏览器可达，因此可用 MINIO_PUBLIC_ENDPOINT 单独指定对外地址（如 127.0.0.1:9000）。
    SigV4 签名包含 Host，且签名时无需访问网络（显式指定 region 避免查询桶区域）。
    """
    global _presign_client
    if _presign_client is not None:
        return _presign_client
    if minio_client is None:
        return None
    public_endpoint = (os.getenv("MINIO_PUBLIC_ENDPOINT") or "").strip()
    if not public_endpoint or public_endpoint == minio_config.endpoint:
        _presign_client = minio_client
        return _presign_client
    try:
        region = minio_client.get_bucket_location(minio_config.bucket_name) or "us-east-1"
    except Exception:
        region = "us-east-1"
    secure = public_endpoint.startswith("https://") or (
        minio_config.minio_secure and not public_endpoint.startswith("http://")
    )
    endpoint = public_endpoint.replace("https://", "").replace("http://", "").rstrip("/")
    _presign_client = Minio(
        endpoint=endpoint,
        access_key=minio_config.access_key,
        secret_key=minio_config.secret_key,
        secure=secure,
        region=region,
    )
    return _presign_client


def generate_presigned_get_url(object_name: str, expires_seconds: int = 300) -> str | None:
    """为已通过权限校验的对象生成短时效下载 URL。

    调用方必须先依据资源可见性完成鉴权，再调用此函数；禁止将 URL 公开缓存或匿名转发。
    """
    client = _get_presign_client()
    if client is None or not object_name:
        return None
    try:
        return client.presigned_get_object(
            bucket_name=minio_config.bucket_name,
            object_name=object_name,
            expires=timedelta(seconds=max(30, min(int(expires_seconds), 3600))),
        )
    except Exception as e:
        logger.error(f"生成MinIO预签名URL失败：object_name={object_name} | 错误：{str(e)}", exc_info=True)
        return None


def put_bytes(object_name: str, data: bytes, content_type: str) -> bool:
    """上传内存字节到私有桶；失败记日志并返回 False。"""
    if minio_client is None or not object_name:
        return False
    try:
        minio_client.put_object(
            bucket_name=minio_config.bucket_name,
            object_name=object_name,
            data=io.BytesIO(data),
            length=len(data),
            content_type=content_type or "application/octet-stream",
        )
        return True
    except Exception as e:
        logger.error(f"上传对象失败：object_name={object_name} | 错误：{str(e)}", exc_info=True)
        return False


def delete_object(object_name: str) -> bool:
    """删除私有桶对象；对象不存在视为成功。"""
    if minio_client is None or not object_name:
        return True
    try:
        minio_client.remove_object(minio_config.bucket_name, object_name)
        return True
    except Exception as e:
        logger.error(f"删除对象失败：object_name={object_name} | 错误：{str(e)}", exc_info=True)
        return False
