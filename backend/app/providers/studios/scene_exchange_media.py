"""Accept a bounded image sequence without extracting the uploaded archive."""

import re
import subprocess
from zipfile import BadZipFile, ZipFile

from PIL import Image

from .timeline_ffmpeg import tool


def encode_png_sequence(path, fps, width, height, alpha, limit):
    output = path.with_suffix(".mkv")
    color = "RGBA" if alpha else "RGB"
    try:
        with ZipFile(path) as archive:
            members = []
            for file in archive.infolist():
                match = re.fullmatch(r"([^/\\]*?)(\d+)\.png", file.filename, flags=re.IGNORECASE)
                if not match:
                    raise ValueError("scene_exchange_png_names_invalid")
                members.append((int(match.group(2)), match.group(1), file))
            members.sort(key=lambda entry: entry[0])
            if (not 1 <= len(members) <= 1800 or sum(file.file_size for _, _, file in members) > limit
                    or len({prefix for _, prefix, _ in members}) != 1
                    or any(right[0] != left[0] + 1 for left, right in zip(members, members[1:]))):
                raise ValueError("scene_exchange_png_sequence_invalid")
            frame_dir = path.with_suffix(".frames")
            frame_dir.mkdir()
            for index, (_, _, file) in enumerate(members):
                with archive.open(file) as stream, Image.open(stream, formats=["PNG"]) as picture:
                    if picture.size != (width, height) or picture.mode != color or picture.n_frames != 1:
                        raise ValueError("scene_exchange_png_frame_invalid")
                    picture.save(frame_dir / f"{index:06}.png")
        subprocess.run([
            tool("ffmpeg"), "-nostdin", "-v", "error", "-y", "-framerate", str(fps),
            "-i", str(frame_dir / "%06d.png"), "-an", "-threads", "2",
            "-c:v", "ffv1", "-pix_fmt", "bgra" if alpha else "bgr0", str(output),
        ], stdin=subprocess.DEVNULL, capture_output=True, check=True, timeout=180,
           creationflags=getattr(subprocess, "CREATE_NO_WINDOW", 0))
    except (BadZipFile, OSError, subprocess.SubprocessError, Image.DecompressionBombError) as error:
        raise ValueError("scene_exchange_png_sequence_invalid") from error
    return output
