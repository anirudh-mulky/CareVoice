"""Where page photos of case sheets are kept: behind one small interface.

Tonight that is the app's own volume (MEDIA_DIR/uploads, next to the SQLite file). Files are
never served from a public URL: the app streams them only to signed-in staff of the same
hospital. Keys carry no names: <hospital_id>/<upload_id>/<n>.jpg.

DOCUMENT_STORE=s3 is the place for an S3-compatible bucket (Backblaze B2) later; it is not
built yet and says so instead of silently writing somewhere else.
"""

import re
import shutil
from pathlib import Path
from typing import Protocol

from app.core.config import Settings
from app.core.errors import AppError

_SAFE = re.compile(r"^[A-Za-z0-9._-]+$")


class DocumentStore(Protocol):
    def put(self, key: str, data: bytes, content_type: str) -> None: ...

    def get(self, key: str) -> bytes: ...

    def delete(self, key: str) -> None: ...

    def delete_prefix(self, prefix: str) -> int: ...


def check_key(key: str) -> list[str]:
    """A key's parts, or ValueError for anything that could leave the store's folder."""
    if not key or key.startswith("/") or "\\" in key:
        raise ValueError(f"bad storage key {key!r}")
    parts = key.split("/")
    if any(p in ("", ".", "..") or not _SAFE.match(p) for p in parts):
        raise ValueError(f"bad storage key {key!r}")
    return parts


class LocalStore:
    """Files under one folder on the app's volume."""

    def __init__(self, root: Path) -> None:
        self.root = Path(root)

    def _path(self, key: str) -> Path:
        path = self.root.joinpath(*check_key(key))
        root = self.root.resolve()
        if root not in path.resolve().parents and path.resolve() != root:
            raise ValueError(f"bad storage key {key!r}")
        return path

    def put(self, key: str, data: bytes, content_type: str) -> None:
        path = self._path(key)
        path.parent.mkdir(parents=True, exist_ok=True)
        tmp = path.with_name(path.name + ".part")
        tmp.write_bytes(data)
        tmp.replace(path)

    def get(self, key: str) -> bytes:
        path = self._path(key)
        if not path.is_file():
            raise FileNotFoundError(key)
        return path.read_bytes()

    def delete(self, key: str) -> None:
        self._path(key).unlink(missing_ok=True)

    def delete_prefix(self, prefix: str) -> int:
        """Delete every file under prefix (a folder key). Returns how many files went."""
        folder = self._path(prefix.rstrip("/"))
        if folder.is_file():
            folder.unlink()
            return 1
        if not folder.is_dir():
            return 0
        count = sum(1 for p in folder.rglob("*") if p.is_file())
        shutil.rmtree(folder)
        return count


class S3Store:
    """An S3-compatible bucket (Backblaze B2). Not built yet: it refuses rather than guess."""

    def __init__(self, settings: Settings) -> None:
        self.settings = settings

    def _refuse(self) -> AppError:
        return AppError(
            503,
            "document_store_not_configured",
            "Photo storage in a bucket is not set up yet. Set DOCUMENT_STORE=local.",
        )

    def put(self, key: str, data: bytes, content_type: str) -> None:
        raise self._refuse()

    def get(self, key: str) -> bytes:
        raise self._refuse()

    def delete(self, key: str) -> None:
        raise self._refuse()

    def delete_prefix(self, prefix: str) -> int:
        raise self._refuse()


def document_store(settings: Settings) -> DocumentStore:
    if settings.document_store == "s3":
        return S3Store(settings)
    return LocalStore(Path(settings.media_dir) / "uploads")
