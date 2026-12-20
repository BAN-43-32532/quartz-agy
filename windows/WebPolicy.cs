using System;
using System.IO;
using System.Linq;
using System.Management.Automation.Language;
using System.Text;
using System.Diagnostics;
using System.Threading;
using System.Collections.Generic;
using System.Text.RegularExpressions;
using System.Web.Script.Serialization;
using Map=System.Collections.Generic.Dictionary<string,object>;
namespace AgyDesk {
static class WebPolicy {
    static object Get(Map m,string k){object v;return m!=null&&m.TryGetValue(k,out v)?v:null;}
    static readonly Regex Unsafe=new Regex(
      @"(?<![\w-])(?:remove[-_]?(?:item|itemproperty|directory|file|tree|module|variable|object)?|clear[-_]?(?:item|content|variable|history|recyclebin)|del(?:ete)?|erase|rmdir|rd|ri|rm|rimraf|remove-psdrive|unlink|rmtree|shred|recycle-bin|trash|wipe|format(?:-volume)?|diskpart|sdelete|truncate|move-item|move|mv|ren|rename-item|recycle|set-content|out-file|clc|cli|sc|mi|rni|iex|invoke-expression|start-process|sudo|runas|reg|schtasks|stop-process|kill|taskkill|shutdown)(?:\.(?:exe|cmd|bat|com))?(?![\w-])|(?:file(?:system)?|directory)\s*(?:\.|::)\s*(?:rm|delete|unlink)|\b(?:remove|delete|unlink|rm|rmdir|truncate)(?:sync|async|file|directory|tree)\s*\(|\bgit\b[^\r\n]*(?:\b(?:clean|reset|restore|checkout|rebase|revert|prune|gc|stash|rm)\b|\b(?:branch|tag)\b.*\s-[dD])|\brobocopy\b.*?/(?:mir|purge)\b|(?:^|\s)-(?:e|en|enc\w*|encodedcommand|executionpolicy|ep)(?:\s|:)|(?:^|\s)/(?:c|k)\s|(?:^|[\s;|])(?:curl|wget|iwr|irm|invoke-webrequest|invoke-restmethod)\b|(?:^|[\s;|])(?:cd|chdir|sl|set-location|pushd|push-location|popd|pop-location)\s+(?!['""]?[a-z]:[\\/])|(?:\.\.[\\/]|[\\/]\.\.(?=[\s\\/;'""]|$))|(?:^|[\s;])~[\\/]|(?:^|\s)[\\/]{2}|\\{2}|[\x00-\x08\x0b\x0c\x0e-\x1f]|[>]\s*[^\s&]|-delete\b",
      RegexOptions.IgnoreCase|RegexOptions.CultureInvariant,TimeSpan.FromMilliseconds(100));
#if LAB
    static string[] Roots(){return new string[0];}
#endif
    // Inspect code as text, never execute it. A comparison in an inline
    // Python argument is not a PowerShell output redirection.
    static readonly Regex PythonArg=new Regex(
        @"\b(?:py|python(?:3(?:\.\d+)?)?)(?:\.exe)?\s+-c\s+(?:@(?<here>['""])\r?\n[\s\S]*?\r?\n\k<here>@|""(?:[^""\x60]|\x60[\s\S])*""|'(?:[^']|'')*')",
        RegexOptions.IgnoreCase|RegexOptions.CultureInvariant,TimeSpan.FromMilliseconds(100));
    static readonly Regex BuildPath=new Regex(
        @"(?im)(^|[;\r\n])\s*\$env:Path\s*=\s*(['""])(?:(?:C:/(?:winlibs|msys64)/mingw64/bin/?|\$[a-z_]\w*);)+\2\s*\+\s*\$env:Path\b(?=\s*(?:[;\r\n]|$))",
        RegexOptions.CultureInvariant,TimeSpan.FromMilliseconds(100));
    static string Normalize(string cmd){
        // Preserve drive/UNC paths and delete calls. Regex boundaries like
        // r"\b(catch|throw)\b" must not become rooted Windows paths.
        string code=PythonArg.Replace(cmd,m=>Regex.Replace(
            m.Value.Replace(">"," ").Replace("::"," "),
            @"(?<=['""])\\[bBsSdDwW](?=[(\[.+*?{\\])","_"));
        var line=code.Replace(@"\","/").Replace(Char.ToString((char)96),"").Replace("^","");
        // Only recognize process-local PATH prepends. No write access to the toolchain.
        return BuildPath.Replace(line,"$1 ");
    }

    static bool Allowed(string cmd,string[] roots){
        if(String.IsNullOrWhiteSpace(cmd)||cmd.Length>8192)return false;
        var line=Normalize(cmd);
        if(Unsafe.IsMatch(line)||line.Contains("//")||line.Contains("::")||Regex.IsMatch(line,@"\$env:|%[a-z_]\w*%|(?:^|[\s'"";|=])/(?:[^/\s]+/|[A-Za-z]:)|(?:^|[\s'"";|=])(?:\$HOME|~)(?:/|$)|(?<![\w:])[A-Za-z]:(?!/)(?=[.\w])|(?:^|[\s'"";])\.\.(?=$|[\s'"";])|\b(?:rd|del|erase|rm|rmdir|remove-item|clear-content)(?=/)|\b(?:Remove|Clear)-[A-Za-z]+|\b(?:rmdir|del|erase|rd|rm|unlink|destroy|delete|purge|clean|wipe)[-_]\w+|\b(?:find|xargs)\b.*-delete|\b(?:os|shutil|fs|path)\.(?:remove|unlink|rmdir|rmtree|rm|delete)\b",RegexOptions.IgnoreCase,TimeSpan.FromMilliseconds(100)))return false;
        foreach(Match m in Regex.Matches(line,@"[a-zA-Z]:/")){
            var rest=line.Substring(m.Index);
            if(!roots.Any(r=>Regex.IsMatch(rest,"^"+Regex.Escape(r.Replace('\\','/'))+@"(?=$|[/\s;,'""\)])",RegexOptions.IgnoreCase|RegexOptions.CultureInvariant)))return false;
        }
        return true;
    }
    // Keep only the last decision. Do not log command text or user data.
    static void Record(string reason){
#if !LAB
        try{
            var name="last-command-decision.txt";
            var file=Path.Combine(Profile.Local,"AgyDesk","QuartzWeb",name);
            File.WriteAllText(file,DateTime.UtcNow.ToString("o")+" "+reason);
        }catch{}
#endif
    }
    sealed class RuleSet {
        internal string Mode;
        internal Dictionary<string,bool> Folders=new Dictionary<string,bool>(StringComparer.OrdinalIgnoreCase);
        internal static RuleSet Read(){
#if LAB
            var root=Environment.GetEnvironmentVariable("LOCALAPPDATA");
#else
            var root=Profile.Local;
#endif
            var folder=Path.Combine(root,"AgyDesk","QuartzWeb");
            var file=Path.Combine(folder,"command-permissions.json");
            var rules=new RuleSet();
            if(!File.Exists(file)){
#if LAB
                rules.Mode=File.ReadAllText(Path.Combine(folder,"commands.txt")).Trim();
                foreach(string path in Roots())rules.Folders[path]=false;
#endif
                return rules;
            }
            var json=new JavaScriptSerializer{MaxJsonLength=524288};
            var state=json.DeserializeObject(File.ReadAllText(file)) as Map;
            rules.Mode=Get(state,"mode") as string;
            foreach(Map entry in (object[])Get(state,"roots")){
                string dir=Get(entry,"path") as string;
                if(!Regex.IsMatch(dir,@"^[A-Za-z]:\\[^\\]")||Path.GetFullPath(dir)!=dir)throw new InvalidDataException();
                rules.Folders.Add(dir,Object.Equals(Get(entry,"delete"),true));
            }
            return rules;
        }
        internal bool Covers(string location,bool deleting){
            if(location==null)return false;
            var target=Path.GetFullPath(location).TrimEnd('\\');
            string root=null;
            foreach(string r in Folders.Keys){
                if((String.Equals(target,r,StringComparison.OrdinalIgnoreCase)||target.StartsWith(r+"\\",StringComparison.OrdinalIgnoreCase))&&
                   (root==null||r.Length>root.Length))root=r;
            }
            if(root==null||!Directory.Exists(root))return false;
            if(deleting&&(!Folders[root]||String.Equals(root,target,StringComparison.OrdinalIgnoreCase)||
                Folders.Keys.Any(f=>f.StartsWith(target+"\\",StringComparison.OrdinalIgnoreCase))))return false;
            for(string p=target;p!=null;p=Path.GetDirectoryName(p)){
                try{if((File.GetAttributes(p)&FileAttributes.ReparsePoint)!=0)return false;}
                catch(FileNotFoundException){}catch(DirectoryNotFoundException){}
            }
            return true;
        }
    }
    static readonly Regex DeleteName=new Regex(@"^(?:remove-item|del|erase|rd|ri|rm|rmdir|unlink|delete|rimraf|trash|shred|sdelete|clear-content|clc)$",RegexOptions.IgnoreCase|RegexOptions.CultureInvariant);
    static readonly Regex Dangerous=new Regex(@"(?i)(?:^|[\s;&|""'\\/])(?:del|erase|rd|ri|rm|rmdir|unlink|remove-item|clear-content|rimraf|trash|shred|sdelete|clc|format|diskpart|remove-psdrive|clear-recyclebin)(?:\.(?:exe|cmd|bat))?(?=$|[\s;""'|/&])|(?:\.|::)(?:Delete|Remove|Unlink)\s*\(|\bgit\b[^\r\n;]*(?:\b(?:clean|reset|restore|checkout|prune|rm)\b|\b(?:branch|tag)\b.*\s-[dD])|\brobocopy\b.*?/(?:mir|purge)\b|-delete\b",RegexOptions.CultureInvariant,TimeSpan.FromMilliseconds(200));
    static string Literal(CommandElementAst item){
        var simple=item as StringConstantExpressionAst;
        if(simple!=null)return simple.Value;
        var str=item as ExpandableStringExpressionAst;
        if(str!=null&&str.NestedExpressions.Count==0)return str.Value;
        return null;
    }
    static string ResolveTarget(string target,string cwd){
        if(String.IsNullOrWhiteSpace(target)||target.IndexOfAny(new[]{'*','?','[',']','$','%','~','\0',(char)96})>=0)return null;
        string p=target.Replace('/','\\');
        if(p.StartsWith("\\")||p.Substring(Math.Min(2,p.Length)).Contains(":")||
            (p.Contains(":")&&!Regex.IsMatch(p,@"^[a-zA-Z]:\\")))return null;
        if(p.Split('\\').Any(c=>c!="."&&c!=".."&&(c.EndsWith(".")||c.EndsWith(" "))))return null;
        return Path.GetFullPath(Path.Combine(cwd,p));
    }
    static bool DirectTargets(CommandAst node,RuleSet rules,ref string cwd,bool deleting){
        var pipe=node.Parent as PipelineAst;
        if(pipe==null||pipe.PipelineElements.Count!=1||!(pipe.Parent is NamedBlockAst)||
           pipe.Parent.Parent==null||pipe.Parent.Parent.Parent!=null||node.Redirections.Count!=0)return false;
        int seen=0;
        foreach(var el in node.CommandElements.Skip(1)){
            var opt=el as CommandParameterAst;
            if(opt!=null){
                if(opt.Argument!=null||!Regex.IsMatch(opt.ParameterName,deleting?
                    @"(?i)^(?:literalpath|path|recurse|force|whatif|verbose|confirm|[rfiv]+)$":@"(?i)^(?:literalpath|path)$"))return false;
                continue;
            }
            var arg=Literal(el);
            if(arg==null)return false;
            if(deleting&&Regex.IsMatch(arg,@"^/[qsfQSF]$"))continue;
            var full=ResolveTarget(arg,cwd);
            if(!rules.Covers(full,deleting))return false;
            seen++;
            if(!deleting){
                if(!Directory.Exists(full)||seen!=1)return false;
                cwd=full;
            }
        }
        return seen>0;
    }
    static bool Turbo(string cmd,RuleSet rules,string cwd){
        if(String.IsNullOrWhiteSpace(cmd)||cmd.Length>131072)return false;
        Token[] tokens;ParseError[] errors;
        var tree=Parser.ParseInput(cmd,out tokens,out errors);
        var nodes=tree.FindAll(x=>x is CommandAst,true).Cast<CommandAst>().OrderBy(x=>x.Extent.StartOffset).ToList();
        var safe=cmd.ToCharArray();
        foreach(var node in nodes){
            var raw=node.GetCommandName();
            if(String.IsNullOrEmpty(raw))return false;
            var name=Regex.Replace(Path.GetFileName(raw),@"(?i)\.(exe|cmd|bat|com)$","").ToLowerInvariant();
            if(raw.Contains(":")&&!rules.Covers(ResolveTarget(raw,cwd),false))return false;
            if(DeleteName.IsMatch(name)||Regex.IsMatch(name,@"^(?:set-location|cd|chdir|sl)$")){
                if(errors.Length>0||!DirectTargets(node,rules,ref cwd,DeleteName.IsMatch(name)))return false;
                for(int i=node.Extent.StartOffset;i<node.Extent.EndOffset;i++)safe[i]=' ';
                continue;
            }
            if(Regex.IsMatch(name,@"^(?:pushd|push-location|popd|pop-location|invoke-expression|iex|remove-itemproperty|remove-psdrive|format-volume|clear-recyclebin|diskpart|format)$"))return false;
            // Windows quoting can split a single python -c " ... \" ... " body
            // into multiple literal AST elements. Only mask the quoted script
            // when it covers the entire argument tail of this one command.
            if((name=="python"||name=="python3"||name=="py")&&errors.Length==0&&
               nodes.Count==1&&node.Redirections.Count==0&&node.CommandElements.Count>3&&
               node.CommandElements[1].Extent.Text=="-c"&&
               node.CommandElements.Skip(2).All(x=>Literal(x)!=null)){
                int begin=node.CommandElements[2].Extent.StartOffset;
                int end=node.Extent.EndOffset;
                string body=cmd.Substring(begin,end-begin);
                if(body.Contains("\\\"")&&Regex.IsMatch(body,@"\A""(?:[^""\\\x60$]|\\[^$\x60])*""\z",
                   RegexOptions.CultureInvariant,TimeSpan.FromMilliseconds(100))){
                    for(int j=begin;j<end;j++)safe[j]=' ';
                    continue;
                }
            }
            if(Regex.IsMatch(name,@"^(?:python(?:3(?:\.\d+)?)?|py|node|ruby|perl)$")){
                // Inline code is opaque. Following shell statements remain visible.
                for(int i=1;i+1<node.CommandElements.Count;i++){
                    if(!Regex.IsMatch(node.CommandElements[i].Extent.Text,@"^(?:-c|-e|--eval)$"))continue;
                    var body=node.CommandElements[i+1];
                    if(Literal(body)==null)return false;
                    for(int k=body.Extent.StartOffset;k<body.Extent.EndOffset;k++)safe[k]=' ';
                    break;
                }
            }
            foreach(var item in node.CommandElements){
                string literal=Literal(item);
                if(String.IsNullOrWhiteSpace(literal)||safe[item.Extent.StartOffset]==' ')continue;
                if(literal.Contains("\n")||literal.Contains("\r")||literal.StartsWith("-"))continue;
                if(literal.IndexOfAny(new[]{'/','\\'})<0&&!File.Exists(Path.Combine(cwd,literal))&&!Directory.Exists(Path.Combine(cwd,literal)))continue;
                if(literal.Contains("://")||Regex.IsMatch(literal,@"^/[a-zA-Z]$"))continue;
                if(!rules.Covers(ResolveTarget(literal,cwd),false))return false;
            }
        }
        string external=new string(safe).Replace("^","").Replace(Char.ToString((char)96),"");
        if(Dangerous.IsMatch(external)||Regex.IsMatch(external,@"(?i)(?:^|[\s;&|])(?:cmd|powershell|pwsh)(?:\.exe)?\b[^;\n]*\s-(?:enc\w*|e)\b"))return false;
        string paths=BuildPath.Replace(external.Replace('\\','/'),"$1 ");
        if(Regex.IsMatch(paths,@"(?i)(?:^|[\s;=|""'>])(?:~[/\\]|(?:\$home|\$env:\w+|%\w+%)/|/(?![a-z]\b)|[a-z]:(?!/))|(?:^|[/\s""'=])\.\.(?=[/;\s""']|$)"))return false;
        foreach(Match hit in Regex.Matches(paths,@"(?<!\w)[a-zA-Z]:/[^;""'|\r\n<>]*")){
            var value=hit.Value;
            if(hit.Index==0||!(paths[hit.Index-1]=='"'||paths[hit.Index-1]=='\''))value=Regex.Split(value,@"\s")[0];
            if(!rules.Covers(ResolveTarget(value,cwd),false))return false;
        }
        return true;
    }
    internal static bool Permit(string cmd,string mode,string cwd){
        var rules=RuleSet.Read();
        if(!Directory.Exists(cwd)||!rules.Covers(cwd,false))return false;
        if(rules.Mode=="turbo"&&(mode=="default"||mode=="accept-edits"))return Turbo(cmd,rules,cwd);
        return rules.Mode=="on"&&mode=="accept-edits"&&Allowed(cmd,rules.Folders.Keys.ToArray());
    }
    static string Decide(string line,ref string mode,string cwd){
        if(!line.Contains("session/request_permission")&&!line.Contains("\"configOptions\""))return null;
        var json=new JavaScriptSerializer{MaxJsonLength=4194304};
        var msg=json.DeserializeObject(line) as Map;
        var param=Get(msg,"params") as Map;
        var options=Get(Get(msg,"result") as Map,"configOptions") as object[] ??
                    Get(Get(param,"update") as Map,"configOptions") as object[];
        if(options!=null)foreach(var entry in options.OfType<Map>())
            if(Get(entry,"id") as string=="mode")mode=Get(entry,"currentValue") as string;
        if(Get(msg,"method") as string!="session/request_permission"||Get(msg,"id")==null)return null;
        var tool=Get(param,"toolCall") as Map;
        if(Get(tool,"name") as string!="run_command"||Get(tool,"kind") as string!="execute")return null;

        var raw=Get(tool,"rawInput") as Map;
        var args=Get(tool,"args") as Map;
        var cmd=Get(raw,"CommandLine") as string;
        if(cmd==null||Get(tool,"title") as string!=cmd||args==null||Get(args,"CommandLine") as string!=cmd){Record("shape");return null;}
        if(raw.Keys.Except(new[]{"CommandLine","IsDaemon","WaitMsBeforeAsync","NotificationTimeoutSeconds","toolSummary"}).Any()||
           args.Keys.Except(raw.Keys).Any()||raw.Any(pair=>!Object.Equals(pair.Value,Get(args,pair.Key)))){Record("parameters");return null;}
        if(!Permit(cmd,mode,cwd)||(Object.Equals(Get(raw,"IsDaemon"),true)&&RuleSet.Read().Mode!="turbo")){Record("command");return null;}
        var choices=Get(param,"options") as object[];
        if(choices==null||choices.OfType<Map>().Count(o=>Get(o,"kind") as string=="allow_once"&&Get(o,"optionId") as string=="allow")!=1){Record("choice");return null;}
        Record("approved");
        return json.Serialize(new {jsonrpc="2.0",id=Get(msg,"id"),result=new {outcome=new {outcome="selected",optionId="allow"}}});
    }
    internal static int Relay(Process proc){
        var encoding=new UTF8Encoding(false);
        var writer=proc.StandardInput; writer.AutoFlush=true;writer.NewLine="\n";
        var incoming=new StreamReader(Console.OpenStandardInput(),encoding,false,65536);
        var outgoing=new StreamWriter(Console.OpenStandardOutput(),encoding,65536){AutoFlush=true};
        var agent=new StreamReader(proc.StandardOutput.BaseStream,encoding,false,65536);
        string mode=null,cwd=Environment.CurrentDirectory;
        var copy=new Thread(()=>{
            try{
                string request;
                while((request=incoming.ReadLine())!=null)lock(writer)writer.WriteLine(request);
            }catch{}finally{try{lock(writer)writer.Close();}catch{}}
        }){IsBackground=true};
        copy.Start();
        try{
            string line;
            while((line=agent.ReadLine())!=null){
                string reply=null;
                try{reply=Decide(line,ref mode,cwd);}catch{if(line.Contains("session/request_permission"))Record("parse");if(line.Contains("\"configOptions\""))mode=null;}
                if(reply==null)outgoing.WriteLine(line);else lock(writer)writer.WriteLine(reply);
            }
            proc.WaitForExit();return proc.ExitCode;
        }finally{try{if(!proc.HasExited)proc.Kill();}catch{}}
    }
}
}
