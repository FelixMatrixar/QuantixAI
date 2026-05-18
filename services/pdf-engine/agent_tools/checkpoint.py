import shutil
from pathlib import Path
from doc_store import get_doc


def save_page_checkpoint(pdf_path: str, page_num: int, upload_dir: str = "uploads") -> dict:
    doc      = get_doc(pdf_path)
    page     = doc[page_num]
    texts    = page.get_text("blocks")
    member_count = len([b for b in texts if len(b) > 5])

    conv_id   = Path(pdf_path).stem.replace("work_", "")
    # Derive checkpoint directory alongside the working PDF (supports absolute paths)
    parent    = Path(pdf_path).parent
    check_dir = parent / f"checkpoints_{conv_id}"
    check_dir.mkdir(parents=True, exist_ok=True)
    dest = check_dir / f"page_{page_num}.pdf"
    shutil.copy2(pdf_path, str(dest))

    return {"page_num": page_num, "member_count": member_count, "checkpoint_path": str(dest)}
