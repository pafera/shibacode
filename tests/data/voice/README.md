# Voice test fixtures

16 kHz mono 16-bit WAVs for the voice tests. Regenerate with:

```sh
say -o hello.aiff "hello there"
afconvert -f WAVE -d LEI16@16000 -c 1 hello.aiff hello.wav
# then append 4 s of silence (python wave, 16000 Hz, 2-byte frames)
say -o rev.aiff "reverse course"
afconvert -f WAVE -d LEI16@16000 -c 1 rev.aiff rev.wav
```

| file | content |
|---|---|
| `speech_then_silence.wav` | "hello there", then 4 s of silence |
| `silence.wav` | 2 s of silence |
| `reverse_course_then_silence.wav` | "reverse course" (the hands-free exit phrase), then 4 s of silence |
