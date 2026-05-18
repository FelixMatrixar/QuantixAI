export interface DrawingBbox {
  x0:   number  // left edge, PDF points
  y0:   number  // top edge, PDF points
  x1:   number  // right edge, PDF points
  y1:   number  // bottom edge, PDF points
  page: number  // 0-indexed page number
}
