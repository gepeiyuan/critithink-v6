const fs = require('fs');
const path = require('path');
const {randomUUID} = require('crypto');
class ProjectStore {
  constructor(file) {
    this.file=file; fs.mkdirSync(path.dirname(file),{recursive:true});
    this.data=fs.existsSync(file) ? JSON.parse(fs.readFileSync(file,'utf8')) : {version:1,projects:{}};
    if(this.data.version!==1 || !this.data.projects) throw new Error('Invalid project storage. Restore a backup before restarting.');
  }
  save() { const tmp=this.file+'.tmp'; fs.writeFileSync(tmp,JSON.stringify(this.data),{mode:0o600}); fs.renameSync(tmp,this.file); }
  create() { const p={id:randomUUID(),fields:{},messages:[],images:[],jobs:[],traces:[],reports:[],selectedId:null,report:'',currentStep:1,createdAt:new Date().toISOString()};this.data.projects[p.id]=p;this.save();return p; }
  get(id) {const p=Object.hasOwn(this.data.projects,id) ? this.data.projects[id] : null;if(p){p.traces??=[];p.reports??=[];}return p;}
}
module.exports=ProjectStore;
