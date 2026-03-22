class PCMProcessor extends AudioWorkletProcessor {
  constructor() {
    super();
    this.queue = [];
    this.queueLength = 0;
    this.sampleRate = 24000;

    this.port.onmessage = (event) => {
      const { type, data, sampleRate } = event.data || {};

      if (type === "init" && sampleRate) {
        this.sampleRate = sampleRate;
        return;
      }

      if (type === "chunk" && data) {
        this.queue.push(data);
        this.queueLength += data.length;
        return;
      }

      if (type === "stop") {
        this.queue = [];
        this.queueLength = 0;
      }
    };
  }

  process(_inputs, outputs) {
    const output = outputs[0][0];

    if (this.queueLength === 0) {
      output.fill(0);
      return true;
    }

    let written = 0;

    while (written < output.length && this.queue.length > 0) {
      const chunk = this.queue[0];
      const toCopy = Math.min(chunk.length, output.length - written);

      for (let index = 0; index < toCopy; index += 1) {
        output[written + index] = chunk[index] / 32768;
      }

      written += toCopy;
      this.queueLength -= toCopy;

      if (toCopy === chunk.length) {
        this.queue.shift();
      } else {
        this.queue[0] = chunk.subarray(toCopy);
      }
    }

    if (written < output.length) {
      output.fill(0, written);
    }

    return true;
  }
}

registerProcessor("pcm-processor", PCMProcessor);
