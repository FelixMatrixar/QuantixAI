from doc_store import get_doc


def get_page_count(pdf_path: str) -> dict:
    doc = get_doc(pdf_path)
    return {"page_count": doc.page_count}
