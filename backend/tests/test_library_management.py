from fastapi.testclient import TestClient
from test_clicko_studio_bridge import KEY, headers

from app.studio_app import app

LIB = "/api/v1/studios/v1/library"
FOLDERS = LIB + "/folders"
UPLOADS = LIB + "/uploads"


def test_tree_files_and_restore(monkeypatch):
    monkeypatch.setenv("CLICKO_STUDIOS_BRIDGE_SECRET", KEY)
    auth = headers(module="library", client="management", allowed=["library"])
    other = headers(module="library", client="other", allowed=["library"])
    with TestClient(app) as client:
        def folder(name, parent=None):
            r = client.post(FOLDERS, headers=auth, json={"name": name, "parentId": parent})
            assert r.status_code == 201, r.text
            return r.json()["id"]

        a, b = folder("A"), folder("B")
        child = folder("Sub", a)
        target = FOLDERS + "/" + child
        body = {"name": "Nova", "parentId": b}
        assert client.put(target, headers=other, json=body).status_code == 404
        assert client.put(target, headers=auth, json=body).json()["parentId"] == b
        assert client.put(FOLDERS + "/" + b, headers=auth, json={"name": "B", "parentId": child}).status_code == 409
        assert client.delete(FOLDERS + "/" + b, headers=auth).status_code == 409
        assert client.delete(target, headers=other).status_code == 404
        assert client.delete(FOLDERS + "/" + a, headers=auth).status_code == 200
        data = b"briefing in UTF-8"
        files = {"file": ("test.txt", data, "text/plain")}
        result = client.post(UPLOADS, files=files, data={"folder_id": child}, headers=auth)
        assert result.status_code == 201, result.text
        assert result.json()["sizeBytes"] == len(data)
        item = UPLOADS + "/" + result.json()["id"]
        assert client.post(UPLOADS, files=files, headers=auth).status_code == 409
        assert client.post(UPLOADS, files={"file": ("bad.txt", b"", "text/plain")}, headers=auth).status_code == 422
        assert client.delete(target, headers=auth).status_code == 409
        for path in ["/duplicate", "/trash"]:
            assert client.request("POST" if path == "/duplicate" else "PUT", item + path,
                                  json={"trashed": True}, headers=other).status_code == 404
        copy = client.post(item + "/duplicate", headers=auth)
        assert copy.status_code == 201, copy.text
        assert copy.json()["id"] != result.json()["id"]
        assert client.get(UPLOADS + "/" + copy.json()["id"] + "/content", headers=auth).content == data
        assert client.put(item + "/details", headers=auth, json={"title":"Teste", "category":"Campanha",
            "folderId": child, "linkedProject":"a", "linkedCampaign":"b"}).status_code == 200
        assert client.put(item + "/trash", headers=auth, json={"trashed":True}).status_code == 200
        assert len(client.get(UPLOADS, headers=auth).json()) == 1
        assert client.get(UPLOADS + "?trash=true", headers=other).json() == []
        assert client.get(UPLOADS + "?trash=true", headers=auth).json()[0]["linkedProject"] == "a"
        assert client.get(item + "/content", headers=auth).content == data
        assert client.put(item + "/trash", headers=auth, json={"trashed":False}).status_code == 200
    with TestClient(app) as reopened:
        from hashlib import sha256
        restored = reopened.get(item + "/content?download=true", headers=auth)
        assert restored.status_code == 200 and sha256(restored.content).digest() == sha256(data).digest()
        assert reopened.get(item + "/content", headers=other).status_code == 404
        rows = reopened.get(UPLOADS, headers=auth).json()
        asset = next(row for row in rows if row["title"] == "Teste")
        assert (asset["category"], asset["linkedCampaign"], asset["folderId"]) == ("Campanha","b",None)
        assert reopened.get(item + "/content?download=true", headers=auth).content == data
        assert reopened.get(item + "/content", headers=other).status_code == 404


def test_labels_owner_download_and_scope(monkeypatch):
    monkeypatch.setenv("CLICKO_STUDIOS_BRIDGE_SECRET", KEY)
    auth = headers(module="library", client="labels", allowed=["library"])
    other = headers(module="library", client="foreign", allowed=["library"])
    with TestClient(app) as client:
        data = b"catalog test"
        row = client.post(UPLOADS, headers=auth, files={"file": ("a.txt", data, "text/plain")}).json()
        assert row["ownerName"] and row["labels"] == []
        path = UPLOADS + "/" + row["id"]
        assert client.get(path + "/content").status_code in (401, 403)
        assert client.get(path + "/content", headers=other).status_code == 404
        patch = {"title": "Ação", "folderId": None, "linkedClient": "c1"}
        for tags in [["a"] * 21, ["x" * 41], [" "], ["a,b"]]:
            assert client.put(path + "/details", json={**patch, "labels": tags}, headers=auth).status_code == 422
        tagged = client.put(path + "/details", headers=auth, json={
            **patch, "labels": ["  Lançamento ", "LANÇAMENTO", "private-review"]}).json()
        assert tagged["labels"] == ["Lançamento", "private-review"]
        assert tagged["updatedAt"] >= row["createdAt"]
        assert client.put(path + "/details", headers=other, json=patch).status_code == 404
        assert client.put(path + "/details", headers=auth, json=patch).json()["labels"] == tagged["labels"]
        download = client.get(path + "/content?download=true", headers=auth)
        assert download.content == data and "A%C3%A7%C3%A3o.txt" in download.headers["content-disposition"]
        assert "no-store" in download.headers["cache-control"]
    with TestClient(app) as client:
        saved = next(x for x in client.get(UPLOADS, headers=auth).json() if x["id"] == row["id"])
        assert saved["labels"] == tagged["labels"] and saved["linkedClient"] == "c1"
        assert client.put(path + "/details", headers=auth, json={**patch, "labels":[]}).json()["labels"] == []


def test_nested_folder_migration_preserves_roots_and_refuses_lossy_rollback():
    import runpy
    from pathlib import Path

    import pytest
    from alembic.migration import MigrationContext
    from alembic.operations import Operations
    from sqlalchemy import create_engine, inspect

    script = Path(__file__).resolve().parents[1] / "alembic/versions/0029_studio_library_parents.py"
    migration = runpy.run_path(str(script))
    with create_engine("sqlite://").begin() as conn:
        conn.exec_driver_sql("PRAGMA foreign_keys=ON")
        conn.exec_driver_sql("CREATE TABLE studio_library_folders (id VARCHAR(36) PRIMARY KEY)")
        conn.exec_driver_sql("INSERT INTO studio_library_folders VALUES ('a'),('b')")
        with Operations.context(MigrationContext.configure(conn)):
            migration["upgrade"]()
            migration["upgrade"]()
            assert inspect(conn).has_table("studio_library_parents")
            conn.exec_driver_sql("INSERT INTO studio_library_parents VALUES ('b','a')")
            with pytest.raises(RuntimeError):
                migration["downgrade"]()
            assert conn.exec_driver_sql("SELECT parent_id FROM studio_library_parents").scalar() == "a"
            assert conn.exec_driver_sql("SELECT COUNT(*) FROM studio_library_folders").scalar() == 2


def test_retention_and_format_limits(monkeypatch):
    from app.database import SessionLocal
    from app.models import LibraryAsset

    monkeypatch.setenv("CLICKO_STUDIOS_BRIDGE_SECRET", KEY)
    auth = headers(module="library", client="protected", allowed=["library"])
    with TestClient(app) as client:
        for file, status in [(("large.txt", b"x" * (20 * 1024**2 + 1), "text/plain"), 413),
                             (("bad.pdf", b"broken", "application/pdf"), 422),
                             (("bad.exe", b"unknown", "application/octet-stream"), 415)]:
            assert client.post(UPLOADS, files={"file": file}, headers=auth).status_code == status
        assert client.get(UPLOADS, headers=auth).json() == []
        item = client.post(UPLOADS, files={"file": ("doc.txt", b"keep", "text/plain")}, headers=auth).json()
        with SessionLocal() as db:
            db.get(LibraryAsset, item["id"]).legal_hold = True
            db.commit()
        target = UPLOADS + "/" + item["id"]
        assert client.put(target + "/trash", json={"trashed": True}, headers=auth).status_code == 409
        assert client.post(target + "/duplicate", headers=auth).status_code == 409
        assert client.get(target + "/content", headers=auth).content == b"keep"
def test_library_ad_sources_are_scoped_and_survive_organization(monkeypatch, tmp_path):
    from test_ad_materials_and_masks import setup, create
    from app.database import SessionLocal
    from app.services.studios.media_storage import write_asset
    from types import SimpleNamespace
    from PIL import Image
    auth = setup(monkeypatch, tmp_path)
    library = headers(module="library", client="timeline-real", allowed=["create-video"])
    restricted = headers(module="library", client="timeline-real", allowed=["library"])
    other = headers(module="library", client="other", allowed=["create-video"])
    with TestClient(app) as api:
        workspace, doc = create(api, auth)
        url = f"/api/v1/studios/v1/materials/document/{doc['documentId']}"
        # Persist a real image without enabling the retired Craft API.
        source = tmp_path / "kit.png"
        Image.new("RGB", (320, 320), "red").save(source)
        record = SimpleNamespace(id="upload", workspace_id=workspace, campaign_id=None, post_id=None, title="Kit")
        with SessionLocal() as db:
            asset, _, _ = write_asset(db, record, source, suffix=".png", media_type="image/png", asset_type="image",
                                      metadata={"sourceFilename": source.name, "uploadedBy": "fixture"})
            image = asset.id
            db.commit()
        brief = api.post(UPLOADS, headers=library, files={"file": ("brief.txt", b"Control", "text/plain")}).json()["id"]
        kit = {"expectedRevision": 0, "name": "Biblioteca QA", "category": "physical", "goal": "showcase",
               "materials": [{"assetId": image, "role": "clean_plate", "label": "Imagem"},
                             {"assetId": brief, "role": "identity", "label": "Brief"}]}
        assert api.put(url + "/kits/lib-kit", headers=auth, json=kit).status_code == 200
        assert api.put(url + "/binding", headers=auth, json={"expectedRevision":0,"kitId":"lib-kit","kitRevision":1}).status_code == 200
        def catalog():
            return {r["id"]: r for r in api.get(UPLOADS, headers=library).json()}
        rows = catalog()
        assert rows[image]["adKits"] == rows[brief]["adKits"] == ["Biblioteca QA"]
        target = UPLOADS + "/" + image
        data = api.get(target + "/content", headers=library).content
        assert data.startswith(b"\x89PNG")
        for denied in (restricted, other):
            assert api.get(target + "/content", headers=denied).status_code == 404
            assert api.put(target + "/trash", headers=denied, json={"trashed":True}).status_code == 404
        folder = api.post(FOLDERS, headers=library, json={"name":"Anúncios"}).json()["id"]
        assert api.put(target + "/details", headers=library, json={"title":"Foto", "folderId":folder, "labels":["Campanha"]}).status_code == 200
        assert catalog()[image]["folderId"] == folder
        assert api.get(target + "/content?download=true", headers=library).content == data
        assert api.get(url, headers=auth).json()["binding"]["kitId"] == "lib-kit"
def test_permanent_delete_only_current_unprotected_trash(monkeypatch):
    from app.database import SessionLocal
    from app.models import LibraryAsset
    from app.services.object_storage import get_object_storage
    monkeypatch.setenv("CLICKO_STUDIOS_BRIDGE_SECRET", KEY)
    auth = headers(module="library", client="purge")
    with TestClient(app) as api:
        row = api.post(UPLOADS, headers=auth, files={"file":("purge.txt", b"test-purge", "text/plain")}).json()
        path = UPLOADS + "/" + row["id"]
        def purge(data, token=auth):
            return api.post(path + "/purge", headers=token, json=data)
        body = {"confirm":"DELETE", "updatedAt":row["updatedAt"]}
        assert purge(body).status_code == 409
        assert api.put(path + "/trash", headers=auth,json={"trashed":True}).status_code == 200
        assert purge(body).status_code == 409
        def current():
            return {**body, "updatedAt":api.get(UPLOADS+"?trash=true",headers=auth).json()[0]["updatedAt"]}
        assert purge({}, auth).status_code == 422
        assert purge(current(), headers(module="library",client="other")).status_code == 404
        assert purge(current(), {}).status_code in (401,403)
        with SessionLocal() as db:
            asset=db.get(LibraryAsset,row["id"])
            storage=get_object_storage(asset.storage_backend)
            key=asset.storage_key
            asset.legal_hold=True
            db.commit()
            assert purge(current()).status_code == 409
            asset.legal_hold=False
            db.commit()
        assert storage.exists(key)
        assert purge(current()).status_code == 200
        assert not storage.exists(key)
        assert api.get(path+"/content",headers=auth).status_code == 404
        assert purge(body).status_code == 404
        assert api.get(UPLOADS+"?trash=true",headers=auth).json() == []
