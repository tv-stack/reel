#!/bin/sh
# Makes the bench's images (deterministic, from ffmpeg's generators): 50 posters 400x600 and
# 6 photos 1920x1080 (gradients under a grid of cells, so a blur shows). The files are committed; this documents how they were made.
set -e
cd "$(dirname "$0")/assets"
for i in $(seq 1 50); do
  n=$(printf "%02d" "$i")
  ffmpeg -loglevel error -y -f lavfi -i "gradients=s=400x600:n=5:seed=$i:speed=0.01,format=yuv420p" \
    -frames:v 1 -q:v 4 "posters/$n.jpg"
done
for i in $(seq 1 6); do
  ffmpeg -loglevel error -y -f lavfi -i "gradients=s=1920x1080:n=6:seed=$((i + 100)):speed=0.01" \
    -f lavfi -i "life=s=192x108:mold=10:ratio=0.3:seed=$i:death_color=#00000000:life_color=#ffffff,scale=1920x1080:flags=neighbor,format=rgba" \
    -filter_complex "[1]colorchannelmixer=aa=0.4[o];[0][o]overlay,format=yuv420p" -frames:v 1 -q:v 4 "photos/$i.jpg"
done
