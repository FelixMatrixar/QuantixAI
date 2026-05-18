"""
Tests for doc_store.py — in-memory document cache with TTL eviction.
"""
import os
import sys
import shutil
import tempfile
import time
from unittest.mock import patch

import pytest
import fitz

# Ensure service root is importable
sys.path.insert(0, os.path.join(os.path.dirname(__file__), ".."))

import doc_store
from doc_store import get_doc, _evict_stale_docs, _doc_store, init_working_copy


# ---------------------------------------------------------------------------
# Helpers
# ---------------------------------------------------------------------------

def _make_temp_pdf(tmp_dir: str, name: str = "test.pdf") -> str:
    """Create a minimal single-page PDF and return its path."""
    p = os.path.join(tmp_dir, name)
    d = fitz.open()
    d.new_page()
    d.save(p)
    d.close()
    return p


def _clear_store():
    """Remove all entries from _doc_store (without closing them)."""
    with doc_store._lock:
        for path_, (doc, _) in list(_doc_store.items()):
            try:
                doc.close()
            except Exception:
                pass
        _doc_store.clear()


# ---------------------------------------------------------------------------
# test_doc_evicted_after_one_hour
# ---------------------------------------------------------------------------

def test_doc_evicted_after_one_hour():
    """After 3601 s of simulated time, eviction removes the entry from _doc_store."""
    _clear_store()
    with tempfile.TemporaryDirectory() as tmp:
        pdf = _make_temp_pdf(tmp)

        # Load at t=0
        with patch("doc_store.time") as mock_time:
            mock_time.time.return_value = 0.0
            get_doc(pdf)
            assert pdf in _doc_store

        # Simulate 3601 s have passed, then evict
        with patch("doc_store.time") as mock_time:
            mock_time.time.return_value = 3601.0
            _evict_stale_docs()

        assert pdf not in _doc_store


# ---------------------------------------------------------------------------
# test_doc_ttl_refreshed_on_access
# ---------------------------------------------------------------------------

def test_doc_ttl_refreshed_on_access():
    """
    Access at t=0, re-access at t=1800 refreshes TTL.
    At t=3600 the doc should still be present (not yet stale),
    because the last access was at t=1800.
    """
    _clear_store()
    with tempfile.TemporaryDirectory() as tmp:
        pdf = _make_temp_pdf(tmp)

        # First access at t=0
        with patch("doc_store.time") as mock_time:
            mock_time.time.return_value = 0.0
            get_doc(pdf)

        # Re-access at t=1800 (refreshes TTL to 1800)
        with patch("doc_store.time") as mock_time:
            mock_time.time.return_value = 1800.0
            get_doc(pdf)
            _, last_access = _doc_store[pdf]
            assert last_access == 1800.0

        # At t=3600 the age is only 1800 s (< TTL=3600), so NOT stale
        with patch("doc_store.time") as mock_time:
            mock_time.time.return_value = 3600.0
            _evict_stale_docs()

        assert pdf in _doc_store

        _clear_store()


# ---------------------------------------------------------------------------
# test_working_copy_created_on_disk_at_deterministic_path
# ---------------------------------------------------------------------------

def test_working_copy_created_on_disk_at_deterministic_path():
    """init_working_copy creates uploads/work_{conv_id}.pdf on disk."""
    _clear_store()
    with tempfile.TemporaryDirectory() as tmp:
        src = _make_temp_pdf(tmp, "original.pdf")
        upload_dir = os.path.join(tmp, "uploads")

        dest = init_working_copy(src, conv_id="abc123", upload_dir=upload_dir)

        assert os.path.exists(dest)
        assert "abc123" in dest
        assert dest.endswith(".pdf")


# ---------------------------------------------------------------------------
# test_working_copy_survives_cache_eviction
# ---------------------------------------------------------------------------

def test_working_copy_survives_cache_eviction():
    """
    Annotate a working copy, evict from cache, re-open — annotation still present.
    """
    from agent_tools.annotate import annotate_member

    _clear_store()
    with tempfile.TemporaryDirectory() as tmp:
        src = _make_temp_pdf(tmp, "original.pdf")
        upload_dir = os.path.join(tmp, "uploads_surv")

        # Create working copy
        work_path = init_working_copy(src, conv_id="surv01", upload_dir=upload_dir)

        # Annotate it
        annotate_member(
            pdf_path=work_path,
            page_num=0,
            x0=50, y0=100,
            x1=200, y1=100,
            label_text="TEST_LABEL",
            is_hidden=False,
        )

        # annotate_member calls evict_doc internally; clear rest of cache too
        _clear_store()

        # Re-open from disk and verify text is present
        doc = fitz.open(work_path)
        page = doc[0]
        text = page.get_text()
        doc.close()

        assert "TEST_LABEL" in text
