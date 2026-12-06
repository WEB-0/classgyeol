// Batch mono PCM frames on the audio thread. Never route microphone audio to the speakers.
class VoiceInput extends AudioWorkletProcessor {
  constructor() {
    super();
    this.buffer = new Float32Array(2048);
    this.offset = 0;
  }
  process(inputs) {
    const mono = inputs[0]?.[0];
    if (mono) {
      for (const sample of mono) {
        this.buffer[this.offset++] = sample;
        if (this.offset === this.buffer.length) {
          this.port.postMessage(this.buffer, [this.buffer.buffer]);
          this.buffer = new Float32Array(2048);
          this.offset = 0;
        }
      }
    }
    return true;
  }
}
registerProcessor('classgyeol-voice-input', VoiceInput);
