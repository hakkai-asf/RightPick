// Optional real-browser smoke test. Run with Node 24 and CHROME_PATH set if needed.
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { readFile, mkdtemp, rm } from "node:fs/promises";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";

const read = name => readFile(new URL("../" + name, import.meta.url), "utf8");
const html = await read("popup.html");
const mock = `
window.fixtureLibrary={revision:'0',files:[]}; window.fixtureMessages=[];
window.chrome={runtime:{sendMessage(message,callback){
  fixtureMessages.push(message); let data={ok:true};
  if(message.type==='GET_POPUP')data={...data,
    providers:{gemini:{name:'Gemini',presets:[['test-model','Test model']]}},stats:{solved:0,latency:null},
    settings:{provider:'gemini',enabled:false,needsConsent:false,profiles:{gemini:{model:'test-model',hasKey:false}},
    savedModels:[{provider:'gemini',model:'test-model'}]}};
  if(message.type==='GET_TAB_STATUS')data.page={onKahoot:false,status:'Open Kahoot'};
  if(message.type==='ADD_MATERIALS')fixtureLibrary={revision:'1',files:message.files.map((f,i)=>({id:String(i),name:f.name,bytes:f.text.length}))};
  if(message.type==='REMOVE_MATERIAL'||message.type==='CLEAR_MATERIALS')fixtureLibrary={revision:'2',files:[]};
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
  } else if (["/popup.js", "/popup.css"].includes(req.url)) {
    res.setHeader("Content-Type", req.url.endsWith("css") ? "text/css" : "application/javascript");
    res.end(await read(req.url.slice(1)));
  } else { res.statusCode = 404; res.end(); }
});
await new Promise(resolve => server.listen(0, "127.0.0.1", resolve));
const profile = await mkdtemp(join(tmpdir(), "rightpick-materials-ui-"));
const executable = process.env.CHROME_PATH || (process.platform === "win32" ?
  "C:/Program Files/Google/Chrome/Application/chrome.exe" : "google-chrome");
const browser = spawn(executable, ["--headless=new", "--disable-gpu", "--disable-background-networking",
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
  for (let i = 0; i < 100 && !(await evaluate('document.getElementById("materialsCount")?.textContent.includes("/20")')); i++) {
    await new Promise(resolve => setTimeout(resolve, 50));
  }
  const attach = text => evaluate(`(() => {
    const transfer=new DataTransfer(); transfer.items.add(new File([${JSON.stringify(text)}], 'notes.html', {type:'text/html'}));
    const input=document.getElementById('materialFiles'); input.files=transfer.files; input.dispatchEvent(new Event('change'));
  })()`);
  await attach("<p>Course note: Mars is the red planet.</p>");
  assert.match(await evaluate('document.getElementById("materialStatus").textContent'), /Allow passage/);
  await evaluate('document.getElementById("allowMaterialExcerpts").checked=true');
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
  await cdp("Page.navigate", { url: `http://127.0.0.1:${server.address().port}/gameblock` });
  await evaluate(`new Promise(resolve=>setTimeout(resolve,100))`);
  await evaluate(`(() => {
    document.body.innerHTML='<main><h1 data-functional-selector="block-title">1. Which planet is red?</h1><button data-functional-selector="answer-0">Mars</button><button data-functional-selector="answer-1">Earth</button></main>';
    window.contentCalls=0; window.contentMode='temporary'; window.answerClicks=0;
    document.querySelector('main').addEventListener('click',()=>window.answerClicks++);
    window.chrome={runtime:{id:'fixture',getManifest:()=>({version:'fixture'}),getURL:p=>'http://127.0.0.1:${server.address().port}/'+p,
      onMessage:{addListener(){}},sendMessage(message,callback){
        let response={ok:true};
        if(message.type==='GET_SETTINGS')response.settings={enabled:true,hasKey:true,highlight:true,vision:false,stealth:false,provider:'gemini',model:'test',savedModels:[{provider:'gemini',model:'test'}]};
        if(message.type==='SOLVE_QUESTION'){
          contentCalls++;
          response=contentMode==='auth'?{ok:false,error:'Anthropic rejected this credential.'}:
            contentCalls===1?{ok:false,error:'Temporary service failure',retryable:true}:
            {ok:true,answer:{indices:[0]},latency:20,epoch:0,source:{kind:'web',items:[{title:'Source',url:'https://example.com'}]}};
        }
        queueMicrotask(()=>callback(response));
      }}};
  })()`);
  await evaluate(await read("content.js"));
  for (let i=0;i<80 && !(await evaluate('document.querySelector("[data-functional-selector=answer-0]").style.outlineWidth === "5px"'));i++) {
    await new Promise(resolve=>setTimeout(resolve,50));
  }
  assert.equal(await evaluate('window.contentCalls'),2,"temporary failures should retry once");
  assert.equal(await evaluate('document.querySelector("[data-functional-selector=answer-0]").style.outlineWidth'),"5px");
  assert.equal(await evaluate('window.answerClicks'),0);
  await evaluate(`window.contentCalls=0;window.contentMode='auth';document.querySelector('h1').textContent='2. Which planet is blue?'`);
  await new Promise(resolve=>setTimeout(resolve,1300));
  assert.equal(await evaluate('window.contentCalls'),1,"authentication failures must not be retried");
  console.log("Real Chrome question flow recovered after a transient error without clicking, and did not retry invalid credentials.");
  void cdp("Browser.close").catch(() => {});
} finally {
  socket?.close();
  browser.kill();
  server.closeAllConnections();
  server.close();
  await new Promise(resolve => setTimeout(resolve, 400));
  await rm(profile, { recursive: true, force: true, maxRetries: 3 }).catch(() => {});
}
