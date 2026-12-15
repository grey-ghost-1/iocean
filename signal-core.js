'use strict';

const signalCore = (() => {
  const version = '1.0.0';
  const size = 1024;

  function wave(buffer) {
    const view = new DataView(buffer);
    const tag = offset => String.fromCharCode(...new Uint8Array(buffer,offset,4));
    if (view.byteLength < 12 || tag(0) !== 'RIFF' || tag(8) !== 'WAVE') throw Error('Select a RIFF/WAVE file.');
    const end = view.getUint32(4,true)+8;
    if (end > view.byteLength || end < 12) throw Error('The WAV container is truncated.');
    let format, audio;
    for (let offset=12; offset+8<=end;) {
      const length = view.getUint32(offset+4,true);
      const first = offset+8;
      if (first+length>end) throw Error('A WAV chunk is truncated.');
      if (tag(offset) === 'fmt ' && length>=16) {
        format = {
          encoding:view.getUint16(first,true), channels:view.getUint16(first+2,true),
          rate:view.getUint32(first+4,true), alignment:view.getUint16(first+12,true),
          bits:view.getUint16(first+14,true)
        };
      }
      if (tag(offset) === 'data' && !audio) audio = [first,length];
      offset = first+length+(length%2);
    }
    if (!audio || format?.encoding!==1 || format.bits!==16 || !format.rate ||
      !format.channels || format.alignment!==2*format.channels || audio[1]%format.alignment) {
      throw Error('This workspace supports 16-bit integer PCM WAV with complete sample frames.');
    }
    return { rate:format.rate, length:audio[1]/format.alignment, mode:'acoustic', channel:1,
      sample:index => view.getInt16(audio[0]+index*format.alignment,true)/32768 };
  }

  function iq(buffer, metadata) {
    const view = new DataView(buffer);
    const rate = metadata?.global?.['core:sample_rate'];
    const captures = metadata?.captures ?? [];
    const center = captures[0]?.['core:frequency'];
    if (metadata?.global?.['core:datatype'] !== 'cf32_le' || !Number.isFinite(rate) || rate<=0 ||
      (metadata.global['core:num_channels'] ?? 1)!==1 || (metadata.global['core:offset'] ?? 0)!==0 ||
      captures.length>1 || (captures[0]?.['core:sample_start'] ?? 0)!==0 || buffer.byteLength%8) {
      throw Error('Use single-channel cf32_le SigMF with a positive sample rate and at most one capture starting at sample 0.');
    }
    return { rate, length:buffer.byteLength/8, mode:'rf', center:Number.isFinite(center) ? center : null,
      capturedAt:typeof captures[0]?.['core:datetime']==='string' ? captures[0]['core:datetime'] : null,
      sample:index => view.getFloat32(index*8,true),
      quadrature:index => view.getFloat32(index*8+4,true) };
  }

  function fft(real,imaginary) {
    const n = real.length;
    for (let i=1,j=0;i<n;i++) {
      let bit=n>>1;
      for (;j&bit;bit>>=1) j^=bit;
      j^=bit;
      if (i<j) {
        [real[i],real[j]]=[real[j],real[i]];
        [imaginary[i],imaginary[j]]=[imaginary[j],imaginary[i]];
      }
    }
    for (let span=2;span<=n;span*=2) {
      for (let k=0;k<span/2;k++) {
        const angle=-2*Math.PI*k/span;
        const cos=Math.cos(angle), sin=Math.sin(angle);
        for (let j=k;j<n;j+=span) {
          const other=j+span/2;
          const r=real[other]*cos-imaginary[other]*sin;
          const i=real[other]*sin+imaginary[other]*cos;
          real[other]=real[j]-r;
          imaginary[other]=imaginary[j]-i;
          real[j]+=r;
          imaginary[j]+=i;
        }
      }
    }
  }

  function analyze(input) {
    if (input.length<size) throw Error('At least 1,024 complete sample frames are required.');
    const complex = input.mode==='rf';
    const bins = complex ? size : size/2+1;
    const count = Math.min(128,Math.floor((input.length-size)/(size/2))+1);
    const offsets = Array.from({length:count},(_,i)=>count===1 ? 0 : Math.round(i*(input.length-size)/(count-1)));
    const window = Float64Array.from({length:size},(_,i)=>0.5-0.5*Math.cos(2*Math.PI*i/(size-1)));
    const gain = window.reduce((sum,x)=>sum+x,0);
    const waveform = [];
    const spectrum = new Float64Array(bins);
    const waterfall = [];
    const samples = Math.min(input.length,65536);
    let scale = 1;
    for (let i=0;i<samples;i++) {
      const index=Math.floor(i*input.length/samples);
      const value=input.sample(index);
      if (!Number.isFinite(value)) throw Error('The recording contains a non-finite sample.');
      const bucket=Math.floor(i*320/samples);
      const bounds=waveform[bucket] ??= [value,value];
      bounds[0]=Math.min(bounds[0],value);
      bounds[1]=Math.max(bounds[1],value);
      scale=Math.max(scale,Math.abs(value));
    }
    for (const offset of offsets) {
      const real = new Float64Array(size);
      const imaginary = new Float64Array(size);
      for (let i=0;i<size;i++) {
        real[i]=input.sample(offset+i)*window[i];
        imaginary[i]=(complex ? input.quadrature(offset+i) : 0)*window[i];
        if (!Number.isFinite(real[i]) || !Number.isFinite(imaginary[i])) throw Error('The recording contains a non-finite sample.');
      }
      fft(real,imaginary);
      const row = new Float32Array(bins);
      for (let i=0;i<bins;i++) {
        const k=complex ? (i+size/2)%size : i;
        const factor=!complex && k>0 && k<size/2 ? 2 : 1;
        const magnitude=Math.hypot(real[k],imaginary[k])*factor/gain;
        spectrum[i]+=magnitude*magnitude;
        row[i]=Math.max(-160,20*Math.log10(magnitude || 1e-8));
      }
      waterfall.push(row);
    }
    const mean = Array.from(spectrum,x=>Math.max(-160,10*Math.log10(x/count || 1e-16)));
    const peak=mean.reduce((best,x,i)=>x>mean[best] ? i : best,0);
    return { waveform, scale, spectrum:mean, waterfall, offsets, rate:input.rate,
      duration:input.length/input.rate, mode:input.mode, center:input.center, capturedAt:input.capturedAt,
      binHz:input.rate/size, minimumHz:complex ? -input.rate/2 : 0,
      peakHz:(peak-(complex ? size/2 : 0))*input.rate/size, peakLevel:mean[peak],
      processing:{version,method:'Hann-windowed radix-2 FFT, mean squared amplitude spectrum',
        fftSize:size,windowCount:count,sampleOffsets:offsets,channel:input.channel ?? null,
        waveformSamples:samples,waveformBuckets:320, units:complex ? 'dB relative to digital unit amplitude' : 'dBFS'} };
  }

  return { wave,iq,analyze };
})();

if (typeof module !== 'undefined') module.exports = signalCore;
