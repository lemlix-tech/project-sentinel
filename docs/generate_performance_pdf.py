"""Generate docs/performance_report.pdf from docs/performance_report.md.

Run: python docs/generate_performance_pdf.py
If the .md changes, re-run this script. Never edit the PDF by hand.
Uses only the standard library plus reportlab (pip install reportlab).
"""
import re
import sys
from datetime import date
from pathlib import Path
from xml.sax.saxutils import escape

from reportlab.lib import colors
from reportlab.lib.pagesizes import A4
from reportlab.lib.styles import ParagraphStyle, getSampleStyleSheet
from reportlab.lib.units import mm
from reportlab.platypus import (
    HRFlowable,
    ListFlowable,
    ListItem,
    PageBreak,
    Paragraph,
    Preformatted,
    SimpleDocTemplate,
    Spacer,
    Table,
    TableStyle,
)

ROOT = Path(__file__).resolve().parent.parent
MD_PATH = ROOT / "docs" / "performance_report.md"
PDF_PATH = ROOT / "docs" / "performance_report.pdf"

styles = getSampleStyleSheet()
TITLE = ParagraphStyle("Title2", parent=styles["Title"], fontSize=20, leading=24, spaceAfter=4)
H1 = ParagraphStyle("H1", parent=styles["Heading1"], fontSize=16, leading=20, spaceBefore=14, spaceAfter=6)
H2 = ParagraphStyle("H2", parent=styles["Heading2"], fontSize=13, leading=17, spaceBefore=12, spaceAfter=4)
H3 = ParagraphStyle("H3", parent=styles["Heading3"], fontSize=11, leading=14, spaceBefore=10, spaceAfter=3)
BODY = ParagraphStyle("Body", parent=styles["BodyText"], fontSize=10, leading=14, spaceAfter=6)
BULLET = ParagraphStyle("Bullet", parent=BODY, leftIndent=14, bulletIndent=4, spaceAfter=3)
CODE = ParagraphStyle("Code", parent=styles["Code"], fontSize=8, leading=10, textColor=colors.HexColor("#1e293b"))
CELL = ParagraphStyle("Cell", parent=BODY, fontSize=8.5, leading=11, spaceAfter=0)
CELL_HEAD = ParagraphStyle("CellHead", parent=CELL, textColor=colors.white, fontName="Helvetica-Bold")


def inline(text):
    text = escape(text)
    text = re.sub(r"`([^`]+)`", r'<font face="Courier">\1</font>', text)
    text = re.sub(r"\*\*([^*]+)\*\*", r"<b>\1</b>", text)
    text = re.sub(r"(?<!\*)\*([^*]+)\*(?!\*)", r"<i>\1</i>", text)
    return text


def is_table_row(line):
    return line.strip().startswith("|") and line.strip().endswith("|")


def parse_table(lines, start):
    rows = []
    i = start
    while i < len(lines) and is_table_row(lines[i]):
        cells = [c.strip() for c in lines[i].strip().strip("|").split("|")]
        rows.append(cells)
        i += 1
    # Drop the separator row (---) if present as the second row.
    if len(rows) > 1 and all(set(c) <= set("-: ") and c for c in rows[1]):
        rows.pop(1)
    return rows, i


def build_table(rows, width):
    header = [Paragraph(inline(c), CELL_HEAD) for c in rows[0]]
    body = [[Paragraph(inline(c), CELL) for c in row] for row in rows[1:]]
    col_width = width / max(1, len(rows[0]))
    table = Table([header] + body, colWidths=[col_width] * len(rows[0]), repeatRows=1)
    table.setStyle(
        TableStyle(
            [
                ("BACKGROUND", (0, 0), (-1, 0), colors.HexColor("#0f172a")),
                ("GRID", (0, 0), (-1, -1), 0.4, colors.HexColor("#94a3b8")),
                ("VALIGN", (0, 0), (-1, -1), "TOP"),
                ("TOPPADDING", (0, 0), (-1, -1), 4),
                ("BOTTOMPADDING", (0, 0), (-1, -1), 4),
                ("LEFTPADDING", (0, 0), (-1, -1), 5),
                ("RIGHTPADDING", (0, 0), (-1, -1), 5),
                ("ROWBACKGROUNDS", (0, 1), (-1, -1), [colors.white, colors.HexColor("#f1f5f9")]),
            ]
        )
    )
    return table


def footer(canvas, doc):
    canvas.saveState()
    canvas.setFont("Helvetica", 8)
    canvas.setFillColor(colors.HexColor("#64748b"))
    canvas.drawString(15 * mm, 12 * mm, "Project Sentinel - Performance Report - generated from docs/performance_report.md")
    canvas.drawRightString(A4[0] - 15 * mm, 12 * mm, f"Page {doc.page}")
    canvas.restoreState()


def main():
    if not MD_PATH.exists():
        print(f"missing: {MD_PATH}")
        sys.exit(1)
    lines = MD_PATH.read_text(encoding="utf-8").splitlines()
    story = []
    width = A4[0] - 30 * mm
    story.append(Paragraph("Project Sentinel", ParagraphStyle("Kicker", parent=BODY, textColor=colors.HexColor("#64748b"), spaceAfter=0)))
    story.append(Paragraph(f"Performance report generated {date.today().isoformat()} from docs/performance_report.md. If the .md changes, re-run: python docs/generate_performance_pdf.py", ParagraphStyle("Note", parent=BODY, fontSize=9, leading=12, textColor=colors.HexColor("#64748b"))))
    story.append(Spacer(1, 4))
    story.append(HRFlowable(width="100%", thickness=0.6, color=colors.HexColor("#94a3b8")))
    i = 0
    para = []
    in_code = False
    code_lines = []

    def flush_para():
        nonlocal para
        if para:
            story.append(Paragraph(inline(" ".join(para)), BODY))
            para = []

    while i < len(lines):
        line = lines[i]
        stripped = line.strip()
        if stripped.startswith("```"):
            flush_para()
            if not in_code:
                in_code = True
                code_lines = []
            else:
                in_code = False
                story.append(Preformatted("\n".join(code_lines), CODE, backColor=colors.HexColor("#f1f5f9"), borderPadding=(6, 6, 6)))
            i += 1
            continue
        if in_code:
            code_lines.append(line)
            i += 1
            continue
        if is_table_row(line):
            flush_para()
            rows, i = parse_table(lines, i)
            if rows:
                story.append(build_table(rows, width))
                story.append(Spacer(1, 6))
            continue
        if stripped.startswith("# "):
            flush_para()
            story.append(Paragraph(inline(stripped[2:]), H1))
        elif stripped.startswith("## "):
            flush_para()
            story.append(Paragraph(inline(stripped[3:]), H2))
        elif stripped.startswith("### "):
            flush_para()
            story.append(Paragraph(inline(stripped[4:]), H3))
        elif stripped in ("---", "***", "___"):
            flush_para()
            story.append(HRFlowable(width="100%", thickness=0.6, color=colors.HexColor("#94a3b8")))
            story.append(Spacer(1, 4))
        elif stripped.startswith("- ") or stripped.startswith("* "):
            flush_para()
            story.append(Paragraph(inline(stripped[2:]), BULLET, bulletText="\u2022"))
        elif re.match(r"^\d+\. ", stripped):
            flush_para()
            text = re.sub(r"^\d+\. ", "", stripped)
            story.append(Paragraph(inline(text), BULLET, bulletText="\u2022"))
        elif stripped == "":
            flush_para()
        else:
            para.append(stripped)
        i += 1
    flush_para()
    if in_code:
        story.append(Preformatted("\n".join(code_lines), CODE, backColor=colors.HexColor("#f1f5f9"), borderPadding=(6, 6, 6)))

    doc = SimpleDocTemplate(
        str(PDF_PATH),
        pagesize=A4,
        leftMargin=15 * mm,
        rightMargin=15 * mm,
        topMargin=15 * mm,
        bottomMargin=18 * mm,
        title="Project Sentinel - Performance Report",
    )
    doc.build(story, onFirstPage=footer, onLaterPages=footer)
    print(f"wrote {PDF_PATH} ({PDF_PATH.stat().st_size} bytes)")


if __name__ == "__main__":
    main()