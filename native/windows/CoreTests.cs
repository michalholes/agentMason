// Portable core fixtures. Not a Windows native-host registration test.
using System;
using System.Collections.Generic;
using System.IO;
using System.IO.Compression;
using System.Linq;
using System.Text;
using AgentMason.Update;

public static class CoreTests {
    static int count=0;
    static readonly string Id=new string('a',32), A=new string('a',40), B=new string('b',40);
    static void Check(bool value,string label){if(!value)throw new Exception(label);}
    static void Pass(string label){count++;Console.WriteLine("PASS: "+label);}
    static void Reject(Action a){try{a();}catch{return;}throw new Exception("Expected rejection");}
    static byte[] Bytes(string s){return Encoding.UTF8.GetBytes(s);}
    static Dictionary<string,object> Manifest(string sha){
        var m=Core.Parse("{\"manifest_version\":3,\"name\":\"AgentMason\",\"version\":\"0.3.14\",\"permissions\":[\"storage\"],\"optional_permissions\":[\"nativeMessaging\"],\"host_permissions\":[\"https://chatgpt.com/*\"],\"optional_host_permissions\":[\"https://api.github.com/*\"]}");
        if(sha!=null)m["version_name"]="0.3.14 (test "+sha+")";
        return m;
    }
    static Dictionary<string,byte[]> Fixture(){
        return new Dictionary<string,byte[]>{{"manifest.json",Bytes(Core.Serialize(Manifest(null)))},{"dashboard.html",Bytes("<html>fictional</html>")},{"dashboard.js",Bytes("const fixture=1;")},{"worker.js",Bytes("const fixture=2;")},{"icon.png",new byte[]{1,2,3}},{"assets/logo.webp",new byte[]{4,5}}};
    }
    static MemoryStream Zip(Dictionary<string,byte[]> files,string sha,string extra=null){
        var m=new MemoryStream();
        using(var z=new ZipArchive(m,ZipArchiveMode.Create,true)){
            foreach(var p in files){using(var s=z.CreateEntry("agentMason-"+sha+"/"+p.Key).Open())s.Write(p.Value,0,p.Value.Length);}
            if(extra!=null)using(var s=z.CreateEntry("agentMason-"+sha+"/"+extra).Open())s.WriteByte(1);
        }
        m.Position=0;return m;
    }
    static Dictionary<string,string> Tree(Dictionary<string,byte[]> files){
        var entries=files.Select(p=>new Dictionary<string,object>{{"path",p.Key},{"sha",Core.BlobSha(p.Value)},{"mode","100644"},{"type","blob"}}).ToArray();
        return Core.RuntimeTree(Core.Parse(Core.Serialize(new Dictionary<string,object>{{"sha",A},{"truncated",false},{"tree",entries}})),A);
    }
    public static int Main(){
        Check(Core.BlobSha(Bytes("hello\n"))=="ce013625030ba8dba906f756967f9e9ca394464a","Git blob hash");
        Check(Core.IsSha(A)&&!Core.IsSha(A+"\n")&&!Core.IsSha("main")&&Core.IsId(Id),"strict identifiers");
        Check(Core.CompareVersion("0.3.9","0.3.14")<0&&Core.CompareVersion("0.3.14","0.3.14.0")==0&&!Core.IsVersion("0.65536.0"),"version");
        Pass("Git blob hash, exact SHA/ID and numeric version validation");
        var files=Fixture();var tree=Tree(files);
        using(var z=Zip(files,B))Check(Core.VerifyArchive(z,B,tree).Count==files.Count,"archive verification");
        var bad=Fixture();bad["worker.js"]=Bytes("tampered");
        using(var z=Zip(bad,B))Reject(()=>Core.VerifyArchive(z,B,tree));
        using(var z=Zip(files,A))Reject(()=>Core.VerifyArchive(z,B,tree));
        using(var z=Zip(files,B,"../evil.js"))Reject(()=>Core.VerifyArchive(z,B,tree));
        using(var z=Zip(files,B,"WORKER.js"))Reject(()=>Core.VerifyArchive(z,B,tree));
        bad=Fixture();bad.Remove("worker.js");using(var z=Zip(bad,B))Reject(()=>Core.VerifyArchive(z,B,tree));
        Pass("exact archive verifies runtime blobs; tamper, wrong root, traversal, duplicates and missing files rejected");
        var old=Manifest(A);old["permissions"]=new[]{"storage","identity"};
        old["optional_host_permissions"]=new[]{"https://api.github.com/*",Core.DriveOrigin};
        old["oauth2"]=new Dictionary<string,object>{{"client_id","123-fictional.apps.googleusercontent.com"},{"scopes",new[]{Core.DriveScope}}};
        var prepared=Core.PrepareManifest(Manifest(null),old,Id,B,"0.3.14",true);
        Check(Core.DeclaredCommit(prepared)==B&&Core.Strings(Core.Get(prepared,"permissions")).Contains("identity")&&Core.Strings(Core.Get(prepared,"optional_host_permissions")).Contains(Core.DriveOrigin),"OAuth");
        Check(Core.Str(Core.Obj(Core.Get(prepared,"oauth2")),"client_id")=="123-fictional.apps.googleusercontent.com","client");
        var newKey=Manifest(null);newKey["key"]=Convert.ToBase64String(Bytes("fictional key"));
        Reject(()=>Core.PrepareManifest(newKey,old,Id,B,"0.3.14",true));
        Reject(()=>Core.PrepareManifest(Manifest(null),old,Id,B,"0.4.0",true));
        Pass("local OAuth retained, exact test marker set, identity and version mismatch rejected");
        string root=Path.Combine(Path.GetTempPath(),"am025-"+Guid.NewGuid().ToString("N"));Directory.CreateDirectory(root);
        try{
            string target=Path.Combine(root,"extension"),host=Path.Combine(root,"host");
            Directory.CreateDirectory(target);Directory.CreateDirectory(host);
            File.WriteAllText(Path.Combine(target,"manifest.json"),Core.Serialize(old));
            File.WriteAllText(Path.Combine(target,"worker.js"),"old fixture");
            File.WriteAllText(Path.Combine(target,"local.txt"),"keep");
            var tx=new Transaction(target,Path.Combine(host,"transaction.json"),Id);
            Check(Core.Str(tx.Status(),"status")=="ready","initial ready");
            var result=tx.Apply(files,prepared,"0.3.14",B);
            Check(Core.Str(result,"status")=="filesInstalled"&&Core.DeclaredCommit(tx.Installed())==B,"installed");
            Check(File.ReadAllText(Path.Combine(target,"local.txt"))=="keep","local");
            Check(Object.Equals(Core.Get(tx.Status(),"canRollback"),true),"rollback available");
            var rollback=tx.Rollback();
            Check(Core.Str(rollback,"status")=="filesRolledBack"&&Core.DeclaredCommit(tx.Installed())==A,"rolled back");
            Check(File.ReadAllText(Path.Combine(target,"worker.js"))=="old fixture"&&File.ReadAllText(Path.Combine(target,"local.txt"))=="keep","restored");
            Check(Core.Str(tx.Status(),"status")=="ready","ready after rollback");
            Pass("transaction stages original-path swap, preserves local file, rolls back original manifest and source");
            File.WriteAllText(Path.Combine(host,"transaction.json.new"),"interrupted journal");
            Check(Core.Str(tx.Status(),"status")=="recoveryRequired","interruption detected");
            Reject(()=>tx.Apply(files,prepared,"0.3.14",B));
            Check(Core.DeclaredCommit(tx.Installed())==A,"original preserved");
            Pass("interrupted journal blocks further mutation and preserves original");
        }finally{Directory.Delete(root,true);}
        // Fault injection: a lost approval and each directory-rename failure.
        foreach(string fault in new[]{"approval","firstMove","secondMove","rollbackMove"}){
            string dir=Path.Combine(Path.GetTempPath(),"am025-fault-"+Guid.NewGuid().ToString("N"));
            string target=Path.Combine(dir,"extension"),host=Path.Combine(dir,"host");
            Directory.CreateDirectory(target);Directory.CreateDirectory(host);
            try{
                File.WriteAllText(Path.Combine(target,"manifest.json"),Core.Serialize(old));
                File.WriteAllText(Path.Combine(target,"local.txt"),"keep");
                int moves=0;bool inject=fault!="rollbackMove";
                var tx=new Transaction(target,Path.Combine(host,"transaction.json"),Id,(a,b)=>{
                    moves++;
                    if(inject&&((fault=="firstMove"&&moves==1)||(fault=="secondMove"&&moves==2)||(fault=="rollbackMove"&&moves==2)))throw new IOException("fixture rename failure");
                    Directory.Move(a,b);
                });
                if(fault=="rollbackMove"){
                    tx.Apply(files,prepared,"0.3.14",B);
                    moves=0;inject=true;Reject(()=>tx.Rollback());
                    Check(Core.DeclaredCommit(tx.Installed())==B,"failed rollback retained candidate");
                }else{
                    Reject(()=>tx.Apply(files,prepared,"0.3.14",B,()=>{if(fault=="approval")throw new IOException("fixture approval withdrawn");}));
                    Check(Core.DeclaredCommit(tx.Installed())==A,"failed update retained original");
                    if(fault=="approval")Check(moves==0,"approval withdrawn before mutation");
                }
                Check(File.ReadAllText(Path.Combine(target,"local.txt"))=="keep","local data retained");
                Check(Core.Str(tx.Status(),"status")=="recoveryRequired","explicit recovery state");
            }finally{Directory.Delete(dir,true);}
        }
        Pass("withdrawn approval and failed directory swaps restore or retain the prior source, with recovery journal");
        string stale=Path.Combine(Path.GetTempPath(),"am025-stale-"+Guid.NewGuid().ToString("N"));Directory.CreateDirectory(stale);
        try{
            string file=Path.Combine(stale,"obsolete.js");File.WriteAllText(file,"old");
            var previous=new Dictionary<string,string>{{"obsolete.js",Core.BlobSha(File.ReadAllBytes(file))}};
            Reject(()=>Core.PruneObsoleteRuntime(stale,files,null));
            Reject(()=>Core.PruneObsoleteRuntime(stale,files,()=>new Dictionary<string,string>()));
            Check(File.Exists(file),"unidentified file retained");
            Core.PruneObsoleteRuntime(stale,files,()=>previous);
            Check(!File.Exists(file),"verified obsolete staged file removed");
            var unsupported=Fixture();unsupported["nested/module.js"]=Bytes("fixture");
            Reject(()=>Tree(unsupported));
        }finally{Directory.Delete(stale,true);}
        Pass("verified obsolete runtime removed only from stage; unidentified file and unsupported layout require manual review");
        using(var stream=new MemoryStream()){
            Host.WriteMessage(stream,new Dictionary<string,object>{{"protocol",1},{"action","status"}});
            stream.Position=0;Check(Core.Str(Host.ReadMessage(stream),"action")=="status","protocol framing");
        }
        using(var stream=new MemoryStream(new byte[]{1,0,0,0}))Reject(()=>Host.ReadMessage(stream));
        Pass("Chrome native message framing and truncated message rejection");
        Console.WriteLine(count+"/8 PASS");return 0;
    }
}
