const {app,dialog,BrowserWindow}=require('electron');const path=require('node:path');const fs=require('node:fs');
const {prepareProductionProfile}=require('./production-profile.cjs');
// Main requests the same lock idempotently and installs second-instance focus.
// Acquire it before any profile selection, backup or migration can touch data.
if(!app.requestSingleInstanceLock())app.quit();
else app.whenReady().then(async()=>{
 console.info('[production-profile] ready; resolving installation profile');
 let progress;
 async function showProgress(stage) {
   if (!progress) {
     progress = new BrowserWindow({width:420,height:160,resizable:false,closable:false,
       autoHideMenuBar:true,show:false,title:'图号规划器 · 正在启动',
       webPreferences:{partition:'startup-progress',sandbox:true,contextIsolation:true,nodeIntegration:false}});
     const html = '<meta charset="utf-8"><style>body{margin:26px;font:16px system-ui;color:#26332e}progress{width:100%;margin-top:16px}</style><strong id="stage"></strong><progress></progress>';
     await progress.loadURL('data:text/html;charset=utf-8,'+encodeURIComponent(html));
     progress.show();
   }
   await progress.webContents.executeJavaScript('document.getElementById("stage").textContent='+JSON.stringify(stage));
 }
 function closeProgress() {
   if (progress && !progress.isDestroyed()) progress.destroy();
   progress = undefined;
 }
 let installationId;
 try{installationId=fs.readFileSync(path.join(__dirname,'..','..','installation.id'),'utf8').trim();if(!installationId)throw Error('安装标识为空，请重新安装程序。');}catch(error){if(error.code!=='ENOENT')throw error;}
 let data; let forceSelection=false;let attemptedDatabase;
 while(true){attemptedDatabase=undefined;try{
 data=await prepareProductionProfile({forceSelection,appData:app.getPath('appData'),installationId,
  onProgress:showProgress,
  chooseMode:async()=>{const {response}=await dialog.showMessageBox({type:'question',title:'图号规划器 · 选择数据库',message:'本次安装使用旧数据库还是新数据库？',detail:'使用旧数据库：选择原数据目录中的 planner.db，保留原设置和历史，程序会检查兼容性。创建新数据库：自动建立独立空库，无需选择文件，原有数据库和文件保持保留。完成选择后，日常启动沿用所选数据库。',buttons:['使用旧数据库','创建新数据库','取消'],defaultId:0,cancelId:2});return ['existing','fresh','cancel'][response];},
  chooseDatabase:async()=>{const result=await dialog.showOpenDialog({title:'选择旧版数据目录中的 planner.db',defaultPath:app.getPath('appData'),properties:['openFile'],filters:[{name:'图号规划器数据库',extensions:['db']}]});if(!result.canceled)attemptedDatabase=result.filePaths[0];return result.canceled?null:result.filePaths[0];},
  initializeDatabase:database=>require('./initialize-empty-acceptance.cjs').initializeEmptyAcceptanceDatabase(database),
  verifyStartup:async data=>{
   if (progress) await showProgress('正在验证本地服务');
   attemptedDatabase=path.join(data,'planner.db');
   const {ProductionStartupService}=require('./initialize-empty-acceptance.cjs');
   const service=new ProductionStartupService({entryPath:path.join(__dirname,'dist','service','entry.js'),diagnosticsPath:path.join(data,'logs','service-startup.jsonl'),config:{dataDir:data,requireExistingDatabase:true}});
   try{await service.start();}finally{await service.stop();}
  }
 });
 break;
 }catch(error){
  closeProgress();
  console.error('[production-profile] selection failed',error);
  const detail='原配置和原数据库保留。可以重新选择数据库，或取消后稍后重试。'+(attemptedDatabase?'\n本次验证的数据库：'+attemptedDatabase:'');
  const {response}=await dialog.showMessageBox({type:'error',title:'数据库选择未完成',message:String(error.message),detail,buttons:['重新选择数据库','取消'],defaultId:0,cancelId:1});
  if(response!==0){app.quit();return;}forceSelection=true;
 }}
 if(!data){console.info('[production-profile] selection cancelled');app.quit();return;}console.info('[production-profile] selected existing/fresh data; loading application');app.setPath('userData',data);
 if (progress) {
   await showProgress('正在启动本地服务，完成后将自动打开主界面');
   app.once('browser-window-created', (_event, window) => window.once('show', closeProgress));
 }
 await import('./dist/main/index.js');console.info('[production-profile] application module loaded');
}).catch(error=>{console.error('[production-profile] startup failed',error);dialog.showErrorBox('图号规划器未启动',String(error.message));app.quit();});
