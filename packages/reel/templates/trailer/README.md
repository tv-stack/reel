# Template: trailer

![Frame 336 of the trailer template](still.jpg)

A 12-second product trailer with music: four shots cut on the beat (the name, three features one
per beat, a big number, a call to action), a product shape whose ring pulses on every beat, and
the music faded in and out. 1920x1080, 30 fps.

```sh
reel init my-trailer --template trailer
cd my-trailer
reel sheet scene.ts --every 30
reel check scene.ts
reel render scene.ts         # with the music track (AAC)
```

`reel init` writes `public/music.wav` (a 12-second bed at 96 beats a minute, made on the spot).
Put your own file in `public/` and change `audio` and `BEAT` (60 / bpm * fps frames).

**Change**: `PRODUCT` at the top of `scene.ts`. The shots are laid out with `series` (1, 2 and 1
bars, overlapping by `FADE` frames for the cross-fades); the end card starts once the number has
faded, so two texts never cross on top of each other.

## License

This template is under MIT-0 (MIT No Attribution): the files `reel init` copied into your project
are yours to change, ship and keep closed, with no notice to keep. The reel package itself is
under the AGPL-3.0 (or a commercial license); the videos you render with it are yours.
