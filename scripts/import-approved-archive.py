"""Independent, local-only ZIP importer. Requires written permission and a pinned allowlist.
Never downloads, extracts, commits, or publishes anything. Python 3 standard library.
"""
import argparse
import gzip
import hashlib
import json
import os
from pathlib import Path, PurePosixPath
import re
import zipfile
from html.parser import HTMLParser
import unicodedata

REF = re.compile(r"[A-Za-z][A-Za-z ,'-]+\.[1-9]\d{0,2}(?:[ab]|\.[1-9]\d{0,2})?\Z")
HEX = re.compile(r"[a-f0-9]{64}\Z")
MAX_BOOK = 64 * 1024 * 1024
PAGE_LIMIT = 10000
BATCH_LIMIT = 500 * 1024

def require(value, limit):
    if not isinstance(value, str) or not value.strip() or len(value) > limit or "\x00" in value:
        raise ValueError("Missing or invalid manifest value")
    return value

def sql(s):
    return "'" + s.replace("'", "''") + "'"

def filehash(path):
    h = hashlib.sha256()
    with path.open("rb") as f:
        for chunk in iter(lambda: f.read(1024*1024), b""):
            h.update(chunk)
    return h.hexdigest()

class TextOnly(HTMLParser):
    def __init__(self):
        super().__init__(convert_charrefs=True)
        self.parts = []
    def handle_data(self, data):
        self.parts.append(data)
    def handle_starttag(self, tag, attrs):
        if tag in ("script","style","iframe","object","embed"):
            raise ValueError("Unexpected active markup")
        if tag in ("br","p","div","li"):
            self.parts.append(" ")
    def handle_endtag(self, tag):
        if tag in ("p","div","li"):
            self.parts.append(" ")

def plain(line):
    p = TextOnly()
    p.feed(line)
    p.close()
    return unicodedata.normalize("NFC", "".join(p.parts)).strip()

def pages(lines):
    group, size = [], 0
    for line in lines:
        if not line:
            continue
        # Split exceptional long lines without dropping any visible characters.
        for i in range(0, len(line), PAGE_LIMIT):
            part = line[i:i+PAGE_LIMIT]
            if group and (size+len(part)>PAGE_LIMIT or len(group)>=90):
                yield group
                group, size = [], 0
            group.append(part)
            size += len(part)
    if group:
        yield group

def run(archive, manifest, output):
    m = json.loads(manifest.read_text(encoding="utf-8"))
    if any(m.get(k) is not True for k in ("writtenPermission","netfreeConfirmed","nonCommercial")):
        raise ValueError("Written permission, NetFree confirmation and non-commercial confirmation are required")
    release = require(m.get("releaseId"),100)
    if not re.fullmatch(r"[A-Za-z0-9._-]+",release):
        raise ValueError("Invalid release ID")
    permission = require(m.get("permissionRef"),500)
    netfree = require(m.get("netfreeEvidence"),500)
    expected = require(m.get("archiveSha256"),64)
    if not HEX.fullmatch(expected) or filehash(archive)!=expected:
        raise ValueError("Archive checksum mismatch")
    books = m.get("books")
    if not isinstance(books,list) or not books:
        raise ValueError("Explicit per-file allowlist is required")
    # Require a new private output directory. Never overwrite or resume partial output.
    output.mkdir(mode=0o700, parents=False, exist_ok=False)
    count, part, pending, size = 0, 0, [], 0
    objects = {}
    (output / 'objects').mkdir(mode=0o700)
    def flush():
        nonlocal part,pending,size
        if not pending:
            return
        part += 1
        p=output / f"{part:06d}.sql"
        with os.fdopen(os.open(p,os.O_WRONLY|os.O_CREAT|os.O_EXCL,0o600),"w",encoding="utf-8") as f:
            f.write("\n".join(pending)+"\n")
        pending,size=[],0
    def emit(statement):
        nonlocal size
        n=len(statement.encode("utf-8"))+1
        if n>BATCH_LIMIT:
            raise ValueError("SQL row exceeds batch size")
        if pending and size+n>BATCH_LIMIT:
            flush()
        pending.append(statement)
        size += n
    def insert(table, columns, values):
        emit("INSERT INTO "+table+"("+columns+") VALUES("+",".join(sql(v) if isinstance(v,str) else str(v) for v in values)+");")
    insert("otzaria_releases","release_id,permission_ref,netfree_verified",[release,permission,netfree])
    seen_paths, seen_refs, seen_ids = set(), set(), set()
    with zipfile.ZipFile(archive) as z:
        names={}
        for entry in z.infolist():
            names.setdefault(entry.filename,[]).append(entry)
        for b in books:
            name=require(b.get("path"),1000)
            p=PurePosixPath(name)
            if p.is_absolute() or ".." in p.parts or "\\" in name or p.suffix.lower()!=".txt" or name in seen_paths:
                raise ValueError("Invalid or duplicate approved path")
            seen_paths.add(name)
            if b.get("redistributionAllowed") is not True or b.get("private") is not False:
                raise ValueError("Private or unauthorized file in manifest")
            if len(names.get(name,[]))!=1:
                raise ValueError("Missing or ambiguous ZIP member")
            entry=names[name][0]
            if entry.file_size>MAX_BOOK or entry.is_dir() or ((entry.external_attr>>16)&0o170000)==0o120000:
                raise ValueError("Unsupported ZIP member")
            with z.open(entry) as f:
                raw=f.read(MAX_BOOK+1)
            digest=require(b.get("sha256"),64)
            if len(raw)>MAX_BOOK or not HEX.fullmatch(digest) or hashlib.sha256(raw).hexdigest()!=digest:
                raise ValueError("Book checksum mismatch")
            book_id=hashlib.sha256(name.encode("utf-8")).hexdigest()[:32]
            if book_id in seen_ids:
                raise ValueError("Book ID collision")
            seen_ids.add(book_id)
            title=require(b.get("title"),200)
            version=require(b.get("version"),200)
            license=require(b.get("license"),300)
            attribution=require(b.get("attribution"),1500)
            evidence=require(b.get("redistributionEvidence"),1000)
            lines=[plain(line) for line in raw.decode("utf-8-sig").splitlines()]
            book_pages=list(pages(lines))
            if not book_pages or len(book_pages)>999999:
                raise ValueError("Empty or oversized book")
            insert("otzaria_books","release_id,book_id,redistribution_evidence,license,attribution,title,page_count",[release,book_id,evidence,license,attribution,title,len(book_pages)])
            def passage(ref, heading, paragraphs):
                nonlocal count
                if ref in seen_refs or not paragraphs:
                    raise ValueError("Duplicate or empty reference")
                seen_refs.add(ref)
                payload = json.dumps(paragraphs,ensure_ascii=False,separators=(",",":")).encode("utf-8")
                if len(payload)>100000:
                    raise ValueError("Passage exceeds reader limit")
                compressed = gzip.compress(payload,mtime=0)
                digest = hashlib.sha256(compressed).hexdigest()
                key = f"otzaria/{release}/{digest}.json.gz"
                if digest not in objects:
                    path = output / "objects" / (digest+".json.gz")
                    with os.fdopen(os.open(path,os.O_WRONLY|os.O_CREAT|os.O_EXCL,0o600),"wb") as f:
                        f.write(compressed)
                    objects[digest] = {"sha256":digest,"bytes":len(compressed)}
                insert("otzaria_passages","release_id,book_id,ref,title,version,paragraphs,object_key,object_sha256",[release,book_id,ref,heading,version,"[]",key,digest])
                count+=1
            for i, group in enumerate(book_pages,1):
                passage(f"Otzaria.{book_id}.{i}",f"{title} — {i}/{len(book_pages)}",group)
            # Exact source mappings are optional and must be reviewed, never guessed.
            for ref, bounds in b.get("references",{}).items():
                if not REF.fullmatch(ref) or not isinstance(bounds,list) or len(bounds)!=2 or any(type(x) is not int for x in bounds):
                    raise ValueError("Invalid reference mapping")
                start,end=bounds
                if not 1<=start<=end<=len(lines):
                    raise ValueError("Reference range outside book")
                group=[x for x in lines[start-1:end] if x]
                if sum(map(len,group))>12000 or len(group)>100:
                    raise ValueError("Mapped excerpt too long; review range")
                passage(ref,title,group)
    flush()
    # Written only after every book succeeds; activation script refuses incomplete output.
    report={"releaseId":release,"archiveSha256":expected,"books":len(books),"passages":count,"objects":list(objects.values()),"compressedBytes":sum(x["bytes"] for x in objects.values()),"batches":[{"name":f"{i:06d}.sql","sha256":filehash(output/f"{i:06d}.sql")} for i in range(1,part+1)]}
    with os.fdopen(os.open(output/"complete.json",os.O_WRONLY|os.O_CREAT|os.O_EXCL,0o600),"w",encoding="utf-8") as f:
        json.dump(report,f,indent=2)
    return report

if __name__=="__main__":
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument("archive",type=Path)
    parser.add_argument("manifest",type=Path)
    parser.add_argument("output",type=Path)
    args=parser.parse_args()
    report=run(args.archive,args.manifest,args.output)
    print("Prepared inactive release:",report["books"],"books;",report["passages"],"passages;",len(report["batches"]),"batches.")
