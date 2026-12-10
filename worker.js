/* AeroSim GitHub Releases bridge. GITHUB_TOKEN is a Cloudflare Worker secret. */
const OWNER="aerosimaddons-cell",REPO="aerosim",APPWRITE="https://nyc.cloud.appwrite.io/v1",PROJECT="6b1ac868003de61e6b8a",DB="aerosim",TABLE="mods",TEAM="aerosim-owners";
const MAX_PART=10*1024*1024+1024,MAX_PARTS=110,MAX_FILE=1024*1024*1024;
const CORS={"Access-Control-Allow-Origin":"*","Access-Control-Allow-Methods":"GET,HEAD,POST,OPTIONS","Access-Control-Allow-Headers":"Authorization,Content-Type","Access-Control-Expose-Headers":"Content-Length,Content-Disposition"};
const json=(o,status=200)=>new Response(JSON.stringify(o),{status,headers:{...CORS,"Content-Type":"application/json"}});
const fail=(status,error)=>json({error},status);
const gh=(env,path,init={})=>fetch(path.startsWith("http")?path:"https://api.github.com"+path,{...init,headers:{Authorization:"Bearer "+env.GITHUB_TOKEN,"User-Agent":"AeroSim-Large-File-Bridge","Accept":"application/vnd.github+json","X-GitHub-Api-Version":"2022-11-28",...(init.headers||{})}});
const safeId=s=>/^[A-Za-z0-9][A-Za-z0-9._-]{0,35}$/.test(s||"");
const safeName=s=>/^[A-Za-z0-9._-]{1,120}$/.test(s||"");
const safeKind=k=>["pc","and"].includes(k);
async function getUser(req){
 const a=req.headers.get("Authorization")||"";
 if(!/^Bearer\s+\S+/.test(a))return null;
 const r=await fetch(APPWRITE+"/account",{headers:{"X-Appwrite-Project":PROJECT,"X-Appwrite-JWT":a.replace(/^Bearer\s+/i,"")}});
 if(!r.ok)return null;
 const u=await r.json();return safeId(u.$id)?u:null;
}
async function isOwner(req,user){
 const a=req.headers.get("Authorization")||"";
 const r=await fetch(APPWRITE+"/teams/"+TEAM+"/memberships?limit=100",{headers:{"X-Appwrite-Project":PROJECT,"X-Appwrite-JWT":a.replace(/^Bearer\s+/i,"")}});
 if(!r.ok)return false;
 const d=await r.json();
 return(d.memberships||[]).some(m=>m.userId===user.$id&&(m.roles||[]).some(x=>x==="owner"||x==="admin"));
}
const tagFor=(uid,mod)=>"aerosim-mod-"+uid+"-"+mod;
async function getRelease(env,tag){
 const r=await gh(env,"/repos/"+OWNER+"/"+REPO+"/releases/tags/"+encodeURIComponent(tag));
 if(r.status===404)return null;if(!r.ok)throw new Error("GitHub release lookup failed ("+r.status+")");return r.json();
}
async function ensureRelease(env,tag){
 let r=await getRelease(env,tag);if(r)return r;
 const x=await gh(env,"/repos/"+OWNER+"/"+REPO+"/releases",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({tag_name:tag,target_commitish:"main",name:"AeroSim mod storage",body:"Private AeroSim mod storage. Files are served through AeroSim only.",draft:true,prerelease:true})});
 if(!x.ok){r=await getRelease(env,tag);if(r)return r;throw new Error("Could not create private storage release ("+x.status+")");}return x.json();
}
const delAsset=(env,id)=>gh(env,"/repos/"+OWNER+"/"+REPO+"/releases/assets/"+id,{method:"DELETE"});
async function published(uid,mod){
 const r=await fetch(APPWRITE+"/tablesdb/"+DB+"/tables/"+TABLE+"/rows/"+encodeURIComponent(mod),{headers:{"X-Appwrite-Project":PROJECT}});
 if(!r.ok)return false;const row=await r.json();return row.$id===mod&&row.author_id===uid&&row.published===true;
}
function validate(q,user){
 const mod=q.get("mod")||"",kind=q.get("kind")||"",name=q.get("name")||"",parts=Number(q.get("parts")),size=Number(q.get("size"));
 if(!safeId(mod)||!safeKind(kind)||!safeName(name)||!Number.isInteger(parts)||parts<1||parts>MAX_PARTS||!Number.isFinite(size)||size<1||size>MAX_FILE)return null;
 return{uid:user.$id,mod,kind,name,parts,size};
}
const assetName=(v,n)=>v.kind+"-"+v.name+".part"+String(n).padStart(3,"0");
const delAssetPrefix=async(env,assets,prefix)=>{for(const a of assets||[])if(a.name.startsWith(prefix))await delAsset(env,a.id);};
function params(req){return new URL(req.url).searchParams;}
async function init(req,env){
 const user=await getUser(req);if(!user)return fail(401,"Please sign in again.");
 const v=validate(params(req),user);if(!v)return fail(400,"Invalid upload details.");
 await ensureRelease(env,tagFor(v.uid,v.mod));
 return json({uploadId:v.uid+"."+v.mod+"."+v.kind+"."+v.name+"."+v.size,parts:v.parts});
}
async function part(req,env){
 const user=await getUser(req);if(!user)return fail(401,"Please sign in again.");
 const q=params(req),v=validate(q,user),n=Number(q.get("part"));
 if(!v||!Number.isInteger(n)||n<1||n>v.parts)return fail(400,"Invalid upload part.");
 const len=Number(req.headers.get("Content-Length")||0);if(!len||len>MAX_PART)return fail(413,"Upload part is too large.");
 const rel=await ensureRelease(env,tagFor(v.uid,v.mod)),name=assetName(v,n);
 for(const a of rel.assets||[])if(a.name===name)await delAsset(env,a.id);
 const up=await gh(env,"https://uploads.github.com/repos/"+OWNER+"/"+REPO+"/releases/"+rel.id+"/assets?name="+encodeURIComponent(name),{method:"POST",headers:{"Content-Type":"application/octet-stream","Content-Length":String(len)},body:req.body});
 if(!up.ok)return fail(502,"GitHub rejected upload part ("+up.status+").");
 const a=await up.json();return json({assetId:String(a.id)});
}
async function complete(req,env){
 const user=await getUser(req);if(!user)return fail(401,"Please sign in again.");
 const q=params(req),v=validate(q,user);if(!v)return fail(400,"Invalid upload details.");
 const rel=await getRelease(env,tagFor(v.uid,v.mod));if(!rel)return fail(409,"Upload session expired.");
 const assets=rel.assets||[];let total=0;
 for(let i=1;i<=v.parts;i++){const a=assets.find(x=>x.name===assetName(v,i)&&x.state==="uploaded");if(!a)return fail(409,"Missing upload part "+i+".");total+=a.size;}
 if(total!==v.size)return fail(409,"Uploaded file size does not match.");
 return json({url:new URL(req.url).origin+"/dl/"+v.uid+"/"+v.mod+"/"+v.kind+"/"+v.name});
}
async function download(req,env,ctx){
 const m=new URL(req.url).pathname.match(/^\/dl\/([A-Za-z0-9._-]{1,36})\/([A-Za-z0-9._-]{1,36})\/(pc|and)\/([A-Za-z0-9._-]{1,120})$/);
 if(!m)return fail(404,"Not found.");
 const[,uid,mod,kind,name]=m;if(!await published(uid,mod))return fail(404,"File not found.");
 const rel=await getRelease(env,tagFor(uid,mod)),prefix=kind+"-"+name+".part";
 const assets=((rel&&rel.assets)||[]).filter(a=>a.name.startsWith(prefix)&&a.state==="uploaded").sort((a,b)=>a.name.localeCompare(b.name));
 if(!assets.length)return fail(404,"File not found.");
 const total=assets.reduce((s,a)=>s+a.size,0),headers={...CORS,"Content-Type":"application/octet-stream","Content-Disposition":'attachment; filename="'+name+'"',"Content-Length":String(total),"Cache-Control":"public, max-age=300"};
 if(req.method==="HEAD")return new Response(null,{headers});
 const open=a=>gh(env,"/repos/"+OWNER+"/"+REPO+"/releases/assets/"+a.id,{headers:{Accept:"application/octet-stream"},redirect:"follow"});
 if(assets.length===1){const r=await open(assets[0]);if(!r.ok)return fail(502,"Storage download failed.");return new Response(r.body,{headers});}
 const{readable,writable}=new FixedLengthStream(total);
 ctx.waitUntil((async()=>{try{for(const a of assets){const r=await open(a);if(!r.ok)throw new Error("Part download failed");await r.body.pipeTo(writable,{preventClose:true});}await writable.close();}catch(e){try{await writable.abort(e);}catch(_){}}})());
 return new Response(readable,{headers});
}
async function remove(req,env){
 const user=await getUser(req);if(!user)return fail(401,"Please sign in again.");
 const q=params(req),uid=q.get("uid")||"",mod=q.get("mod")||"",kind=q.get("kind")||"";
 if(!safeId(uid)||!safeId(mod)||!safeKind(kind))return fail(400,"Invalid delete request.");
 if(user.$id!==uid&&!await isOwner(req,user))return fail(403,"Not allowed.");
 const rel=await getRelease(env,tagFor(uid,mod));if(!rel)return json({ok:true});
 await delAssetPrefix(env,rel.assets,kind+"-");
 return json({ok:true});
}
export default{async fetch(req,env,ctx){
 if(req.method==="OPTIONS")return new Response(null,{status:204,headers:CORS});
 if(!env.GITHUB_TOKEN)return fail(500,"GitHub storage is not configured.");
 const p=new URL(req.url).pathname;
 try{
  if(req.method==="GET"&&p==="/health")return json({ok:true,service:"aerosim-large-files",githubConfigured:true,storage:"GitHub Releases"});
  if(req.method==="POST"&&p==="/init")return await init(req,env);
  if(req.method==="POST"&&p==="/part")return await part(req,env);
  if(req.method==="POST"&&p==="/complete")return await complete(req,env);
  if(req.method==="POST"&&p==="/delete")return await remove(req,env);
  if((req.method==="GET"||req.method==="HEAD")&&p.startsWith("/dl/"))return await download(req,env,ctx);
  return fail(404,"Not found.");
 }catch(e){return fail(500,e.message||"Storage error.");}
}};