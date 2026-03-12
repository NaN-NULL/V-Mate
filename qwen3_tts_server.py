import json
import time
from typing import Any, Dict, Optional
from urllib import error, request

import numpy as np
import torch
from fastapi import FastAPI, HTTPException, WebSocket, WebSocketDisconnect
from faster_qwen3_tts import FasterQwen3TTS
from pydantic import BaseModel, Field

from utils.time_util import print_time_used


app = FastAPI()

LLM_API_URL = "http://xxxxxx"
LLM_API_KEY = None

start_time = time.perf_counter()
# 加载TTS模型
model = FasterQwen3TTS.from_pretrained(
    model_name="./model/Qwen3-TTS-12Hz-1.7B-Base",
    dtype=torch.bfloat16
)
end_time = time.perf_counter()
print_time_used(start_time, end_time, "Load Qwen3-TTS Model")

REF_AUDIO = "./sample.wav"
REF_TEXT = "うん！ だいすき！ おとうさんもおかあさんも、うたがうまいねってほめてくれるんだ"
WARMUP_TEXT = "私の人生、すべてを奪われたわ。でも、これで終わりじゃない。"

# 模型预热
start_time = time.perf_counter()
for _, _, _ in model.generate_voice_clone_streaming(
    ref_text=REF_TEXT,
    ref_audio=REF_AUDIO,
    chunk_size=8,
    text=WARMUP_TEXT,
    language="Japanese"
):
    # 预热时什么也不干
    continue
end_time = time.perf_counter()
print_time_used(start_time, end_time, "Model Warmup")


class ChatRequest(BaseModel):
    model: str = Field(..., description="Unique identifier for the model to use.")
    input: str = Field(..., description="Message to send to the model.")
    system_prompt: Optional[str] = Field(
        default=None,
        description="System message that sets model behavior or instructions."
    )
    max_output_tokens: Optional[int] = Field(
        default=None,
        ge=1,
        description="Maximum number of tokens to generate."
    )
    context_length: Optional[int] = Field(
        default=None,
        ge=1,
        description="Number of tokens to consider as context."
    )
    store: bool = Field(
        default=True,
        description='Whether to store the chat. If true, upstream may return a "response_id".'
    )
    previous_response_id: Optional[str] = Field(
        default=None,
        description='Identifier of an existing response to append to. Must start with "resp_".'
    )


def _model_to_dict(chat_request: ChatRequest) -> Dict[str, Any]:
    if hasattr(chat_request, "model_dump"):
        return chat_request.model_dump(exclude_none=True)
    return chat_request.dict(exclude_none=True)


def build_chat_payload(chat_request: ChatRequest) -> Dict[str, Any]:
    payload = _model_to_dict(chat_request)
    previous_response_id = payload.get("previous_response_id")
    if previous_response_id and not previous_response_id.startswith("resp_"):
        raise HTTPException(
            status_code=422,
            detail='`previous_response_id` must start with "resp_".'
        )
    return payload


def post_chat_request(payload: Dict[str, Any]) -> Dict[str, Any]:
    if not LLM_API_URL:
        raise HTTPException(
            status_code=500,
            detail="LLM_API_URL is not configured on the server."
        )

    headers = {"Content-Type": "application/json"}
    if LLM_API_KEY:
        headers["Authorization"] = f"Bearer {LLM_API_KEY}"

    req = request.Request(
        LLM_API_URL,
        data=json.dumps(payload).encode("utf-8"),
        headers=headers,
        method="POST"
    )

    try:
        with request.urlopen(req, timeout=120) as response:
            response_text = response.read().decode("utf-8")
            if not response_text:
                return {"success": True, "data": None}
            return json.loads(response_text)
    except error.HTTPError as exc:
        response_text = exc.read().decode("utf-8", errors="ignore")
        detail: Any = response_text or str(exc)
        try:
            detail = json.loads(response_text)
        except json.JSONDecodeError:
            pass
        raise HTTPException(status_code=exc.code, detail=detail) from exc
    except error.URLError as exc:
        raise HTTPException(
            status_code=502,
            detail=f"Failed to connect to the LLM service: {exc.reason}"
        ) from exc
    except json.JSONDecodeError as exc:
        raise HTTPException(
            status_code=502,
            detail="The LLM service returned a non-JSON response."
        ) from exc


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
    except Exception as exc:
        print(f"Error:{str(exc)}")
        await websocket.send_text(f"ERROR:{str(exc)}")


@app.post("/chat")
async def chat_endpoint(chat_request: ChatRequest):
    payload = build_chat_payload(chat_request)
    response_data = post_chat_request(payload)
    return {
        "success": True,
        "request_payload": payload,
        "response": response_data
    }
