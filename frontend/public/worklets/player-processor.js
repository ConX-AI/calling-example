class PlayerProcessor extends AudioWorkletProcessor {
  constructor() {
    super();
    this.buffer = [];
    this.sourceSampleRate = 16000; // Incoming audio is 16kHz
    this.readIndex = 0;
    this.isPlaying = true;

    this.port.onmessage = (event) => {
      if (event.data.type === 'audio') {
        const newSamples = event.data.samples;
        // Simple optimization: if buffer is empty and we just started, verify buffering?
        // For now just push.
        for (let i = 0; i < newSamples.length; i++) {
          this.buffer.push(newSamples[i]);
        }
        
        // Safety cap: prevent infinite growth if tab backgrounded or issues
        if (this.buffer.length > this.sourceSampleRate * 5) { // 5 seconds buffer max
           // Drop oldest
           const dropCount = this.buffer.length - (this.sourceSampleRate * 2);
           this.buffer = this.buffer.slice(dropCount);
           this.readIndex = Math.max(0, this.readIndex - dropCount);
        }
      } else if (event.data.type === 'clear') {
        this.buffer = [];
        this.readIndex = 0;
      }
    };
  }

  process(inputs, outputs, parameters) {
    const output = outputs[0];
    if (!output || output.length === 0) return true;
    
    const channel = output[0];
    const outputLength = channel.length;
    const outputSampleRate = sampleRate; // Global variable in AudioWorkletScope

    // If not enough data, output silence. 
    // Simple jitter buffer: wait for at least some samples? 
    // For low latency, we play immediately, but if buffer is empty we silence.
    if (this.buffer.length < 2) {
      return true; // Output is already zero-filled by default
    }

    const ratio = this.sourceSampleRate / outputSampleRate;

    for (let i = 0; i < outputLength; i++) {
      // Check bounds
      if (Math.floor(this.readIndex) >= this.buffer.length - 1) {
        // End of buffer, output silence and stop advancing
        channel[i] = 0;
        continue;
      }

      // Linear Interpolation
      const index = Math.floor(this.readIndex);
      const fraction = this.readIndex - index;
      
      const s0 = this.buffer[index];
      const s1 = this.buffer[index + 1];
      
      // Simple linear interpolation
      channel[i] = s0 + (s1 - s0) * fraction;

      this.readIndex += ratio;
    }

    // Cleanup consumed samples
    // Don't slice every frame, only when we've consumed a chunk
    if (this.readIndex > 1024) { // Arbitrary chunk size
      const removeCount = Math.floor(this.readIndex);
      this.buffer = this.buffer.slice(removeCount);
      this.readIndex -= removeCount;
    }
    
    // Copy to other channels (stereo support)
    for (let ch = 1; ch < output.length; ch++) {
      output[ch].set(channel);
    }

    return true;
  }
}

registerProcessor('player-processor', PlayerProcessor);

