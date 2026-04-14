#!/usr/bin/env python3

from __future__ import annotations

import argparse
import copy
import math
import os
import re
import shutil
import zipfile
from pathlib import Path
from typing import Iterable
import xml.etree.ElementTree as ET


W_NS = "http://schemas.openxmlformats.org/wordprocessingml/2006/main"
W = f"{{{W_NS}}}"
NS = {"w": W_NS}


def remove_last_rendered_page_breaks(elem: ET.Element) -> None:
    for parent in elem.iter():
        for child in list(parent):
            if child.tag == f"{W}lastRenderedPageBreak":
                parent.remove(child)


def find_page_end_indices(body: ET.Element) -> list[int]:
    indices: list[int] = []
    for idx, child in enumerate(list(body)):
        if child.find(".//w:sectPr", NS) is not None:
            indices.append(idx)
    return indices


def build_chunk_document(
    root: ET.Element,
    children: list[ET.Element],
    body_sect_pr: ET.Element,
    start_idx: int,
    end_idx: int,
) -> bytes:
    new_root = copy.deepcopy(root)
    new_body = new_root.find("w:body", NS)
    if new_body is None:
        raise ValueError("DOCX body not found")

    for child in list(new_body):
        new_body.remove(child)

    for child in children[start_idx : end_idx + 1]:
        new_body.append(copy.deepcopy(child))

    new_body.append(copy.deepcopy(body_sect_pr))
    remove_last_rendered_page_breaks(new_root)
    return ET.tostring(new_root, encoding="utf-8", xml_declaration=True)


def chunk_ranges(total_pages: int, chunk_size: int) -> Iterable[tuple[int, int]]:
    for start_page in range(1, total_pages + 1, chunk_size):
        end_page = min(total_pages, start_page + chunk_size - 1)
        yield start_page, end_page


def safe_stem(name: str) -> str:
    return re.sub(r"\s+", " ", Path(name).stem).strip()


def split_docx(input_path: Path, output_dir: Path, chunk_size: int) -> list[Path]:
    output_dir.mkdir(parents=True, exist_ok=True)

    with zipfile.ZipFile(input_path) as src_zip:
        document_xml = src_zip.read("word/document.xml")
        root = ET.fromstring(document_xml)
        body = root.find("w:body", NS)
        if body is None:
            raise ValueError("DOCX body not found")

        body_children = list(body)
        if not body_children:
            raise ValueError("DOCX body is empty")

        body_sect_pr = body_children[-1]
        if body_sect_pr.tag != f"{W}sectPr":
            raise ValueError("Expected final body section properties")

        content_children = body_children[:-1]
        page_end_indices = find_page_end_indices(body)
        total_pages = len(page_end_indices)
        if total_pages == 0:
            raise ValueError("No saved page boundaries found in the DOCX")

        outputs: list[Path] = []
        start_child_idx = 0
        base_name = safe_stem(input_path.name)
        chunk_count = math.ceil(total_pages / chunk_size)

        for part_num, (start_page, end_page) in enumerate(
            chunk_ranges(total_pages, chunk_size), start=1
        ):
            end_child_idx = page_end_indices[end_page - 1]
            chunk_document_xml = build_chunk_document(
                root=root,
                children=content_children,
                body_sect_pr=body_sect_pr,
                start_idx=start_child_idx,
                end_idx=end_child_idx,
            )

            out_name = (
                f"{base_name} - part {part_num:02d} of {chunk_count:02d}"
                f" - pages {start_page}-{end_page}.docx"
            )
            out_path = output_dir / out_name

            with zipfile.ZipFile(input_path) as src, zipfile.ZipFile(
                out_path, "w", compression=zipfile.ZIP_DEFLATED
            ) as dst:
                for info in src.infolist():
                    if info.filename == "word/document.xml":
                        dst.writestr(info, chunk_document_xml)
                    else:
                        dst.writestr(info, src.read(info.filename))

            outputs.append(out_path)
            start_child_idx = end_child_idx + 1

    return outputs


def main() -> None:
    parser = argparse.ArgumentParser(description="Split a DOCX into page chunks")
    parser.add_argument("input", type=Path, help="Path to the source DOCX")
    parser.add_argument(
        "--pages-per-file",
        type=int,
        default=100,
        help="Number of pages per output DOCX (default: 100)",
    )
    parser.add_argument(
        "--output-dir",
        type=Path,
        help="Directory for output files (default: sibling folder next to the input)",
    )
    args = parser.parse_args()

    input_path = args.input.expanduser().resolve()
    if not input_path.exists():
        raise SystemExit(f"Input file not found: {input_path}")

    if args.pages_per_file <= 0:
        raise SystemExit("--pages-per-file must be greater than 0")

    if args.output_dir is None:
        output_dir = input_path.parent / f"{safe_stem(input_path.name)} - split"
    else:
        output_dir = args.output_dir.expanduser().resolve()

    outputs = split_docx(
        input_path=input_path,
        output_dir=output_dir,
        chunk_size=args.pages_per_file,
    )

    print(f"Created {len(outputs)} files in {output_dir}")
    for path in outputs:
        print(path)


if __name__ == "__main__":
    main()
