"""Generate docs/architecture_erd.svg from the ERD in docs/architecture.md.

Run: python docs/generate_erd_svg.py
Relationships are the 14 FOREIGN KEY constraints in sql/01_schema_rbac.sql.
If the schema changes, update the TABLES/EDGES lists below AND the Mermaid
block in docs/architecture.md, then re-run this script.
Standard library only. No Mermaid CLI needed.
"""
from collections import defaultdict
from pathlib import Path
from xml.sax.saxutils import escape

ROOT = Path(__file__).resolve().parent.parent
OUT = ROOT / "docs" / "architecture_erd.svg"

BOX_W = 260
BOX_H = 126
LEFT_X = 30
RIGHT_X = 690
YS = [30, 240, 450, 660, 870]

TABLES = {
    "departments": ("LEFT", 0, [("department_id", "uuid", "PK"), ("department_code", "string", "UQ"), ("department_name", "string", ""), ("location", "string", ""), ("created_at", "timestamp", "")]),
    "citizens": ("LEFT", 1, [("citizen_id", "uuid", "PK"), ("philsys_id", "string", ""), ("first_name", "string", ""), ("last_name", "string", ""), ("barangay", "string", "")]),
    "businesses": ("LEFT", 2, [("business_id", "uuid", "PK"), ("citizen_id", "uuid", "FK"), ("business_name", "string", ""), ("registration_number", "string", ""), ("tin_number", "string", "")]),
    "staff": ("LEFT", 3, [("staff_id", "uuid", "PK"), ("department_id", "uuid", "FK"), ("employee_number", "string", ""), ("email", "string", ""), ("role_level", "string", "")]),
    "facilities": ("LEFT", 4, [("facility_id", "uuid", "PK"), ("department_id", "uuid", "FK"), ("facility_code", "string", ""), ("facility_name", "string", ""), ("status", "string", "")]),
    "business_permits": ("RIGHT", 0, [("permit_id", "uuid", "PK"), ("business_id", "uuid", "FK"), ("citizen_id", "uuid", "FK"), ("approved_by_staff_id", "uuid", "FK"), ("permit_status", "string", "")]),
    "complaints": ("RIGHT", 1, [("complaint_id", "uuid", "PK"), ("citizen_id", "uuid", "FK"), ("department_id", "uuid", "FK"), ("assigned_staff_id", "uuid", "FK"), ("status", "string", "")]),
    "service_requests": ("RIGHT", 2, [("request_id", "uuid", "PK"), ("citizen_id", "uuid", "FK"), ("department_id", "uuid", "FK"), ("assigned_staff_id", "uuid", "FK"), ("status", "string", "")]),
    "assets": ("RIGHT", 3, [("asset_id", "uuid", "PK"), ("facility_id", "uuid", "FK"), ("department_id", "uuid", "FK"), ("asset_tag", "string", ""), ("condition", "string", "")]),
    "system_audit_logs": ("RIGHT", 4, [("audit_id", "bigint", "PK"), ("table_name", "string", ""), ("action_type", "string", ""), ("database_user", "string", ""), ("timestamp", "timestamp", "")]),
}

EDGES = [
    ("departments", "staff", "fk_staff_department", (160, 205)),
    ("departments", "complaints", "fk_complaint_dept", None),
    ("departments", "service_requests", "fk_service_dept", None),
    ("departments", "facilities", "fk_facility_dept", (160, 625)),
    ("departments", "assets", "fk_asset_dept", None),
    ("citizens", "businesses", "fk_business_citizen", (160, 415)),
    ("citizens", "business_permits", "fk_permit_citizen", None),
    ("citizens", "complaints", "fk_complaint_citizen", None),
    ("citizens", "service_requests", "fk_service_citizen", None),
    ("businesses", "business_permits", "fk_permit_business", None),
    ("staff", "business_permits", "fk_permit_staff", None),
    ("staff", "complaints", "fk_complaint_staff", None),
    ("staff", "service_requests", "fk_service_staff", None),
    ("facilities", "assets", "fk_asset_facility", None),
]

CHANNELS = {
    ("departments", "staff"): 8,
    ("citizens", "businesses"): 14,
    ("departments", "facilities"): 20,
}


def box_xy(name):
    col, row, _ = TABLES[name]
    x = LEFT_X if col == "LEFT" else RIGHT_X
    return x, YS[row]


def main():
    parts = []
    parts.append('<svg xmlns="http://www.w3.org/2000/svg" width="980" height="1030" viewBox="0 0 980 1030" font-family="monospace">')
    parts.append('<defs><marker id="arrow" viewBox="0 0 8 8" refX="7" refY="4" markerWidth="8" markerHeight="8" orient="auto"><path d="M0,0 L8,4 L0,8 z" fill="#64748b"/></marker></defs>')
    parts.append('<rect x="0" y="0" width="980" height="1030" fill="#ffffff"/>')
    parts.append('<text x="30" y="24" font-size="16" font-weight="bold" fill="#0f172a" font-family="sans-serif">Project Sentinel - Entity Relationship Diagram (10 tables, 14 foreign keys)</text>')

    slot = defaultdict(int)
    for parent, child, label, label_pos in EDGES:
        px, py = box_xy(parent)
        cx, cy = box_xy(child)
        if px == cx:
            ch = CHANNELS[(parent, child)]
            d = f"M {px + BOX_W // 2} {py + BOX_H} H {ch} V {cy} H {cx + BOX_W // 2}"
            lx, ly = label_pos
            parts.append(f'<path d="{d}" fill="none" stroke="#64748b" stroke-width="1.5" marker-end="url(#arrow)"/>')
            parts.append(f'<text x="{lx}" y="{ly}" font-size="10" fill="#475569" text-anchor="middle" paint-order="stroke" stroke="#ffffff" stroke-width="3">{escape(label)}</text>')
        else:
            x1, y1 = px + BOX_W, py + 13
            x2, y2 = cx, cy + 13
            mx = (x1 + x2) / 2
            d = f"M {x1} {y1} C {mx} {y1}, {mx} {y2}, {x2} {y2}"
            parts.append(f'<path d="{d}" fill="none" stroke="#64748b" stroke-width="1.5" marker-end="url(#arrow)"/>')
            n = slot[child]
            slot[child] += 1
            lx = 680
            ly = y2 - 8 - 14 * n
            parts.append(f'<text x="{lx}" y="{ly}" font-size="10" fill="#475569" text-anchor="end" paint-order="stroke" stroke="#ffffff" stroke-width="3">{escape(label)}</text>')

    for name, (col, row, cols) in TABLES.items():
        x, y = box_xy(name)
        parts.append(f'<rect x="{x}" y="{y}" width="{BOX_W}" height="{BOX_H}" rx="8" fill="#ffffff" stroke="#334155" stroke-width="1.5"/>')
        parts.append(f'<rect x="{x}" y="{y}" width="{BOX_W}" height="26" rx="8" fill="#1e3a5f"/>')
        parts.append(f'<rect x="{x}" y="{y + 13}" width="{BOX_W}" height="13" fill="#1e3a5f"/>')
        parts.append(f'<text x="{x + 10}" y="{y + 18}" font-size="13" font-weight="bold" fill="#ffffff">{escape(name)}</text>')
        for k, (cname, ctype, key) in enumerate(cols):
            ry = y + 26 + k * 20
            weight = "bold" if key == "PK" else "normal"
            parts.append(f'<text x="{x + 10}" y="{ry + 14}" font-size="11" font-weight="{weight}" fill="#334155">{escape(cname)}</text>')
            parts.append(f'<text x="{x + BOX_W - 10}" y="{ry + 14}" font-size="11" fill="#64748b" text-anchor="end">{escape(ctype + (" " + key if key else ""))}</text>')
            if k:
                parts.append(f'<line x1="{x}" y1="{ry}" x2="{x + BOX_W}" y2="{ry}" stroke="#e2e8f0" stroke-width="1"/>')

    parts.append('<text x="30" y="1022" font-size="11" fill="#64748b" font-family="sans-serif">system_audit_logs has no foreign keys. Source: sql/01_schema_rbac.sql. Mermaid source: docs/architecture.md section 3.</text>')
    parts.append("</svg>")
    OUT.write_text("\n".join(parts) + "\n", encoding="utf-8")
    print(f"wrote {OUT} ({OUT.stat().st_size} bytes)")


if __name__ == "__main__":
    main()