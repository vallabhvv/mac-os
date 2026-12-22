// Checks a Tauri updater signature the way the installed app does. Usage: node verify.mjs <archive> <archive.sig> <tauri.macos.conf.json>
import fs from 'fs'; import crypto from 'crypto';
const [,, file, sigFile, conf] = process.argv;
const line = (b64, n) => Buffer.from(Buffer.from(b64.trim(), 'base64').toString().split('\n')[n], 'base64');
const pub = line(JSON.parse(fs.readFileSync(conf, 'utf8')).plugins.updater.pubkey, 1);
const sigB64 = fs.readFileSync(sigFile, 'utf8');
const sig = line(sigB64, 1), global = line(sigB64, 3);
const comment = Buffer.from(sigB64.trim(), 'base64').toString().split('\n')[2].replace('trusted comment: ', '');
const key = crypto.createPublicKey({ key: Buffer.concat([Buffer.from('302a300506032b6570032100', 'hex'), pub.subarray(10)]), format: 'der', type: 'spki' });
const data = fs.readFileSync(file);
const msg = sig.subarray(0, 2).toString() === 'ED' ? crypto.createHash('blake2b512').update(data).digest() : data;
const ok = pub.subarray(2, 10).equals(sig.subarray(2, 10)) && crypto.verify(null, msg, key, sig.subarray(10))
  && crypto.verify(null, Buffer.concat([sig.subarray(10), Buffer.from(comment)]), key, global);
console.log(ok ? 'VALID' : 'INVALID', '|', comment); process.exit(ok ? 0 : 1);
