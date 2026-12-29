#!/bin/sh
# Rebuilds public/models/soldiers/clips.json from the raw clips of the rigging service.
#   sh tools/anim/pack.sh <folder with the raw .glb files, one per clip, named as below>
# The raw files are not in the repository; they can be downloaded again from the generation history.
C=${1:?folder with the raw clips}
python3 "$(dirname "$0")/build_clips.py" public/models/soldiers/clips.json \
  fall_back=$C/fall_back.glb fall_front=$C/fall_front.glb shot_back=$C/shot_back.glb slow_back=$C/slow_back.glb \
  gut=$C/gut.glb drop=$C/drop.glb blast=$C/blast.glb react_a=$C/react_a.glb react_b=$C/react_b.glb \
  loop:idle=$C/idle.glb walk:walk=$C/walk.glb walk:back=$C/back.glb side:side=$C/side.glb walk:run=$C/run.glb \
  walk:sprint=$C/sprint.glb walk:crouch=$C/crouch.glb pose:jump@0.43=$C/jump.glb walk:walk_f=$C/walk_f.glb \
  walk:run_f=$C/run_f.glb loop:idle_f=$C/idle_f.glb \
  side:crouch_side=$C/crouch_side.glb walk:crouch_back=$C/crouch_back.glb walk:back_run=$C/back_run.glb \
  pose:fall@0.57=$C/jump.glb pose:jump_run@0.39=$C/jump_run.glb
