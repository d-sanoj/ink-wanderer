import fs from 'fs';
const b = fs.readFileSync(process.argv[2]);
const len = b.readUInt32LE(12); const j = JSON.parse(b.slice(20, 20 + len).toString());
console.log('size', (b.length / 1024).toFixed(0) + 'KB', 'nodes', j.nodes.length, 'meshes', j.meshes?.length, 'skins', j.skins?.length, 'joints', j.skins?.[0]?.joints.length);
console.log('anims', (j.animations || []).map((a) => `${a.name}(${a.channels.length})`).join(' '));
console.log('materials', (j.materials || []).map((m) => m.name).join(' '));
