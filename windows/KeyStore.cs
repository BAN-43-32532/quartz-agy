using System;
using System.IO;
using System.Text;
using System.Linq;
namespace AgyDesk {
static class KeyStore {
    static int Main(string[] args) {
        try {
            if(args.Length==1 && args[0]=="--status"){
                string address;
                Profile.Current(out address);
                Console.Write(address);
                return 0;
            }
            if(args.Length!=0)return 2;
            Console.InputEncoding=new UTF8Encoding(false);
            var url=Profile.Provider(Console.In.ReadLine());
            var key=Console.In.ReadToEnd().Trim();
            if(key.Length<8 || key.Length>4096 || key.Any(c=>c<33||c>126))return 3;
            Profile.Config=Profile.CurrentFile;
            Profile.Save(url,key);
            return 0;
        }catch{return 4;}
    }
}
}
