# 원본: 사내 저장소 remake_site/server/scripts/ops/sound-stt.py (공개본에 맞게 줄임 — 환경 변수 이름만 바꿈)
# 소리 받아쓰기(faster-whisper) — sound-stt-check.ts 가 부른다(사람이 직접 부를 일 없음).
#   쓰는 법: <venv python> -I sound-stt.py <jobs.json> <cache 폴더>
#   jobs.json = [{"file": 소리 파일 경로, "sha": 파일 sha1, "lang": "ko"|"en"}] → 받아쓴 것은 <cache>/<sha>.<lang>.json 에 남기고(다시 안 받아씀) 끝.
#   모델 = small(CPU int8), <whisper 폴더>/models 에 받아 둔 것만 씀(local_files_only — 새로 받지 않음).
#   소리는 ffmpeg 로 16kHz 모노로 풀어 넘긴다(PyAV 판이 faster-whisper 와 안 맞는 일이 있어서).
#   기대 글을 initial_prompt 로 주지 않는다(받아쓰기가 기대 글 쪽으로 쏠려 다른 것을 못 가림).
import json
import os
import subprocess
import sys
import time

import numpy as np

MODEL = "small"


def load(file):
    raw = subprocess.run(["ffmpeg", "-nostdin", "-loglevel", "error", "-i", file, "-f", "s16le", "-ac", "1", "-ar", "16000", "-"], capture_output=True, check=True).stdout
    return np.frombuffer(raw, np.int16).astype(np.float32) / 32768.0


def main():
    jobs_file, cache = sys.argv[1], sys.argv[2]
    home = os.environ.get("CP_WHISPER") or os.path.dirname(os.path.dirname(os.path.abspath(sys.executable)))
    os.makedirs(cache, exist_ok=True)
    with open(jobs_file, encoding="utf-8") as f:
        jobs = json.load(f)
    todo, seen = [], set()
    for j in jobs:
        key = f"{j['sha']}.{j['lang']}"
        if key in seen or os.path.exists(os.path.join(cache, key + ".json")):
            continue
        seen.add(key)
        todo.append(j)
    print(f"받아쓰기 {len(todo)}개 (캐시 {len(jobs) - len(todo)})", flush=True)
    if not todo:
        return
    from faster_whisper import WhisperModel

    model = WhisperModel(MODEL, device="cpu", compute_type="int8", cpu_threads=min(8, os.cpu_count() or 4), download_root=os.path.join(home, "models"), local_files_only=True)
    t0 = time.time()
    for i, j in enumerate(todo, 1):
        try:
            segs, info = model.transcribe(
                load(j["file"]), language=j["lang"], beam_size=5, condition_on_previous_text=False, vad_filter=False, temperature=0
            )
            text = " ".join(s.text.strip() for s in segs).strip()
            out = {"text": text, "lang": j["lang"], "model": MODEL, "dur": round(info.duration, 2)}
        except Exception as e:  # 깨진 파일 등 — 캐시에 남기지 않음(다음에 다시), 보고에 「못 받아씀」
            print(f"  오류 {j['file']}: {str(e)[:150]}", flush=True)
            continue
        # 원자적 쓰기(finish 가 동시에 돌면 다른 차시 받아쓰기가 쓰다 만 캐시를 읽을 수 있음): pid 이름 임시 파일에 쓰고 바꿔 넣음
        dst = os.path.join(cache, f"{j['sha']}.{j['lang']}.json")
        tmp = f"{dst}.{os.getpid()}.tmp"
        with open(tmp, "w", encoding="utf-8") as f:
            json.dump(out, f, ensure_ascii=False)
        os.replace(tmp, dst)
        if i % 50 == 0 or i == len(todo):
            print(f"  {i}/{len(todo)} ({time.time() - t0:.0f}초)", flush=True)


if __name__ == "__main__":
    main()
