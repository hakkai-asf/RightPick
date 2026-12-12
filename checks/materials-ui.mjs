// Optional real-browser smoke test. Run with Node 24 and CHROME_PATH set if needed.
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { readFile, mkdtemp, rm } from "node:fs/promises";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const read = name => readFile(new URL("../" + name, import.meta.url), "utf8");
const html = await read("popup.html");
const mock = `
window.fixtureLibrary={revision:'0',files:[],acceptsExcerpts:false}; window.fixtureMessages=[];
window.chrome={runtime:{getURL:path=>location.origin+'/'+path,sendMessage(message,callback){
  fixtureMessages.push(message); let data={ok:true};
  if(message.type==='GET_POPUP')data={...data,
    providers:{gemini:{name:'Gemini',presets:[['test-model','Test model']]}},stats:{solved:0,latency:null},
    settings:{provider:'gemini',enabled:false,needsConsent:false,profiles:{gemini:{model:'test-model',hasKey:false}},
    savedModels:[{provider:'gemini',model:'test-model'}]}};
  if(message.type==='GET_TAB_STATUS')data.page={onKahoot:false,status:'Open Kahoot'};
  if(message.type==='SET_MATERIAL_CONSENT')fixtureLibrary={...fixtureLibrary,acceptsExcerpts:message.acceptsExcerpts};
  if(message.type==='ADD_MATERIALS')fixtureLibrary={revision:'1',acceptsExcerpts:true,files:message.files.map((f,i)=>({id:String(i),name:f.name,bytes:f.text.length}))};
  if(message.type==='REMOVE_MATERIAL'||message.type==='CLEAR_MATERIALS')fixtureLibrary={revision:'2',files:[],acceptsExcerpts:fixtureLibrary.acceptsExcerpts};
  if(/MATERIAL/.test(message.type))data.library=fixtureLibrary;
  queueMicrotask(()=>callback(data));
}},storage:{onChanged:{addListener(){}}},permissions:{request:async()=>true}};
`;
const requests = [];
const server = createServer(async (req, res) => {
  requests.push(req.url);
  if (req.url.startsWith("/popup.html")) {
    res.setHeader("Content-Type", "text/html");
    res.end(html.replace('<script src="popup.js" defer></script>', '<script>' + mock + '</script><script src="popup.js" defer></script>'));
  } else if (req.url === "/gameblock") {
    res.setHeader("Content-Type", "text/html");
    res.end("<!doctype html><html><head><title>Fixture</title></head><body></body></html>");
  } else if (["/popup.js", "/popup.css", "/pdf-import.js", "/pdfjs.min.mjs", "/pdfjs.worker.min.mjs"].includes(req.url)) {
    res.setHeader("Content-Type", req.url.endsWith("css") ? "text/css" : "application/javascript");
    res.end(await read(req.url.slice(1)));
  } else { res.statusCode = 404; res.end(); }
});
await new Promise(resolve => server.listen(0, "127.0.0.1", resolve));
const profile = await mkdtemp(join(tmpdir(), "rightpick-materials-ui-"));
const executable = process.env.CHROME_PATH || (process.platform === "win32" ?
  "C:/Program Files/Google/Chrome/Application/chrome.exe" : "google-chrome");
const runtimeMode = process.env.RIGHTPICK_RUNTIME === "1";
const extensionDirectory = fileURLToPath(new URL("../", import.meta.url));
const browser = spawn(executable, ["--headless=new", "--disable-gpu", "--disable-background-networking",
  ...(runtimeMode ? ["--load-extension=" + extensionDirectory, "--disable-extensions-except=" + extensionDirectory] : []),
  "--remote-debugging-port=0", "--user-data-dir=" + profile, "about:blank"], { windowsHide: true, stdio: "ignore" });
let launchError;
browser.on("error", error => { launchError = error; });
let socket;
try {
  let port;
  for (let i = 0; i < 100; i++) {
    if (launchError) throw launchError;
    try { port = Number((await readFile(join(profile, "DevToolsActivePort"), "utf8")).split("\n")[0]); break; }
    catch { await new Promise(resolve => setTimeout(resolve, 100)); }
  }
  assert.ok(port, "Chrome did not start");
  const tab = (await (await fetch(`http://127.0.0.1:${port}/json`)).json()).find(item => item.type === "page");
  socket = new WebSocket(tab.webSocketDebuggerUrl);
  await new Promise(resolve => socket.addEventListener("open", resolve, { once: true }));
  let sequence = 0;
  const pending = new Map();
  socket.addEventListener("message", event => {
    const message = JSON.parse(event.data);
    if (message.id) { pending.get(message.id)?.(message); pending.delete(message.id); }
  });
  const cdp = (method, params = {}) => new Promise((resolve, reject) => {
    const id = ++sequence;
    pending.set(id, message => message.error ? reject(new Error(JSON.stringify(message.error))) : resolve(message.result));
    socket.send(JSON.stringify({ id, method, params }));
  });
  const evaluate = async expression => {
    const result = await cdp("Runtime.evaluate", { expression, awaitPromise: true, returnByValue: true });
    assert.equal(result.exceptionDetails, undefined, JSON.stringify(result.exceptionDetails));
    return result.result.value;
  };
  await cdp("Page.navigate", { url: `http://127.0.0.1:${server.address().port}/popup.html?view=settings` });
  for (let i = 0; i < 100 && !(await evaluate('document.getElementById("materialsCount")?.textContent.includes("/100")')); i++) {
    await new Promise(resolve => setTimeout(resolve, 50));
  }
  const attach = text => evaluate(`(() => {
    const transfer=new DataTransfer(); transfer.items.add(new File([${JSON.stringify(text)}], 'notes.html', {type:'text/html'}));
    const input=document.getElementById('materialFiles'); input.files=transfer.files; input.dispatchEvent(new Event('change'));
  })()`);
  await attach("<p>Course note: Mars is the red planet.</p>");
  assert.match(await evaluate('document.getElementById("materialStatus").textContent'), /Allow passage/);
  await evaluate('document.getElementById("allowMaterialExcerpts").click()');
  assert.equal(await evaluate('fixtureLibrary.acceptsExcerpts'), true);
  await attach('<script>window.importExecuted=true</script><img src="/sentinel"><p>Course note: Mars is the red planet.</p>');
  for (let i = 0; i < 100 && !(await evaluate('fixtureLibrary.files.length')); i++) {
    await new Promise(resolve => setTimeout(resolve, 50));
  }
  const sent = await evaluate('fixtureMessages.find(m=>m.type==="ADD_MATERIALS")');
  assert.match(sent.files[0].text, /Mars is the red planet/);
  assert.doesNotMatch(sent.files[0].text, /window.importExecuted|<script|sentinel/);
  assert.equal(await evaluate('Boolean(window.importExecuted)'), false);
  assert.equal(requests.includes("/sentinel"), false);
  assert.match(await evaluate('document.getElementById("materialList").textContent'), /notes.html/);
  await evaluate('document.getElementById("clearMaterials").click(); document.getElementById("clearMaterials").click()');
  assert.equal(await evaluate('fixtureLibrary.files.length'), 0);
  console.log("Real Chrome popup passed consent, HTML extraction, inert resources, list rendering and removal checks.");
  function samplePdf(text) {
    const stream = text ? 'BT /F1 12 Tf 40 120 Td (' + text + ') Tj ET' : '';
    const objects = [
      '<< /Type /Catalog /Pages 2 0 R >>',
      '<< /Type /Pages /Count 1 /Kids [3 0 R] >>',
      '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 300 200] /Resources << /Font << /F1 4 0 R >> >> /Contents 5 0 R >>',
      '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>',
      '<< /Length ' + stream.length + ' >>\nstream\n' + stream + '\nendstream'
    ];
    let pdf='%PDF-1.4\n'; const offsets=[0];
    for (let i=0;i<objects.length;i++){offsets.push(Buffer.byteLength(pdf));pdf+=(i+1)+' 0 obj\n'+objects[i]+'\nendobj\n';}
    const xref=Buffer.byteLength(pdf);
    pdf+='xref\n0 '+offsets.length+'\n0000000000 65535 f \n';
    pdf+=offsets.slice(1).map(offset=>String(offset).padStart(10,'0')+' 00000 n \n').join('');
    pdf+='trailer\n<< /Size '+offsets.length+' /Root 1 0 R >>\nstartxref\n'+xref+'\n%%EOF\n';
    return Buffer.from(pdf).toString('base64');
  }
  const attachPdf=async(text)=>{
    await evaluate(`(() => {
      const bytes=Uint8Array.from(atob(${JSON.stringify(samplePdf(text))}),c=>c.charCodeAt(0));
      const transfer=new DataTransfer();transfer.items.add(new File([bytes],'course.pdf',{type:'application/pdf'}));
      const input=document.getElementById('materialFiles');input.files=transfer.files;input.dispatchEvent(new Event('change'));
    })()`);
    for(let i=0;i<200 && await evaluate('document.getElementById("materialFiles").disabled');i++){
      await new Promise(resolve=>setTimeout(resolve,50));
    }
  };
  await attachPdf('Mars is the red planet.');
  const importedPdf=await evaluate('fixtureMessages.filter(m=>m.type==="ADD_MATERIALS").at(-1)');
  assert.equal(importedPdf.files[0].name,'course.pdf');
  assert.match(importedPdf.files[0].text,/Mars is the red planet/);
  assert.match(importedPdf.files[0].text,/Page 1/);
  assert.doesNotMatch(importedPdf.files[0].text,/%PDF/);
  await attachPdf('');
  assert.match(await evaluate('document.getElementById("materialStatus").textContent'),/OCR/);
  console.log('Real Chrome PDF parser extracted selectable text locally and rejected a text-free PDF with an OCR explanation.');
  await cdp("Page.navigate", { url: `http://127.0.0.1:${server.address().port}/gameblock` });
  await evaluate(`new Promise(resolve=>setTimeout(resolve,100))`);
  await evaluate(`(() => {
    history.replaceState(null, "", "/getready");
    document.body.innerHTML='<main><h1 data-functional-selector="question-block-title">1. Which planet is red?</h1></main>';
    window.contentCalls=0; window.previewCalls=0; window.contentMode='ready'; window.answerClicks=0;
    document.querySelector('main').addEventListener('click',()=>window.answerClicks++);
    document.querySelector('main').addEventListener('pointerdown',event=>{
      if (!event.isTrusted) window.outlineAtAutoPress=event.target.style.outlineWidth;
    });
    window.gameSettings={enabled:true,hasKey:true,autoSubmitAvailable:false,autoClickSingle:true,highlight:true,vision:false,stealth:false,
      provider:'gemini',model:'test',savedModels:[{provider:'gemini',model:'test'}]};
    window.chrome={runtime:{id:'fixture',getManifest:()=>({version:'fixture'}),getURL:p=>'http://127.0.0.1:${server.address().port}/'+p,
      onMessage:{addListener(listener){
        window.updateGameSettings=patch=>listener({type:'SETTINGS_CHANGED',settings:{...gameSettings,...patch}}, {id:'fixture'});
        window.readGameStatus=()=>{
          let status;
          listener({type:'RIGHTPICK_STATUS',release:'fixture'}, {id:'fixture'},response=>{status=response.status;});
          return status;
        };
      }},sendMessage(message,callback){
        let response={ok:true};
        if(message.type==='GET_SETTINGS')response.settings=gameSettings;
        if(message.type==='SOLVE_QUESTION' && message.kind==='preview'){
          previewCalls++;
          response={ok:true,answer:{text:contentMode==='ready'?'Mars':'Mercury'},latency:20,epoch:0,
            source:{kind:'web',items:[{title:'Source',url:'https://example.com'}]}};
        }
        if(message.type==='SOLVE_QUESTION' && message.kind!=='preview'){
          contentCalls++;
          response=contentMode==='auth'?{ok:false,error:'Anthropic rejected this credential.'}:
            contentMode==='temporary'&&contentCalls===1?{ok:false,error:'Temporary service failure',retryable:true}:
            {ok:true,answer:{indices:[0]},latency:20,epoch:0,source:{kind:'web',items:[{title:'Source',url:'https://example.com'}]}};
        }
        if(message.type==='SOLVE_QUESTION' && contentMode==='deferred') {
          window.finishAnswer=()=>callback(response);
          return;
        }
        queueMicrotask(()=>callback(response));
      }}};
  })()`);
  await evaluate(await read("content.js"));
  await new Promise(resolve=>setTimeout(resolve,550));
  assert.equal(await evaluate('window.previewCalls'),1,"the question preview starts one AI request");
  assert.equal(await evaluate('window.contentCalls'),0,"wait for choices before requesting a selection");
  const revealChoices = () => evaluate(`history.replaceState(null, "", "/gameblock");
    document.querySelector('main').insertAdjacentHTML('beforeend',
      '<button data-functional-selector="answer-0">Mars</button><button data-functional-selector="answer-1">Earth</button>');`);
  const highlighted = () => evaluate('document.querySelector("[data-functional-selector=answer-0]").style.outlineWidth === "5px"');
  await revealChoices();
  for (let i=0;i<80 && !(await highlighted());i++) await new Promise(resolve=>setTimeout(resolve,50));
  assert.equal(await highlighted(),true,"the preview answer is matched to a unique visible choice");
  assert.equal(await evaluate('window.contentCalls'),0,"a matched preview should skip the choice-stage AI request");
  assert.equal(await evaluate('window.answerClicks'),0,"manual mode highlights without auto-submitting, even with a stale opt-in");
  await evaluate(`window.contentMode='temporary'; history.replaceState(null, "", "/getready");
    document.querySelectorAll('main button').forEach(button=>button.remove());
    document.querySelector('h1').textContent='2. Which planet is red?';`);
  for (let i=0;i<80 && await evaluate('window.previewCalls') < 2;i++) await new Promise(resolve=>setTimeout(resolve,50));
  assert.equal(await evaluate('window.previewCalls'),2);
  await revealChoices();
  for (let i=0;i<80 && !(await highlighted());i++) await new Promise(resolve=>setTimeout(resolve,50));
  assert.equal(await evaluate('window.contentCalls'),2,"temporary failures should retry once");
  assert.equal(await evaluate('document.querySelector("[data-functional-selector=answer-0]").style.outlineWidth'),"5px");
  assert.equal(await evaluate('window.answerClicks'),0);
  await evaluate(`window.contentCalls=0;window.contentMode='auth';document.querySelector('h1').textContent='3. Which planet is blue?'`);
  await new Promise(resolve=>setTimeout(resolve,1300));
  assert.equal(await evaluate('window.contentCalls'),1,"authentication failures must not be retried");
  console.log("Real browser matched the preview without a second call, solved after an unmatched preview, and retried only a transient error.");
  await evaluate(`updateGameSettings({autoSubmitAvailable:true,autoClickSingle:true}); window.contentMode='auto';
    const box=document.querySelector('[data-functional-selector=answer-0]').getBoundingClientRect();
    const shield=document.createElement('div'); shield.id='center-shield';
    Object.assign(shield.style, {position:'fixed',left:(box.x+box.width/2-4)+'px',top:box.y+'px',
      width:'8px',height:box.height+'px',zIndex:'999'});
    document.body.append(shield);
    document.querySelector('h1').textContent='4. Which planet is red?';`);
  for (let i=0;i<40 && await evaluate('window.answerClicks') === 0;i++) await new Promise(resolve=>setTimeout(resolve,50));
  await new Promise(resolve=>setTimeout(resolve,350));
  assert.equal(await evaluate('window.answerClicks'),1,"the enabled setting clicks once while the same round stays visible");
  assert.equal(await evaluate('window.outlineAtAutoPress'),"5px","highlight must be set before the first auto-click event");
  assert.equal(await highlighted(),true,"the highlight stays visible while the click awaits confirmation");
  assert.match(await evaluate('readGameStatus()'), /Click sent/);
  for (let i=0;i<40 && !(await evaluate('readGameStatus()')).includes('Click unconfirmed');i++) await new Promise(resolve=>setTimeout(resolve,50));
  assert.equal(await highlighted(),true,"the highlight remains visible after an unconfirmed click");
  assert.equal(await evaluate('window.answerClicks'),1,"unconfirmed clicks must not be repeated");
  assert.match(await evaluate('readGameStatus()'), /Click unconfirmed/);

  await evaluate(`document.getElementById('center-shield').remove();
    document.querySelector('[data-functional-selector=answer-0]').disabled=true;
    document.querySelector('h1').textContent='5. Which planet is red?';`);
  for (let i=0;i<40 && !(await highlighted());i++) await new Promise(resolve=>setTimeout(resolve,50));
  assert.equal(await highlighted(),true);
  assert.equal(await evaluate('window.answerClicks'),1,"a disabled choice is never clicked");
  assert.match(await evaluate('readGameStatus()'), /choice unavailable/);

  await evaluate(`window.contentMode='deferred'; document.querySelector('[data-functional-selector=answer-0]').disabled=false;
    document.querySelector('h1').textContent='6. Which planet is red?';`);
  for (let i=0;i<40 && !(await evaluate('Boolean(window.finishAnswer)'));i++) await new Promise(resolve=>setTimeout(resolve,50));
  const point = await evaluate(`(() => {
    const box=document.querySelector('[data-functional-selector=answer-1]').getBoundingClientRect();
    return { x:box.x+box.width/2, y:box.y+box.height/2 };
  })()`);
  await cdp('Input.dispatchMouseEvent', { ...point, type:'mousePressed', button:'left', clickCount:1 });
  await cdp('Input.dispatchMouseEvent', { ...point, type:'mouseReleased', button:'left', clickCount:1 });
  await evaluate('finishAnswer()');
  for (let i=0;i<40 && !(await highlighted());i++) await new Promise(resolve=>setTimeout(resolve,50));
  assert.equal(await evaluate('window.answerClicks'),2,"finishing AI must not click after the player selected an answer");

  await evaluate(`window.contentMode='auto';
    document.querySelector('main').insertAdjacentHTML('beforeend','<button data-functional-selector="multi-select-submit-button">Submit</button>');
    document.querySelector('h1').textContent='7. Select the red planets';`);
  for (let i=0;i<40 && !(await highlighted());i++) await new Promise(resolve=>setTimeout(resolve,50));
  assert.equal(await evaluate('window.answerClicks'),2,"multi-select remains manual");
  await evaluate(`const main=document.querySelector('main');
    main.innerHTML='<h1 data-functional-selector="block-title">8. Which planet is red?</h1>'+
      '<div role="radio" aria-label="A. Mars" tabindex="0">Mars</div>'+
      '<div role="radio" aria-label="B. Earth" tabindex="0">Earth</div>';
    const radio=main.querySelector('[role=radio]');
    window.choiceGesture=[];
    for (const type of ['pointerdown','mousedown','pointerup','mouseup','click']) {
      radio.addEventListener(type,event=>{
        choiceGesture.push({type,isTrusted:event.isTrusted,buttons:event.buttons,x:event.clientX,y:event.clientY});
        if(type==='click' && choiceGesture.map(item=>item.type).join(',')==='pointerdown,mousedown,pointerup,mouseup,click') {
          history.replaceState(null,"","/answer/sent");
        }
      });
    }`);
  for (let i=0;i<40 && !(await evaluate('readGameStatus()') || '').includes('Kahoot confirmed');i++) await new Promise(resolve=>setTimeout(resolve,50));
  assert.equal(await evaluate('window.answerClicks'),3,"an unambiguous answer with an accessible role can be clicked");
  assert.equal(await evaluate('readGameStatus()'),"Kahoot confirmed the answer");
  assert.equal(await evaluate("document.querySelector('[role=radio]').style.outlineWidth"), "",
    "the highlight clears when the game confirms the answer");
  const gesture = await evaluate('window.choiceGesture');
  assert.deepEqual(gesture.map(event => [event.type, event.buttons]), [
    ['pointerdown',1],['mousedown',1],['pointerup',0],['mouseup',0],['click',0]
  ]);
  assert.ok(gesture.every(event => !event.isTrusted && event.x > 0 && event.y > 0),
    "every event should use the visible choice coordinates and remain a scripted event");
  console.log("Real browser verified covered-center clicks, confirmation and manual fallback, accessible choices, and click guards.");
  if (runtimeMode) {
    const targets=await (await fetch(`http://127.0.0.1:${port}/json`)).json();
    const worker=targets.find(target=>target.type==='service_worker' && target.url.startsWith('chrome-extension://') && target.url.endsWith('/background.js'));
    assert.ok(worker,'Unpacked extension worker must load');
    await cdp('Page.navigate',{url:new URL('/popup.html?view=settings',worker.url).href});
    for(let i=0;i<100 && !(await evaluate('document.getElementById("materialsCount")?.textContent.includes("/100")'));i++){
      await new Promise(resolve=>setTimeout(resolve,50));
    }
    assert.equal(await evaluate('chrome.runtime.getManifest().version'), JSON.parse(await read("manifest.json")).version);
    assert.equal(await evaluate('document.getElementById("autoClickSingle").checked'), false);
    assert.equal(await evaluate('document.getElementById("autoClickSingle").disabled'), true);
    assert.match(await evaluate('document.getElementById("autoClickLabel").textContent'), /unavailable/i);
    await evaluate(`document.querySelector('details.advanced').open=true;
      document.getElementById('autoClickSingle').click(); document.getElementById('save').click();`);
    for (let i = 0; i < 100 && await evaluate('document.getElementById("feedback").textContent') !== 'Settings saved'; i++) {
      await new Promise(resolve => setTimeout(resolve, 50));
    }
    const settings = await evaluate(`chrome.runtime.sendMessage({type:'GET_POPUP'})`);
    assert.equal(settings.settings.autoClickSingle, false, "saving the toolbar settings keeps auto-submit off");

    await evaluate('document.getElementById("allowMaterialExcerpts").click()');
    for (let i = 0; i < 100 && await evaluate('document.getElementById("allowMaterialExcerpts").disabled'); i++) {
      await new Promise(resolve => setTimeout(resolve, 50));
    }
    const consent = await evaluate(`chrome.runtime.sendMessage({type:'GET_MATERIALS'})`);
    assert.equal(consent.library.acceptsExcerpts, true);
    await attachPdf('Mars is the red planet.');
    const library=await evaluate(`chrome.runtime.sendMessage({type:'GET_MATERIALS'})`);
    assert.equal(library.ok,true,JSON.stringify(library));
    assert.equal(library.library.files[0].name,'course.pdf');
    assert.ok(library.library.files[0].bytes>15);
    const capacity=await evaluate(`(async()=>{
      const result=await chrome.runtime.sendMessage({type:'ADD_MATERIALS',acceptsExcerpts:true,
        files:[0,1,2].map(n=>({name:'capacity-'+n+'.txt',text:'a'.repeat(4*1024*1024)}))});
      return {ok:result.ok,error:result.error,bytes:await chrome.storage.local.getBytesInUse('materials')};
    })()`);
    assert.equal(capacity.ok,true,capacity.error);
    assert.ok(capacity.bytes>10*1024*1024);
    assert.equal((await evaluate(`chrome.runtime.sendMessage({type:'CLEAR_MATERIALS'})`)).library.files.length,0);
    console.log('Actual unpacked extension passed PDF extraction under its CSP and stored over 10 MB locally without a key or API request.');
  }
  void cdp("Browser.close").catch(() => {});
} finally {
  socket?.close();
  browser.kill();
  server.closeAllConnections();
  server.close();
  await new Promise(resolve => setTimeout(resolve, 400));
  await rm(profile, { recursive: true, force: true, maxRetries: 3 }).catch(() => {});
}
