// Bundled after vendor/zstd.js and the browser copy of report.mjs.
// Synchronous SHA-256 for windowKey. Only a digest survives a line comparison.
const SHA_WORDS = [
  0x428a2f98,0x71374491,0xb5c0fbcf,0xe9b5dba5,0x3956c25b,0x59f111f1,0x923f82a4,0xab1c5ed5,
  0xd807aa98,0x12835b01,0x243185be,0x550c7dc3,0x72be5d74,0x80deb1fe,0x9bdc06a7,0xc19bf174,
  0xe49b69c1,0xefbe4786,0x0fc19dc6,0x240ca1cc,0x2de92c6f,0x4a7484aa,0x5cb0a9dc,0x76f988da,
  0x983e5152,0xa831c66d,0xb00327c8,0xbf597fc7,0xc6e00bf3,0xd5a79147,0x06ca6351,0x14292967,
  0x27b70a85,0x2e1b2138,0x4d2c6dfc,0x53380d13,0x650a7354,0x766a0abb,0x81c2c92e,0x92722c85,
  0xa2bfe8a1,0xa81a664b,0xc24b8b70,0xc76c51a3,0xd192e819,0xd6990624,0xf40e3585,0x106aa070,
  0x19a4c116,0x1e376c08,0x2748774c,0x34b0bcb5,0x391c0cb3,0x4ed8aa4a,0x5b9cca4f,0x682e6ff3,
  0x748f82ee,0x78a5636f,0x84c87814,0x8cc70208,0x90befffa,0xa4506ceb,0xbef9a3f7,0xc67178f2,
];
const rotate = (x, n) => (x >>> n) | (x << (32 - n));
function sha256(bytes) {
  const padded = new Uint8Array(64 * Math.ceil((bytes.length + 9) / 64));
  padded.set(bytes);
  padded[bytes.length] = 128;
  const view = new DataView(padded.buffer);
  view.setBigUint64(padded.length - 8, BigInt(bytes.length) * 8n);
  const state = new Uint32Array([
    0x6a09e667,0xbb67ae85,0x3c6ef372,0xa54ff53a,0x510e527f,0x9b05688c,0x1f83d9ab,0x5be0cd19,
  ]);
  const w = new Uint32Array(64);
  for (let off = 0; off < padded.length; off += 64) {
    for (let i = 0; i < 16; ++i) w[i] = view.getUint32(off + i * 4);
    for (let i = 16; i < 64; ++i) {
      const x = w[i - 15], y = w[i - 2];
      w[i] = w[i - 16] + w[i - 7] + (rotate(x,7) ^ rotate(x,18) ^ (x >>> 3))
        + (rotate(y,17) ^ rotate(y,19) ^ (y >>> 10));
    }
    let [a, b, c, d, e, f, g, h] = state;
    for (let i = 0; i < 64; ++i) {
      const t1 = h + (rotate(e,6) ^ rotate(e,11) ^ rotate(e,25))
        + ((e & f) ^ (~e & g)) + SHA_WORDS[i] + w[i];
      const t2 = (rotate(a,2) ^ rotate(a,13) ^ rotate(a,22)) + ((a & b) ^ (a & c) ^ (b & c));
      h = g; g = f; f = e; e = (d + t1) | 0; d = c; c = b; b = a; a = (t1 + t2) | 0;
    }
    state[0] += a; state[1] += b; state[2] += c; state[3] += d;
    state[4] += e; state[5] += f; state[6] += g; state[7] += h;
  }
  return Array.from(state, x => x.toString(16).padStart(8, '0')).join('');
}

function createHash(algorithm) {
  if (algorithm !== 'sha256') throw Error();
  const parts = [];
  return {
    update(text) { parts.push(text); return this; },
    digest(encoding) {
      if (encoding !== 'hex') throw Error();
      return sha256(new TextEncoder().encode(parts.join('')));
    },
  };
}

class LogError extends Error {}

// RFC 8878 §3.1: only advance by complete block lengths, never by searching for
// magic bytes inside a compressed payload. The WASM decoder checks the checksum.
function* zstdFrames(bytes) {
  let pos = 0;
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  function take(length) {
    const at = pos;
    pos += length;
    if (pos > bytes.length) throw new LogError('Zstd 帧不完整（字节 ' + at + '）。');
    return at;
  }
  while (pos < bytes.length) {
    const start = take(4);
    const magic = view.getUint32(start, true);
    if (magic >= 0x184d2a50 && magic <= 0x184d2a5f) {
      take(view.getUint32(take(4), true));
      continue;
    }
    const invalid = () => new LogError('Zstd 帧损坏（字节 ' + start + '）。');
    if (magic !== 0xfd2fb528) throw invalid();
    const flags = bytes[take(1)];
    if (flags & 8) throw invalid();
    const single = Boolean(flags & 32);
    take((single ? 0 : 1) + [0, 1, 2, 4][flags & 3] + [single ? 1 : 0, 2, 4, 8][flags >>> 6]);
    for (;;) {
      const at = take(3);
      const header = view.getUint16(at, true) + bytes[at + 2] * 65536;
      const type = (header >>> 1) & 3;
      const size = header >>> 3;
      if (type === 3 || size > 131072) throw invalid();
      take(type === 1 ? 1 : size);
      if (header & 1) break;
    }
    if (flags & 4) take(4);
    yield bytes.subarray(start, pos);
  }
}

async function loadZstd() {
  try {
    const wasm = Uint8Array.from(atob(ZSTD_BASE64), c => c.charCodeAt(0));
    const { instance } = await WebAssembly.instantiate(wasm, { env: { emscripten_notify_memory_growth() {} } });
    return instance.exports;
  } catch {
    throw new LogError('浏览器无法启用 WebAssembly，请改用解压后的 JSONL。');
  }
}

function decompress(z, frame) {
  const bad = () => new LogError('Zstd 帧解压或校验失败（字节 ' + frame.byteOffset + '）。');
  // Keep corrupt or hostile size declarations from allocating arbitrary memory.
  function allocate(size) {
    if (size > 256 * 1024 * 1024) throw new LogError('单个 Zstd 帧超过 256 MiB，请改用命令行。');
    const ptr = z.malloc(Math.max(1, size));
    if (!ptr) throw new LogError('解压内存不足，请改用命令行。');
    return ptr;
  }
  const src = allocate(frame.length);
  try {
    new Uint8Array(z.memory.buffer).set(frame, src);
    const size = z.ZSTD_findDecompressedSize(src, frame.length);
    if (size < -1n) throw bad();
    // Streaming encoders may omit frame content size. Retry only for
    // ZSTD_error_dstSize_tooSmall (70), never for a damaged frame.
    let capacity = size === -1n ? 131072 : Number(size);
    for (;;) {
      const dst = allocate(capacity);
      try {
        const n = z.ZSTD_decompress(dst, capacity, src, frame.length);
        if (n === -70 && size === -1n) { capacity *= 2; continue; }
        if (z.ZSTD_isError(n) || n > capacity || (size >= 0n && n !== capacity)) throw bad();
        return new Uint8Array(z.memory.buffer, dst, n).slice();
      } finally { z.free(dst); }
    }
  } finally { z.free(src); }
}

async function* dataChunks({ file, text }) {
  if (typeof text === 'string') { yield new TextEncoder().encode(text); return; }
  if (!file || !/\.(?:jsonl|zstd?)$/i.test(file.name)) {
    throw new LogError('请选择 .jsonl、.jsonl.zstd 或 .zst 文件。');
  }
  if (!file.size) throw new LogError('文件为空。');
  let percent = 0;
  function progress(done) {
    const step = Math.floor(done / file.size * 100);
    if (step > percent) self.postMessage({ progress: (percent = step) / 100 });
  }
  if (/\.jsonl$/i.test(file.name)) {
    const step = 1024 * 1024;
    for (let at = 0; at < file.size; at += step) {
      const chunk = await file.slice(at, at + step).arrayBuffer();
      yield new Uint8Array(chunk);
      progress(at + chunk.byteLength);
    }
  } else {
    const z = await loadZstd();
    const bytes = new Uint8Array(await file.arrayBuffer());
    for (const frame of zstdFrames(bytes)) {
      yield decompress(z, frame);
      progress(frame.byteOffset + frame.length);
    }
  }
}

function parseEvent(line, n) {
  let event;
  try { event = JSON.parse(line); }
  catch { throw new LogError('第 ' + n + ' 行的 JSON 损坏。'); }
  if (!event || typeof event !== 'object' || Array.isArray(event)) {
    throw new LogError('第 ' + n + ' 行需要 JSON 对象。');
  }
  return event;
}

async function* readLog(input) {
  const decoder = new TextDecoder('utf-8', { fatal: true });
  let carry = '', n = 0;
  for await (const bytes of dataChunks(input)) {
    const lines = decoder.decode(bytes, { stream: true }).split('\n');
    lines[0] = carry + lines[0];
    carry = lines.pop();
    for (const line of lines) {
      ++n;
      if (line.trim()) yield parseEvent(line, n);
    }
  }
  carry += decoder.decode();
  if (carry.trim()) yield parseEvent(carry, n + 1);
}

self.onmessage = async ({ data }) => {
  try {
    const report = await analyzeLog(readLog(data), { top: Number.MAX_SAFE_INTEGER, paths: true, repeats: true });
    self.postMessage({ report });
  } catch (error) {
    // No file names, raw lines, filesystem exceptions or decoder messages.
    const known = error instanceof LogError || error?.message === '不支持这份活动日志。' || (
      error?.constructor === Error &&
      /^(?:需要带 session 头的 DSH v4 原始日志|输入为空|事件顺序不完整或格式有误，预期序号 \d+|读取请求编号重复|读取请求缺少调用编号|嵌套读取缺少调用编号|压缩任务编号缺失或重复|压缩结束事件缺少匹配的开始事件)。$/.test(error.message)
    );
    self.postMessage({ error: known ? error.message : '无法读取日志，请检查文件内容及 UTF-8 编码。' });
  }
};
