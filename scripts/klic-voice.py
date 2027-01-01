"""Private, single-request-at-a-time voice engine. Audio stays in memory."""
import base64
import io
import json
import sys
from pathlib import Path

root = Path(sys.argv[1])
speaker = None
listener = None


def synthesize(text, profile):
    global speaker
    import soundfile
    if speaker is None:
        from kokoro_onnx import Kokoro
        import onnxruntime as ort
        options = ort.SessionOptions()
        options.intra_op_num_threads = 3
        options.inter_op_num_threads = 1
        options.enable_cpu_mem_arena = False
        options.add_session_config_entry("session.intra_op.allow_spinning", "0")
        session = ort.InferenceSession(str(root / "kokoro-v1.0.int8.onnx"), options,
                                       providers=["CPUExecutionProvider"])
        speaker = Kokoro.from_session(session, str(root / "voices-v1.0.bin"))
    voice = {"female": "pf_dora", "male": "pm_alex"}[profile]
    samples, rate = speaker.create(text, voice=voice, lang="pt-br")
    output = io.BytesIO()
    soundfile.write(output, samples, rate, format="WAV", subtype="PCM_16")
    return base64.b64encode(output.getvalue()).decode("ascii")


def transcribe(data):
    global listener
    import av
    import numpy as np
    from faster_whisper import WhisperModel
    frames = []
    length = 0
    with av.open(io.BytesIO(base64.b64decode(data, validate=True)), options={"protocol_whitelist": "pipe"}) as media:
        resampler = av.AudioResampler(format="flt", layout="mono", rate=16000)
        for frame in media.decode(audio=0):
            for mono in resampler.resample(frame):
                length += mono.samples
                if length > 16000 * 90:
                    raise ValueError("duration")
                frames.append(mono.to_ndarray().flatten())
    if not frames:
        return ""
    if listener is None:
        listener = WhisperModel(str(root / "whisper"), device="cpu", compute_type="int8",
                                cpu_threads=3, local_files_only=True)
    segments, _ = listener.transcribe(np.concatenate(frames), language="pt", beam_size=3,
                                      vad_filter=True, condition_on_previous_text=False)
    return " ".join(s.text.strip() for s in segments).strip()


for line in sys.stdin.buffer:
    try:
        request = json.loads(line)
        if request["mode"] == "speak":
            result = synthesize(request["text"], request["profile"])
        else:
            result = transcribe(request["data"])
        print(json.dumps({"result": result}), flush=True)
    except Exception as exc:
        print(json.dumps({"error": type(exc).__name__}), flush=True)
