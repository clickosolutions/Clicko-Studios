
"""A chroma matte is scoped to its source, repeatable and aligned to the edit clock."""

from pathlib import Path
import subprocess
from PIL import Image, ImageDraw
import pytest
from fastapi.testclient import TestClient

from app.providers.studios import surface_tracking, timeline_ffmpeg
from app.studio_app import app
from test_mcp_motion_timeline import keyed, new_document
from test_video_timeline_real import setup


def make_source(root):
    for frame in range(24):
        image=Image.new("RGB", (320, 480), "#aa895f")
        draw=ImageDraw.Draw(image)
        left=70+frame
        draw.polygon([(left,80),(left+100,95),(left+85,345),(left-8,330)], fill="#83ef4c")
        draw.ellipse((left-22,180,left+34,218), fill="#d18765")
        image.save(root/f"{frame:02}.png")
    output=root/"green.mp4"
    capabilities=timeline_ffmpeg.capability()
    subprocess.run([timeline_ffmpeg.tool("ffmpeg"),"-nostdin","-y","-v","error","-framerate","30",
                    "-i",str(root/"%02d.png"),"-threads","2","-c:v",capabilities["encoder"],
                    "-pix_fmt","yuv420p",str(output)],check=True,capture_output=True,timeout=45)
    return output


def test_chroma_surface_prepares_reusable_matte_inside_project(monkeypatch, tmp_path):
    if not surface_tracking.available():
        pytest.skip("Local chroma estimator unavailable")
    auth=setup(monkeypatch,tmp_path)
    path=make_source(tmp_path)
    with TestClient(app) as client:
        project=new_document(client,auth)
        foreign=new_document(client,auth)
        origin=f"/api/v1/studios/v1/video/documents/{project['documentId']}"
        with path.open("rb") as handle:
            uploaded=client.post(origin+"/assembly-materials/attach",headers=keyed(auth,"track-source-01"),
                                 data={"title":"Superfície verde"},files={"file":(path.name,handle,"video/mp4")})
        assert uploaded.status_code==201,uploaded.text
        asset=uploaded.json()["asset"]["id"]
        snap=client.get(origin+"/timeline",headers=auth).json()
        base={"expectedRevision":snap["revision"],"sourceAssetId":asset,"startFrame":4,"durationFrames":15}
        foreign_uri=f"/api/v1/studios/v1/video/documents/{foreign['documentId']}/direction/surfaces/chroma"
        wrong=client.post(foreign_uri,headers=keyed(auth,"reject-foreign-matte"),
                          json={**base,"expectedRevision":foreign["revision"]})
        assert wrong.status_code==422 and wrong.json()["detail"]["code"]=="scene_surface_source_not_in_project"
        response=client.post(origin+"/direction/surfaces/chroma",headers=keyed(auth,"prepare-matte-01"),json=base)
        assert response.status_code==200,response.text
        result=response.json()
        assert len(result["surfaceKeys"])==15 and result["sourceStartFrame"]==4
        assert result["surfaceKeys"][0]["corners"][0][0] < result["surfaceKeys"][-1]["corners"][0][0]
        assert result["frameRate"]==30 and result["durationFrames"]==15
        second=client.post(origin+"/direction/surfaces/chroma",headers=keyed(auth,"prepare-matte-01"),json=base)
        assert response.json()==second.json()
        conflict=client.post(origin+"/direction/surfaces/chroma",headers=keyed(auth,"prepare-matte-01"),
                             json={**base,"edgeExpand":2})
        assert conflict.status_code==409
        empty=client.post(origin+"/direction/surfaces/chroma",headers=keyed(auth,"prepare-matte-empty"),
                          json={**base,"searchArea":[.9,.1,.09,.1]})
        assert empty.status_code==422 and empty.json()["detail"]["code"]=="scene_surface_chroma_missing"
        assert client.get(origin+"/timeline",headers=auth).json()["revision"]==snap["revision"]
        downloaded=client.get(f"/api/v1/assets/{result['matteAssetId']}/content",headers=auth)
        assert downloaded.status_code==200
        matte=tmp_path/"matte.mp4"
        matte.write_bytes(downloaded.content)
        assert timeline_ffmpeg.probe(matte)["streams"][0]["nb_frames"]=="15"
