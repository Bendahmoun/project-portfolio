import test from 'node:test';
import assert from 'node:assert/strict';
import {classifyCategory,matchesCollection} from '../app/src/storefront-categories.ts';
test('existing audience-free catalog stays accessible without inventing gender',()=>{
  const p={category:'SNK',category_en:'Sneakers',category_ar:'أحذية رياضية'};
  assert.equal(matchesCollection(p,null,null),true);
  for(const a of ['men','women','kids'])assert.equal(matchesCollection(p,a,'sport'),false);
  assert.deepEqual(classifyCategory(p).audiences,[]);
});
test('one inventory model may appear in everyday and sport for its explicit audience',()=>{
  const p={category:'WOMEN/SPORT/SNEAKERS'};
  assert.equal(matchesCollection(p,'women','sport','sneakers'),true);
  assert.equal(matchesCollection(p,'women','casual','sneakers'),true);
  assert.equal(matchesCollection(p,'men','sport'),false);
});
test('classic and kids filters preserve audience and footwear hierarchy',()=>{
  assert.equal(matchesCollection({category:'MEN_CLASSIC_LOAFERS'},'men','classic','loafers'),true);
  assert.equal(matchesCollection({category:'KIDS/GIRLS/SANDALS'},'kids','sandals','sandals','girls'),true);
  assert.equal(matchesCollection({category:'KIDS/GIRLS/SANDALS'},'kids','sandals','sandals','boys'),false);
  assert.equal(matchesCollection({category:'KIDS/GIRLS/SANDALS'},'kids','shoes'),false);
  assert.equal(matchesCollection({category:'KIDS/SHOES'},'kids','shoes','shoes','girls'),true);
});
test('Arabic labels and explicit unisex categories use the same inventory identity',()=>{
  assert.equal(matchesCollection({category_ar:'أحذية نسائية مسطحة'},'women','casual','flats'),true);
  const p={category:'UNISEX/CLASSIC/LOAFERS'};
  assert.equal(matchesCollection(p,'men','classic'),true);
  assert.equal(matchesCollection(p,'women','classic'),true);
  assert.equal(matchesCollection(p,'kids','classic'),false);
});
