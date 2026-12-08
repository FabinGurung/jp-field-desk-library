import json
import tempfile
import unittest
from pathlib import Path

from publish_library import build, verified_drive_url, resource_group


class LibraryPublicationTest(unittest.TestCase):
    def test_working_drawings_are_a_separate_presentation_group(self):
        self.assertEqual(resource_group({"category": "working_drawings", "document_slot": "Site setting-out"}), "working-drawings")
        self.assertEqual(resource_group({"category": "issued_reports", "document_slot": "Structural drawing"}), "drawings")

    def test_verified_drive_links_match_id_and_mime_type(self):
        file_id = "SyntheticApprovedOutput"
        folder = f"https://drive.google.com/drive/folders/{file_id}"
        self.assertEqual(verified_drive_url(folder, file_id, "application/vnd.google-apps.folder"), folder)
        with self.assertRaisesRegex(ValueError, "verified Drive file"):
            verified_drive_url(folder, file_id, "application/pdf")
        native = f"https://docs.google.com/document/d/{file_id}/edit?usp=sharing"
        mime = "application/vnd.google-apps.document"
        self.assertEqual(verified_drive_url(native, file_id, mime), f"https://drive.google.com/file/d/{file_id}/view")
        with self.assertRaisesRegex(ValueError, "verified Drive file"):
            verified_drive_url(native, "DifferentApprovedOutput", mime)
        with self.assertRaisesRegex(ValueError, "verified Drive file"):
            verified_drive_url(native, file_id, "application/vnd.google-apps.spreadsheet")

    def test_live_sources_keep_project_links_separate_and_gate_drive_targets(self):
        file_id = "synthetic_public_file_id"
        doc_id = "synthetic_document_file_id"
        tables = {
            "resources": [
                ["Resource ID", "Publish", "Source Drive File ID", "Source URL", "Project ID",
                 "Project Name", "Site Reference", "Display Name", "Category", "Format", "Sort Priority", "Approval Status", "Discipline", "Revision Note"],
                ["RES-001", True, file_id, f"https://drive.google.com/file/d/{file_id}/view", "PRJ-000001",
                 "Example", "P001", "Field plan", "issued_reports", "PDF", 1, "Approved", "Architecture", "Final issue confirmed"],
                ["RES-002", False, "private", "https://example.org/private", "PRJ-000001",
                 "Example", "P001", "Private", "issued_reports", "PDF", 1, "Unverified", "Architecture", "Issue/revision not independently certified"],
            ],
            "packets": [
                ["Document ID", "Publish", "Project ID", "Company Project Code", "Project Name", "Locality",
                 "Drive File ID", "Role", "Language", "Title", "Version", "Pages", "Approval"],
                ["DOC-001", True, "PRJ-000001", "REB-001", "Example", "Ward 1", doc_id,
                 "A", "en", "Agreement", "v1", 2, "Signed"],
            ],
            "readback": [
                ["Record ID", "Drive File ID", "MIME Type", "Modified At", "Access Mode", "Checked On", "Admission Basis"],
                ["RES-001", file_id, "application/pdf", "2026-11-09T00:00:00Z", "PUBLIC_LINK", "2026-11-09", "LEGACY_PUBLIC_ROUTE"],
                ["DOC-001", doc_id, "application/pdf", "2026-11-09T00:00:00Z", "DRIVE_PERMISSION_REQUIRED", "2026-11-09", "LEGACY_PUBLIC_ROUTE"],
            ],
        }
        with tempfile.TemporaryDirectory() as temp:
            out = Path(temp)
            self.assertEqual(build(tables, out, "test"), (1, 1))
            catalog = json.loads((out / "catalog.json").read_text())
            self.assertEqual([r["id"] for r in catalog["resources"]], ["RES-001"])
            self.assertNotIn("Private", (out / "catalog.json").read_text())
            packet = json.loads((out / "document-packets.json").read_text())
            self.assertEqual(packet["documents"][0]["access"], "DRIVE_PERMISSION_REQUIRED")
            self.assertFalse((out / "catalog/public-index.v0.1.json").exists())
            self.assertTrue((out / "operations.html").exists())
            packet_page = (out / "resources/project-documents.html").read_text()
            self.assertIn('href="https://fabingurung.github.io/jp-site-operations/"', packet_page)
            self.assertNotIn("https://fabingurung.github.io/JP_Communication-Command-Centre-and-Resource-Hub/", packet_page)
            self.assertIn("https://fabingurung.github.io/jp-a7-system-registry/memory-wall.html",
                          (out / "index.html").read_text())
            self.assertFalse((out / "source-custody.json").exists())
            self.assertFalse((out / "field-payments.json").exists())
            with self.assertRaisesRegex(ValueError, "Stale Drive owner readback"):
                build(tables, out, "2026-12-20T12:00:00+05:45")
            tables["resources"][1][11] = "UNVERIFIED_AS_CURRENT_ISSUE"
            tables["packets"][1][12] = "Unsigned proposal"
            self.assertEqual(build(tables, out, "test"), (1, 1))
            catalog = json.loads((out / "catalog.json").read_text())
            self.assertEqual(catalog["resources"][0]["approval"], "UNVERIFIED_AS_CURRENT_ISSUE")
            packet = json.loads((out / "document-packets.json").read_text())
            self.assertEqual(packet["documents"][0]["approval"], "Unsigned proposal")
            tables["packets"][1][6] = "changed_file_id_123456"
            with self.assertRaisesRegex(ValueError, "matching Drive readback"):
                build(tables, out, "test")


if __name__ == "__main__":
    unittest.main()
