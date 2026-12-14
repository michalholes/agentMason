// Explicit directory transaction; original path and full backup retained.
using System;
using System.Collections.Generic;
using System.IO;
using System.Text;

namespace AgentMason.Update {
    public sealed class Transaction {
        readonly string target, parent, state, id;
        readonly Action<string,string> moveDirectory;
        public Transaction(string targetPath,string statePath,string extensionId):this(targetPath,statePath,extensionId,Directory.Move){}
        internal Transaction(string targetPath,string statePath,string extensionId,Action<string,string> move){
            moveDirectory=move;
            target=Core.FullDirectory(targetPath);parent=Path.GetDirectoryName(target);
            state=Path.GetFullPath(statePath);id=extensionId;
            Core.CheckAncestors(parent);Core.CheckAncestors(Path.GetDirectoryName(state));
            if(state.StartsWith(target+Path.DirectorySeparatorChar,StringComparison.OrdinalIgnoreCase))throw new InvalidDataException("Host state must be outside extension directory");
        }
        string Prefix(string tx){if(!Core.IsSha(tx))throw new InvalidDataException("Invalid transaction ID");return Path.Combine(parent,Path.GetFileName(target)+".agentmason-"+tx);}
        string Stage(string tx){return Prefix(tx)+".stage";}
        string Backup(string tx){return Prefix(tx)+".backup";}
        string Failed(string tx){return Prefix(tx)+".displaced";}
        Dictionary<string,object> Read(){
            if(!File.Exists(state))return null;
            Core.NoLinks(state);return Core.Parse(File.ReadAllText(state));
        }
        void Save(Dictionary<string,object> journal){
            string temp=state+".new";
            if(File.Exists(temp))throw new IOException("Unfinished journal write requires manual review");
            using(var f=new FileStream(temp,FileMode.CreateNew,FileAccess.Write,FileShare.None)){
                byte[] b=new UTF8Encoding(false).GetBytes(Core.Serialize(journal));f.Write(b,0,b.Length);f.Flush(true);
            }
            if(File.Exists(state))File.Replace(temp,state,null);else File.Move(temp,state);
        }
        public Dictionary<string,object> Installed(){
            Core.CheckAncestors(target);
            string manifest=Path.Combine(target,"manifest.json");Core.NoLinks(manifest);
            var m=Core.Parse(File.ReadAllText(manifest));Core.ValidateManifest(m,id);return m;
        }
        public Dictionary<string,object> Status(){
            var j=Read();var tx=j==null?null:Core.Str(j,"tx");var phase=j==null?null:Core.Str(j,"phase");
            bool backup=tx!=null && Directory.Exists(Backup(tx));
            bool stage=tx!=null && Directory.Exists(Stage(tx));
            bool displaced=tx!=null && Directory.Exists(Failed(tx));
            bool recovery=File.Exists(state+".new") || (j!=null && phase!="committed" && phase!="rolledBack") ||
                (phase=="committed" && (!backup || stage || displaced)) ||
                (phase=="rolledBack" && (backup || stage));
            Dictionary<string,object> m=null;
            try{if(Directory.Exists(target))m=Installed();}catch{recovery=true;}
            if(phase=="committed"&&m!=null&&(Core.Str(m,"version")!=Core.Str(j,"newVersion")||Core.DeclaredCommit(m)!=Core.Str(j,"newDeclared")))recovery=true;
            return new Dictionary<string,object>{
                {"status",recovery||m==null?"recoveryRequired":"ready"},
                {"version",m==null?null:Core.Str(m,"version")},{"commit",m==null?null:Core.DeclaredCommit(m)},
                {"canRollback",!recovery&&phase=="committed"&&backup&&m!=null},
                {"backup",backup?Backup(tx):null},{"stage",stage?Stage(tx):null},
                {"displaced",displaced?Failed(tx):null}
            };
        }
        public Dictionary<string,object> Apply(Dictionary<string,byte[]> files,Dictionary<string,object> newManifest,string version,string commit,Action beforeSwap=null,Func<Dictionary<string,string>> previousTree=null){
            var status=Status();
            if(Core.Str(status,"status")!="ready")throw new IOException("Unfinished transaction: manual recovery required");
            var installed=Installed();
            if(Core.Str(newManifest,"version")!=version)throw new InvalidDataException("Staged version mismatch");
            Core.ValidateManifest(newManifest,id);
            // A new transaction does not delete the previous backup. Keep recovery data local.
            string tx=Guid.NewGuid().ToString("N")+Guid.NewGuid().ToString("N").Substring(0,8);
            string stage=Stage(tx),backup=Backup(tx);
            if(Directory.Exists(stage)||Directory.Exists(backup))throw new IOException("Unexpected transaction directory");
            var journal=new Dictionary<string,object>{{"tx",tx},{"phase","staging"},{"oldVersion",Core.Str(installed,"version")},{"oldCommit",Core.DeclaredCommit(installed)},{"newVersion",version},{"newCommit",commit},{"newDeclared",Core.DeclaredCommit(newManifest)}};
            Save(journal);
            try {
                Core.CopyTree(target,stage);Core.PruneObsoleteRuntime(stage,files,previousTree);Core.WriteRuntime(stage,files,newManifest);
                var staged=Core.Parse(File.ReadAllText(Path.Combine(stage,"manifest.json")));Core.ValidateManifest(staged,id);
                if(Core.Str(staged,"version")!=version||Core.DeclaredCommit(staged)!=Core.DeclaredCommit(newManifest))throw new InvalidDataException("Staged manifest mismatch");
                foreach(var f in files)if(f.Key!="manifest.json"&&Core.BlobSha(File.ReadAllBytes(Path.Combine(stage,f.Key.Replace('/',Path.DirectorySeparatorChar))))!=Core.BlobSha(f.Value))throw new InvalidDataException("Staged runtime mismatch");
                if(beforeSwap!=null)beforeSwap();
                journal["phase"]="swapping";Save(journal);
                moveDirectory(target,backup);
                try {moveDirectory(stage,target);}
                catch {
                    if(!Directory.Exists(target)&&Directory.Exists(backup))moveDirectory(backup,target);
                    throw;
                }
                journal["phase"]="committed";Save(journal);
                return new Dictionary<string,object>{{"status","filesInstalled"},{"version",version},{"commit",commit},{"backup",backup},{"reloadRequired",true}};
            } catch {
                // Never delete recovery copies. A pending journal is visible to the owner.
                throw;
            }
        }
        public Dictionary<string,object> Rollback(){
            var s=Status();
            if(!Object.Equals(Core.Get(s,"canRollback"),true))throw new IOException("No complete rollback available; see recovery instructions");
            var j=Read();string tx=Core.Str(j,"tx"),backup=Backup(tx),displaced=Failed(tx);
            Core.CheckAncestors(backup);
            string manifest=Path.Combine(backup,"manifest.json");Core.NoLinks(manifest);
            var prior=Core.Parse(File.ReadAllText(manifest));Core.ValidateManifest(prior,id);
            if(Core.Str(prior,"version")!=Core.Str(j,"oldVersion")||Core.DeclaredCommit(prior)!=Core.Str(j,"oldCommit"))throw new InvalidDataException("Backup manifest mismatch");
            if(Directory.Exists(displaced))throw new IOException("Displaced path already exists");
            j["phase"]="rollingBack";Save(j);
            moveDirectory(target,displaced);
            try {moveDirectory(backup,target);}
            catch {
                if(!Directory.Exists(target)&&Directory.Exists(displaced))moveDirectory(displaced,target);
                throw;
            }
            j["phase"]="rolledBack";Save(j);
            return new Dictionary<string,object>{{"status","filesRolledBack"},{"version",Core.Str(prior,"version")},{"commit",Core.DeclaredCommit(prior)},{"displaced",displaced},{"reloadRequired",true}};
        }
    }
}
