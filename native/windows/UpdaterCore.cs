// AgentMason user-level update core. No browser-profile access or process launch.
using System;
using System.Collections;
using System.Collections.Generic;
using System.IO;
using System.IO.Compression;
using System.Linq;
using System.Security.Cryptography;
using System.Text;
using System.Text.RegularExpressions;
using System.Web.Script.Serialization;

namespace AgentMason.Update {
    public static class Core {
        public const string HostName = "com.agentmason.updater";
        public const string RepoApi = "https://api.github.com/repos/michalholes/agentMason/";
        public const string ArchiveBase = "https://codeload.github.com/michalholes/agentMason/zip/";
        public const string DriveOrigin = "https://www.googleapis.com/*";
        public const string DriveScope = "https://www.googleapis.com/auth/drive.appdata";
        static readonly JavaScriptSerializer Json = new JavaScriptSerializer { MaxJsonLength = Int32.MaxValue };
        public static Dictionary<string,object> Parse(string s) {
            var d = Json.DeserializeObject(s) as Dictionary<string,object>;
            if (d == null) throw new InvalidDataException("Expected JSON object");
            return d;
        }
        public static string Serialize(object o) { return Json.Serialize(o); }
        public static string Str(Dictionary<string,object> d,string key) {
            object v; return d.TryGetValue(key,out v) ? v as string : null;
        }
        public static object Get(Dictionary<string,object> d,string key) {
            object v; return d.TryGetValue(key,out v) ? v : null;
        }
        public static Dictionary<string,object> Obj(object v) {
            var d=v as Dictionary<string,object>;
            if(d==null)throw new InvalidDataException("Expected JSON object");
            return d;
        }
        public static string[] Strings(object v) {
            var a=v as IEnumerable;
            if(a==null || v is string || v is IDictionary)throw new InvalidDataException("Expected string array");
            return a.Cast<object>().Select(x=>x as string ?? throwInvalid()).ToArray();
        }
        static string throwInvalid(){throw new InvalidDataException("Expected string");}
        public static bool IsSha(string s) { return s!=null && Regex.IsMatch(s,@"\A[a-f0-9]{40}\z"); }
        public static bool IsId(string s) { return s!=null && Regex.IsMatch(s,@"\A[a-p]{32}\z"); }
        public static bool IsVersion(string s) {
            if(s==null || !Regex.IsMatch(s,@"\A(0|[1-9][0-9]*)\.(0|[1-9][0-9]*)\.(0|[1-9][0-9]*)(\.(0|[1-9][0-9]*))?\z"))return false;
            return s.Split('.').All(p=>{int n;return Int32.TryParse(p,out n)&&n<=65535;});
        }
        public static int CompareVersion(string a,string b){
            if(!IsVersion(a)||!IsVersion(b))throw new InvalidDataException("Invalid version");
            var x=a.Split('.').Select(Int32.Parse).ToArray();var y=b.Split('.').Select(Int32.Parse).ToArray();
            for(int i=0;i<4;i++){int cmp=(i<x.Length?x[i]:0).CompareTo(i<y.Length?y[i]:0);if(cmp!=0)return cmp;}
            return 0;
        }
        public static bool IsApproval(string s){
            return s!=null && Regex.IsMatch(s,@"\Ahttps://github\.com/michalholes/agentMason/issues/[1-9][0-9]*(#issuecomment-[1-9][0-9]*)?\z");
        }
        public static string KeyId(string key){
            using(var h=SHA256.Create()){
                var hex=Hex(h.ComputeHash(Convert.FromBase64String(key))).Substring(0,32);
                return new string(hex.Select(c=>(char)('a'+Convert.ToInt32(c.ToString(),16))).ToArray());
            }
        }
        static string Hex(byte[] b){return BitConverter.ToString(b).Replace("-","").ToLowerInvariant();}
        public static string BlobSha(byte[] b){
            using(var h=SHA1.Create()){
                var head=Encoding.ASCII.GetBytes("blob "+b.Length.ToString(System.Globalization.CultureInfo.InvariantCulture)+"\0");
                h.TransformBlock(head,0,head.Length,head,0);h.TransformFinalBlock(b,0,b.Length);
                return Hex(h.Hash);
            }
        }
        public static void ValidateManifest(Dictionary<string,object> m,string id){
            if(!Object.Equals(Get(m,"manifest_version"),3)||Str(m,"name")!="AgentMason"||!IsVersion(Str(m,"version")))throw new InvalidDataException("Invalid AgentMason MV3 manifest");
            string key=Str(m,"key");
            if(Get(m,"key")!=null&&(key==null||KeyId(key)!=id))throw new InvalidDataException("Manifest key does not match registered extension ID");
        }
        public static string DeclaredCommit(Dictionary<string,object> m){
            string v=Str(m,"version"),n=Str(m,"version_name");
            if(n==null||v==null)return null;
            var match=Regex.Match(n,@"\A"+Regex.Escape(v)+@" \((?:test|stable) ([a-f0-9]{40})\)\z");
            return match.Success?match.Groups[1].Value:null;
        }
        public static Dictionary<string,object> PrepareManifest(Dictionary<string,object> candidate,Dictionary<string,object> installed,string id,string sha,string version,bool test){
            ValidateManifest(candidate,id);ValidateManifest(installed,id);
            if(Str(candidate,"version")!=version||!IsSha(sha))throw new InvalidDataException("Candidate version/commit mismatch");
            var newKey=Str(candidate,"key");var oldKey=Str(installed,"key");
            if(newKey!=null && newKey!=oldKey)throw new InvalidDataException("Identity key change requires manual migration");
            if(oldKey!=null)candidate["key"]=oldKey;
            var oldOAuth=Get(installed,"oauth2");
            if(oldOAuth!=null){
                var o=Obj(oldOAuth);
                if(!Regex.IsMatch(Str(o,"client_id")??"",@"\A[0-9]+-[A-Za-z0-9_-]+\.apps\.googleusercontent\.com\z") ||
                   !Strings(Get(o,"scopes")).SequenceEqual(new[]{DriveScope}) ||
                   !Strings(Get(installed,"permissions")).Contains("identity") ||
                   !Strings(Get(installed,"optional_host_permissions")).Contains(DriveOrigin))
                    throw new InvalidDataException("Existing OAuth configuration requires manual review");
                var newOAuth=Get(candidate,"oauth2");
                if(newOAuth!=null){
                    var n=Obj(newOAuth);
                    if(Str(n,"client_id")!=Str(o,"client_id")||!Strings(Get(n,"scopes")).SequenceEqual(new[]{DriveScope}))throw new InvalidDataException("OAuth identity change requires manual migration");
                }
                if(Strings(Get(candidate,"host_permissions")).Contains(DriveOrigin))throw new InvalidDataException("Candidate changes optional Drive host access");
                candidate["oauth2"]=o;
                candidate["permissions"]=Strings(Get(candidate,"permissions")).Concat(new[]{"identity"}).Distinct().ToArray();
                candidate["optional_host_permissions"]=Strings(Get(candidate,"optional_host_permissions")).Concat(new[]{DriveOrigin}).Distinct().ToArray();
            } else if(Get(candidate,"oauth2")!=null) {
                throw new InvalidDataException("New OAuth configuration requires manual review");
            }
            candidate["version_name"]=version+" ("+(test?"test":"stable")+" "+sha+")";
            ValidateManifest(candidate,id);return candidate;
        }
        // Only extension runtime source files, not tests, tools, local files or OS executables.
        public static bool RuntimePath(string path) {
            return path=="manifest.json" || path=="icon.png" ||
              Regex.IsMatch(path,@"\A[A-Za-z0-9_-]+\.(js|html|css)\z") ||
              Regex.IsMatch(path,@"\Aassets/[A-Za-z0-9_-]+\.(png|webp|svg|jpg|jpeg|gif|woff|woff2)\z");
        }
        public static Dictionary<string,string> RuntimeTree(Dictionary<string,object> tree,string expectedTree){
            if(Str(tree,"sha")!=expectedTree||!Object.Equals(Get(tree,"truncated"),false))throw new InvalidDataException("Incomplete commit tree");
            var result=new Dictionary<string,string>(StringComparer.OrdinalIgnoreCase);
            var entries=Get(tree,"tree") as object[];
            if(entries==null)throw new InvalidDataException("Invalid commit tree");
            foreach(var e in entries){
                var d=Obj(e);string path=Str(d,"path");
                if(path==null)throw new InvalidDataException("Missing commit tree path");
                if(!RuntimePath(path)){
                    // Current repository separates its runtime from documentation, tests,
                    // coordination, helper source and the independent server.
                    // Unknown layout needs manual review rather than silently omitting files.
                    string top=path.Split('/')[0];
                    if(new[]{".gitignore","AGENTS.md","AGENT_PROTOCOL.md","BRANDING.md","CHANGELOG.md","DECISIONS.md","LICENSE","README.md","ROADMAP.md","approved-test-build.json","package.json","coordination","native","scripts","server","tests"}.Contains(top)||
                       (path=="assets"&&Str(d,"type")=="tree"))continue;
                    throw new InvalidDataException("Unsupported source layout: "+path);
                }
                if(Str(d,"type")!="blob"||Str(d,"mode")!="100644"||!IsSha(Str(d,"sha"))||result.ContainsKey(path))throw new InvalidDataException("Invalid runtime tree entry");
                result.Add(path,Str(d,"sha"));
            }
            foreach(string required in new[]{"manifest.json","dashboard.html","dashboard.js","worker.js","icon.png"})
                if(!result.ContainsKey(required))throw new InvalidDataException("Missing runtime file: "+required);
            return result;
        }
        public static Dictionary<string,byte[]> VerifyArchive(Stream zip,string sha,Dictionary<string,string> expected){
            var files=new Dictionary<string,byte[]>(StringComparer.OrdinalIgnoreCase);
            using(var z=new ZipArchive(zip,ZipArchiveMode.Read,true)){
                var prefix="agentMason-"+sha+"/";
                foreach(var e in z.Entries){
                    if(!e.FullName.StartsWith(prefix,StringComparison.Ordinal))throw new InvalidDataException("Unexpected archive root");
                    var path=e.FullName.Substring(prefix.Length);
                    if(path.Split('/').Any(x=>x==".."||x==".")||path.IndexOf('\\')>=0||path.IndexOf(':')>=0)throw new InvalidDataException("Unsafe archive entry");
                    string blob;
                    if(!RuntimePath(path))continue;
                    if(!expected.TryGetValue(path,out blob)||files.ContainsKey(path))throw new InvalidDataException("Unexpected or duplicate runtime file");
                    // Reject case differences on Windows even when dictionary comparison is insensitive.
                    if(!expected.Keys.Contains(path,StringComparer.Ordinal))throw new InvalidDataException("Runtime path case mismatch");
                    using(var input=e.Open())using(var b=new MemoryStream()){
                        input.CopyTo(b);byte[] bytes=b.ToArray();
                        if(BlobSha(bytes)!=blob)throw new InvalidDataException("Commit blob hash mismatch: "+path);
                        files.Add(path,bytes);
                    }
                }
            }
            if(files.Count!=expected.Count)throw new InvalidDataException("Incomplete runtime archive");
            return files;
        }
        public static string FullDirectory(string path){
            if(String.IsNullOrWhiteSpace(path)||!Path.IsPathRooted(path))throw new InvalidDataException("Invalid installation path");
            var full=Path.GetFullPath(path).TrimEnd(Path.DirectorySeparatorChar,Path.AltDirectorySeparatorChar);
            if(full.Length<=Path.GetPathRoot(full).TrimEnd(Path.DirectorySeparatorChar).Length || full.StartsWith(@"\\",StringComparison.Ordinal))throw new InvalidDataException("Local non-root installation directory required");
            return full;
        }
        public static void NoLinks(string path){
            if((File.GetAttributes(path)&FileAttributes.ReparsePoint)!=0)throw new IOException("Reparse point requires manual update");
        }
        public static void CheckAncestors(string path){
            for(var d=new DirectoryInfo(path);d!=null;d=d.Parent)if(d.Exists)NoLinks(d.FullName);
        }
        public static void CopyTree(string source,string destination){
            NoLinks(source);Directory.CreateDirectory(destination);
            foreach(string f in Directory.GetFiles(source)){
                NoLinks(f);File.Copy(f,Path.Combine(destination,Path.GetFileName(f)));
            }
            foreach(string d in Directory.GetDirectories(source)){
                NoLinks(d);CopyTree(d,Path.Combine(destination,Path.GetFileName(d)));
            }
        }
        public static void PruneObsoleteRuntime(string stage,Dictionary<string,byte[]> files,Func<Dictionary<string,string>> previousTree){
            var paths=Directory.GetFiles(stage).Select(p=>Path.GetFileName(p)).Where(RuntimePath).ToList();
            string assets=Path.Combine(stage,"assets");
            if(Directory.Exists(assets))paths.AddRange(Directory.GetFiles(assets).Select(p=>"assets/"+Path.GetFileName(p)).Where(RuntimePath));
            var obsolete=paths.Where(p=>!files.ContainsKey(p)).ToArray();
            if(obsolete.Length==0)return;
            if(previousTree==null)throw new InvalidDataException("Unidentified prior runtime files; use manual update");
            var prior=previousTree();
            foreach(string path in obsolete){
                string expected;
                string local=Path.Combine(stage,path.Replace('/',Path.DirectorySeparatorChar));
                if(!prior.TryGetValue(path,out expected)||!prior.Keys.Contains(path,StringComparer.Ordinal)||BlobSha(File.ReadAllBytes(local))!=expected)
                    throw new InvalidDataException("Local or modified runtime-shaped file requires manual review: "+path);
                // Delete only the verified obsolete source from the staged copy.
                // The original file survives in the full backup.
                File.Delete(local);
            }
        }
        public static void WriteRuntime(string stage,Dictionary<string,byte[]> files,Dictionary<string,object> manifest){
            foreach(var item in files){
                if(!RuntimePath(item.Key))throw new InvalidDataException("Invalid staged path");
                string path=Path.Combine(stage,item.Key.Replace('/',Path.DirectorySeparatorChar));
                Directory.CreateDirectory(Path.GetDirectoryName(path));
                File.WriteAllBytes(path,item.Value);
            }
            File.WriteAllText(Path.Combine(stage,"manifest.json"),Serialize(manifest),new UTF8Encoding(false));
        }
    }
}
