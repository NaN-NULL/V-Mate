// main.js
let audioContext = null;
let pcmNode = null;
let ws = null;
let isPlaying = false;
let audioQueue = [];           // 存储 Int16Array chunks
let totalQueuedSamples = 0;
let isBuffering = true;        // 是否还在缓冲阶段
const SAMPLE_RATE = 24000;   // ← 非常重要！请确认你模型实际输出的采样率（通常是 24000）
const MIN_BUFFER_SAMPLES = SAMPLE_RATE * 0.8;  // 缓冲 0.4 秒，调整这个值（0.3~0.8 秒都可试）

const statusEl = document.getElementById('status');
const textInput = document.getElementById('text');
const speakBtn = document.getElementById('speak');

async function initAudio() {
    if (audioContext) return;

    audioContext = new (window.AudioContext || window.webkitAudioContext)({
        sampleRate: SAMPLE_RATE
    });

    // 加载 AudioWorklet 处理器（路径要能被浏览器访问到）
    await audioContext.audioWorklet.addModule('./pcm-processor.js');

    pcmNode = new AudioWorkletNode(audioContext, 'pcm-processor');

    // 先告诉 worklet 采样率
    pcmNode.port.postMessage({ type: 'init', sampleRate: SAMPLE_RATE });

    // 连接到扬声器
    pcmNode.connect(audioContext.destination);

    console.log("AudioWorklet 已初始化");
}

// 新增：检查是否达到缓冲量并开始播放
function checkAndStartPlayback() {
    if (!isBuffering) return;
    if (totalQueuedSamples >= MIN_BUFFER_SAMPLES) {
        isBuffering = false;
        console.log(`缓冲达到 ${totalQueuedSamples / SAMPLE_RATE.toFixed(2)} 秒，开始播放`);
        statusEl.textContent = "正在播放...";
    }
}

function connectWebSocket() {
    // 替换成你真实的 ws 地址
    ws = new WebSocket('ws://localhost:8000/tts');   // 或 wss:// 如果是 https

    ws.binaryType = 'arraybuffer';   // 非常重要！告诉浏览器收到的数据是二进制

    ws.onopen = async () => {
        console.log("WebSocket 已连接");
        statusEl.textContent = "已连接，输入文本后点击朗读";
        await initAudio();  // 确保音频上下文已准备好
    };

    ws.onmessage = (event) => {
        if (typeof event.data === 'string') {
            // 收到文本消息：END 或 ERROR
            if (event.data === 'END') {
                // 收到 END 后立即把剩余全部推完
                flushQueueToWorklet(true)
                console.log("收到 END，已强制推送剩余队列");
                console.log("合成结束");
                statusEl.textContent = "播放完成";
            } else if (event.data.startsWith('ERROR:')) {
                statusEl.textContent = event.data;
            }
            return;
        }

        // 二进制 → Int16Array
        const int16 = new Int16Array(event.data);
        console.log("收到 chunk:", int16.length, "samples");

        // 加入队列
        audioQueue.push(int16);
        totalQueuedSamples += int16.length;

        // 检查是否可以开始播放
        checkAndStartPlayback();

        // 如果已经开始播放了，才推送给 AudioWorklet
        if (!isBuffering) {
            flushQueueToWorklet(false);
        }
    };

    ws.onclose = () => {
        console.log("WebSocket 断开");
        statusEl.textContent = "连接已断开";
    };

    ws.onerror = (e) => {
        console.error("WebSocket 错误", e);
        statusEl.textContent = "连接出错";
    };
}

// 把队列里积累的数据推给 worklet（避免一次性推太多导致卡顿）
function flushQueueToWorklet(forceAll = false) {
    while (audioQueue.length > 0) {
        const chunk = audioQueue[0];
        pcmNode.port.postMessage({
            type: 'chunk',
            data: chunk
        });
        audioQueue.shift();
        totalQueuedSamples -= chunk.length;

        // 防止一次性推太多，可以加限制，比如一次最多推 0.2 秒
        if (!forceAll && totalQueuedSamples > SAMPLE_RATE * 0.2) break;
    }
}

async function speak() {
    if (!textInput.value.trim()) {
        alert("请输入文本");
        return;
    }

    if (audioContext && audioContext.state === 'suspended') {
        try {
            await audioContext.resume();
            console.log("AudioContext 已 resume →", audioContext.state);
        } catch (err) {
            console.error("resume 失败:", err);
        }
    }

    if (ws && ws.readyState === WebSocket.OPEN) {
        ws.send(JSON.stringify({
            text: textInput.value.trim(),
            // 可以加其他参数，比如 voice, speed 等，如果你后端支持
        }));
        statusEl.textContent = "正在合成...";
    } else {
        alert("请先连接 WebSocket");
    }
}

// 绑定按钮
speakBtn.addEventListener('click', speak);

// 页面加载时自动连接（或放一个“连接”按钮）
window.addEventListener('load', () => {
    connectWebSocket();
});