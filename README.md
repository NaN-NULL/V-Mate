# V-Mate

## How To Use
### Download and set the base model
1. Download [Qwen3-TTS-12Hz-1.7B-Base](https://huggingface.co/Qwen/Qwen3-TTS-12Hz-1.7B-Base)
2. Put the whole model file into the "model" folder. Makes it like
```text
V-Mate/
├── model/
│   ├── Qwen3-TTS-12Hz-1.7B-Base/
│   │   ├── speech_tokenizer/
│   │   ├── model.safetensors
│   │   └── ...
│   └── ...
├── test/
├── THIRD-PARTY-LICENSES/
├── utils/
└── ...
```
### Environment Setup
Follow the Qwen3-TTS [Environment Setup](https://github.com/QwenLM/Qwen3-TTS#environment-setup)
### Start to Use
1. Use uvicorn to start the websocket server(**qwen3_tts_server:app**).
2. Use test tool to test the TTS websocket server.(**/test/index.html**)
## Acknowledgments
- - -
- [Qwen3-TTS](https://github.com/QwenLM/Qwen3-TTS)
- [Qwen3-TTS-streaming](https://github.com/dffdeeq/Qwen3-TTS-streaming)
- [faster-qwen3-tts](https://github.com/andimarafioti/faster-qwen3-tts)
