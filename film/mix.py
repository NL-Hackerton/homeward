"""Joins the scenes, narration, music and captions into one film. Run after film.mjs and voice.py."""
import glob, json, re, subprocess
W, H, FPS = 1920, 1080, 30
voice = json.load(open("audio/voice.json")); say = {b["id"]: b["say"] for b in json.load(open("script.json"))["beats"]}
length = lambda f: float(subprocess.check_output(["ffprobe", "-v", "error", "-show_entries", "format=duration", "-of", "csv=p=0", f]))
ORDER = ["hook", "problem", "report", "walk", "why", "field", "offline", "how", "result", "world0", "world1", "world2", "practice", "end"]
LEAD = {"hook": .5, "result": .5, "end": .5}
clips = [(n, f"out/{n}.mp4", length(f"out/{n}.mp4")) for n in ORDER]
t, starts, lines = 0, {}, []
for n, _, d in clips: starts[n] = t; t += d
total = t
stamp = lambda s: f"{int(s // 3600):02}:{int(s // 60 % 60):02}:{int(s % 60):02},{int(s * 1000 % 1000):03}"
beats = {n: starts["world0" if n == "world" else n] + LEAD.get(n, .3) for n in voice}
for n, at in beats.items():
    parts = []
    for sentence in re.split(r"(?<=[.:])\s+", say[n]):
        words, line = sentence.split(), ""
        for w in words:
            if len(line) + len(w) > 62: parts.append(line); line = ""
            line = f"{line} {w}".strip()
        parts.append(line)
    size = sum(map(len, parts)); s = at
    for p in parts: e = s + voice[n] * len(p) / size; lines.append((s, e, p)); s = e
lines.sort()
open("out/homeward.srt", "w").write("".join(f"{i}\n{stamp(a)} --> {stamp(b)}\n{p.replace('G P X', 'GPX')}\n\n" for i, (a, b, p) in enumerate(lines, 1)))
music = glob.glob("audio/music/*.wav")[0]; names = list(beats)
args = ["ffmpeg", "-y", "-v", "error"]
for _, f, _ in clips: args += ["-i", f]
for n in names: args += ["-i", f"audio/voice/{n}.wav"]
args += ["-i", music]; k = len(clips); v = len(names)
f = [f"[{i}:v]fps={FPS},scale={W}:{H}:flags=lanczos,setsar=1,settb=AVTB,setpts=PTS-STARTPTS[v{i}]" for i in range(k)]
f.append("".join(f"[v{i}]" for i in range(k)) + f"concat=n={k}:v=1:a=0,fade=t=in:d=0.4,fade=t=out:st={total - .8:.3f}:d=0.8,format=yuv420p[v]")
f += [f"[{k + i}:a]aresample=48000,aformat=channel_layouts=stereo,adelay={int(beats[n] * 1000)}:all=1[a{i}]" for i, n in enumerate(names)]
f.append("".join(f"[a{i}]" for i in range(v)) + f"amix=inputs={v}:normalize=0,loudnorm=I=-17:TP=-2:LRA=9,aresample=48000,apad,atrim=0:{total:.3f},asplit[say][key]")
f.append(f"[{k + v}:a]aresample=48000,atrim=0:{total:.3f},loudnorm=I=-25:TP=-3,aresample=48000,afade=t=in:d=1,afade=t=out:st={total - 3:.3f}:d=3[m]")
f.append("[m][key]sidechaincompress=threshold=0.03:ratio=5:attack=60:release=500[low]")
f.append("[say][low]amix=inputs=2:normalize=0,alimiter=limit=0.8:level=0[a]")
args += ["-filter_complex", ";".join(f), "-map", "[v]", "-map", "[a]", "-c:v", "libx264", "-preset", "medium", "-crf", "17", "-c:a", "aac", "-b:a", "192k", "-movflags", "+faststart", "out/homeward.mp4"]
subprocess.run(args, check=True); print("seconds", round(total, 1)); assert total < 178
