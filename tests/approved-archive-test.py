import gzip
import hashlib
import importlib.util
import json
from pathlib import Path
import sqlite3
import tempfile
import unittest
import zipfile

ROOT=Path(__file__).resolve().parents[1]
spec=importlib.util.spec_from_file_location("importer",ROOT/"scripts/import-approved-archive.py")
mod=importlib.util.module_from_spec(spec)
spec.loader.exec_module(mod)
class TestArchive(unittest.TestCase):
    def test_allowlist(self):
        with tempfile.TemporaryDirectory() as tmp:
            p=Path(tmp)
            z=p/"input.zip"
            raw="<h1>ספר בדיקה</h1>\nטקסט בדיקה\n".encode()
            with zipfile.ZipFile(z,"w") as f:
                f.writestr("books/approved.txt",raw)
                f.writestr("books/unapproved.txt","SECRET TEST")
            data=dict(releaseId="test",writtenPermission=True,netfreeConfirmed=True,nonCommercial=True,permissionRef="synthetic",netfreeEvidence="synthetic",archiveSha256=hashlib.sha256(z.read_bytes()).hexdigest(),books=[dict(path="books/approved.txt",sha256=hashlib.sha256(raw).hexdigest(),redistributionAllowed=True,private=False,title="ספר בדיקה",version="בדיקה",license="test",attribution="test",redistributionEvidence="test",references={"Bava Metzia.71b":[2,2]})])
            m=p/"manifest.json"
            m.write_text(json.dumps(data),encoding="utf8")
            out=p/"out"
            result=mod.run(z,m,out)
            self.assertEqual(result["books"],1)
            self.assertEqual(result["passages"],2)
            db=sqlite3.connect(":memory:")
            for name in ["0019_otzaria_sources.sql","0020_otzaria_catalog.sql","0021_otzaria_r2.sql"]:
                db.executescript((ROOT/"migrations"/name).read_text())
            for b in result["batches"]:
                sql=(out/b["name"]).read_text()
                self.assertNotIn("SECRET TEST",sql)
                db.executescript(sql)
            self.assertEqual(db.execute("SELECT active FROM otzaria_releases").fetchone()[0],0)
            self.assertEqual(db.execute("SELECT count(*) FROM otzaria_books").fetchone()[0],1)
            for obj in result["objects"]:
                path=out/"objects"/(obj["sha256"]+".json.gz")
                self.assertEqual(hashlib.sha256(path.read_bytes()).hexdigest(),obj["sha256"])
                self.assertNotIn(b"SECRET TEST",gzip.decompress(path.read_bytes()))
            self.assertEqual(db.execute("SELECT count(*) FROM otzaria_passages WHERE paragraphs='[]' AND object_key IS NOT NULL").fetchone()[0],2)
            data["books"][0]["private"]=True
            m.write_text(json.dumps(data),encoding="utf8")
            with self.assertRaises(ValueError):
                mod.run(z,m,p/"denied")
            self.assertFalse((p/"denied"/"complete.json").exists())

if __name__=="__main__":
    unittest.main()
