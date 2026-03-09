import time
import torch
import numpy as np
from fastapi import FastAPI, WebSocket, WebSocketDisconnect
from faster_qwen3_tts import FasterQwen3TTS
from utils.time_util import print_time_used


app = FastAPI()
start_time = time.perf_counter()
# 加载TTS模型
model = FasterQwen3TTS.from_pretrained(
    model_name="./model/Qwen3-TTS-12Hz-1.7B-Base",
    dtype=torch.bfloat16
)
end_time = time.perf_counter()
print_time_used(start_time, end_time, "Load Qwen3-TTS Model")

# 测速用样板数据
REF_AUDIO = "./sample.wav"
REF_TEXT = "うん！ だいすき！ おとうさんもおかあさんも、うたがうまいねってほめてくれるんだ"

# 模型预热
start_time = time.perf_counter()
for _, _, _ in model.generate_voice_clone_streaming(
    ref_text=REF_TEXT,
    ref_audio=REF_AUDIO,
    chunk_size=8,
    text="私の人生、すべてを奪われたわ。でも、これで終わりじゃない。",
    language="Japanese"
):
    # 预热时什么也不干
    continue
end_time = time.perf_counter()
print_time_used(start_time, end_time, "Model Warmup")

# Web服务
@app.websocket("/tts")
async def tts_endpoint(websocket: WebSocket):
    await websocket.accept()
    try:
        # 接收客户端发送的 JSON 数据(文本 + 可选参数)
        # todo 当前只支持文本,后续考虑支持语言
        data = await websocket.receive_json()
        text = data.get("text")
        print(f"Text Receive:{text}")
        # todo 根据传入的文本及上下文分析情感,再找出对应情感的模板传入模型
        # todo 需要根据音频数据寻找不同情感下的模板数据,以此达到推理出的音频情感更符合的效果
        # todo 或者试试模板里面把所有语气都包含了
        start_time = time.perf_counter()
        for audio_chunk, sr, timing in model.generate_voice_clone_streaming(
            ref_text=REF_TEXT,
            ref_audio=REF_AUDIO,
            chunk_size=8,
            text=text,
            language="Japanese"
        ):
            print(f"Chunk Data:{audio_chunk} Generate Completed")
            if audio_chunk.dtype == torch.bfloat16:
                audio_chunk = audio_chunk.astype(np.float32)
            audio_int16 = np.clip(audio_chunk * 32767.0, -32768.0, 32767.0).astype(np.int16)
            await websocket.send_bytes(audio_int16.ravel().tobytes())
        end_time = time.perf_counter()
        print_time_used(start_time, end_time, "TTS")
        await websocket.send_text("END")
    except WebSocketDisconnect:
        print("Client Disconnected")
    except Exception as e:
        print(f"Error:{str(e)}")
        await websocket.send_text(f"ERROR:{str(e)}")
