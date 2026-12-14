import test from 'node:test';
import assert from 'node:assert/strict';
import '../public/torah-refs.js';
const {find,render,number}=globalThis.TorahRefs;
test('common Hebrew citation formats',()=>{
 const input='עי׳ ב"מ עא ע"ב; שו"ע חו"מ סי׳ רצ"א סעי׳ ד׳; קצות החושן סי׳ קצ"ח סק"ב; רמב"ם הל\' אישות פ"ד ה"ו; בראשית א, ב';
 assert.deepEqual(find(input).map(x=>x.ref),['Bava Metzia.71b','Shulchan Arukh, Choshen Mishpat.291.4','Ketzot HaChoshen.198.2','Mishneh Torah, Marriage.4.6','Genesis.1.2']);
});
test('daf punctuation, Hebrew typography, and multiple references',()=>{
 assert.deepEqual(find('ב״ק דף לג ע״ב וכן שבת כא. וברכות ב:').map(x=>x.ref),['Bava Kamma.33b','Shabbat.21a','Berakhot.2b']);
 assert.equal(number('ט״ו'),15);assert.equal(number('קצ"ח'),198);
});
test('ambiguous and impossible references remain unlinked',()=>{
 assert.equal(find('שם בסק"ג, בשבת שלום, ב"מ, שבת תתת ע"א, בראשית צט, ב').length,0);
});
test('safe HTML and no linking inside external URLs',()=>{
 const out=render('<img src=x onerror=alert(1)> ב"מ עא ע"ב');
 assert.match(out,/&lt;img/);assert.doesNotMatch(out,/<img/);assert.match(out,/data-torah-ref="Bava Metzia.71b"/);
 assert.equal(find('https://example.org/ברכות%20ב:').length,0);
});

test('explicit commentary links to the commentary page',()=>{
 assert.deepEqual(find('תוס׳ ברכות ב ע"א ד"ה מאימתי').map(x=>x.ref),['Tosafot on Berakhot.2a']);
});
