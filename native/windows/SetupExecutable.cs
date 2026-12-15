// Conventional interactive Windows installer. No PowerShell or child processes.
using System;
using System.Collections.Generic;
using System.IO;
using System.Linq;
using System.Reflection;
using System.Security.Cryptography;
using System.Text;
using Microsoft.Win32;

namespace AgentMason.Update {
    public static class SetupFiles {
        static readonly UTF8Encoding Utf8=new UTF8Encoding(false);
        public const string ExeName="AgentMasonUpdater.exe";
        public const string ManifestName="host.json";
        public const string ConfigName="config.json";
        public static string ReadSafe(string path){
            Core.NoLinks(path);return File.ReadAllText(path);
        }
        public static string ValidateTarget(string path,string id){
            if(!Core.IsId(id))throw new InvalidDataException("Invalid Chrome extension ID");
            string target=Core.FullDirectory(path);Core.CheckAncestors(target);
            var manifest=Core.Parse(ReadSafe(Path.Combine(target,"manifest.json")));
            Core.ValidateManifest(manifest,id);
            var perms=new[]{"permissions","optional_permissions"}.Where(k=>Core.Get(manifest,k)!=null).SelectMany(k=>Core.Strings(Core.Get(manifest,k)));
            if(!perms.Contains("nativeMessaging"))throw new InvalidDataException("Existing extension does not declare nativeMessaging");
            return target;
        }
        public static void CheckWritable(string directory){
            string probe=Path.Combine(directory,".agentmason-write-test-"+Guid.NewGuid().ToString("N"));
            using(new FileStream(probe,FileMode.CreateNew,FileAccess.Write,FileShare.None)){}
            File.Delete(probe);
        }
        static bool EqualPath(string a,string b){return String.Equals(a,b,StringComparison.OrdinalIgnoreCase);}
        public static void ValidateSeparate(string target,string home){
            string sep=Path.DirectorySeparatorChar.ToString();
            if(EqualPath(target,home)||target.StartsWith(home+sep,StringComparison.OrdinalIgnoreCase)||home.StartsWith(target+sep,StringComparison.OrdinalIgnoreCase))
                throw new InvalidDataException("Host and extension must use separate directories");
        }
        static void ValidateBinding(string home,string target,string id){
            var cfg=Core.Parse(ReadSafe(Path.Combine(home,ConfigName)));
            if(Core.Str(cfg,"extensionId")!=id||!EqualPath(Core.Str(cfg,"target"),target))throw new InvalidDataException("Existing helper belongs to another installation");
        }
        static void WriteNew(string path,byte[] content){
            using(var f=new FileStream(path,FileMode.CreateNew,FileAccess.Write,FileShare.None)){f.Write(content,0,content.Length);f.Flush(true);}
        }
        static byte[] Json(object obj){return Utf8.GetBytes(Core.Serialize(obj));}
        static byte[] Config(string target,string id){return Json(new Dictionary<string,object>{{"extensionId",id},{"target",target}});}
        static byte[] Manifest(string home,string id){return Json(new Dictionary<string,object>{
            {"name",Core.HostName},{"description","AgentMason explicit user updater"},{"path",Path.Combine(home,ExeName)},
            {"type","stdio"},{"allowed_origins",new[]{"chrome-extension://"+id+"/"}}
        });}
        public static string Sha256(byte[] b){using(var h=SHA256.Create())return BitConverter.ToString(h.ComputeHash(b)).Replace("-","").ToLowerInvariant();}
        // Returns true if an identical, complete existing helper was reused.
        // Never overwrite unknown files, an older executable or recovery records.
        public static bool Prepare(string local,string home,string target,string id,byte[] helper){
            ValidateSeparate(target,home);Core.CheckAncestors(local);
            if(helper==null||helper.Length<2||helper[0]!=77||helper[1]!=90)throw new InvalidDataException("Invalid embedded helper");
            if(Directory.Exists(home)){
                Core.CheckAncestors(home);ValidateBinding(home,target,id);
                string exe=Path.Combine(home,ExeName),man=Path.Combine(home,ManifestName);
                bool hasExe=File.Exists(exe),hasMan=File.Exists(man);
                if(hasExe||hasMan){
                    if(!hasExe||!hasMan)throw new IOException("Incomplete prior setup; inspect existing files before retrying");
                    Core.NoLinks(exe);
                    if(Sha256(File.ReadAllBytes(exe))!=Sha256(helper))throw new IOException("Existing helper differs; retain it and review before replacing");
                    var m=Core.Parse(ReadSafe(man));
                    if(Core.Str(m,"name")!=Core.HostName||Core.Str(m,"type")!="stdio"||!EqualPath(Core.Str(m,"path"),exe)||
                        !Core.Strings(Core.Get(m,"allowed_origins")).SequenceEqual(new[]{"chrome-extension://"+id+"/"}))
                        throw new IOException("Existing host manifest differs; inspect before retrying");
                    return true;
                }
            }
            string stage=Path.Combine(local,".agentmason-setup-"+Guid.NewGuid().ToString("N"));
            Directory.CreateDirectory(stage);
            try{
                WriteNew(Path.Combine(stage,ExeName),helper);
                WriteNew(Path.Combine(stage,ManifestName),Manifest(home,id));
                WriteNew(Path.Combine(stage,ConfigName),Config(target,id));
                if(!Directory.Exists(home)){Directory.Move(stage,home);return false;}
                Core.CheckAncestors(home);ValidateBinding(home,target,id);
                string published=Path.Combine(home,ExeName);
                File.Move(Path.Combine(stage,ExeName),published);
                try{File.Move(Path.Combine(stage,ManifestName),Path.Combine(home,ManifestName));}
                catch{File.Delete(published);throw;}
                return false;
            }finally{if(Directory.Exists(stage))Directory.Delete(stage,true);}
        }
    }

    public static class SetupExecutable {
        const string RegistryPath=@"Software\Google\Chrome\NativeMessagingHosts\com.agentmason.updater";
        static RegistryView[] Views(){return Environment.Is64BitOperatingSystem?new[]{RegistryView.Registry32,RegistryView.Registry64}:new[]{RegistryView.Registry32};}
        static void CheckRegistration(string manifest){
            foreach(var view in Views()){
                using(var root=RegistryKey.OpenBaseKey(RegistryHive.CurrentUser,view))
                using(var key=root.OpenSubKey(RegistryPath)){
                    if(key!=null&&!String.Equals(key.GetValue("") as string,manifest,StringComparison.OrdinalIgnoreCase))
                        throw new IOException("Existing user registration differs; inspect before setup ("+view+")");
                }
            }
        }
        static byte[] EmbeddedHelper(){
            using(var stream=Assembly.GetExecutingAssembly().GetManifestResourceStream("AgentMasonUpdater.exe")){
                if(stream==null)throw new InvalidDataException("Setup package lacks its embedded host");
                using(var mem=new MemoryStream()){stream.CopyTo(mem);return mem.ToArray();}
            }
        }
        static string Prompt(string text){Console.Write(text);return (Console.ReadLine()??"").Trim().Trim(new[]{'"'});}
        static void Install(){
            var targetInput=Prompt("Existing AgentMason extension directory: ");
            var id=Prompt("Existing Chrome extension ID: ");
            string target=SetupFiles.ValidateTarget(targetInput,id);
            string local=Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData);
            string home=Path.Combine(local,"AgentMasonUpdater"),manifest=Path.Combine(home,SetupFiles.ManifestName);
            SetupFiles.ValidateSeparate(target,home);
            Console.WriteLine("Original extension directory: "+target);
            Console.WriteLine("Extension ID: "+id);
            Console.WriteLine("User-level helper directory: "+home);
            Console.WriteLine("No extension files, browser profile or PowerShell policy will be changed.");
            if(Prompt("Type INSTALL to continue: ")!="INSTALL")throw new OperationCanceledException("Setup cancelled");
            byte[] helper=EmbeddedHelper();
            Console.WriteLine("Embedded host SHA-256: "+SetupFiles.Sha256(helper));
            Core.CheckAncestors(local);
            SetupFiles.CheckWritable(target);
            SetupFiles.CheckWritable(Path.GetDirectoryName(target));
            SetupFiles.CheckWritable(local);
            using(var mutex=new System.Threading.Mutex(false,@"Local\AgentMasonUpdater-"+id)){
                bool owned=false;
                try{
                    try{owned=mutex.WaitOne(0);}catch(System.Threading.AbandonedMutexException){owned=true;}
                    if(!owned)throw new IOException("Updater request active");
                    CheckRegistration(manifest);
                    bool reused=SetupFiles.Prepare(local,home,target,id,helper);
                    CheckRegistration(manifest);
                    using(var root=RegistryKey.OpenBaseKey(RegistryHive.CurrentUser,RegistryView.Registry32))
                    using(var key=root.CreateSubKey(RegistryPath)){
                        if(key==null)throw new IOException("Current-user registration unavailable");
                        var prior=key.GetValue("") as string;
                        if(prior!=null&&!String.Equals(prior,manifest,StringComparison.OrdinalIgnoreCase))throw new IOException("Registration changed during setup");
                        key.SetValue("",manifest,RegistryValueKind.String);
                        if(!String.Equals(key.GetValue("") as string,manifest,StringComparison.OrdinalIgnoreCase))throw new IOException("Registration could not be verified");
                    }
                    Console.WriteLine(reused?"Existing identical helper retained.":"Local helper prepared.");
                    Console.WriteLine("User registration written. Verify availability in the dashboard. No extension files have been updated.");
                }finally{if(owned)mutex.ReleaseMutex();}
            }
        }
        static void Unregister(){
            string local=Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData);
            string home=Path.Combine(local,"AgentMasonUpdater"),manifest=Path.Combine(home,SetupFiles.ManifestName);
            Core.CheckAncestors(home);
            var cfg=Core.Parse(SetupFiles.ReadSafe(Path.Combine(home,SetupFiles.ConfigName)));
            string id=Core.Str(cfg,"extensionId");
            if(!Core.IsId(id))throw new InvalidDataException("Invalid retained helper binding");
            var m=Core.Parse(SetupFiles.ReadSafe(manifest));
            if(Core.Str(m,"name")!=Core.HostName||Core.Str(m,"type")!="stdio"||
               !String.Equals(Core.Str(m,"path"),Path.Combine(home,SetupFiles.ExeName),StringComparison.OrdinalIgnoreCase)||
               !Core.Strings(Core.Get(m,"allowed_origins")).SequenceEqual(new[]{"chrome-extension://"+id+"/"}))
                throw new InvalidDataException("Unexpected helper manifest; inspect before unregistering");
            Console.WriteLine("Unregister current-user native host for extension "+id+"?");
            Console.WriteLine("Helper files, extension, Chrome data, backups and recovery records will be retained.");
            if(Prompt("Type UNREGISTER to continue: ")!="UNREGISTER")throw new OperationCanceledException("Unregister cancelled");
            using(var mutex=new System.Threading.Mutex(false,@"Local\AgentMasonUpdater-"+id)){
                bool owned=false;
                try{
                    try{owned=mutex.WaitOne(0);}catch(System.Threading.AbandonedMutexException){owned=true;}
                    if(!owned)throw new IOException("Updater request active");
                    CheckRegistration(manifest);
                    foreach(var view in Views()){
                        using(var root=RegistryKey.OpenBaseKey(RegistryHive.CurrentUser,view)){
                            bool matches=false;
                            using(var key=root.OpenSubKey(RegistryPath)){
                                if(key!=null){
                                    if(!String.Equals(key.GetValue("") as string,manifest,StringComparison.OrdinalIgnoreCase))
                                        throw new IOException("Registration changed during unregister");
                                    matches=true;
                                }
                            }
                            if(matches)root.DeleteSubKey(RegistryPath);
                        }
                    }
                    Console.WriteLine("Current-user native host unregistered. Helper and recovery files retained.");
                }finally{if(owned)mutex.ReleaseMutex();}
            }
        }
        public static int Main(string[] args){
            if(Environment.OSVersion.Platform!=PlatformID.Win32NT){Console.Error.WriteLine("Windows only");return 1;}
            int result=0;
            try{
                // No self-elevation. Refuse an elevated token to preserve the user-level setup contract.
                using(var identity=System.Security.Principal.WindowsIdentity.GetCurrent()){
                    var principal=new System.Security.Principal.WindowsPrincipal(identity);
                    if(principal.IsInRole(System.Security.Principal.WindowsBuiltInRole.Administrator))
                        throw new UnauthorizedAccessException("Run the installer as an ordinary non-elevated user");
                }
                if(args.Length!=0)throw new InvalidDataException("Open setup interactively without arguments");
                Console.WriteLine("AgentMason — one-time local updater setup");
                string choice=Prompt("Enter I to install or U to unregister: ").ToUpperInvariant();
                if(choice=="I")Install();else if(choice=="U")Unregister();else throw new OperationCanceledException("Setup cancelled");
            }catch(Exception e){Console.Error.WriteLine("Setup not confirmed: "+e.Message);result=1;}
            Console.WriteLine("Press Enter to close.");Console.ReadLine();return result;
        }
    }
}
