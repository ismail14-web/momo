/** Collects microphone samples into 100 ms blocks and measures how loud they are. */
class Blocks extends AudioWorkletProcessor {
  constructor() { super(); this.block = new Float32Array(1600); this.n = 0; }
  process(inputs) {
    const ch = inputs[0]?.[0]; if (!ch) return true;
    for (let i = 0; i < ch.length; i++) {
      this.block[this.n++] = ch[i];
      if (this.n === this.block.length) {
        let sum = 0; for (const v of this.block) sum += v * v;
        this.port.postMessage({ samples: this.block, rms: Math.sqrt(sum / this.n) }, [this.block.buffer]);
        this.block = new Float32Array(1600); this.n = 0;
      }
    }
    return true;
  }
}
registerProcessor('blocks', Blocks);
