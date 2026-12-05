'use strict';
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const unity = require('./unity.cjs');

const editions = ['TheForest_Data', 'TheForest32_Data', 'TheForestVR_Data'];
const game = path.resolve(process.argv[3] || 'D:\\games\\The Forest');
const mode = process.argv[2] || 'preview';
const bundledBodies = {
    endbodies: /./,
    lawyers: /./,
    caveexplorers: /./,
    hangingbodies: /^(Hanging_Body_Cut|half_body_High|Mesh|TouristWoman_AltPose|HangingChunk|tourist_man_Torsoless_High|TourismWoman_Torsoless)$/i,
    cannibalvillage: /^polySurface8$/i,
    japanese: /^(sss2|polySurface9|XXX1:Group63950_sss2|polySurface63)$/i,
    'props/frozenman': /^imp_(Group16973_|group_).*polySurface/i
};
const characterBodies = /^(char_female_(mutant_(mesh.*|hair)|creepy_geo.*)|char_male_creepy_geo.*|char_Armsy_Body1|endGame_armsy1|fat_creepy_RIG_REF[:_](Fat_Creepy_Body|fat_creepy_mesh.*)|char_Baby_Creepy_Body|babyRagdoll16_unity_1:GameObject|baby_fractured|female_fractured|char_Vag_Body|char1_char1_Womb_low|imp_.*endGame_(female.*|baby\d+)|RoomMutant|Hanging_Body_Cut|half_body_High|TouristWoman_AltPose|TourismWoman_Torsoless|tourist_man_Torsoless_High|end2_02_polySurface18|end3_[45]|XXX.*swsw.*|pasted__swsw.*|XXXe_.*qaqqaq.*)$/i;

function transform(buffer, pattern) {
    const changed = [];
    const stride = buffer.toString('ascii', 20, buffer.indexOf(0, 20)).startsWith('5.') ? 44 : 48;
    for (const {type, start, size} of unity.objects(buffer)) {
        if (type !== 43) continue;
        const name = unity.name(buffer, start);
        if (!pattern.test(name)) continue;
        const table = start + ((buffer.readUInt32LE(start) + 7) & ~3);
        const count = buffer.readUInt32LE(table);
        if (count < 1 || count > 128 || table + 4 + count * stride > start + size) {
            throw Error('Unexpected submesh layout for ' + name);
        }
        for (let index = 0; index < count; index++) {
            const entry = table + 4 + index * stride;
            const offset = buffer.readUInt32LE(entry);
            const indices = buffer.readUInt32LE(entry + 4);
            const topology = buffer.readUInt32LE(entry + 8);
            if (offset % 2 !== 0 || topology > 5 || (topology === 0 && indices % 3 !== 0)) {
                throw Error('Unexpected index layout for ' + name + ' (' + [index, offset, indices, topology].join(', ') + ')');
            }
            buffer.writeUInt32LE(0, entry + 4);
        }
        changed.push({name, count});
    }
    return changed;
}

function patch(buffer, key) {
    if (!key) return {buffer, meshes: transform(buffer, characterBodies)};
    const bundle = unity.bundle(buffer);
    const meshes = bundle.entries.filter(entry => entry.flags & 4)
        .flatMap(entry => transform(entry.data, bundledBodies[key]));
    return {buffer: meshes.length ? bundle.encode() : buffer, meshes};
}

function hash(buffer) {
    return crypto.createHash('sha256').update(buffer).digest('hex');
}

function enumerate() {
    const files = [];
    for (const edition of editions) {
        const dir = path.join(game, edition);
        if (!fs.existsSync(dir)) continue;
        for (const name of fs.readdirSync(dir).sort()) {
            if (/^(level\d+|.*\.assets)$/.test(name)) files.push({relative: edition + '/' + name});
        }
        for (const key of Object.keys(bundledBodies)) {
            const relative = edition + '/AssetBundles/' + key;
            if (fs.existsSync(path.join(game, relative))) files.push({relative, key});
        }
    }
    return files;
}

function generate() {
    const records = [];
    for (const file of enumerate()) {
        const data = fs.readFileSync(path.join(game, file.relative));
        const original = hash(data);
        const result = patch(data, file.key);
        if (!result.meshes.length) continue;
        const patched = hash(result.buffer);
        if (original === patched) throw Error('No data changed in ' + file.relative);
        if (file.key) {
            const check = patch(result.buffer, file.key);
            if (hash(check.buffer) !== patched) throw Error('Bundle failed round-trip check: ' + file.relative);
        }
        records.push({...file, original, patched, meshes: result.meshes});
    }
    if (!records.length) throw Error('No matching game assets');
    process.stdout.write(JSON.stringify(records, null, 2) + '\n');
}

function readState(file) {
    const target = path.join(game, file.relative);
    const backup = target + '.forest-no-nudity.original';
    const current = hash(fs.readFileSync(target));
    if (![file.original, file.patched].includes(current)) {
        throw Error('Game file differs from the supported build: ' + target);
    }
    const hasBackup = fs.existsSync(backup);
    if (hasBackup && hash(fs.readFileSync(backup)) !== file.original) throw Error('Backup differs from original: ' + backup);
    if (current === file.patched && !hasBackup) throw Error('Missing original backup: ' + backup);
    return {...file, target, backup, current, hasBackup};
}

function replace(target, data, suffix) {
    const temporary = target + suffix;
    fs.writeFileSync(temporary, data, {flag: 'wx'});
    try {
        fs.renameSync(temporary, target);
    } finally {
        if (fs.existsSync(temporary)) fs.unlinkSync(temporary);
    }
}

function execute() {
    if (mode === 'generate') return generate();
    if (!['preview', 'install', 'uninstall', 'stage'].includes(mode)) {
        throw Error('Use preview, install, uninstall or stage.');
    }
    const files = require('./manifest.json');
    const state = files.filter(file => fs.existsSync(path.join(game, file.relative.split('/')[0])))
        .map(readState);
    if (!state.length) throw Error('The Forest data folders were not found at ' + game);
    const pending = state.filter(file => file.current === file.original);
    console.log(state.length + ' asset files, ' + state.reduce((sum, file) => sum + file.meshes.length, 0) +
        ' mesh records, ' + (state.length - pending.length) + ' files already patched.');
    if (mode === 'preview') return;
    if (mode === 'uninstall') {
        for (const file of state.filter(file => file.hasBackup)) {
            if (file.current === file.patched) {
                fs.renameSync(file.backup, file.target);
            } else {
                fs.unlinkSync(file.backup);
            }
            console.log('Restored ' + file.relative);
        }
        return;
    }
    const stage = mode === 'stage' && path.resolve(process.argv[4] || path.join(__dirname, 'verified-assets'));
    for (const file of pending) {
        const data = fs.readFileSync(file.target);
        if (hash(data) !== file.original) throw Error('File changed while patching: ' + file.target);
        const result = patch(Buffer.from(data), file.key);
        if (hash(result.buffer) !== file.patched) throw Error('Patch verification failed: ' + file.target);
        if (stage) {
            const output = path.join(stage, file.relative);
            fs.mkdirSync(path.dirname(output), {recursive: true});
            fs.writeFileSync(output, result.buffer, {flag: 'wx'});
        } else {
            if (!file.hasBackup) fs.copyFileSync(file.target, file.backup, fs.constants.COPYFILE_EXCL);
            replace(file.target, result.buffer, '.forest-no-nudity.pending');
        }
        console.log((stage ? 'Verified ' : 'Patched ') + file.relative);
    }
}

try {
    execute();
} catch (error) {
    console.error(error.message);
    process.exitCode = 1;
}




