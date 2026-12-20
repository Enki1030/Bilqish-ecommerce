import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';

const server = process.env.MIDTRANS_SANDBOX_SERVER_KEY;
assert.ok(server?.startsWith('SB-Mid-server-'), 'Sandbox Server Key must be loaded privately for the scan');
const signature=process.env.MIDTRANS_SANDBOX_SIGNATURE_SECRET_KEY?.trim();
const variants = [Buffer.from(server), Buffer.from(Buffer.from(server+':').toString('base64'))];
if (signature) variants.push(Buffer.from(signature));
let count = 0;
for (const root of ['ecommerce/dist/client','ecommerce/dist/server','admin-dashboard/dist']) {
  for (const file of readdirSync(root,{recursive:true,withFileTypes:true})) {
    if (!file.isFile()) continue;
    const path=join(file.parentPath,file.name);
    const content=readFileSync(path);
    assert.ok(!variants.some(secret=>content.includes(secret)), 'Midtrans secret found in '+path);
    count++;
  }
}
assert.ok(count>0,'No artifacts checked');
console.log('PASS Midtrans server secrets absent from '+count+' client and server artifacts');
