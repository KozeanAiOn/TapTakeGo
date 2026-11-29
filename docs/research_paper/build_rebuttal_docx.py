import docx
from docx.shared import Inches, Pt, RGBColor
from docx.enum.text import WD_ALIGN_PARAGRAPH
from docx.oxml import parse_xml
from docx.oxml.ns import nsdecls

doc = docx.Document()

# Page Margins 1 inch
for section in doc.sections:
    section.top_margin = Inches(1.0)
    section.bottom_margin = Inches(1.0)
    section.left_margin = Inches(1.0)
    section.right_margin = Inches(1.0)

def format_run(run, font_name="Times New Roman", size_pt=11, bold=False, italic=False, color=(0,0,0)):
    run.font.name = font_name
    run.font.size = Pt(size_pt)
    run.bold = bold
    run.italic = italic
    run.font.color.rgb = RGBColor(*color)

with open(r"C:\Users\thang\Desktop\tap-take-go\response_to_reviewers.md", "r", encoding="utf-8") as f:
    lines = f.readlines()

for line in lines:
    line_str = line.strip()
    if not line_str:
        continue
    if line_str.startswith("# "):
        p = doc.add_paragraph()
        r = p.add_run(line_str[2:])
        format_run(r, size_pt=16, bold=True, color=(30, 58, 138))
        p.alignment = WD_ALIGN_PARAGRAPH.CENTER
    elif line_str.startswith("## "):
        p = doc.add_paragraph()
        r = p.add_run(line_str[3:])
        format_run(r, size_pt=13, bold=True, color=(30, 58, 138))
    elif line_str.startswith("### "):
        p = doc.add_paragraph()
        r = p.add_run(line_str[4:])
        format_run(r, size_pt=11.5, bold=True, color=(15, 23, 42))
    elif line_str.startswith("> "):
        p = doc.add_paragraph()
        # Add background or left indent
        p.paragraph_format.left_indent = Inches(0.3)
        r = p.add_run(line_str[2:].replace("*", ""))
        format_run(r, size_pt=10, italic=True, color=(71, 85, 105))
    elif line_str.startswith("- **Response:**") or line_str.startswith("- **"):
        p = doc.add_paragraph()
        p.paragraph_format.left_indent = Inches(0.3)
        parts = line_str[2:].split("**")
        if len(parts) >= 3:
            r1 = p.add_run(parts[1])
            format_run(r1, size_pt=10.5, bold=True, color=(2, 132, 199))
            r2 = p.add_run(parts[2].replace("**", ""))
            format_run(r2, size_pt=10.5)
        else:
            r = p.add_run(line_str[2:])
            format_run(r, size_pt=10.5)
    elif line_str.startswith("  - "):
        p = doc.add_paragraph()
        p.paragraph_format.left_indent = Inches(0.6)
        r = p.add_run("• " + line_str[4:].replace("**", ""))
        format_run(r, size_pt=10)
    else:
        p = doc.add_paragraph()
        clean_text = line_str.replace("**", "").replace("*", "")
        r = p.add_run(clean_text)
        format_run(r, size_pt=10.5)

output_docx = r"C:\Users\thang\Desktop\tap-take-go\Response_to_Reviewers_FINAL.docx"
doc.save(output_docx)
print("Saved Response_to_Reviewers_FINAL.docx")
