// pcm-processor.js
class PCMProcessor extends AudioWorkletProcessor {
    constructor() {
        super();
        this.queue = [];
        this.queueLength = 0;
        this.sampleRate = 24000; // 会由主线程动态设置，后面会覆盖

        // 接收主线程发来的数据
        this.port.onmessage = (e) => {
            const { type, data, sampleRate } = e.data;

            if (type === 'init' && sampleRate) {
                this.sampleRate = sampleRate;
            } else if (type === 'chunk' && data) {
                // data 是 Int16Array 或 Float32Array
                this.queue.push(data);
                this.queueLength += data.length;
            } else if (type === 'stop') {
                this.queue = [];
                this.queueLength = 0;
            }
        };
    }

    process(inputs, outputs, parameters) {
        const output = outputs[0][0]; // 单声道

        if (this.queueLength === 0) {
            // 没数据 → 填 0（静音）
            output.fill(0);
            return true;
        }

        let written = 0;

        while (written < output.length && this.queue.length > 0) {
            const chunk = this.queue[0];
            const toCopy = Math.min(chunk.length, output.length - written);

            // 假设后端发的是 int16，我们这里转成 [-1,1] 的 float32
            for (let i = 0; i < toCopy; i++) {
                output[written + i] = chunk[i] / 32768.0;   // int16 → float32
            }

            written += toCopy;
            this.queueLength -= toCopy;

            if (toCopy === chunk.length) {
                this.queue.shift();
            } else {
                this.queue[0] = chunk.subarray(toCopy);
            }
        }

        // 如果还有剩余位置，填 0
        if (written < output.length) {
            output.fill(0, written);
        }

        return true;
    }
}

registerProcessor('pcm-processor', PCMProcessor);