/**
 * 测试用假 AudioContext：只实现 audio.js 用到的节点与参数接口，
 * 记录每次 start / stop / disconnect 调用，供断言「是否 filtr 到时间轴、是否被取消」。
 */

function param(value = 0) {
  return {
    value,
    setValueAtTime(v, t) {
      this.value = v;
      this.calls.push(['setValueAtTime', v, t]);
    },
    exponentialRampToValueAtTime(v, t) {
      this.value = v;
      this.calls.push(['exponentialRampToValueAtTime', v, t]);
    },
    linearRampToValueAtTime(v, t) {
      this.value = v;
      this.calls.push(['linearRampToValueAtTime', v, t]);
    },
    calls: [],
  };
}

function node(kind, extra = {}) {
  return {
    kind,
    connect(target) {
      this.connectedTo.push(target);
      return target;
    },
    disconnect() {
      this.disconnected = true;
    },
    connectedTo: [],
    disconnected: false,
    ...extra,
  };
}

export function createFakeAudioContext() {
  const created = { oscillators: [], gains: [], sources: [], filters: [], buffers: [] };
  return {
    currentTime: 0,
    sampleRate: 48000,
    destination: node('destination'),
    created,
    createOscillator() {
      const osc = node('oscillator', {
        type: 'sine',
        frequency: param(440),
        startCalls: [],
        stopCalls: [],
        start(t) {
          this.startCalls.push(t);
        },
        stop(t) {
          this.stopCalls.push(t);
        },
      });
      created.oscillators.push(osc);
      return osc;
    },
    createGain() {
      const gain = node('gain', { gain: param(1) });
      created.gains.push(gain);
      return gain;
    },
    createBufferSource() {
      const src = node('bufferSource', {
        buffer: null,
        startCalls: [],
        stopCalls: [],
        start(t) {
          this.startCalls.push(t);
        },
        stop(t) {
          this.stopCalls.push(t);
        },
      });
      created.sources.push(src);
      return src;
    },
    createBiquadFilter() {
      const filter = node('biquad', {
        type: 'lowpass',
        frequency: param(350),
        Q: param(1),
      });
      created.filters.push(filter);
      return filter;
    },
    createBuffer(channels, length) {
      const buffer = {
        channels,
        length,
        getChannelData() {
          return new Float32Array(length);
        },
      };
      created.buffers.push(buffer);
      return buffer;
    },
  };
}