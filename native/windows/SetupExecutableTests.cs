// Portable setup file fixtures. No registry or Windows execution.
using System;
using System.IO;
using AgentMason.Update;
class SetupExecutableTests {
    static void Check(bool v,string label){if(!v)throw new Exception(label);}
    static void Reject(Action a){try{a();}catch{return;}throw new Exception("Expected rejection");}
    public static int Main(){
        string root=Path.Combine(Path.GetTempPath(),"am-setup-exe-"+Guid.NewGuid().ToString("N"));
        Directory.CreateDirectory(root);
        try{
            string target=Path.Combine(root,"extension"),local=Path.Combine(root,"local"),home=Path.Combine(local,"AgentMasonUpdater");
            Directory.CreateDirectory(target);Directory.CreateDirectory(local);
            string id=new string('a',32),m=Path.Combine(target,"manifest.json");
            string manifest="{\"manifest_version\":3,\"name\":\"AgentMason\",\"version\":\"0.3.17\",\"optional_permissions\":[\"nativeMessaging\"]}";
            File.WriteAllText(m,manifest);
            Check(SetupFiles.ValidateTarget(target,id)==target,"target");
            Reject(()=>SetupFiles.ValidateTarget(target,"invalid"));
            File.WriteAllText(m,manifest.Replace("nativeMessaging","tabs"));
            Reject(()=>SetupFiles.ValidateTarget(target,id));
            File.WriteAllText(m,manifest);
            Reject(()=>SetupFiles.ValidateSeparate(target,Path.Combine(target,"host")));
            Console.WriteLine("PASS: existing manifest, ID and isolated host path checked");
            byte[] helper={77,90,1,2};
            Reject(()=>SetupFiles.Prepare(local,home,target,id,new byte[]{0}));
            Check(!Directory.Exists(home),"invalid helper did not publish");
            Check(!SetupFiles.Prepare(local,home,target,id,helper),"fresh prepare");
            var cfg=Core.Parse(File.ReadAllText(Path.Combine(home,SetupFiles.ConfigName)));
            var host=Core.Parse(File.ReadAllText(Path.Combine(home,SetupFiles.ManifestName)));
            Check(Core.Str(cfg,"extensionId")==id&&Core.Str(cfg,"target")==target,"config");
            Check(Core.Str(host,"path")==Path.Combine(home,SetupFiles.ExeName)&&Core.Strings(Core.Get(host,"allowed_origins"))[0]=="chrome-extension://"+id+"/","binding");
            Check(File.ReadAllText(m)==manifest,"original manifest untouched");
            Console.WriteLine("PASS: complete setup files and exact allowed origin, extension unchanged");
            string journal=Path.Combine(home,"transaction.json");File.WriteAllText(journal,"fixture recovery");
            Check(SetupFiles.Prepare(local,home,target,id,helper),"identical helper retained");
            Reject(()=>SetupFiles.Prepare(local,home,target,new string('b',32),helper));
            Reject(()=>SetupFiles.Prepare(local,home,target,id,new byte[]{77,90,3}));
            Check(File.ReadAllText(journal)=="fixture recovery","recovery retained");
            Console.WriteLine("PASS: identical retry, different binding/helper rejected; recovery preserved");
            string exe=Path.Combine(home,SetupFiles.ExeName),hostFile=Path.Combine(home,SetupFiles.ManifestName);
            File.Delete(exe);
            Reject(()=>SetupFiles.Prepare(local,home,target,id,helper));
            Check(!File.Exists(exe)&&File.Exists(hostFile),"partial not overwritten");
            File.Delete(hostFile);
            Check(!SetupFiles.Prepare(local,home,target,id,helper),"reinstall from retained config");
            Check(File.ReadAllText(journal)=="fixture recovery","recovery retained on reinstall");
            Check(Directory.GetDirectories(local,".agentmason-setup-*").Length==0,"no temporary stage");
            Console.WriteLine("PASS: partial prior setup rejected, clean reinstall retains records");
            return 0;
        }finally{Directory.Delete(root,true);}
    }
}
