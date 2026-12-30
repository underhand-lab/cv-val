import { spawn } from 'node:child_process';
import { mkdtemp, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { createServer } from 'vite';

const temp = await mkdtemp(path.join(os.tmpdir(), 'cvval-context-'));
let server, browser, base;
try {
  let finish;
  const outcome = new Promise(resolve => { finish = resolve; });
  server = await createServer({ mode: 'web', server: { host: '127.0.0.1', port: 0 }, optimizeDeps: { noDiscovery: true, include: ['@capacitor/core', 'ajv', 'onnxruntime-web/wasm', 'onnxruntime-web/webgl'] }, plugins: [{
    name: 'webgl-context-test', configResolved(config) { base = config.base; }, configureServer({ middlewares }) {
      middlewares.use((req, res, next) => {
        if (req.url?.endsWith('/context-test')) {
          res.setHeader('Content-Type', 'text/html');
          res.end(`<script type="module">const worker=new Worker('${base}context-worker.js',{type:'module'});worker.onmessage=e=>fetch('${base}context-result',{method:'POST',body:JSON.stringify(e.data)});worker.onerror=e=>fetch('${base}context-result',{method:'POST',body:JSON.stringify({error:e.message||'Worker module failed'})});</script>`);
        } else if (req.url?.endsWith('/context-worker.js')) {
          res.setHeader('Content-Type', 'text/javascript');
          res.end(`import * as ort from '${base}node_modules/onnxruntime-web/dist/ort.webgl.min.mjs';
import { observeWebGLContexts } from '${base}frontend/shared/apps/browser-analysis/webgl-context.ts';
const contextLost=observeWebGLContexts();
const original=OffscreenCanvas.prototype.getContext;let context;
OffscreenCanvas.prototype.getContext=function(type,...rest){const gl=original.call(this,type,...rest);if(gl&&(type==='webgl'||type==='webgl2'))context=gl;return gl};
try {
const data=Uint8Array.from(atob('CAc6YwoOCgF4CgFjEgF5IgNBZGQSCndlYmdsLXRlc3QqGwgBCAQQASIQAACAPwAAgD8AAIA/AACAP0IBY1oTCgF4Eg4KDAgBEggKAggBCgIIBGITCgF5Eg4KDAgBEggKAggBCgIIBEIECgAQCw=='),c=>c.charCodeAt(0));
const session=await ort.InferenceSession.create(data,{executionProviders:['webgl']});
const run=()=>session.run({x:new ort.Tensor('float32',new Float32Array([1,2,3,4]),[1,4])});
const first=await run();const ext=context?.getExtension('WEBGL_lose_context');if(!ext)throw Error('WEBGL_lose_context unavailable');
ext.loseContext();let error;try{await Promise.race([run(),new Promise((_,reject)=>setTimeout(()=>reject(Error('run timed out after context loss')),5000))])}catch(e){error=String(e)}
postMessage({first:Array.from(first.y.data),lost:context.isContextLost(),detected:contextLost(),error:error??null});
}catch(e){postMessage({error:String(e)})}`);
        } else if (req.url?.endsWith('/context-result')) {
          let body = ''; req.on('data', chunk => { body += chunk; }); req.on('end', () => { res.end('ok'); finish(JSON.parse(body)); });
        } else next();
      });
    },
  }] });
  await server.listen();
  const chrome = process.env.CV_VAL_CHROME ?? '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
  browser = spawn(chrome, ['--headless', '--no-first-run', '--no-default-browser-check', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', `--user-data-dir=${temp}/profile`, `http://127.0.0.1:${server.httpServer.address().port}${base}context-test`], { stdio: 'ignore' });
  browser.once('exit', code => finish({ error: `Browser exited: ${code}` }));
  const timer = setTimeout(() => finish({ error: 'Timed out' }), 60000);
  const result = await outcome; clearTimeout(timer);
  console.log(JSON.stringify(result));
  if (!result.lost || !result.detected || JSON.stringify(result.first) !== '[2,3,4,5]') process.exitCode = 1;
} finally {
  if (browser && browser.exitCode === null && browser.signalCode === null) { const closed = new Promise(resolve => browser.once('exit', resolve)); browser.kill(); await closed; }
  await server?.close();
  await rm(temp, { recursive: true, force: true, maxRetries: 20, retryDelay: 200 });
}
