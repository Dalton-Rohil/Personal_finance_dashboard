const{app,BrowserWindow,shell}=require('electron');
const path=require('node:path');

const PORT=Number(process.env.NOIR_PORT||3219);
let mainWindow;

async function start(){
  const appRoot=path.resolve(__dirname,'..');
  const resourceRoot=app.isPackaged?process.resourcesPath:appRoot;
  process.env.NOIR_DATA_DIR=path.join(app.getPath('userData'),'data');
  process.env.NOIR_DIST_DIR=path.join(resourceRoot,'dist');
  process.env.NOIR_PORT=String(PORT);
  require(path.join(appRoot,'desktop-dist','server.cjs'));
  mainWindow=new BrowserWindow({width:1440,height:920,minWidth:900,minHeight:650,backgroundColor:'#090909',titleBarStyle:'hiddenInset',webPreferences:{contextIsolation:true,nodeIntegration:false,sandbox:true}});
  mainWindow.setMenuBarVisibility(false);
  mainWindow.webContents.setWindowOpenHandler(({url})=>{shell.openExternal(url);return{action:'deny'}});
  await mainWindow.loadURL(`http://127.0.0.1:${PORT}`);
}

app.whenReady().then(start);
app.on('window-all-closed',()=>{if(process.platform!=='darwin')app.quit()});
app.on('activate',()=>{if(BrowserWindow.getAllWindows().length===0)start()});
