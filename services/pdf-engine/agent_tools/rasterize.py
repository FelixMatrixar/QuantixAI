import base64
import fitz
from doc_store import get_doc


def rasterize_page(pdf_path: str, page_num: int, dpi: int = 150) -> dict:
    doc  = get_doc(pdf_path)
    page = doc[page_num]
    mat  = fitz.Matrix(dpi / 72, dpi / 72)
    pix  = page.get_pixmap(matrix=mat, alpha=False, colorspace=fitz.csRGB)
    png  = pix.tobytes("png")
    return {
        "png_b64":     base64.b64encode(png).decode(),
        "page_width":  page.rect.width,
        "page_height": page.rect.height,
    }
