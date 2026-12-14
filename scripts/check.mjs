import { readFileSync, writeFileSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { execFileSync } from 'node:child_process';
import assert from 'node:assert/strict';
const html=readFileSync('public/index.html','utf8');
assert(!html.includes('previewNotice'));
assert(!html.includes('data-preview="true"'));
assert(!/tora-forum|forumSources|forumSuggest|אשכול|פורום לתורה/.test(html),'External forum references must be removed from shipped content');
assert(!/forumSources|forumSuggest|evidenceLocation|אשכול|פורום לתורה/.test(readFileSync('public/app.js','utf8')),'External discussion components must be removed');
assert(!/\brecoveryCode\b|קוד שחזור/.test(readFileSync('public/app.js','utf8')),'Legacy account recovery codes must not replace email password reset');
const bootstrap=JSON.parse(html.match(/<script id="catalog" type="application\/json">([\s\S]*?)<\/script>/)[1]);
assert.equal(bootstrap.topics.length,0,'Full study payloads must not be shipped in the HTML shell');
const data=JSON.parse(readFileSync('src/seed-catalog.json','utf8'));
const branches=Object.fromEntries(data.topics.flatMap(t=>t.chapters.flatMap(c=>c.branches.map(b=>[b.id,{topicId:t.id,sides:Object.keys(b.sides||{pro:1,con:1,other:1})}]))));
assert.deepEqual(JSON.parse(readFileSync('src/catalog.json','utf8')),{branches,topics:data.topics.map(t=>t.id)});
const dir=mkdtempSync(join(tmpdir(),'beit-check-'));
try {
 for(const [i,match] of [...html.matchAll(/<script>([\s\S]*?)<\/script>/g)].entries()) {
   const path=join(dir,`script-${i}.js`); writeFileSync(path,match[1]); execFileSync(process.execPath,['--check',path]);
 }
 execFileSync(process.execPath,['--check','src/worker.js']);
 execFileSync(process.execPath,['--check','public/app.js']);
 execFileSync(process.execPath,['--check','public/torah-refs.js']);
 execFileSync(process.execPath,['--check','src/mail.js']);
 execFileSync(process.execPath,['--check','src/totp.js']);
 execFileSync(process.execPath,['--check','src/attachments.js']);
 execFileSync(process.execPath,['--check','src/merge.js']);
 execFileSync(process.execPath,['--check','src/study.js']);
 execFileSync(process.execPath,['--check','src/content-removal.js']);
 execFileSync(process.execPath,['--check','src/community.js']);
 execFileSync(process.execPath,['--check','src/private.js']);
 execFileSync(process.execPath,['--check','src/feedback.js']);
 execFileSync(process.execPath,['--check','public/feedback.js']);
 execFileSync(process.execPath,['--check','scripts/restore-owner.mjs']);
 execFileSync(process.execPath,['--check','scripts/backup-crypto.mjs']);
 execFileSync(process.execPath,['--check','scripts/backup-run.mjs']);
 console.log(`HTML and server syntax valid; ${Object.keys(branches).length} branches preserved.`);
} finally { rmSync(dir,{recursive:true,force:true}); }
