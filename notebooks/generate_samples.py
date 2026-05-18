import fitz
import random
import os
import csv
import json
from pathlib import Path

# Constants for stratified generation
DRAWING_TYPES = ['framing_plan', 'elevation', 'detail', 'roof', 'floor']
COMPLEXITY_LEVELS = ['simple', 'medium', 'complex']
MEMBER_TYPES = ['beam', 'column', 'brace', 'purlin', 'rafter']
SCALES = [50, 100, 200, 500]
DIFFICULTIES = ['obvious', 'subtle', 'missing']
LEGIBILITY = ['clear', 'small', 'overlapping']

def generate_page(pdf_id, page_num, doc, building_type, complexity, drawing_type):
    # A4 size in points
    width, height = 595, 842
    is_landscape = random.choice([True, False])
    if is_landscape: width, height = height, width
        
    page = doc.new_page(width=width, height=height)
    margin = 50
    draw_area = fitz.Rect(margin, margin, width - margin, height - margin)
    
    # Stratified Scale
    scale_ratio = random.choice(SCALES)
    scale_text = f"1:{scale_ratio}"
    difficulty = random.choices(DIFFICULTIES, weights=[0.7, 0.2, 0.1])[0]
    
    # Legibility
    legibility = random.choices(LEGIBILITY, weights=[0.7, 0.2, 0.1])[0]
    
    # Draw Title Block
    page.draw_rect(draw_area, color=(0, 0, 0), width=1.5 if complexity == 'complex' else 1)
    page.insert_text((margin + 10, height - margin + 20), f"ID: {pdf_id} | Page: {page_num+1} | {drawing_type.replace('_', ' ').title()}", fontsize=12)
    
    # Scale label placement (difficulty)
    if difficulty == 'obvious':
        page.insert_text((width - margin - 100, height - margin + 20), f"Scale {scale_text}", fontsize=10)
    elif difficulty == 'subtle':
        page.insert_text((margin + 200, margin + 20), scale_text, fontsize=6) # Small, weird spot
    # 'missing' = no text
    
    # Grid logic
    grid_count = {'simple': 4, 'medium': 6, 'complex': 9}[complexity]
    grid_x = random.randint(grid_count-1, grid_count+1)
    grid_y = random.randint(grid_count-1, grid_count+1)
    spacing_x = (draw_area.width - 60) / grid_x
    spacing_y = (draw_area.height - 60) / grid_y
    start_x, start_y = draw_area.x0 + 30, draw_area.y0 + 30
    
    # Draw Grid
    for i in range(grid_x + 1):
        x = start_x + i * spacing_x
        page.draw_line((x, draw_area.y0), (x, draw_area.y1), color=(0.7, 0.7, 0.7), width=0.5, dashes="[2] 0")
    for i in range(grid_y + 1):
        y = start_y + i * spacing_y
        page.draw_line((draw_area.x0, y), (draw_area.x1, y), color=(0.7, 0.7, 0.7), width=0.5, dashes="[2] 0")

    # Column / node symbols at every grid intersection
    # Plan views (framing_plan, floor, roof): filled square — standard column symbol
    # Elevation: filled circle — column centreline marker
    # Detail: hollow square — connection node marker
    col_size = {'simple': 5, 'medium': 7, 'complex': 9}[complexity]
    for j in range(grid_y + 1):
        for i in range(grid_x + 1):
            nx, ny = start_x + i * spacing_x, start_y + j * spacing_y
            # Respect l-shape cutout
            if building_type == 'l-shape' and i > grid_x / 2 and j > grid_y / 2:
                continue
            half = col_size / 2
            if drawing_type in ('framing_plan', 'floor', 'roof'):
                page.draw_rect(
                    fitz.Rect(nx - half, ny - half, nx + half, ny + half),
                    color=(0, 0, 0), fill=(0, 0, 0), width=0,
                )
            elif drawing_type == 'elevation':
                page.draw_circle((nx, ny), half, color=(0, 0, 0), fill=(0, 0, 0))
            else:  # detail
                page.draw_rect(
                    fitz.Rect(nx - half, ny - half, nx + half, ny + half),
                    color=(0, 0, 0), fill=None, width=1,
                )

    # Member Generation
    members_truth = []
    mark_counts = {}
    pts_to_m = (25.4 / 72 / 1000) * scale_ratio
    
    # Layout generation based on type
    potential_members = []
    for j in range(grid_y + 1):
        for i in range(grid_x + 1):
            x, y = start_x + i * spacing_x, start_y + j * spacing_y
            
            # Horizontal/Vertical
            if i < grid_x: potential_members.append(((x, y), (x + spacing_x, y), 'horizontal'))
            if j < grid_y: potential_members.append(((x, y), (x, y + spacing_y), 'vertical'))
            
            # Diagonals (Braces) - 20% chance if medium/complex
            if (complexity != 'simple' or drawing_type == 'elevation') and i < grid_x and j < grid_y:
                if random.random() < 0.2:
                    potential_members.append(((x, y), (x + spacing_x, y + spacing_y), 'diagonal'))

    for p1, p2, orientation in potential_members:
        # Density control
        skip_prob = 0.3 if complexity == 'simple' else 0.1
        if random.random() < skip_prob: continue
        
        # Drawing type mask
        if building_type == 'l-shape' and p1[0] > start_x + (grid_x*spacing_x)/2 and p1[1] > start_y + (grid_y*spacing_y)/2:
            continue

        # Draw line
        lw = 2.0 if complexity == 'complex' and random.random() > 0.8 else 1.2 # Varying line weight
        page.draw_line(p1, p2, color=(0, 0, 0), width=lw)
        
        # Member Details
        m_type = random.choice(MEMBER_TYPES) if drawing_type != 'detail' else 'other'
        MARK_PREFIX = {'beam': 'B', 'column': 'C', 'brace': 'BR', 'purlin': 'P', 'rafter': 'R', 'other': 'X'}
        mark = f"{MARK_PREFIX.get(m_type, 'X')}{random.randint(1, 50):02d}"
        dist_pts = ((p1[0]-p2[0])**2 + (p1[1]-p2[1])**2)**0.5
        length_m = round(dist_pts * pts_to_m, 3)
        
        # Mark only case
        is_mark_only = random.random() < 0.05
        label_text = f"{mark}" if is_mark_only else f"{mark} - {length_m}m"
        
        # Labeling
        fs = 8 if legibility == 'clear' else 5 if legibility == 'small' else 9
        mid_x, mid_y = (p1[0] + p2[0]) / 2, (p1[1] + p2[1]) / 2
        
        # Adversarial overlap
        if legibility == 'overlapping' and random.random() < 0.3:
            mid_x += random.uniform(-10, 10)
            
        if orientation == 'horizontal':
            page.insert_text((mid_x - 10, mid_y - 2), mark, fontsize=fs)
        elif orientation == 'vertical':
            page.insert_text((mid_x + 2, mid_y + 10), mark, fontsize=fs, rotate=90)
        else: # Diagonal
            page.insert_text((mid_x + 5, mid_y), mark, fontsize=fs)

        mark_counts[mark] = mark_counts.get(mark, 0) + 1
        bbox = [min(p1[0], p2[0]) - 5, min(p1[1], p2[1]) - 5, max(p1[0], p2[0]) + 5, max(p1[1], p2[1]) + 5]
        
        members_truth.append({
            'pdf_id': pdf_id, 'page_num': page_num, 'mark': mark, 'label_text': label_text,
            'length_m': None if is_mark_only else length_m, 'section': random.choice([None, None, 'UC152x152x23', 'UC203x203x46', 'UC254x254x73', 'UB203x133x25', 'UB254x146x31', 'UB305x165x40', 'RHS100x100x5', 'PFC180']) if random.random() > 0.5 else None,
            'member_type': m_type, 'orientation': orientation, 'scale': scale_text,
            'bbox_pts': json.dumps(bbox), 'is_duplicate_mark': False, 'is_mark_only': is_mark_only,
            'is_ambiguous': legibility != 'clear', 'crosses_scale_region': False
        })

    # Metadata for scale
    scale_truth = {
        'pdf_id': pdf_id, 'page_num': page_num, 'scale_ratio': float(scale_ratio),
        'scale_text': scale_text, 'region_bbox': None, 'detection_difficulty': difficulty
    }
    
    return members_truth, scale_truth, mark_counts, legibility

def main():
    output_dir = Path("notebooks/generated_samples")
    output_dir.mkdir(parents=True, exist_ok=True)
    
    all_index, all_members, all_scales = [], [], []
    
    print(f"Generating 100 Stratified PDFs in {output_dir}...")
    for i in range(100):
        pdf_id = f"plan_{i+1:03d}"
        filename = output_dir / f"generated_{pdf_id}.pdf"
        doc = fitz.open()
        
        # Stratify Page Count
        page_count = random.choices([1, 2, 3], weights=[0.7, 0.2, 0.1])[0]
        
        # Document level stratification
        b_type = random.choice(['rect', 'l-shape'])
        complexity = random.choice(COMPLEXITY_LEVELS)
        drawing_type = random.choice(DRAWING_TYPES)
        
        doc_members, doc_scales, doc_marks = [], [], {}
        doc_legibilities = []

        for p in range(page_count):
            m_truth, s_truth, m_counts, leg = generate_page(pdf_id, p, doc, b_type, complexity, drawing_type)
            doc_members.extend(m_truth)
            doc_scales.append(s_truth)
            doc_legibilities.append(leg)
            for k, v in m_counts.items(): doc_marks[k] = doc_marks.get(k, 0) + v

        # Worst legibility across all pages
        legibility_rank = {'clear': 0, 'small': 1, 'overlapping': 2}
        doc_legibility = max(doc_legibilities, key=lambda l: legibility_rank[l])
            
        # Update duplicates
        for m in doc_members:
            if doc_marks[m['mark']] > 1: m['is_duplicate_mark'] = True

        doc.save(str(filename))
        doc.close()
        
        all_members.extend(doc_members)
        all_scales.extend(doc_scales)
        all_index.append({
            'pdf_id': pdf_id, 'filename': filename.name, 'page_count': page_count,
            'drawing_type': drawing_type, 'complexity': complexity,
            'total_members': len(doc_marks), 'total_annotations': len(doc_members),
            'has_multiple_scales': len(set(s['scale_ratio'] for s in doc_scales)) > 1,
            'has_title_block': True,
            'line_weight_clean': complexity != 'complex', 'text_legibility': doc_legibility,
            'building_type': b_type,
            'notes': f"Stratified: {drawing_type}, {complexity}, {b_type}"
        })
        
        if (i+1) % 10 == 0: print(f"  Generated {i+1}/100")

    # Save CSVs
    for data, name in [(all_index, "pdf_index.csv"), (all_members, "members_truth.csv"), (all_scales, "scales_truth.csv")]:
        with open(output_dir / name, "w", newline="") as f:
            writer = csv.DictWriter(f, fieldnames=data[0].keys())
            writer.writeheader()
            writer.writerows(data)

    print(f"Done! Dataset at {output_dir}")

if __name__ == "__main__":
    main()
