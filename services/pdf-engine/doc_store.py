import fitz
import time
import threading
from pathlib import Path

_doc_store: dict[str, tuple[fitz.Document, float]] = {}  # path -> (doc, last_access)
_lock = threading.Lock()
TTL_SECONDS = 3600


def _background_eviction():
    while True:
        time.sleep(300)  # check every 5 minutes
        _evict_stale_docs()

threading.Thread(target=_background_eviction, daemon=True).start()


def get_doc(pdf_path: str) -> fitz.Document:
    with _lock:
        now = time.time()
        if pdf_path in _doc_store:
            doc, _ = _doc_store[pdf_path]
            _doc_store[pdf_path] = (doc, now)  # refresh TTL
            return doc
        doc = fitz.open(pdf_path)
        _doc_store[pdf_path] = (doc, now)
        return doc


def evict_doc(pdf_path: str):
    with _lock:
        if pdf_path in _doc_store:
            doc, _ = _doc_store.pop(pdf_path)
            doc.close()


def _evict_stale_docs():
    with _lock:
        now = time.time()
        stale = [p for p, (_, t) in _doc_store.items() if now - t > TTL_SECONDS]
        for p in stale:
            doc, _ = _doc_store.pop(p)
            doc.close()


def init_working_copy(src_path: str, conv_id: str, upload_dir: str = "uploads") -> str:
    import shutil, os
    os.makedirs(upload_dir, exist_ok=True)
    dest = str(Path(upload_dir) / f"work_{conv_id}.pdf")
    shutil.copy2(src_path, dest)
    return dest
