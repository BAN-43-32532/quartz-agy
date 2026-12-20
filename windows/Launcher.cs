using System;
using System.IO;
using System.Net;
using System.Runtime.InteropServices;
using System.Text.RegularExpressions;
using System.Diagnostics;
using System.Drawing;
using System.Threading;
using System.Windows.Forms;
using System.Reflection;
[assembly: AssemblyTitle("Quartz AGY")]
[assembly: AssemblyProduct("Quartz AGY")]
[assembly: AssemblyVersion("1.4.0.0")]
namespace QuartzLocal {
sealed class Server : IDisposable {
    static readonly string Dir=AppDomain.CurrentDomain.BaseDirectory;
    const string Node=@"C:\Program Files\nodejs\node.exe";
    [DllImport("kernel32.dll",CharSet=CharSet.Unicode,SetLastError=true)]
    static extern IntPtr CreateJobObject(IntPtr attributes,string name);
    [DllImport("kernel32.dll",SetLastError=true)]
    static extern bool SetInformationJobObject(IntPtr job,int type,IntPtr data,uint size);
    [DllImport("kernel32.dll",SetLastError=true)]
    static extern bool AssignProcessToJobObject(IntPtr job,IntPtr process);
    [DllImport("kernel32.dll")]
    static extern bool CloseHandle(IntPtr handle);
    IntPtr job;
    Process proc;
    internal Action<string> Open;
    internal Action Ended;
    public void Start(bool check=false) {
        string local=Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData);
        foreach(var p in new[]{Node,Path.Combine(Dir,"host.cjs"),Path.Combine(Dir,"relay.cjs"),Path.Combine(Dir,@"bin\agy.exe"),
             Path.Combine(Dir,@"..\app\.next\BUILD_ID"),Path.Combine(local,@"agy\bin\agy.exe"),
             Path.Combine(Dir,@"bin\KeyStore.exe")})
            if(!File.Exists(p))throw new FileNotFoundException("Missing startup file",p);
        job=CreateJobObject(IntPtr.Zero,null);
        if(job==IntPtr.Zero)throw new IOException();
        // JOBOBJECT_EXTENDED_LIMIT_INFORMATION (x64), kill descendants when this handle closes.
        var flags=new byte[144];
        BitConverter.GetBytes(0x2000).CopyTo(flags,16);
        var ptr=Marshal.AllocHGlobal(flags.Length);
        try {
            Marshal.Copy(flags,0,ptr,flags.Length);
            if(!SetInformationJobObject(job,9,ptr,(uint)flags.Length))throw new IOException();
        } finally {Marshal.FreeHGlobal(ptr);}
        var info=new ProcessStartInfo(Node,"host.cjs"){
            WorkingDirectory=Dir,UseShellExecute=false,CreateNoWindow=true,RedirectStandardInput=true,
            RedirectStandardOutput=true,RedirectStandardError=true};
        var env=info.EnvironmentVariables;
        foreach(string name in new[]{"NODE_OPTIONS","NODE_PATH","GEMINI_API_KEY","GOOGLE_API_KEY","GOOGLE_GEMINI_BASE_URL","GOOGLE_APPLICATION_CREDENTIALS","GENUI_API_TOKEN"})env.Remove(name);
        env["QUARTZ_WORKDIR"]=Environment.GetFolderPath(Environment.SpecialFolder.MyDocuments);
        env["BROWSER"]="none";
        env["QUARTZ_SELF_CHECK"]=check?"1":"0";
        env["NEXT_TELEMETRY_DISABLED"]="1";
        proc=Process.Start(info);
        if(!AssignProcessToJobObject(job,proc.Handle)){proc.Kill();throw new IOException();}
        proc.OutputDataReceived+=(s,e)=>{
          string line=e.Data;
          if(line!=null && Regex.IsMatch(line,@"\AOPEN http://127\.0\.0\.1:[0-9]{2,5}/welcome#[0-9a-f]{64}\z")){
            Uri target;
            if(Uri.TryCreate(line.Substring(5),UriKind.Absolute,out target)&&target.IsLoopback&&target.Port>1024)Open(target.AbsoluteUri);
          }
        };
        proc.ErrorDataReceived+=(s,e)=>{};
        proc.Exited+=(s,e)=>Ended();
        proc.EnableRaisingEvents=true;
        proc.BeginOutputReadLine();
        proc.BeginErrorReadLine();
    }
    public void Reopen(){if(proc!=null&&!proc.HasExited){proc.StandardInput.WriteLine("open");proc.StandardInput.Flush();}}
    public void Dispose(){
        try{
            if(proc!=null&&!proc.HasExited){
                proc.StandardInput.WriteLine("stop");
                proc.StandardInput.Close();
                proc.WaitForExit(2200);
            }
        } catch{}
        if(job!=IntPtr.Zero){CloseHandle(job);job=IntPtr.Zero;}
        if(proc!=null){proc.Dispose();proc=null;}
    }
    public static int Test(){
        using(var srv=new Server())using(var ready=new AutoResetEvent(false)){
            string url=null;
            srv.Open=u=>{url=u;ready.Set();};srv.Ended=()=>{};
            srv.Start(true);
            if(!ready.WaitOne(30000))return 11;
            var first=url;
            for(int i=0;i<2;i++){
                var req=(HttpWebRequest)WebRequest.Create(url.Split('#')[0]);
                req.Proxy=null;req.AllowAutoRedirect=false;req.Timeout=6000;
                using(var r=(HttpWebResponse)req.GetResponse()){
                    if(r.StatusCode!=HttpStatusCode.OK || !new StreamReader(r.GetResponseStream()).ReadToEnd().Contains("Quartz AGY"))return 12;
                }
                if(i==0){srv.Reopen();if(!ready.WaitOne(10000)||url==first)return 13;}
            }
        }
        return 0;
    }
}

static class WebLauncher {
 [STAThread] static int Main(string[] args){
    if(args.Length==1&&args[0]=="--check"){
        try{return Server.Test();}catch{return 19;}
    }
    bool first;
    using(var signal=new EventWaitHandle(false,EventResetMode.AutoReset,@"Local\QuartzWeb.Agy.Open.1",out first)){
      if(!first){signal.Set();return 0;}
      try{
        using(var srv=new Server())using(var stop=new ManualResetEvent(false)){
            int result=0;
            srv.Open=url=>{
                try{Process.Start(new ProcessStartInfo(url){UseShellExecute=true});}
                catch{result=2;stop.Set();}
            };
            srv.Ended=()=>{try{stop.Set();}catch(ObjectDisposedException){}};
            srv.Start();
            while(WaitHandle.WaitAny(new WaitHandle[]{stop,signal})==1)srv.Reopen();
            return result;
        }
      } catch{return 3;}
    }
 }
}
}
