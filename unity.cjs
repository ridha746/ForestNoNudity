const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const {execFileSync} = require('node:child_process');

function lzma(input, size) {
    const temp = fs.mkdtempSync(path.join(os.tmpdir(), 'forest-lzma-'));
    const file = path.join(temp, 'block.lzma');
    const header = Buffer.alloc(13);
    input.copy(header, 0, 0, 5);
    header.writeBigUInt64LE(BigInt(size), 5);
    try {
        fs.writeFileSync(file, Buffer.concat([header, input.subarray(5)]));
        const sevenZip = path.join(process.env.ProgramFiles, '7-Zip', '7z.exe');
        const out = execFileSync(sevenZip, ['x', '-so', '-tlzma', file], {maxBuffer: size + 65536, windowsHide: true});
        if (out.length !== size) throw Error('LZMA size mismatch');
        return out;
    } finally {
        if (fs.existsSync(file)) fs.unlinkSync(file);
        fs.rmdirSync(temp);
    }
}

function objects(buffer) {
    if (buffer.readUInt32BE(8) !== 17 || buffer[16] !== 0) throw Error('Unexpected Unity asset format');
    const base = buffer.readUInt32BE(12);
    let p = buffer.indexOf(0, 20) + 5;
    const typeTree = buffer[p++] !== 0;
    const types = [];
    const count = buffer.readInt32LE(p); p += 4;
    for (let i = 0; i < count; i++) {
        const type = buffer.readInt32LE(p);
        types.push(type);
        p += type === 114 ? 39 : 23;
        if (typeTree) {
            const nodes = buffer.readUInt32LE(p);
            const strings = buffer.readUInt32LE(p + 4);
            p += 8 + nodes * 24 + strings;
        }
    }
    const countObjects = buffer.readInt32LE(p); p += 4;
    const result = [];
    for (let i = 0; i < countObjects; i++) {
        p = (p + 3) & ~3;
        result.push({
            id: buffer.readBigInt64LE(p),
            start: base + buffer.readUInt32LE(p + 8),
            size: buffer.readUInt32LE(p + 12),
            type: types[buffer.readInt32LE(p + 16)]
        });
        p += 20;
    }
    return result;
}

function name(buffer, offset) {
    const size = buffer.readInt32LE(offset);
    if (size < 0 || size > 2048 || offset + 4 + size > buffer.length) throw Error('Invalid Unity name');
    return buffer.toString('utf8', offset + 4, offset + 4 + size);
}

function lz4(input, size) {
    const out = Buffer.alloc(size);
    let i = 0, o = 0;
    function length(n) {
        if (n === 15) {
            let b;
            do { if (i >= input.length) throw Error('Truncated LZ4 block'); b = input[i++]; n += b; } while (b === 255);
        }
        return n;
    }
    while (i < input.length) {
        const token = input[i++];
        const literals = length(token >> 4);
        if (i + literals > input.length || o + literals > size) throw Error('Invalid LZ4 literals');
        input.copy(out, o, i, i + literals); i += literals; o += literals;
        if (i === input.length) break;
        const offset = input.readUInt16LE(i); i += 2;
        const matches = length(token & 15) + 4;
        if (!offset || offset > o || o + matches > size) throw Error('Invalid LZ4 match');
        for (let j = 0; j < matches; j++, o++) out[o] = out[o - offset];
    }
    if (o !== size) throw Error('LZ4 size mismatch');
    return out;
}

function bundle(buffer) {
    if (buffer.toString('ascii', 0, 8) !== 'UnityFS\0' || buffer.readUInt32BE(8) !== 6) throw Error('Unexpected bundle format');
    const endStrings = buffer.indexOf(0, buffer.indexOf(0, 12) + 1) + 1;
    const packed = buffer.readUInt32BE(endStrings + 8);
    const size = buffer.readUInt32BE(endStrings + 12);
    const flags = buffer.readUInt32BE(endStrings + 16);
    if (flags & ~0xff) throw Error('Unsupported bundle flags');
    const headerEnd = endStrings + 20;
    const infoStart = flags & 128 ? buffer.length - packed : headerEnd;
    const unpack = (b, n, method) => {
        if (method === 0 && b.length === n) return b;
        if (method === 1) return lzma(b,n);
        if (method === 2 || method === 3) return lz4(b,n);
        throw Error('Unsupported compression ' + method);
    };
    const info = unpack(buffer.subarray(infoStart, infoStart + packed), size, flags & 63);
    const count = info.readUInt32BE(16);
    let p = 20, at = flags & 128 ? headerEnd : headerEnd + packed;
    const blocks = [];
    for (let i = 0; i < count; i++) {
        const n = info.readUInt32BE(p), c = info.readUInt32BE(p + 4);
        blocks.push(unpack(buffer.subarray(at, at + c), n, info.readUInt16BE(p + 8) & 63));
        at += c; p += 10;
    }
    const data = Buffer.concat(blocks);
    const directoryStart = p;
    const entries = [];
    const nodes = info.readUInt32BE(p); p += 4;
    for (let i = 0; i < nodes; i++) {
        const offset = Number(info.readBigUInt64BE(p));
        const length = Number(info.readBigUInt64BE(p + 8));
        const end = info.indexOf(0, p + 20);
        entries.push({ flags: info.readUInt32BE(p + 16), name: info.toString('utf8', p + 20, end), data: data.subarray(offset, offset + length) });
        p = end + 1;
    }
    return { entries, encode() {
        const newInfo = Buffer.alloc(30 + info.length - directoryStart);
        newInfo.writeUInt32BE(1, 16);
        newInfo.writeUInt32BE(data.length, 20);
        newInfo.writeUInt32BE(data.length, 24);
        info.copy(newInfo, 30, directoryStart);
        const header = Buffer.from(buffer.subarray(0, headerEnd));
        header.writeBigUInt64BE(BigInt(header.length + newInfo.length + data.length), endStrings);
        header.writeUInt32BE(newInfo.length, endStrings + 8);
        header.writeUInt32BE(newInfo.length, endStrings + 12);
        header.writeUInt32BE(64, endStrings + 16);
        return Buffer.concat([header, newInfo, data]);
    }};
}

module.exports = { objects, name, bundle };
