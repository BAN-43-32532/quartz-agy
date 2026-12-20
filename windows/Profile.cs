using System;
using System.IO;
using System.Collections;
using System.Collections.Generic;
using System.Diagnostics;
using System.Drawing;
using System.Drawing.Drawing2D;
using System.Linq;
using System.Net;
using System.Net.Sockets;
using System.Runtime.InteropServices;
using System.Security.Cryptography;
using System.Text;
using System.Text.RegularExpressions;
using System.Threading;
using System.Threading.Tasks;
using System.Windows.Forms;
using Microsoft.Win32.SafeHandles;
using System.Reflection;
namespace AgyDesk {
static class Profile {
    internal const string DefaultUrl="https://aihub.top";
    #if LAB
    internal static readonly string Local=Environment.GetEnvironmentVariable("LOCALAPPDATA");
#else
    internal static readonly string Local=Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData);
#endif
    internal static readonly string Exe=Path.Combine(Local,@"agy\bin\agy.exe");
    internal static readonly string Data=Path.Combine(Local,"AgyDesk");
    internal static string Config=Path.Combine(Data,"server.dat");
    internal static string Clean(string input) {
        Uri u; string t=input.Trim();
        if(!Uri.TryCreate(t,UriKind.Absolute,out u) || !(u.Scheme=="https" || (u.Scheme=="http" && u.IsLoopback)) ||
           u.UserInfo!="" || u.Query!="" || u.Fragment!="" || string.IsNullOrEmpty(u.Host) || t.Any(Char.IsControl) || t.Contains("\\"))
            throw new ApplicationException("Invalid endpoint.");
        return u.AbsoluteUri.TrimEnd('/');
    }
    internal static string Provider(string value) {
        string address=Clean(value);
        var uri=new Uri(address);
        if(uri.Scheme!="https" || uri.HostNameType!=UriHostNameType.Dns || uri.IsLoopback ||
           !Regex.IsMatch(address,@"^https://[a-zA-Z0-9.-]+(:\d+)?(/[a-zA-Z0-9._~-]+)*$") ||
           address.Length>512)throw new InvalidDataException();
        ApiSession.LimitNetwork(new ProcessStartInfo(),uri);
        if(address.EndsWith("/v1beta",StringComparison.OrdinalIgnoreCase))address=address.Substring(0,address.Length-7);
        return address;
    }
    internal static string CurrentFile { get {return Path.Combine(Data,"QuartzWeb","aihub.dat");} }
    internal static string Current(out string address) {
        Config=CurrentFile;
        if(!File.Exists(Config))Config=Path.Combine(Data,"quartz.dat");
        string secret=Read(out address);
        address=Provider(address);
        if(secret.Length<8||secret.Length>4096||secret.Any(c=>c<33||c>126))throw new InvalidDataException();
        return secret;
    }
    internal static void Save(string url,string key) {
        Directory.CreateDirectory(Path.GetDirectoryName(Config));
        byte[] session=Encoding.UTF8.GetBytes(key);
        try {
            string tmp=Config+"."+Guid.NewGuid().ToString("N")+".tmp";
            byte[] blob=ProtectedData.Protect(session,Encoding.UTF8.GetBytes(url),DataProtectionScope.CurrentUser);
            File.WriteAllLines(tmp,new[]{url,Convert.ToBase64String(blob)},Encoding.UTF8);
            if(File.Exists(Config)) File.Replace(tmp,Config,null); else File.Move(tmp,Config);
        } finally {Array.Clear(session,0,session.Length);}
    }
    internal static string Read(out string url) {
        string[] lines=File.ReadAllLines(Config,Encoding.UTF8);
        url=Clean(lines[0]);
        byte[] plain=ProtectedData.Unprotect(Convert.FromBase64String(lines[1]),Encoding.UTF8.GetBytes(url),DataProtectionScope.CurrentUser);
        try {return Encoding.UTF8.GetString(plain);} finally {Array.Clear(plain,0,plain.Length);}
    }
}
static class ApiSession {
    internal static void LimitNetwork(ProcessStartInfo info,Uri provider) {
        var env=info.EnvironmentVariables;
        foreach(string name in new[]{"GOOGLE_API_KEY","GEMINI_API_KEY","GOOGLE_GEMINI_BASE_URL","GOOGLE_GENAI_USE_VERTEXAI","GOOGLE_VERTEX_BASE_URL","HTTP_PROXY","HTTPS_PROXY","ALL_PROXY","NO_PROXY"})env.Remove(name);
        // These overrides are local to the CLI and its child processes.
        env["AGY_CLI_DISABLE_AUTO_UPDATE"]="true";
        env["BROWSER"]="none";
        env["HTTP_PROXY"]=env["HTTPS_PROXY"]=env["ALL_PROXY"]="http://127.0.0.1:0";
        // Public GitHub API is needed by child tools such as the Star exporter.
        string allow="localhost,127.0.0.1,::1,api.github.com";
        if(provider!=null){
            string host=provider.IdnHost.TrimEnd('.').ToLowerInvariant();
            if(host.Length==0 || host.Contains("*") || host.Contains(",") || host.Contains("/") || host.Contains("%"))
                throw new ApplicationException("Invalid server address.");
            foreach(string suffix in new[]{"google.com","googleapis.com","google","googleusercontent.com","gstatic.com","google.cn","googleapis.cn","google.dev","googlecloud.com","g.co","goo.gl"})
                if(host==suffix || host.EndsWith("."+suffix,StringComparison.Ordinal))
                    throw new ApplicationException("Direct Google connections are disabled.");
            allow+=","+provider.Host+":"+provider.Port;
        }
        env["NO_PROXY"]=allow;
    }
}
}
