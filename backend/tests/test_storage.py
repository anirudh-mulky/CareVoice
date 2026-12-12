"""The document store keeps page photos under a folder, with keys that cannot leave it."""

from pathlib import Path

import pytest

from app.core.errors import AppError
from app.core.storage import LocalStore, S3Store, document_store
from tests.support import make_settings


def test_put_get_and_delete_a_file(tmp_path: Path) -> None:
    store = document_store(make_settings(tmp_path))
    assert isinstance(store, LocalStore)
    key = "hosp-1/upload-1/1.jpg"
    store.put(key, b"\xff\xd8 jpeg bytes", "image/jpeg")
    assert (tmp_path / "media" / "uploads" / "hosp-1" / "upload-1" / "1.jpg").is_file()
    assert store.get(key) == b"\xff\xd8 jpeg bytes"
    store.delete(key)
    with pytest.raises(FileNotFoundError):
        store.get(key)
    store.delete(key)  # deleting twice is fine


def test_delete_a_whole_upload(tmp_path: Path) -> None:
    store = LocalStore(tmp_path)
    for n in (1, 2, 3):
        store.put(f"h/u/{n}.jpg", b"x", "image/jpeg")
    store.put("h/other/1.jpg", b"x", "image/jpeg")
    assert store.delete_prefix("h/u") == 3
    assert not (tmp_path / "h" / "u").exists()
    assert store.get("h/other/1.jpg") == b"x"
    assert store.delete_prefix("h/u") == 0


@pytest.mark.parametrize(
    "key", ["../secret", "h/../../etc/passwd", "/etc/passwd", "h//1.jpg", "h/./1.jpg", "a\\b", ""]
)
def test_a_key_that_could_leave_the_folder_is_refused(tmp_path: Path, key: str) -> None:
    store = LocalStore(tmp_path)
    with pytest.raises(ValueError):
        store.put(key, b"x", "image/jpeg")
    with pytest.raises(ValueError):
        store.get(key)


def test_the_bucket_store_says_it_is_not_set_up(tmp_path: Path) -> None:
    store = document_store(make_settings(tmp_path, document_store="s3"))
    assert isinstance(store, S3Store)
    with pytest.raises(AppError) as err:
        store.put("h/u/1.jpg", b"x", "image/jpeg")
    assert err.value.code == "document_store_not_configured"
