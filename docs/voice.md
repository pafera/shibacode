# Voice on your own computer

shibacode can turn speech into text with a provider, or with a local engine:
[sherpa-onnx](https://github.com/k2-fsa/sherpa-onnx) 2.0.4 with NVIDIA's Parakeet TDT 0.6B v2
model (English). The local engine sends no audio over the network.

```
/voiceprovider local parakeet yes   # download the engine and use it
/voiceprovider local off            # use a provider again
/voiceprovider local remove         # delete the engine
```

Without `yes`, the first command only shows the size and the folder.

It works on macOS with Apple silicon and on Linux x64 and arm64.

The install downloads about 515 MB from sherpa-onnx's GitHub releases into the `voice`
folder of the data directory. shibacode checks each file against a SHA-256 in
`src/audio/voice/download.shiba` before it unpacks it with the system `tar`, which needs
`bzip2`. The unpacked model takes about 630 MB on disk, and the engine uses 1 to 2.6 GB of
memory.

On an Apple M3 Max, 15 seconds of speech take about 0.4 seconds to decode. The interim text
stops updating after 15 seconds of speech; the final text covers the whole take.

## For developers

The binding is compiled against the `c-api.h` of release 2.0.4 and refuses another version
of the library, because the structures change between releases. To change the version,
update the `sherpa` package, the URLs, the sizes and the hashes together. The two libraries
must be in one folder: the first finds `libonnxruntime` next to itself.
`shibac test --ignored audio::voice::parakeet_smoke` tests an installed engine.
