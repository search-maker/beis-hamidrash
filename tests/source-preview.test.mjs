import test from 'node:test';
import assert from 'node:assert/strict';
import {createFixture} from './fixture.mjs';
test('source preview endpoint retrieves only explicitly open Hebrew editions',async t=>{
 const {mf}=await createFixture();t.after(()=>mf.dispose());
 const request=async ref=>{
  const r=await mf.dispatchFetch('https://example.test/api/source-preview?ref='+encodeURIComponent(ref));
  return {status:r.status,data:await r.json()};
 };
 const open=await request('Bava Metzia.71b');
 assert.equal(open.status,200,JSON.stringify(open));
 assert.deepEqual(open.data.paragraphs,['לשון מקור לצורך הבדיקה בלבד.'],JSON.stringify(open));
 assert.equal(open.data.license,'Public Domain');
 const restricted=await request('Bava Metzia.72b');
 assert.deepEqual(restricted.data.paragraphs,[]);
 assert.equal(restricted.data.reason,'no-open-version');
 const invalid=await request('https://example.com/evil');
 assert.equal(invalid.status,400);
});
