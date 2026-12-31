import {roles} from '../../src/hud.js';
import {join,resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
import {randomUUID} from 'node:crypto';
import {region} from './preview.mjs';

export async function assistant(root,model,provider) {
  const load=path=>import(pathToFileURL(join(resolve(root),'src',path)).href);
  const {createInvocation}=await load('services/host.js');
  const {createVision}=await load('ai/vision.js');
  if (model) provider=(await load('ai/vision-local.js')).ollamaVision({model});
  const call=createInvocation({tenant:'local',app:'designer',user:'operator',generation:1});
  const vision=createVision({identity:call.identity,enabled:!!provider,provider});
  let pending;
  function clear(){pending=null;vision.discard();}
  return {
    clear, close(){clear();call.dispose();},
    inspect(frame,box,role=false,transcribe=false) {
      clear();
      const source=region(frame,box);
      const review=vision.inspect(source,transcribe?
        'Transcribe this single bitmap row exactly as visible ASCII. Keep leading zeroes. Return just the characters or unknown.':role?
        'Identify the UI role. Answer with exactly one of '+roles.join(', ')+', or unknown.':
        'Suggest one concise ASCII screen description under 150 characters. Use the visible information only.');
      const id=randomUUID();
      pending={id,review,role,transcribe};
      const {preview,...request}=review;
      return {id,request,enabled:vision.available,model:model||'Offline',
        crop:source.image?source.image.rgba.toString('base64'):null};
    },
    async suggest(id) {
      if (!pending || pending.id!==id || !vision.available) throw Error('Review the selection again');
      const {review,role,transcribe}=pending;
      pending=null;
      const result=await vision.explain(review,{confirm:true});
      if (result.mode!=='generated' || !/^[ -~]{1,160}$/.test(result.answer))
        throw Error('No usable suggestion. Continue editing locally.');
      if(role && !roles.includes(result.answer)) throw Error('No confirmed role. Choose manually.');
      if(transcribe && (result.answer.length>40 || result.answer.toLowerCase()==='unknown'))
        throw Error('Check and label this row manually.');
      return {answer:result.answer,refs:result.refs,role,transcribe};
    }
  };
}
