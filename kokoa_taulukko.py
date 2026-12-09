import argparse
import html
import json
import re
import xml.etree.ElementTree as ET
import zipfile
from collections import defaultdict
from pathlib import Path


ROOT = Path(__file__).resolve().parent
ANSWERS = ROOT / "abitti-vastaukset-2026-10-27.json"
SPREADSHEET_NS = "http://schemas.openxmlformats.org/spreadsheetml/2006/main"
DOCUMENT_REL_NS = "http://schemas.openxmlformats.org/officeDocument/2006/relationships"
PACKAGE_REL_NS = "http://schemas.openxmlformats.org/package/2006/relationships"
CONTENT_TYPES_NS = "http://schemas.openxmlformats.org/package/2006/content-types"
SCHOOL_WORD = re.compile(
    r"lukio|koulu|gymnas|school|skol|opisto|matematiikkalinja|\b(?:TSYK|SYK|Ressu)\b",
    re.I,
)
NUMBERED = re.compile(r"^([1-7])(?:\s*[.),:]\s*|\s+)(.*)$")
GENDER = re.compile(r"mies|nainen|poika|tyttö|male|female|femal|man|woman|pojke|flicka|m", re.I)


def extract_school(raw):
    text = re.sub(r"<br\s*/?>", "\n", raw, flags=re.I)
    lines = [" ".join(line.split()) for line in html.unescape(text).splitlines() if line.strip()]
    email_line = next((i for i, line in enumerate(lines) if re.search(r"\S+@\S+\.\S+", line)), len(lines))
    for line in lines[:email_line]:
        marker = NUMBERED.fullmatch(line)
        if marker and marker[1] == "3" and marker[2].strip():
            return marker[2].strip()
    for i, line in enumerate(lines[:email_line - 1]):
        gender = NUMBERED.sub(r"\2", line)
        if GENDER.fullmatch(gender):
            return NUMBERED.sub(r"\2", lines[i + 1])
    if len(lines) == 1 and email_line == 0:
        fields = lines[0].split(",")
        for field in fields[2:]:
            if "@" in field:
                break
            if SCHOOL_WORD.search(field):
                return field.strip()
    for line in lines[:email_line]:
        if SCHOOL_WORD.search(line) and not re.search(r"^lukion\b", line, re.I):
            return NUMBERED.sub(r"\2", line)
    return ""


def clean_school(school):
    school = re.sub(r"^(?:Koulu, paikkakunta|School, town):\s*", "", school)
    if school.startswith("SYK, "):
        school = school.removeprefix("SYK, ")
    school = school.split(",", 1)[0].strip()
    corrections = {
        ") Tietotien lukio valkeakoski.fi": "Tietotien lukio",
        "Forssa upper secondary school-Forssa city": "Forssa upper secondary school",
        "Helsingin Suomalainen Yhteiskoulu Helsinki": "Helsingin Suomalainen Yhteiskoulu",
        "Lahden yhteiskoulu Lahti": "Lahden yhteiskoulu",
        "Lappajärven Geolukio (Lappajärvi)": "Lappajärven Geolukio",
        "Lohjan Yhteislyseon Lukio (Lohja)": "Lohjan Yhteislyseon Lukio",
        "Martinlaakson lukio Vantaa": "Martinlaakson lukio",
        "Otaniemen lukio - Espoo": "Otaniemen lukio",
        "Otaniemen lukio Espoo": "Otaniemen lukio",
        "Ressu IB Helsinki": "Ressu IB",
        "Tulliportin normaalikoulun lukio Joensuu": "Tulliportin normaalikoulun lukio",
    }
    return corrections.get(school, school)


def collect_participants(answers_path):
    results = {}
    schools = defaultdict(set)
    rows = json.loads(answers_path.read_text(encoding="utf-8"))["vastaukset"]
    for row in rows:
        for student in row["data"]["students"]:
            email = (student.get("email") or "").strip()
            key = ("email", email.casefold()) if email else ("student", student["studentUuid"])
            name = " ".join(
                part.strip()
                for part in (student.get("firstNames"), student.get("lastName"))
                if part and part.strip()
            )
            score = student.get("totalScore")
            previous = results.get(key)
            if previous is None or (score is not None and (previous[2] is None or score > previous[2])):
                results[key] = (name, email, score)

            for answer in student["answers"]:
                if answer.get("displayNumber") != "2":
                    continue
                school = clean_school(extract_school(answer["content"]["value"]))
                if school:
                    schools[key].add(school)

    participants = []
    for key, result in results.items():
        choices = schools[key]
        school = next(iter(choices)) if len(choices) == 1 else ""
        participants.append((*result, school))
    return participants


def write_workbook(output_path, participants):
    # A single-sheet XLSX needs only these package definitions and the worksheet.
    content_types = f"""<Types xmlns="{CONTENT_TYPES_NS}">
  <Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>
  <Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>
  <Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>
</Types>"""
    package_relationships = f"""<Relationships xmlns="{PACKAGE_REL_NS}">
  <Relationship Id="rId1" Type="{DOCUMENT_REL_NS}/officeDocument" Target="xl/workbook.xml"/>
</Relationships>"""
    workbook = f"""<workbook xmlns="{SPREADSHEET_NS}" xmlns:r="{DOCUMENT_REL_NS}">
  <sheets><sheet name="Participants" sheetId="1" r:id="rId1"/></sheets>
</workbook>"""
    workbook_relationships = f"""<Relationships xmlns="{PACKAGE_REL_NS}">
  <Relationship Id="rId1" Type="{DOCUMENT_REL_NS}/worksheet" Target="worksheets/sheet1.xml"/>
</Relationships>"""

    sheet = ET.Element("worksheet", xmlns=SPREADSHEET_NS)
    columns = ET.SubElement(sheet, "cols")
    for index, width in enumerate((32, 40, 14, 54), start=1):
        ET.SubElement(columns, "col", min=str(index), max=str(index), width=str(width), customWidth="1")
    sheet_data = ET.SubElement(sheet, "sheetData")
    headers = ("Name", "Email", "Total score", "School name")
    for index, values in enumerate([headers, *participants], start=1):
        row = ET.SubElement(sheet_data, "row", r=str(index))
        for column, value in zip("ABCD", values):
            if value is None or value == "":
                continue
            cell = ET.SubElement(row, "c", r=f"{column}{index}")
            if isinstance(value, str):
                cell.set("t", "inlineStr")
                ET.SubElement(ET.SubElement(cell, "is"), "t").text = value
            else:
                ET.SubElement(cell, "v").text = str(value)
    ET.SubElement(sheet, "autoFilter", ref=f"A1:D{len(participants) + 1}")

    with zipfile.ZipFile(output_path, "x", compression=zipfile.ZIP_DEFLATED) as archive:
        archive.writestr("[Content_Types].xml", content_types)
        archive.writestr("_rels/.rels", package_relationships)
        archive.writestr("xl/workbook.xml", workbook)
        archive.writestr("xl/_rels/workbook.xml.rels", workbook_relationships)
        archive.writestr("xl/worksheets/sheet1.xml", ET.tostring(sheet, encoding="utf-8"))


def main():
    parser = argparse.ArgumentParser(
        description="Export participant names, emails, total scores, and schools from Abitti to Excel."
    )
    parser.add_argument(
        "--input", "--answers", dest="input_path", type=Path, default=ANSWERS, help="Abitti answers JSON"
    )
    parser.add_argument(
        "--output", type=Path, help="new workbook path (default: same path as the JSON, with .xlsx)"
    )
    args = parser.parse_args()
    output = args.output or args.input_path.with_suffix(".xlsx")
    if output.exists():
        parser.error(f"output already exists: {output}. Choose a new path with --output.")
    participants = collect_participants(args.input_path)
    write_workbook(output, participants)
    missing_schools = sum(not school for _, _, _, school in participants)
    print(f"{output}: {len(participants)} participants, {missing_schools} without a school")


if __name__ == "__main__":
    main()
