import { createReadStream } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { zstdDecompressSync } from 'node:zlib';

export class InputError extends Error {}

// RFC 8878 §3.1. Node can decode a truncated stream without throwing.
// Walk the block lengths first, including the optional trailing checksum.
function* frames(bytes) {
  let pos = 0;
  function take(length) {
    const start = pos;
    pos += length;
    if (pos > bytes.length) throw new InputError(`Zstd 帧不完整（字节 ${start}）。`);
    return start;
  }
  if (!bytes.length) throw new InputError('Zstd 文件为空。');
  while (pos < bytes.length) {
    const start = take(4);
    const magic = bytes.readUInt32LE(start);
    if (magic >= 0x184d2a50 && magic <= 0x184d2a5f) {
      take(bytes.readUInt32LE(take(4)));
      continue;
    }
    const invalid = () => new InputError(`Zstd 帧损坏（字节 ${start}）。`);
    if (magic !== 0xfd2fb528) throw invalid();
    const flags = bytes[take(1)];
    if (flags & 8) throw invalid();
    const single = Boolean(flags & 32);
    const dictionary = [0, 1, 2, 4][flags & 3];
    const contentSize = [single ? 1 : 0, 2, 4, 8][flags >>> 6];
    take((single ? 0 : 1) + dictionary + contentSize);
    for (;;) {
      const block = bytes.readUIntLE(take(3), 3);
      const type = (block >>> 1) & 3;
      const size = block >>> 3;
      if (type === 3 || size > 131072) throw invalid();
      take(type === 1 ? 1 : size);
      if (block & 1) break;
    }
    if (flags & 4) take(4);
    let decoded;
    try {
      decoded = zstdDecompressSync(bytes.subarray(start, pos));
    } catch {
      throw invalid();
    }
    yield decoded;
  }
}

async function* chunks(file) {
  if (/\.zst(d)?$/i.test(file)) yield* frames(await readFile(file));
  else yield* createReadStream(file);
}

function parse(line, number) {
  let event;
  try {
    event = JSON.parse(line);
  } catch {
    throw new InputError(`第 ${number} 行的 JSON 损坏。`);
  }
  if (!event || typeof event !== 'object' || Array.isArray(event)) {
    throw new InputError(`第 ${number} 行需要 JSON 对象。`);
  }
  return event;
}

/** Read JSONL objects in storage order. Do not surface paths or raw data in errors. */
export async function* readEvents(file) {
  const decoder = new TextDecoder('utf-8', { fatal: true });
  let carry = '';
  let number = 0;
  try {
    for await (const chunk of chunks(file)) {
      const lines = decoder.decode(chunk, { stream: true }).split('\n');
      lines[0] = carry + lines[0];
      carry = lines.pop();
      for (const line of lines) {
        number++;
        if (line.trim()) yield parse(line, number);
      }
    }
    carry += decoder.decode();
    if (carry.trim()) yield parse(carry, number + 1);
  } catch (error) {
    if (error instanceof InputError) throw error;
    if (error.code === 'ERR_ENCODING_INVALID_ENCODED_DATA') {
      throw new InputError('日志包含损坏的 UTF-8 文本。');
    }
    throw new InputError('读取日志失败，请检查文件及权限。');
  }
}
