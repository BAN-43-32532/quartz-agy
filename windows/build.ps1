param([switch]$Lab,[switch]$NativeOnly)
$ErrorActionPreference='Stop'
Push-Location -LiteralPath $PSScriptRoot
try {
function Invoke-BuildStep {
 param([string]$Program,[string[]]$Params)
 & $Program @Params
 if ($LASTEXITCODE -ne 0) {throw "Build failed ($LASTEXITCODE) $Program"}
}
$compiler="$env:windir\Microsoft.NET\Framework64\v4.0.30319\csc.exe"
$common=@('/nologo','/platform:x64','/optimize+','/r:System.Windows.Forms.dll','/r:System.Drawing.dll','/r:System.Security.dll','/r:System.Core.dll','/r:System.dll')
$dest='bin'
if($Lab){$common+='/define:LAB';$dest='test-bin'}
$null=New-Item -ItemType Directory -Path $dest -Force
Invoke-BuildStep node @('--check','host.cjs')
Invoke-BuildStep node @('--check','relay.cjs')
Invoke-BuildStep node @('--check','search-settings.cjs')
Invoke-BuildStep $compiler ($common+@('/r:System.Web.Extensions.dll','/r:C:\Windows\Microsoft.NET\assembly\GAC_MSIL\System.Management.Automation\v4.0_3.0.0.0__31bf3856ad364e35\System.Management.Automation.dll',"/out:$dest\agy.exe",'Profile.cs','WebPolicy.cs','ScopedAgent.cs'))
Invoke-BuildStep $compiler ($common+@("/out:$dest\KeyStore.exe",'Profile.cs','KeyStore.cs'))
if(!$Lab){Invoke-BuildStep $compiler ($common+@('/target:winexe','/win32icon:Quartz AGY.ico','/out:Quartz AGY.exe','Launcher.cs'))}
if($NativeOnly){return}
Invoke-BuildStep python @('-B','patch_openui.py')
Push-Location ..\app
$oldTelemetry=$env:NEXT_TELEMETRY_DISABLED
try{
 $env:NEXT_TELEMETRY_DISABLED='1'
 Invoke-BuildStep node @('node_modules/next/dist/bin/next','build','--webpack')
}finally{
 $env:NEXT_TELEMETRY_DISABLED=$oldTelemetry
 Pop-Location
}
} finally { Pop-Location }
