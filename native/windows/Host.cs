// Native Messaging host: one bounded protocol request, no subprocesses.
using System;
using System.Collections.Generic;
using System.IO;
using System.Net;
using System.Text;
using System.Threading;
using System.Linq;

namespace AgentMason.Update {
    public static class Host {
        static readonly UTF8Encoding Utf8=new UTF8Encoding(false,true);
        static byte[] Exact(Stream s,int n){
            var b=new byte[n];int pos=0;
            while(pos<n){int got=s.Read(b,pos,n-pos);if(got<=0)throw new EndOfStreamException();pos+=got;}
            return b;
        }
        public static Dictionary<string,object> ReadMessage(Stream s){
            var head=Exact(s,4);int n=BitConverter.ToInt32(head,0);
            // Chrome native message protocol; commands are tiny JSON objects.
            if(n<=0||n>1024*1024)throw new InvalidDataException("Invalid message length");
            return Core.Parse(Utf8.GetString(Exact(s,n)));
        }
        public static void WriteMessage(Stream s,object response){
            byte[] b=Utf8.GetBytes(Core.Serialize(response));byte[] h=BitConverter.GetBytes(b.Length);
            s.Write(h,0,h.Length);s.Write(b,0,b.Length);s.Flush();
        }
        static HttpWebResponse Get(string url,string accept){
            var r=(HttpWebRequest)WebRequest.Create(url);
            r.Method="GET";r.AllowAutoRedirect=false;r.UserAgent="AgentMason-user-updater";r.Accept=accept;
            r.Timeout=30000;r.ReadWriteTimeout=30000;r.Credentials=null;r.UseDefaultCredentials=false;
            var response=(HttpWebResponse)r.GetResponse();
            if(response.StatusCode!=HttpStatusCode.OK){response.Dispose();throw new IOException("Unexpected GitHub response");}
            return response;
        }
        static Dictionary<string,object> JsonGet(string suffix){
            using(var r=Get(Core.RepoApi+suffix,"application/vnd.github+json"))
            using(var reader=new StreamReader(r.GetResponseStream(),Utf8))return Core.Parse(reader.ReadToEnd());
        }
        static Dictionary<string,object> Catalog(){
            using(var r=Get(Core.RepoApi+"contents/approved-test-build.json?ref=main","application/vnd.github.raw+json"))
            using(var reader=new StreamReader(r.GetResponseStream(),Utf8))return Core.Parse(reader.ReadToEnd());
        }
        static string ApprovedTest(string sha,string version){
            var record=Catalog();
            if(!Object.Equals(Core.Get(record,"schema"),1))throw new InvalidDataException("Invalid approval catalog");
            var approval=Core.Obj(Core.Get(record,"approved"));
            if(Core.Str(approval,"commit")!=sha||Core.Str(approval,"version")!=version||!Core.IsApproval(Core.Str(approval,"approval")))throw new InvalidDataException("Exact test build is not approved");
            return Core.Str(approval,"approval");
        }
        static string StableCommit(string tag,string version,string current){
            var release=JsonGet("releases/latest");
            if(!Object.Equals(Core.Get(release,"draft"),false)||!Object.Equals(Core.Get(release,"prerelease"),false)||Core.Str(release,"tag_name")!=tag||
               !(tag==version||tag=="v"+version)||Core.CompareVersion(version,current)<=0)throw new InvalidDataException("Stable release offer changed or is not newer");
            var commit=JsonGet("commits/"+Uri.EscapeDataString(tag));
            string sha=Core.Str(commit,"sha");if(!Core.IsSha(sha))throw new InvalidDataException("Invalid release commit");return sha;
        }
        static Dictionary<string,string> CommitTree(string sha){
            if(!Core.IsSha(sha))throw new InvalidDataException("Invalid commit");
            var commit=JsonGet("git/commits/"+sha);
            if(Core.Str(commit,"sha")!=sha)throw new InvalidDataException("Commit identity mismatch");
            string tree=Core.Str(Core.Obj(Core.Get(commit,"tree")),"sha");
            if(!Core.IsSha(tree))throw new InvalidDataException("Invalid commit tree hash");
            return Core.RuntimeTree(JsonGet("git/trees/"+tree+"?recursive=1"),tree);
        }
        static Dictionary<string,byte[]> Package(string sha){
            var expected=CommitTree(sha);
            using(var r=Get(Core.ArchiveBase+sha,"application/zip"))
            using(var zip=new MemoryStream()){
                r.GetResponseStream().CopyTo(zip);zip.Position=0;return Core.VerifyArchive(zip,sha,expected);
            }
        }
        static Dictionary<string,object> Handle(Dictionary<string,object> m,Transaction tx,string id){
            string action=Core.Str(m,"action");
            if(!Object.Equals(Core.Get(m,"protocol"),1))throw new InvalidDataException("Unsupported updater protocol");
            if(action=="status")return tx.Status();
            if(action!="install"&&action!="rollback")throw new InvalidDataException("Unknown updater action");
            var installed=tx.Installed();
            if(Core.Str(m,"installedVersion")!=Core.Str(installed,"version")||Core.Str(m,"installedCommit")!=Core.DeclaredCommit(installed))throw new InvalidDataException("Running and on-disk builds differ; reload or recover before updating");
            if(action=="rollback")return tx.Rollback();
            if(Core.Str(tx.Status(),"status")!="ready")throw new IOException("Recovery required before install");
            string version=Core.Str(m,"version"),kind=Core.Str(m,"kind"),sha=Core.Str(m,"commit"),tag=Core.Str(m,"tag");
            if(!Core.IsVersion(version))throw new InvalidDataException("Invalid candidate version");
            string approval=null;
            if(kind=="test"){
                if(!Core.IsSha(sha)||sha==Core.DeclaredCommit(installed))throw new InvalidDataException("Invalid or already installed test commit");
                approval=ApprovedTest(sha,version);
                if(Core.Str(m,"approval")!=approval)throw new InvalidDataException("Approval changed since dashboard check");
            }else if(kind=="stable"){
                if(tag!=version&&tag!="v"+version)throw new InvalidDataException("Invalid stable tag");
                sha=StableCommit(tag,version,Core.Str(installed,"version"));
            }else throw new InvalidDataException("Unknown update channel");
            var files=Package(sha);
            var manifest=Core.PrepareManifest(Core.Parse(Utf8.GetString(files["manifest.json"])),installed,id,sha,version,kind=="test");
            // Revalidate immediately before the directory swap, after staging.
            return tx.Apply(files,manifest,version,sha,()=>{
                if(kind=="test"&&ApprovedTest(sha,version)!=approval)throw new InvalidDataException("Approval changed");
                if(kind=="stable"&&StableCommit(tag,version,Core.Str(installed,"version"))!=sha)throw new InvalidDataException("Release commit changed");
            },Core.DeclaredCommit(installed)==null?null:(Func<Dictionary<string,string>>)(()=>CommitTree(Core.DeclaredCommit(installed))));
        }
        public static int Main(string[] args){
            var output=Console.OpenStandardOutput();
            try{
                if(Environment.OSVersion.Platform!=PlatformID.Win32NT)throw new PlatformNotSupportedException("Windows native host only");
                string home=AppDomain.CurrentDomain.BaseDirectory;
                var config=Core.Parse(File.ReadAllText(Path.Combine(home,"config.json")));
                string id=Core.Str(config,"extensionId"),path=Core.Str(config,"target");
                if(!Core.IsId(id)||args.Length<1||args[0]!="chrome-extension://"+id+"/")throw new UnauthorizedAccessException("Unexpected Chrome origin");
                string target=Core.FullDirectory(path);
                if(home.StartsWith(target+Path.DirectorySeparatorChar,StringComparison.OrdinalIgnoreCase))throw new InvalidDataException("Host must be outside installation");
                ServicePointManager.SecurityProtocol=SecurityProtocolType.Tls12;
                using(var mutex=new Mutex(false,"Local\\AgentMasonUpdater-"+id)){
                    bool owns=false;
                    try{
                        try{owns=mutex.WaitOne(0);}catch(AbandonedMutexException){owns=true;}
                        if(!owns)throw new IOException("Another updater request is running");
                        var tx=new Transaction(target,Path.Combine(home,"transaction.json"),id);
                        WriteMessage(output,Handle(ReadMessage(Console.OpenStandardInput()),tx,id));
                    }finally{if(owns)mutex.ReleaseMutex();}
                }
                return 0;
            }catch(Exception e){
                try{WriteMessage(output,new Dictionary<string,object>{{"status","error"},{"message",e.Message}});}catch{}
                return 1;
            }
        }
    }
}
