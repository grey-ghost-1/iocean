const { test } = require('node:test');
const assert = require('node:assert/strict');
const signal = require('./signal-core.js');

function wav() {
  const rate = 8192;
  const count = 4096;
  const buffer = Buffer.alloc(44+count*2);
  buffer.write('RIFF'); buffer.writeUInt32LE(buffer.length-8,4);
  buffer.write('WAVEfmt ',8); buffer.writeUInt32LE(16,16);
  buffer.writeUInt16LE(1,20); buffer.writeUInt16LE(1,22);
  buffer.writeUInt32LE(rate,24); buffer.writeUInt32LE(rate*2,28);
  buffer.writeUInt16LE(2,32); buffer.writeUInt16LE(16,34);
  buffer.write('data',36); buffer.writeUInt32LE(count*2,40);
  for (let i=0;i<count;i++) buffer.writeInt16LE(Math.round(16384*Math.sin(2*Math.PI*512*i/rate)),44+i*2);
  return buffer;
}

test('16-bit PCM yields the expected frequency, level, and time bounds',()=>{
  const buffer=wav();
  const result=signal.analyze(signal.wave(buffer.buffer.slice(buffer.byteOffset,buffer.byteOffset+buffer.byteLength)));
  assert.equal(result.peakHz,512);
  assert.ok(Math.abs(result.peakLevel+6.02)<.01);
  assert.equal(result.duration,.5);
  assert.equal(result.offsets.at(-1),3072);
});

test('complex IQ preserves a negative frequency offset and center frequency',()=>{
  const buffer=new ArrayBuffer(8192);
  const view=new DataView(buffer);
  for (let i=0;i<1024;i++) {
    const angle=-2*Math.PI*64*i/1024;
    view.setFloat32(i*8,Math.cos(angle),true);
    view.setFloat32(i*8+4,Math.sin(angle),true);
  }
  const result=signal.analyze(signal.iq(buffer,{global:{'core:datatype':'cf32_le','core:sample_rate':8192},captures:[{'core:frequency':100e6}]}));
  assert.equal(result.peakHz,-512);
  assert.equal(result.center,100e6);
  assert.ok(Math.abs(result.peakLevel)<.01);
});

test('unsupported or truncated data is rejected',()=>{
  assert.throws(()=>signal.wave(new ArrayBuffer(9)),/RIFF/);
  assert.throws(()=>signal.iq(new ArrayBuffer(3),{}),/SigMF/);
  const buffer=wav();
  assert.throws(()=>signal.wave(buffer.buffer.slice(buffer.byteOffset,buffer.byteOffset+buffer.byteLength-1)),/truncated/);
  assert.throws(()=>signal.analyze({length:1}),/1,024/);
});

module.exports = { wav };
