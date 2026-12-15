"""Build the conventional setup and embedded host from reviewed source using Mono.

No network, PowerShell, registry, release publication or Windows execution.
Run with Python 3 and Mono C# compiler from a trusted source checkout.
"""
import argparse
import hashlib
from pathlib import Path
import struct
import subprocess
import tempfile
from xml.etree import ElementTree as ET

ROOT = Path(__file__).resolve().parent
# Compile against the reference API, never the executing Mono runtime. The
# latter exposes overloads (e.g. String.Trim(char)) absent from .NET Framework.
REF = Path("/usr/lib/mono/4.5-api")
ASSEMBLIES = ("mscorlib", "System", "System.Core", "System.Web.Extensions",
              "System.IO.Compression", "System.IO.Compression.FileSystem")

def framework_references():
    refs = [REF/(name+".dll") for name in ASSEMBLIES]
    if not all(p.is_file() for p in refs):
        raise SystemExit("Install Mono .NET Framework 4.5 reference assemblies (mono-devel); refusing runtime fallback")
    return ["-noconfig", "-nostdlib"]+["-r:"+str(p) for p in refs]

def sha(path):
    return hashlib.sha256(path.read_bytes()).hexdigest()

def res_entry(data, typ, name, flags=0x1030, language=0):
    # Win32 .res: DWORD sizes, ordinal type/name, fixed header, padded data.
    return (struct.pack("<IIHHHHIHHII", len(data), 32, 0xffff, typ,
                        0xffff, name, 0, flags, language, 0, 0)
            + data + bytes((-len(data)) % 4))

def verify_manifest(path):
    """Read the actual PE RT_MANIFEST/1 resource (not a string search)."""
    data=path.read_bytes()
    u16=lambda i:struct.unpack_from("<H",data,i)[0]
    u32=lambda i:struct.unpack_from("<I",data,i)[0]
    if data[:2]!=b"MZ":
        raise ValueError("Missing DOS header")
    pe=u32(60)
    if data[pe:pe+4]!=b"PE\0\0":
        raise ValueError("Missing PE header")
    opt=pe+24
    magic=u16(opt)
    if magic not in (0x10b,0x20b):
        raise ValueError("Unexpected PE optional header")
    rva=u32(opt+(96 if magic==0x10b else 112)+16)
    def offset(r):
        for i in range(u16(pe+6)):
            sec=opt+u16(pe+20)+i*40
            va=u32(sec+12)
            if va<=r<va+max(u32(sec+8),u32(sec+16)):
                return u32(sec+20)+r-va
        raise ValueError("Unmapped resource RVA")
    base=offset(rva)
    def entries(at):
        return [(u32(at+16+i*8),u32(at+20+i*8))
                for i in range(u16(at+12)+u16(at+14))]
    typ=dict(entries(base))[24]
    name=dict(entries(base+(typ&0x7fffffff)))[1]
    if not (typ&0x80000000 and name&0x80000000):
        raise ValueError("Invalid manifest resource directory")
    lang=entries(base+(name&0x7fffffff))[0][1]
    if lang&0x80000000:
        raise ValueError("Invalid manifest data entry")
    entry=base+lang
    start=offset(u32(entry))
    xml=ET.fromstring(data[start:start+u32(entry+4)])
    level=xml.find(".//{urn:schemas-microsoft-com:asm.v3}requestedExecutionLevel")
    if level is None or level.attrib!={"level":"asInvoker","uiAccess":"false"}:
        raise ValueError("Executable is missing the required asInvoker manifest")
    print("Verified PE RT_MANIFEST/1:",path.name,"asInvoker, uiAccess=false")

def compile_exe(output, main, sources, resource, embedded=None):
    cmd = ["mcs", "-langversion:5", "-platform:anycpu", "-target:exe",
           "-main:"+main, "-out:"+str(output), "-win32res:"+str(resource)]+framework_references()
    if embedded:
        cmd.append("-resource:"+str(embedded)+",AgentMasonUpdater.exe")
    subprocess.run(cmd+[str(ROOT/s) for s in sources],check=True)

def main():
    parser=argparse.ArgumentParser()
    parser.add_argument("--output", required=True, type=Path)
    args=parser.parse_args()
    framework_references()
    output=args.output.resolve()
    output.mkdir(parents=True,exist_ok=True)
    setup=output/"AgentMasonSetup.exe"
    if setup.exists():
        raise SystemExit("Output already exists; choose an empty output directory")
    with tempfile.TemporaryDirectory(prefix="agentmason-exe-build-") as tmp:
        tmp=Path(tmp)
        resource=tmp/"asInvoker.res"
        resource.write_bytes(res_entry(b"",0,0,0)+res_entry((ROOT/"asInvoker.manifest").read_bytes(),24,1))
        host=tmp/"AgentMasonUpdater.exe"
        compile_exe(host,"AgentMason.Update.Host",["UpdaterCore.cs","UpdateTransaction.cs","Host.cs"],resource)
        compile_exe(setup,"AgentMason.Update.SetupExecutable",["UpdaterCore.cs","SetupExecutable.cs"],resource,host)
        verify_manifest(host)
        verify_manifest(setup)
        print("Embedded host SHA-256:",sha(host))
        print("Setup SHA-256:",sha(setup))
        print("Setup:",setup)
if __name__=="__main__":
    main()
