import { Client, Account, TablesDB, Storage, ID, Permission, Role, Query } from "node-appwrite";
export default async ({req,res,log,error})=>{
 try{
  if(req.method!=="POST")return res.json({error:"Method not allowed"},405);
  const jwt=req.headers["x-appwrite-user-jwt"];if(!jwt)return res.json({error:"Sign in required"},401);
  const endpoint=process.env.APPWRITE_FUNCTION_API_ENDPOINT,projectId=process.env.APPWRITE_FUNCTION_PROJECT_ID,apiKey=process.env.APPWRITE_FUNCTION_API_KEY;
  if(!endpoint||!projectId||!apiKey)return res.json({error:"Function configuration incomplete"},500);
  const sessionClient=new Client().setEndpoint(endpoint).setProject(projectId).setJWT(jwt),user=await new Account(sessionClient).get(),input=req.bodyJson||{};
  const admin=new Client().setEndpoint(endpoint).setProject(projectId).setKey(apiKey),tables=new TablesDB(admin),storage=new Storage(admin);
  const modTable={databaseId:"aerosim",tableId:"v2_mods"};
  const rowPermissions=[Permission.read(Role.any()),Permission.update(Role.user(user.$id)),Permission.delete(Role.user(user.$id)),Permission.update(Role.team("aerosim-owners","owner")),Permission.delete(Role.team("aerosim-owners","owner"))];
  if(input.action==="download"){
   const row=await tables.getRow({...modTable,rowId:String(input.mod_id||"")});if(!row.published)return res.json({error:"This mod is not publicly available."},404);
   const fileId=String(input.file_id||"");if(fileId!==row.pc_file_path&&fileId!==row.android_file_path)return res.json({error:"File does not belong to this mod."},403);
   const downloads=Number(row.downloads||0)+1;await tables.updateRow({...modTable,rowId:row.$id,data:{downloads}});return res.json({success:true,downloads});
  }
  if(input.action==="comment"){
   const mod=await tables.getRow({...modTable,rowId:String(input.mod_id||"")});if(!mod.published)return res.json({error:"Mod not found."},404);
   const body=String(input.body||"").trim();if(!body||body.length>3000)return res.json({error:"Comment must be 1–3,000 characters."},400);
   const profiles=await tables.listRows({databaseId:"aerosim",tableId:"v2_profiles",queries:[Query.equal("user_id",user.$id),Query.limit(1)]});
   const username=profiles.rows?.[0]?.username||user.name||"Pilot";
   const row=await tables.createRow({databaseId:"aerosim",tableId:"v2_comments",rowId:ID.unique(),data:{mod_id:mod.$id,user_id:user.$id,username:String(username).slice(0,128),body,created_at:new Date().toISOString()},permissions:rowPermissions});
   return res.json({success:true,id:row.$id});
  }
  if(input.action==="rate"){
   const mod=await tables.getRow({...modTable,rowId:String(input.mod_id||"")});if(!mod.published)return res.json({error:"Mod not found."},404);
   const rating=Number(input.rating);if(!Number.isInteger(rating)||rating<1||rating>5)return res.json({error:"Rating must be between 1 and 5."},400);
   const existing=await tables.listRows({databaseId:"aerosim",tableId:"v2_ratings",queries:[Query.equal("mod_id",mod.$id),Query.equal("user_id",user.$id),Query.limit(1)]});
   if(existing.rows?.[0])await tables.updateRow({databaseId:"aerosim",tableId:"v2_ratings",rowId:existing.rows[0].$id,data:{rating,updated_at:new Date().toISOString()},permissions:rowPermissions});
   else await tables.createRow({databaseId:"aerosim",tableId:"v2_ratings",rowId:ID.unique(),data:{mod_id:mod.$id,user_id:user.$id,rating,created_at:new Date().toISOString(),updated_at:new Date().toISOString()},permissions:rowPermissions});
   return res.json({success:true,rating});
  }
  const title=String(input.title||"").trim(),description=String(input.description||"").trim(),category=String(input.category||"");
  if(title.length<3||title.length>255)return res.json({error:"Mod title must be 3–255 characters."},400);
  if(description.length<30||description.length>20000)return res.json({error:"Description must be 30–20,000 characters."},400);
  if(!["Airports","Aircraft","Liveries","Scenery","Tools","Other"].includes(category))return res.json({error:"Invalid category."},400);
  if(!input.pc_file_path&&!input.android_file_path)return res.json({error:"At least one package file is required."},400);
  if(!Array.isArray(input.screenshots)||input.screenshots.length<1||input.screenshots.length>8)return res.json({error:"Add 1–8 screenshots."},400);
  const modId=String(input.mod_id||"");
  if(!/^[A-Za-z0-9][A-Za-z0-9._-]{0,35}$/.test(modId))return res.json({error:"Invalid mod submission ID."},400);
  const privatePermissions=[Permission.read(Role.user(user.$id)),Permission.read(Role.team("aerosim-owners","owner")),Permission.update(Role.team("aerosim-owners","owner")),Permission.delete(Role.team("aerosim-owners","owner"))];
  const secureStorageFile=async fileId=>{const file=await storage.getFile({bucketId:"aerosim-mods",fileId});if(!(file.$permissions||[]).some(p=>p.includes(user.$id)))throw new Error("An uploaded file does not belong to your account.");await storage.updateFile({bucketId:"aerosim-mods",fileId,permissions:privatePermissions});};
  for(const fileId of input.screenshots)await secureStorageFile(fileId);
  for(const [kind,fileId] of [["pc",input.pc_file_path],["and",input.android_file_path]]){
   if(!fileId)continue;
   if(String(fileId).startsWith("https://")){
    let u;try{u=new URL(fileId)}catch{return res.json({error:"Invalid large-file storage URL."},400)}
    const bits=u.pathname.split("/");
    if(u.origin!=="https://aerosim-large-files-test.aerosim-addons.workers.dev"||bits.length!==6||bits[1]!=="dl"||bits[2]!==user.$id||bits[3]!==modId||bits[4]!==kind||!/^[A-Za-z0-9._-]{1,120}$/.test(bits[5]))return res.json({error:"Large-file upload does not match this account and submission."},403);
   }else await secureStorageFile(fileId);
  }
  const price=Math.max(0,Math.min(500,Number(input.price||0)));if(!Number.isFinite(price))return res.json({error:"Invalid price."},400);if(price>0&&!String(input.patreon_url||"").startsWith("https://"))return res.json({error:"Paid mods require an HTTPS creator page."},400);
  const authorProfile=await tables.listRows({databaseId:"aerosim",tableId:"v2_profiles",queries:[Query.equal("user_id",user.$id),Query.limit(1)]});
  const row=await tables.createRow({databaseId:"aerosim",tableId:"v2_mods",rowId:modId,data:{author_id:user.$id,author_username:String(authorProfile.rows?.[0]?.username||user.name||"Pilot").slice(0,128),title,category,tag:String(input.tag||"").slice(0,100),description,version:String(input.version||"1.0").slice(0,50),platforms:Array.isArray(input.platforms)?input.platforms.filter(x=>["PC","Android"].includes(x)):[],screenshots:input.screenshots,pc_file_path:input.pc_file_path||"",pc_file_name:String(input.pc_file_name||"").slice(0,255),android_file_path:input.android_file_path||"",android_file_name:String(input.android_file_name||"").slice(0,255),price,patreon_url:price>0?String(input.patreon_url):"",status:"pending_review",published:false,downloads:0,created_at:new Date().toISOString(),updated_at:new Date().toISOString()},permissions:[Permission.read(Role.user(user.$id)),Permission.delete(Role.user(user.$id)),Permission.read(Role.team("aerosim-owners","owner")),Permission.update(Role.team("aerosim-owners","owner")),Permission.delete(Role.team("aerosim-owners","owner"))]});
  return res.json({success:true,id:row.$id,status:"pending_review"});
 }catch(e){error(String(e?.stack||e));return res.json({error:e?.message||"Request failed."},500);}
};