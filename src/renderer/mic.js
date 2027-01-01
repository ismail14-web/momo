/**
 * Microphone for the wake word. A loudness gate means the recogniser only runs
 * while there is sound, so a quiet room costs almost no battery.
 */
export class Mic {
  constructor({ onState, onLevel }) { this.onState = onState; this.onLevel = onLevel; this.port = null; this.run = 0; this.stream = null; this.wanted = null; 
    navigator.mediaDevices.addEventListener('devicechange', () => { if (this.wanted && !this.live) this.start(this.wanted.deviceId); });
  }
  get live() { return !!this.stream?.getAudioTracks().some((t) => t.readyState === 'live'); }

  async start(deviceId = '') {
    this.stop(); this.wanted = { deviceId }; const run = ++this.run;
    try {
      const audio = { channelCount: 1, echoCancellation: false, noiseSuppression: true, autoGainControl: true };
      let stream;
      try { stream = await navigator.mediaDevices.getUserMedia({ audio: deviceId ? { ...audio, deviceId: { exact: deviceId } } : audio }); }
      catch (err) { if (deviceId && /OverconstrainedError|NotFoundError/.test(err.name)) stream = await navigator.mediaDevices.getUserMedia({ audio }); else throw err; }
      if (run !== this.run) { stream.getTracks().forEach((t) => t.stop()); return; }
      const ctx = new AudioContext({ sampleRate: 16000 });
      this.stream = stream; this.ctx = ctx;
      await ctx.audioWorklet.addModule('mic-worklet.js');
      if (run !== this.run) return;
      const node = new AudioWorkletNode(ctx, 'blocks', { numberOfOutputs: 0, channelCount: 1, channelCountMode: 'explicit' });
      ctx.createMediaStreamSource(stream).connect(node);
      let floor = 0.004; let open = 0; const before = [];
      node.port.onmessage = ({ data }) => {
        floor += (data.rms - floor) * (data.rms < floor ? 0.2 : 0.004);
        floor = Math.min(Math.max(floor, 0.0006), 0.03);
        this.onLevel(data.rms);
        if (data.rms > Math.max(0.0035, floor * 2.2)) { if (!open) { this.send('fresh'); before.splice(0).forEach((b) => this.send(b)); } open = 14; }
        if (open) { open--; this.send(data.samples); } else { before.push(data.samples); if (before.length > 5) before.shift(); }
      };
      stream.getAudioTracks()[0].addEventListener('ended', () => { if (run === this.run) { this.onState('lost'); setTimeout(() => run === this.run && this.start(deviceId), 3000); } });
      this.onState('on');
    } catch (err) {
      if (run !== this.run) return;
      this.release();
      this.onState(err.name === 'NotAllowedError' ? 'denied' : err.name === 'NotFoundError' ? 'missing' : 'error');
    }
  }
  send(samples) { this.port?.postMessage(samples); }
  release() { this.stream?.getTracks().forEach((t) => t.stop()); this.stream = null; this.ctx?.close().catch(() => {}); this.ctx = null; }
  stop() { this.run++; this.wanted = null; this.release(); this.onState('off'); }
}
