#!/usr/bin/env python3
"""Turns raw generated audio into the game's files.

    python3 tools/audio/build.py RAW_DIR

Only what RAW_DIR holds is rebuilt, so a few new sounds can be added without the old downloads.
RAW_DIR holds the downloads (name_N.wav for effects, v_<voice>_<line>.mp3 and ann_<line>.mp3 for speech,
amb_<map>.mp3 for ambience, <track>.mp3 for music). Effects are trimmed, faded, peak-normalised and written
as mono mp3 to public/sounds/v2/, speech to public/sounds/v3/; music is copied as is (its level is set in public/audio.js).
"""
import os, re, subprocess, sys, shutil, glob, wave
import numpy as np

RAW = sys.argv[1]
ROOT = os.path.join(os.path.dirname(__file__), '..', '..', 'public')
OUT = os.path.join(ROOT, 'sounds', 'v2')
VOX = os.path.join(ROOT, 'sounds', 'v3')  # speech; a new folder each time the voices change (see the cache note)
os.makedirs(OUT, exist_ok=True)
os.makedirs(VOX, exist_ok=True)
os.makedirs(os.path.join(ROOT, 'music'), exist_ok=True)

# out name: (raw file, length in seconds, peak dBFS)
SFX = {
    'rifle_1': ('rifle_0.wav', 0.6, -1), 'rifle_2': ('rifle_1.wav', 0.6, -1), 'rifle_3': ('rifle_2.wav', 0.6, -1),
    'pistol_1': ('pistol_0.wav', 0.55, -1), 'pistol_2': ('pistol_1.wav', 0.55, -1), 'pistol_3': ('pistol_2.wav', 0.55, -1),
    'shotgun_1': ('shotgun_0.wav', 1.0, -1), 'shotgun_2': ('shotgun_1.wav', 1.0, -1),
    'pump': ('pump_0.wav', 0.5, -4), 'sniper_1': ('sniper_0.wav', 1.6, -1), 'bolt': ('bolt_1.wav', 0.7, -4),
    'rpg': ('rpg_1.wav', 1.5, -1),
    'shell_1': ('shell_0.wav', 0.6, -8), 'shell_2': ('shell_1.wav', 0.6, -8),
    'reload_rifle': ('reload_rifle_1.wav', 2.2, -3), 'reload_pistol': ('reload_pistol_1.wav', 1.5, -3),
    'shellin': ('shellin_0.wav', 0.2, -5), 'draw_1': ('draw_0.wav', 0.4, -5), 'draw_2': ('draw_1.wav', 0.4, -5),
    'impact_1': ('impact_0.wav', 0.45, -2), 'impact_2': ('impact_1.wav', 0.45, -2), 'impact_3': ('impact_2.wav', 0.45, -2),
    'rico_1': ('rico_0.wav', 0.35, -2), 'rico_2': ('rico_1.wav', 0.35, -2), 'rico_3': ('rico_2.wav', 0.35, -2),
    'whiz_1': ('whiz_0.wav', 0.3, -2), 'whiz_2': ('whiz_1.wav', 0.3, -2), 'whiz_3': ('whiz_2.wav', 0.3, -2),
    'explosion_1': ('explosion_0.wav', 2.4, -0.5), 'explosion_2': ('explosion_1.wav', 2.4, -0.5),
    **{f'step_stone_{i + 1}': (f'step_stone_{i}.wav', 0.3, -3) for i in range(4)},
    **{f'step_sand_{i + 1}': (f'step_sand_{i}.wav', 0.3, -3) for i in range(4)},
    'land_1': ('land_0.wav', 0.45, -2), 'land_2': ('land_1.wav', 0.45, -2),
    'flesh_1': ('flesh_0.wav', 0.2, -2), 'flesh_2': ('flesh_1.wav', 0.2, -2),
    'pain_m_1': ('pain_m_0.wav', 0.5, -2), 'pain_m_2': ('pain_m_1.wav', 0.5, -2), 'pain_m_3': ('pain_m_2.wav', 0.5, -2),
    'death_m_1': ('death_m_0.wav', 1.2, -2), 'death_m_2': ('death_m_1.wav', 1.2, -2),
    **{f'pain_f_{i + 1}': (f'pain_f_{i}.wav', 0.5, -2) for i in range(4)},
    **{f'death_f_{i + 1}': (f'death_f_{i}.wav', 1.5, -2) for i in range(3)},
    'ui_click': ('ui_click_0.wav', 0.12, -6), 'killding': ('killding_1.wav', 0.4, -3), 'horn': ('horn_0.wav', 1.4, -2),
    'respawn': ('respawn_0.wav', 0.8, -5), 'heart': ('heart_0.wav', 0.7, -2),
    # the knife: slash, thrust, the blade in a body, the blade on a wall, out of the sheath
    'knife_swing_1': ('knife_swing_0.wav', 0.3, -4), 'knife_swing_2': ('knife_swing_1.wav', 0.3, -4), 'knife_stab': ('knife_stab_0.wav', 0.35, -3),
    'knife_hit_1': ('knife_flesh_0.wav', 0.3, -2), 'knife_hit_2': ('knife_flesh_1.wav', 0.3, -2),
    'knife_scrape_1': ('knife_scrape_0.wav', 0.45, -4), 'knife_scrape_2': ('knife_scrape_1.wav', 0.3, -4), 'knife_draw': ('knife_draw_1.wav', 0.4, -5),
}


def run(*a):
    return subprocess.run(a, capture_output=True, text=True)


def peak(path, af):
    r = run('ffmpeg', '-hide_banner', '-i', path, '-af', af + ',volumedetect', '-f', 'null', '-')
    return float(re.search(r'max_volume: (-?[\d.]+) dB', r.stderr).group(1))


def render(src, dst, af, target, bitrate='96k', ch=1):
    gain = target - peak(src, af)
    r = run('ffmpeg', '-hide_banner', '-v', 'error', '-y', '-i', src, '-af', f'{af},volume={gain:.2f}dB',
            '-ac', str(ch), '-ar', '44100', '-c:a', 'libmp3lame', '-b:a', bitrate, dst)
    if r.returncode: sys.exit(r.stderr)


CUT = 'silenceremove=start_periods=1:start_threshold=-36dB:start_silence=0.004'
for name, (raw, length, db) in SFX.items():
    if not os.path.exists(os.path.join(RAW, raw)): continue
    af = f'{CUT},atrim=0:{length},afade=t=out:st={max(0, length - 0.07):.3f}:d=0.07'
    render(os.path.join(RAW, raw), os.path.join(OUT, name + '.mp3'), af, db)

# Speech: cut the silence at both ends, lower the voice, roughen it and even out the level.
# The lines are shouted takes (model seed_audio_1_5 with a voice style); the pitch drop and the soft clipping
# are what make them sound heavy.
BOTH = CUT + ',areverse,' + CUT + ',areverse'
GRIT = ('highpass=f=60,bass=g=5:f=110,acompressor=threshold=-22dB:ratio=5:attack=4:release=120:makeup=6,'
        'volume=6dB,asoftclip=type=tanh,treble=g=2:f=3500')


def lower(k):  # pitch down by factor k, same length
    return f'aresample=44100,asetrate=44100*{k},aresample=44100,atempo={1 / k:.4f}'


DROP = {'vlad': 0.9, 'barrett': 0.9, 'elena': 0.95, 'liza': 0.95}
for f in sorted(glob.glob(os.path.join(RAW, 'v_*.mp3'))):
    name = os.path.basename(f)[2:]
    render(f, os.path.join(VOX, name), f'{BOTH},{lower(DROP[name.split("_")[0]])},{GRIT},apad=pad_dur=0.05', -1.5)
# The announcer drops further and gets a short hall behind him
HALL = ',aecho=0.8:0.5:70|140:0.18|0.1,apad=pad_dur=0.4'
for f in sorted(glob.glob(os.path.join(RAW, 'ann_*.mp3'))):
    render(f, os.path.join(VOX, os.path.basename(f)), f'{BOTH},{lower(0.82)},{GRIT}{HALL}', -1.5)

# Ambience: the last two seconds are blended into the first two so the loop has no seam
for f in sorted(glob.glob(os.path.join(RAW, 'amb_*.mp3'))):
    tmp = '/tmp/_loop.wav'
    pcm = subprocess.run(['ffmpeg', '-v', 'error', '-i', f, '-ac', '1', '-ar', '44100', '-f', 's16le', '-'], capture_output=True).stdout
    a = np.frombuffer(pcm, np.int16).astype(np.float32)
    n = 2 * 44100
    t = np.linspace(0, np.pi / 2, n)
    a[-n:] = a[-n:] * np.cos(t) + a[:n] * np.sin(t)  # equal-power blend of the end into the start
    with wave.open(tmp, 'wb') as w:
        w.setnchannels(1); w.setsampwidth(2); w.setframerate(44100)
        w.writeframes(np.clip(a[n:], -32768, 32767).astype(np.int16).tobytes())
    render(tmp, os.path.join(OUT, os.path.basename(f)), 'anull', -9, '80k')

for t in ['menu', 'villa', 'desert', 'intro', 'victory', 'defeat']:
    if os.path.exists(os.path.join(RAW, t + '.mp3')): shutil.copy(os.path.join(RAW, t + '.mp3'), os.path.join(ROOT, 'music', t + '.mp3'))
print('ok', len(os.listdir(OUT)), 'files in sounds/v2')
