using System;
using System.IO;
using System.Diagnostics;
using System.Linq;
using System.Text;
using System.Threading.Tasks;

namespace AgyDesk {
static class ScopedAgent {
    static string Q(string x) {
        if(x.Any(c=>c=='"' || char.IsControl(c)))throw new ArgumentException();
        return "\""+x+new string('\\', x.Length-x.TrimEnd('\\').Length)+"\"";
    }
    const string LocalDir="quartz-web";
    internal static void Init(string folder) {
        string root=Path.Combine(Environment.GetEnvironmentVariable("USERPROFILE"),".gemini",folder);
        if(!Directory.Exists(root))Directory.CreateDirectory(root);
        var dir=Directory.CreateDirectory(Path.Combine(root,LocalDir));
        if((dir.Attributes & FileAttributes.ReparsePoint)!=0)throw new IOException();
        var path=Path.Combine(dir.FullName,"settings.json");
        if(!File.Exists(path)){
            try {using(var f=new FileStream(path,FileMode.CreateNew,FileAccess.Write,FileShare.None))
                using(var w=new StreamWriter(f,new UTF8Encoding(false)))w.WriteLine("{\"modelProvider\":\"gemini\",\"permissions\":{\"allow\":[\"read_file(*)\"]}}");}
            catch(IOException){if(!File.Exists(path))throw;}
        }
        if(!System.Text.RegularExpressions.Regex.IsMatch(File.ReadAllText(path),"\"modelProvider\"\\s*:\\s*\"gemini\""))throw new InvalidDataException();
    }
    internal static void Check(out string address,out string secret) {
#if LAB
        address=Environment.GetEnvironmentVariable("TEST_ENDPOINT");secret="offline-test-only";
        if(!new Uri(address).IsLoopback)throw new InvalidOperationException();
#else
        secret=Profile.Current(out address);
#endif
    }
    static int Main(string[] args){
        try {
            if(args.Length<1 || args[0]!="acp" || Environment.GetEnvironmentVariable("QUARTZ_AGY")!="1")return 2;
            string db="antigravity-cli";
            for(int i=1;i<args.Length;i++){
                if(args[i]=="--disable-telemetry")continue;
                if(args[i]=="--app-data-dir" && ++i<args.Length && args[i]=="antigravity"){db="antigravity";continue;}
                if(args[i]=="--add-dir" && ++i<args.Length && Path.IsPathRooted(args[i]))continue;
                return 3;
            }
            Init(db);
            string address,key;
            Check(out address,out key);
            string exe=Profile.Exe;
#if LAB
            exe=Environment.GetEnvironmentVariable("TEST_AGY");
#endif
            var relayPath=Path.GetFullPath(Path.Combine(AppDomain.CurrentDomain.BaseDirectory,@"..\relay.cjs"));
            var start=new ProcessStartInfo(@"C:\Program Files\nodejs\node.exe",Q(relayPath)){
                UseShellExecute=false,CreateNoWindow=true,RedirectStandardInput=true,RedirectStandardOutput=true,RedirectStandardError=true};
            foreach(var name in new[]{"NODE_OPTIONS","NODE_PATH","GENUI_API_TOKEN","QUARTZ_AGY","NODE_TLS_REJECT_UNAUTHORIZED","NODE_USE_ENV_PROXY"})start.EnvironmentVariables.Remove(name);
            using(var relay=Process.Start(start)){
            try{
            relay.StandardInput.WriteLine(new System.Web.Script.Serialization.JavaScriptSerializer().Serialize(new {address,key}));
            relay.StandardInput.Flush();
            var ready=relay.StandardOutput.ReadLineAsync();
            if(!ready.Wait(9000)||!System.Text.RegularExpressions.Regex.IsMatch(ready.Result,@"^\d{4,5} [a-f0-9]{64}$"))return 6;
            // Only numeric request events go to the ACP client. Refresh credentials
            // through the private pipe at request boundaries, never in argv.
            var events=relay.StandardError.BaseStream.CopyToAsync(Console.OpenStandardError());
            var refresh=Task.Run(async ()=>{
                string line;
                while((line=await relay.StandardOutput.ReadLineAsync())!=null){
                    if(line!="KEY")continue;
                    string url="",secret;
                    try{ Check(out url,out secret); }catch{secret="";}
                    relay.StandardInput.WriteLine(new System.Web.Script.Serialization.JavaScriptSerializer().Serialize(new {address=url,key=secret}));
                    relay.StandardInput.Flush();
                }
            });
            var pair=ready.Result.Split(' ');
            address="http://127.0.0.1:"+pair[0];key=pair[1];
            var info=new ProcessStartInfo(exe,String.Join(" ",args.Select(Q))+" --cli_dir_name "+LocalDir){
                UseShellExecute=false,CreateNoWindow=true,RedirectStandardInput=true,RedirectStandardOutput=true,RedirectStandardError=true};
            ApiSession.LimitNetwork(info,new Uri(address));
            var env=info.EnvironmentVariables;
            env.Remove("QUARTZ_AGY");env.Remove("GENUI_API_TOKEN");
            env["PATH"]=Environment.GetEnvironmentVariable("QUARTZ_ORIGINAL_PATH");
            env.Remove("QUARTZ_ORIGINAL_PATH");env["GEMINI_API_KEY"]=key;env["GOOGLE_GEMINI_BASE_URL"]=address;
#if LAB
            env["HTTP_PROXY"]=env["HTTPS_PROXY"]=env["ALL_PROXY"]=address;
#endif
            Console.InputEncoding=new UTF8Encoding(false); Console.OutputEncoding=new UTF8Encoding(false);
            using(var p=Process.Start(info)){
                var drain=p.StandardError.BaseStream.CopyToAsync(Stream.Null);
                return WebPolicy.Relay(p);
            }
            }finally{try{relay.StandardInput.Close();if(!relay.WaitForExit(1200))relay.Kill();}catch{}}
            }
        } catch {Console.Error.WriteLine("AGY Desk: unavailable API profile or AGY session.");return 5;}
    }
}}
