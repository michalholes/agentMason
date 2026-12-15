"""Build both PE binaries against the .NET Framework 4.5 API and test the
actual embedded host and compiled prompt. Requires mono-devel and mono-utils.
Does not execute the Windows setup entry point or access any registry.
"""
from pathlib import Path
import re
import subprocess
import tempfile

root=Path(__file__).resolve().parents[1]
probe=r'''
using System;using System.IO;using System.Reflection;
class Probe {
    static void Main(string[] a){
        var assembly=Assembly.LoadFile(a[0]);
        using(var stream=assembly.GetManifestResourceStream("AgentMasonUpdater.exe")){
            if(stream==null)throw new Exception("Embedded helper missing");
            using(var output=File.Create(a[1]))stream.CopyTo(output);
        }
        var prompt=assembly.GetType("AgentMason.Update.SetupExecutable").GetMethod("Prompt",BindingFlags.Static|BindingFlags.NonPublic);
        Console.SetIn(new StringReader("I\n  \"C:\\Example Path\"  \nINSTALL\n"));
        foreach(var expected in new[]{"I","C:\\Example Path","INSTALL"}){
            if((string)prompt.Invoke(null,new object[]{"> "})!=expected)throw new Exception("Prompt mismatch");
        }
        Console.WriteLine("PASS: exact compiled prompt accepts choice and quoted path");
    }
}
'''
with tempfile.TemporaryDirectory(prefix="am-setup-framework-") as tmp:
    path=Path(tmp)
    output=path/"build"
    subprocess.run(["python3",str(root/"native/windows/build-executable-setup.py"),"--output",str(output)],check=True)
    source=path/"Probe.cs"
    source.write_text(probe)
    runner=path/"Probe.exe"
    subprocess.run(["mcs","-sdk:4.5","-out:"+str(runner),str(source)],check=True)
    setup=output/"AgentMasonSetup.exe"
    host=output/"EmbeddedHost.exe"
    subprocess.run(["mono",str(runner),str(setup),str(host)],check=True)
    for artifact in (setup,host):
        refs=subprocess.check_output(["monodis","--memberref",str(artifact)],text=True)
        for block in re.split(r"(?m)^\d+: ",refs):
            if re.search(r"Resolved: \[mscorlib\]System\.String\.Trim(?:End|Start)?\s*$",block,re.M):
                assert "Signature: instance string(char)" not in block,block
        print("PASS: no incompatible single-char Trim member reference:",artifact.name)
