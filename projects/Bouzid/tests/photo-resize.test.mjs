import test from 'node:test';
import assert from 'node:assert/strict';
import {fitSize, canKeepOriginal, resizedName, MAX_PHOTO_SIDE, KEEP_ORIGINAL_BYTES} from '../app/src/photo-resize.ts';
test('big phone photos shrink to the longest side and keep their shape',()=>{
 assert.deepEqual(fitSize(9248,6936),{width:1600,height:1200,scale:1600/9248});
 const portrait=fitSize(3000,4000);assert.equal(portrait.height,MAX_PHOTO_SIDE);assert.equal(portrait.width,1200);
});
test('small photos are never enlarged',()=>{
 assert.deepEqual(fitSize(800,600),{width:800,height:600,scale:1});
});
test('invalid sizes are refused',()=>{
 assert.throws(()=>fitSize(0,100));assert.throws(()=>fitSize(NaN,100));
});
test('only small, already-sized, uploadable photos skip re-encoding',()=>{
 assert.equal(canKeepOriginal('image/jpeg',500000,1200,900),true);
 assert.equal(canKeepOriginal('image/jpeg',KEEP_ORIGINAL_BYTES+1,1200,900),false);
 assert.equal(canKeepOriginal('image/jpeg',500000,4000,3000),false);
 assert.equal(canKeepOriginal('image/heic',500000,1200,900),false);
 assert.equal(canKeepOriginal('image/png',0,100,100),false);
});
test('resized files get a matching extension',()=>{
 assert.equal(resizedName('IMG_2041.HEIC','image/webp'),'IMG_2041.webp');
 assert.equal(resizedName('shoe.photo.png','image/jpeg'),'shoe.photo.jpg');
 assert.equal(resizedName('','image/webp'),'photo.webp');
});
