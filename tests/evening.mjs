import { execFileSync, spawn } from "node:child_process";
import fs from "node:fs";
// Plays one evening: join, order, cook, serve, pay, power cut, and who may do what.
const T0=Date.now(), out="/tmp/table-order-test", port=18080, prof=process.env.HOME+"/snap/chromium/common/to-test-"+process.pid;
fs.mkdirSync(out,{recursive:true});
const data=fs.mkdtempSync(out+"/data-");
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
const startSrv=()=>spawn("./target/debug/local-restaurant",["--folder",data,"--port",port,"--demo","--no-browser"],{stdio:"inherit"});
let srv=startSrv();
const br=spawn("/snap/bin/chromium",["--headless=new","--no-first-run","--disable-gpu","--remote-debugging-port=19222","--user-data-dir="+prof,"about:blank"],{stdio:"ignore"});
let fails=0; const ok=(n,c,x="")=>{console.log(((Date.now()-T0)/1000).toFixed(1).padStart(5),c?"ok  ":"FAIL",n,c?"":x); if(!c)fails++;};
async function until(f,ms=6000){const e=Date.now()+ms;for(;;){try{const v=await f();if(v)return v}catch(e){} if(Date.now()>e)return null;await sleep(80)}}
let bws,bn=0;const bwait={};
async function openBrowser(){
  const v=await(await fetch("http://127.0.0.1:19222/json/version")).json(),ws=new WebSocket(v.webSocketDebuggerUrl);
  await new Promise(r=>ws.onopen=r);ws.onmessage=m=>{const d=JSON.parse(m.data);bwait[d.id]?.(d.result)};return ws;
}
async function browser(method,params={}){
  const ws=await(bws??=openBrowser());
  return new Promise(r=>{const id=++bn;bwait[id]=r;ws.send(JSON.stringify({id,method,params}))});
}
async function page(url,w,hh){
  // Its own browser context: every device has its own cookies and name.
  const {browserContextId}=await browser("Target.createBrowserContext");
  const {targetId}=await browser("Target.createTarget",{url:"about:blank",browserContextId});
  const ws=new WebSocket("ws://127.0.0.1:19222/devtools/page/"+targetId);await new Promise(r=>ws.onopen=r);
  let n=0;const wait={},errors=[];
  ws.onmessage=m=>{const d=JSON.parse(m.data);if(d.id){wait[d.id]?.(d);delete wait[d.id]}
    else if(d.method==="Runtime.exceptionThrown")errors.push(d.params.exceptionDetails.exception?.description||d.params.exceptionDetails.text)
    else if(d.method==="Page.javascriptDialogOpening")cmd("Page.handleJavaScriptDialog",{accept:true})};
  const cmd=(method,params={})=>new Promise(r=>{const id=++n;wait[id]=r;ws.send(JSON.stringify({id,method,params}))});
  await cmd("Page.enable");await cmd("Runtime.enable");
  await cmd("Emulation.setDeviceMetricsOverride",{width:w,height:hh,deviceScaleFactor:1,mobile:w<500});
  const ev=async e=>{const r=await cmd("Runtime.evaluate",{expression:e,awaitPromise:true,returnByValue:true,userGesture:true});if(r.result.exceptionDetails)throw new Error(e+" -> "+JSON.stringify(r.result.exceptionDetails.exception?.description));return r.result.result.value};
  const text=()=>ev("document.body.innerText");
  const has=(s,ms)=>until(async()=>(await text()).includes(s),ms);
  // click the last visible button/link whose text includes s (dialog first)
  const click=async(s,sel="button,a")=>{const r=await until(()=>ev(`(()=>{const root=document.querySelector("dialog[open]")||document;const b=[...root.querySelectorAll(${JSON.stringify(sel)})].find(b=>(b.matches(".table")?b.querySelector("b").innerText===${JSON.stringify(s)}:b.innerText.includes(${JSON.stringify(s)}))&&!b.disabled&&b.offsetParent);if(!b)return false;b.click();return true})()`),6000);if(!r)throw new Error("cannot click "+s+"\n"+(await text()).slice(0,500))};
  const shot=async f=>{const r=await cmd("Page.captureScreenshot",{format:"png"});fs.writeFileSync(`${out}/${f}.png`,Buffer.from(r.result.data,"base64"))};
  const go=async u=>{await cmd("Page.navigate",{url:u});await until(()=>ev("document.readyState==='complete'"))};
  await go(url);return{ev,text,has,click,shot,go,cmd,errors};
}
try{
  await until(async()=>(await fetch("http://127.0.0.1:19222/json/version")).ok,20000);
  const shop=await until(async()=>(await fetch(`http://localhost:${port}/api/shop`)).json());
  const lan=shop.address; ok("lan address",!!lan,JSON.stringify(shop).slice(0,100));
  const [wc,kc]=shop.joins.map(j=>j.code);
  const [w,w2,k,c]=await Promise.all([page(lan+"/",390,780),page(lan+"/#"+wc,390,780),page(lan+"/#"+kc,1100,750),page(`http://localhost:${port}/counter`,1280,800)]);
  // join
  ok("code asked",await w.has("Code from the counter"));
  await w.shot("0-join");
  await w.ev(`$("code").value="abc";$("name").value="Aye";`);await w.click("Start");
  ok("wrong code refused",await w.has("not right"));
  await w.ev(`$("code").value="${wc}"`);await w.click("Start");
  ok("waiter in",await w.has("Free"));
  await k.click("Start");
  await w2.click("Start");ok("scanned waiter must give a name",await w2.has("write your name"));
  await w2.ev(`$("name").value="Su"`);await w2.click("Start");ok("scan needs no typing of the code",await w2.has("Free"));
  ok("kitchen in",await k.has("Nothing to cook"));
  // order
  await w.click("5",".table");await w.click("ရှမ်းခေါက်ဆွဲ");await w.click("ရှမ်းခေါက်ဆွဲ");await w.click("မုန့်ဟင်းခါး");
  await w.click("Note");await w.click("No chilli");await w.click("Save note");
  await w.click("Drinks",".chip");await w.click("Water");
  ok("total before sending",await w.has("Send 4 · 9,000 Ks"),await w.text());
  await w.shot("1-order");
  const t=Date.now();await w.click("Send 4");
  ok("kitchen sees it",await k.has("No chilli"));console.log("     order to kitchen ms:",Date.now()-t);
  ok("water not in kitchen",!(await k.text()).includes("Water"));
  await w.click("2",".table");await w.click("ရှမ်းခေါက်ဆွဲ");await w.click("Send 1");
  ok("same dish added together",await k.has("ရှမ်းခေါက်ဆွဲ × 3",4000),await k.text());
  ok("waiter name on ticket",await k.has("· Aye"));
  await k.click("မုန့်ဟင်းခါး",".cook");
  ok("dish stays in place, green",await until(()=>k.ev(`document.querySelectorAll("article")[0].querySelectorAll(".cook").length===3&&document.querySelectorAll(".cook.done").length===1`)));await k.shot("2-kitchen");
  ok("waiter told ready",await w.has("I take it"));
  ok("order shows its waiter",await w2.has("Order: Aye"));
  ok("name in the table corner",await w2.ev(`[...document.querySelectorAll(".table")][4].querySelector(".who").innerText`)==="Aye");
  await w2.shot("3-ready");
  const line=(await(await fetch(`http://localhost:${port}/api/state`)).json()).waiting.find(l=>l.status==="ready").id;
  const post=(p,u,b)=>p.ev(`fetch("/api/${u}",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify(${JSON.stringify(b)})}).then(r=>r.status)`);
  ok("kitchen cannot take food out",await post(k,`line/${line}/status`,{status:"served",who:"x"})===403);
await w2.click("I take it");
  ok("bar gone",await until(async()=>!(await w.text()).includes("I take it")));
  ok("second waiter is refused",await post(w,`line/${line}/status`,{status:"served",who:"Aye"})===409);
  ok("waiter cannot say ready",await post(w,`line/${line}/status`,{status:"ready"})===403);
  ok("waiter cannot mark sold out",await post(w,"dish/1/available",{available:false})===403);
  ok("kitchen cannot order",await post(k,"order",{table_id:1,waiter:"x",request_key:"x",lines:[{item_id:1,qty:1}]})===403);
  ok("kitchen gets no bills",await k.ev(`fetch("/api/state").then(r=>r.json()).then(s=>s.tables===undefined)`));
  // calling each other
  await sleep(400);await k.click("Call a waiter");ok("waiters are called",await w.has("Please come to the kitchen")&&await w2.has("Please come to the kitchen"));
  ok("kitchen sees that it called",await k.has("Called: Waiters"));await w2.shot("31-called");await w2.click("Coming");
  ok("kitchen sees who comes",await k.has("Su is coming"));ok("the others stop ringing",await until(async()=>!(await w.text()).includes("Please come")));
  await k.shot("32-coming");await k.click("All right");ok("the line goes away",await until(async()=>!(await k.text()).includes("is coming")));
  await w2.click("6",".table");await c.click("Call…");await c.click("Waiters");ok("a call shows while ordering",await w2.has("Please come to the counter ›"));await w2.shot("33-call-ordering");
  await w2.click("Please come");await w2.click("Coming");ok("counter sees who comes",await c.has("Su is coming"));await c.click("All right");
  await w2.click("Call the counter");ok("counter is called",await c.has("Su needs help"));await c.shot("34-counter-called");await c.click("Coming");
  ok("the waiter is told",await w2.has("Counter is coming"));
  await c.click("Call…");await c.click("Kitchen",".main");ok("kitchen is called",await k.has("Please come to the counter"));
  ok("waiter cannot answer for the kitchen",await post(w,`call/${(await(await fetch(`http://localhost:${port}/api/state`)).json()).calls.at(-1).id}/answer`,{who:"Aye"})===403);
  await k.click("Coming");ok("counter hears of it",await c.has("Kitchen is coming"));await c.click("All right");
  // the guests of table 6 change their minds after sending
  await w2.click("6",".table");await w2.click("ရှမ်းခေါက်ဆွဲ");await w2.click("မုန့်ဟင်းခါး");await w2.click("Send 2");await w2.has("Aye");
  await w2.click("6",".table");await w2.click("Bill 5,500");await w2.click("Change");await w2.shot("29-change");
  await w2.click("+");await w2.click("Extra spicy");await w2.click("Save the change");
  ok("kitchen sees the change",await k.has("Changed")&&await k.has("Extra spicy")&&await k.has("2 ×"));
  ok("bill follows",await w2.has("8,500 Ks"));
  await w2.ev(`[...document.querySelectorAll(".lines .row")].at(-1).querySelector("button").click()`);await w2.click("Cancel the dish");await w2.click("Changed mind");
  ok("kitchen sees the cancelled dish",await k.has("Cancelled - tap when seen"));await k.shot("30-news");
  ok("kitchen counts only what to cook",!(await k.ev(`document.querySelector(".together").innerText`)).includes("မုန့်ဟင်းခါး"));
  await k.click("Cancelled",".cook");ok("gone when seen",await until(async()=>!(await k.text()).includes("Cancelled")));
  await c.click("6",".table");await c.click("Cancel");await c.click("+");await c.click("Wrong order");await until(async()=>!(await c.text()).includes("6,000 Ks"));
  await k.click("Cancelled",".cook");await until(async()=>!(await k.text()).includes("Table 6"));
  await w2.click("‹ Tables").catch(()=>{});
  // bill
  await w.click("5",".table");await w.click("Bill 9,000");ok("bill view",await w.has("Total"));await w.shot("4-bill");
  await w.click("Wants to pay");ok("counter sees wants to pay",await c.has("Wants to pay"));
  await c.click("5",".table");ok("counter sees who served",await c.has("Served: Su"));await c.shot("5-counter");
  // price change while a bill is open
  await c.click("Menu",".chip");await c.has("Add a dish");
  await c.ev(`(()=>{const i=document.querySelectorAll(".dishform input");i[0].value="Fish soup";i[1].value="Soup";i[2].value="4,500";})()`);
  await c.click("Add","form button");ok("new dish on waiter",await (async()=>{await w.click("Add food");return w.has("Soup")})());
  await c.shot("6-menu");
  await c.ev(`(async()=>{const t=new DataTransfer();t.items.add(new File([await(await fetch("data:application/octet-stream;base64,${fs.readFileSync("tests/menu.xlsx").toString("base64")}")).blob()],"menu.xlsx"));const p=document.querySelector("input[type=file]");p.files=t.files;p.dispatchEvent(new Event("change"))})()`);
  ok("excel preview",await c.has("1 new · 0 changed · 3 the same"),await c.ev("document.querySelector('dialog')?.innerText||document.getElementById('toast')?.innerText"));await c.shot("6b-excel");
  await c.click("Save 1");ok("excel dish on waiter",await (async()=>{await w.click("Rice",".chip");return w.has("Fried rice")})());
  // typing survives an incoming order
  await c.ev(`(()=>{const i=document.querySelector(".dishform input");i.focus();i.value="half typ"})()`);
  await k.click("Sold out");await k.click("ရှမ်းခေါက်ဆွဲ");await k.click("Close");
  await w.click("Noodles",".chip");ok("sold out on waiter",await w.has("Sold out"));
  await sleep(400);
  ok("typing and focus survive",await c.ev(`(()=>{const i=document.querySelector(".dishform input");return i.value==="half typ"&&document.activeElement===i})()`));
  // pay
  await c.click("Tables",".chip");await c.click("5",".table");await c.click("Discount");await c.shot("7a-discount");await c.click("10%");
  ok("discount on counter",await c.has("Discount 10%")&&await c.has("8,100 Ks"));
  ok("discount reaches the waiter's table",await w2.has("8,100 Ks"));
  ok("waiter cannot give a discount",await post(w,"bill/1/discount",{percent:50})===403);
  await c.click("Discount");await c.ev(`(()=>{const i=document.querySelector("dialog input");i.value="1,000";i.form.requestSubmit()})()`);
  ok("amount discount",await c.has("8,000 Ks"));await c.shot("7b-discounted");
  await c.click("Pay");
  await c.ev(`(()=>{const i=document.querySelector("dialog input");i.value="10000";i.dispatchEvent(new Event("input"))})()`);
  ok("change shown",await c.has("Change: 2,000 Ks"));await c.shot("7-pay");
  await c.ev("window.print=()=>{window.printed=true}");
  await c.click("Cash + receipt");ok("printed",await until(()=>c.ev("window.printed")));
  const paper=()=>c.ev(`document.getElementById("receipt").textContent`);
  ok("receipt shows the discount",/Subtotal9,000 KsDiscount−1,000 KsTotal 8,000 Ks/.test(await paper()),await paper());
  await c.click("2",".table");await c.ev("window.printed=false");await c.click("Print bill");await until(()=>c.ev("window.printed"));
  ok("receipt without discount is plain",/3,000Total 3,000 KsThank you!$/.test(await paper()),await paper());
  await c.ev("window.printed=false");await c.click("Today",".chip");await c.click("Print");await until(()=>c.ev("window.printed"));
  await c.cmd("Emulation.setEmulatedMedia",{media:"print"});await c.shot("8-receipt");await c.cmd("Emulation.setEmulatedMedia",{media:""});
  await c.click("Today",".chip");ok("today total",await c.has("8,000 Ks")&&await c.has("Discounts given"));await c.shot("9-today");
  await c.click("Set-up",".chip");await c.has("Shows only what to cook");await c.shot("10-setup");ok("version is shown",/This is version \d+\.\d+\.\d+/.test(await c.text()));
  // a long wait: the order of table 2 is made 26 minutes older
  ok("no warning too early",!(await c.text()).includes("has waited"));
  ok("wait shown on the waiter's table",await w2.has("Waits 0 min"));
  execFileSync("python3",["-c","import sqlite3,sys;c=sqlite3.connect(sys.argv[1],timeout=5);c.execute(\"update ticket set sent_at=sent_at-1560 where bill_id=(select b.id from bill b join dining_table d on d.id=b.table_id where d.name='2' and b.status='open')\");c.commit()",data+"/table-order.db"]);
  await c.ev("window.rings=0;ring=()=>{window.rings++}");
  await k.click("Sold out");await k.click("Tomato");await k.click("Close");
  ok("counter is warned on any tab",await c.has("Table 2 has waited 26 min")&&await c.has("still cooking"));
  ok("counter rings once",await c.ev("draw(),draw(),window.rings")===1,await c.ev("window.rings"));
  ok("late on the waiter's table",await w2.has("Waits 26 min"));
  await c.click("Tables",".chip");await c.shot("12-late");await c.click("Set-up",".chip");
  const setLate=n=>c.ev(`api("shop",{shop:"My Restaurant",currency:"Ks",late_after:${n}}).then(()=>200,e=>e.status)`);
  ok("limit can be changed",await setLate(30)===200&&await until(async()=>!(await c.text()).includes("has waited")));
  ok("strange limit refused",await setLate(0)===409);await setLate(25);
  // power cut: kill the server, order meanwhile, restart
  await w.click("‹ Tables");await w.click("3",".table");await w.click("Rice",".chip");await w.click("ထမင်းကြော်");
  srv.kill("SIGKILL");await sleep(300);await w.click("Send 1");
  ok("waiter told offline",await w.has("No connection"));await w.shot("11-offline");
  srv=startSrv();
  ok("order arrives by itself after restart",await k.has("Table 3",15000),await k.text());
  const s=await(await fetch(`http://localhost:${port}/api/state`)).json();
  ok("saved once",s.tables[2].bill?.total===3500,JSON.stringify(s.tables[2]));
  ok("older order survived kill",s.tables[1].bill?.total===3000);
  await w.go(lan+"/kitchen");ok("waiter phone cannot stay on the kitchen page",await until(async()=>(await w.ev("location.pathname"))==="/"));
  await c.click("New code");ok("old waiter code no longer works",await until(async()=>(await w.ev(`fetch("/api/state").then(r=>r.status)`))===403));
  ok("kitchen still joined",await k.ev(`fetch("/api/state").then(r=>r.status)`)===200);
  // reports: last month gets 28 days of bills straight into the database
  const seeded=Number(execFileSync("python3",["-c",`
import sqlite3,sys,datetime as d,random
random.seed(4);c=sqlite3.connect(sys.argv[1],timeout=5)
first=(d.date.today().replace(day=1)-d.timedelta(days=1)).replace(day=1);sum_=0;n=0
for day in range(28):
    for i in range(random.randint(3,14)+(9 if (first+d.timedelta(days=day)).weekday()>4 else 0)):
        at=int(d.datetime.combine(first+d.timedelta(days=day),d.time(random.choice([8,11,12,12,13,17,18,18,18,19,19,20]),random.randint(0,59))).timestamp());n+=1
        item,name,price=random.choice([(1,"မုန့်ဟင်းခါး",2500),(1,"မုန့်ဟင်းခါး",2500),(3,"ထမင်းကြော်",3500),(4,"Chicken curry with rice",5000),(7,"လက်ဖက်ရည်",1000)]);q=random.randint(1,4);sum_+=q*price
        b=c.execute("insert into bill(table_id,status,opened_at,closed_at,total,method) values(1,'paid',?,?,?,?)",(at,at+2400,q*price,random.choice(["cash","cash","phone"]))).lastrowid
        t=c.execute("insert into ticket(bill_id,waiter,request_key,sent_at) values(?,'Aye',?,?)",(b,"seed%d"%n,at)).lastrowid
        c.execute("insert into order_line(ticket_id,item_id,name,price,qty,status) values(?,?,?,?,?,'served')",(t,item,name,price,q))
c.commit();print(sum_)`,data+"/table-order.db"]).toString());
  await c.click("Reports",".chip");ok("this month",await c.has("8,000 Ks"));
  await c.click("‹");ok("last month's total",await c.has(seeded.toLocaleString("en-US")+" Ks"),(await c.text()).slice(0,300));
  await c.ev(`document.querySelectorAll(".column")[9].focus()`);ok("a bar tells its amount",await c.has("bills"));await c.shot("13-reports");
  ok("this month is compared with it",await (async()=>{await c.click("›");return c.has(seeded.toLocaleString("en-US")+" Ks")})());
  await c.click("Year",".chip");ok("year adds up",await c.has("Takings per month"));await c.shot("14-year");
  ok("waiter sees no reports",await w2.ev(`fetch("/api/report?period=2026").then(r=>r.status)`)===403);
  // Burmese on every device
  await c.go(`http://localhost:${port}/counter`);await c.click("မြန်မာ");ok("counter in Burmese",await c.has("စားပွဲများ"));
  await c.click("2",".table");await c.has("စုစုပေါင်း");await c.shot("20-my-counter");
  await c.click("မီနူး",".chip");await sleep(200);await c.shot("21-my-menu");await c.click("ယနေ့",".chip");await c.has("ရောင်းရသောဟင်း");await c.shot("22-my-today");
  await c.click("အစီရင်ခံစာ",".chip");await c.click("‹");await c.has("အရောင်းရဆုံး");await sleep(200);await c.shot("28-my-reports");await c.click("ပြင်ဆင်ရန်",".chip");await c.has("ဗားရှင်း");await c.shot("23-my-setup");
  await k.click("မြန်မာ");ok("kitchen in Burmese",await k.has("မီးဖိုချောင်"));
  const code2=(await(await fetch(`http://localhost:${port}/api/shop`)).json()).joins[0].code;
  await w2.go(lan+"/#"+code2);await w2.click("မြန်မာ");await w2.has("စတင်ရန်");await w2.shot("24-my-join");await w2.click("စတင်ရန်");
  ok("waiter in Burmese",await w2.has("လွတ်"));await w2.click("4",".table");await w2.click("မုန့်ဟင်းခါး");
  await w2.click("မှတ်ချက်");await w2.click("ငရုတ်သီးမပါ");await w2.click("မှတ်ချက် သိမ်းရန်");await w2.shot("25-my-order");await w2.click("ပို့ရန်");
  ok("a Burmese note reaches the kitchen",await k.has("စားပွဲ 4")&&await k.has("ငရုတ်သီးမပါ"));await k.shot("26-my-kitchen");
  const saved=(await(await fetch(`http://localhost:${port}/api/state`)).json()).tables[3].bill.lines[0].note;
  ok("the note is saved once for all languages",saved==="No chilli",saved);
  await w2.click("4",".table");await w2.click("ကျသင့်ငွေ");await w2.has("ငွေရှင်းမည်");await w2.shot("27-my-bill");
  ok("a refusal comes in Burmese",(await w2.ev(`api("bill/999/move",{table_id:1,who:"Su"}).catch(e=>e.message)`))==="ဤဘောက်ချာ ပိတ်ပြီး");
  // edges: access
  const st=async(u,o)=>(await fetch(u,o)).status, J={method:"POST",headers:{"Content-Type":"application/json"}};
  ok("stranger cannot read",await st(lan+"/api/state")===403);
  ok("stranger cannot order",await st(lan+"/api/order",{...J,body:"{}"})===403);
  ok("joined tablet cannot pay",await w.ev(`fetch("/api/bill/2/pay",{method:"POST",headers:{"Content-Type":"application/json"},body:'{"total":3000,"method":"cash"}'}).then(r=>r.status)`)===403);
  ok("joined tablet cannot change prices",await w.ev(`fetch("/api/dish",{method:"POST",headers:{"Content-Type":"application/json"},body:'{"name":"x","price":1,"kitchen":true}'}).then(r=>r.status)`)===403);
  ok("form post without json refused",await st(`http://localhost:${port}/api/new-code/waiter`,{method:"POST"})>=400);
  const b=await fetch(`http://localhost:${port}/api/backup`);const by=Buffer.from(await b.arrayBuffer());fs.writeFileSync(out+"/backup.db",by);
  ok("backup is a database",by.subarray(0,15).toString()==="SQLite format 3");
  for(const[n,p]of[["waiter",w],["waiter 2",w2],["kitchen",k],["counter",c]]){ok(n+" no script errors",!p.errors.length,p.errors.join("\n"));
    ok(n+" fits the width",await p.ev("document.documentElement.scrollWidth<=innerWidth"))}
}catch(e){console.log("FAIL",e);fails++}
finally{srv.kill();br.kill();await sleep(800);fs.rmSync(data,{recursive:true,force:true});fs.rmSync(prof,{recursive:true,force:true});
console.log(fails?`${fails} FAILED`:"ALL OK",(Date.now()-T0)/1000+"s");process.exit(fails?1:0)}
