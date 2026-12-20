# Quartz AGY

Quartz AGY is a Windows client for the Antigravity CLI. Open a local browser tab, resume an AGY conversation from your workspace, and send requests through a Gemini-compatible gateway.

- **Conversations** — Keep separate drafts, attachments and reading positions for each chat. Jump between questions using the dots beside the scrollbar.
- **Long sessions** — The page renders a window of recent or visible turns. Tables wrap long text, and metric cards use one row per item.
- **While a task runs** — Inspect background tasks, see retry status and edit queued messages before they send.
- **Web search** — Select a search model and thinking level independently of the chat model. Settings are saved per provider URL.

## Build and launch

You need Windows x64, Windows PowerShell 5.1, .NET Framework 4.8, Python 3, Node.js 24 with npm, and the Antigravity CLI. The launcher expects Node at `C:\Program Files\nodejs\node.exe` and AGY at `%LOCALAPPDATA%\agy\bin\agy.exe`.

Run these commands in PowerShell from the repository root.

```powershell
npm.cmd ci --prefix app --ignore-scripts --no-audit --no-fund
.\windows\build.ps1
$check = Start-Process -FilePath '.\windows\Quartz AGY.exe' -ArgumentList '--check' -Wait -PassThru
if ($check.ExitCode -ne 0) { throw "Startup check failed ($($check.ExitCode))" }
& '.\windows\Quartz AGY.exe'
```

Keep the executable in the `windows` directory. You can create a desktop shortcut. The launcher starts a loopback server and opens a browser tab. Closing all connected tabs stops the server and any active work after a short delay.

## Connect a provider

1. Open the key icon at the bottom of the sidebar. Enter your provider’s HTTPS base URL and API key. The gateway must support Gemini native requests under `/v1beta/models` with the `x-goog-api-key` header.
2. Choose a workspace. Start a new chat or select **Import session from current workspace** and then **Resume**. Resuming an existing session shares its history with AGY.
3. Choose a chat model available to your account. The initial model is Gemini 4 Neon. Provider access and usage charges depend on your account.
4. Under **Web search**, select a preset, enter a custom model ID or choose **AGY default** to leave the original search request intact. Save to apply the change on the next search in all chats using this provider.

| Search preset | Model ID |
| --- | --- |
| Gemini 4 Hydrogen | `gemini-4-hydrogen` |
| Gemini 4 Neon | `gemini-4-neon` |
| Gemini Helium | `gemini-helium` |

AIHub starts with Hydrogen Low. Other providers start with **AGY default**. Available models, supported thinking levels and search grounding vary by provider. **Model default** leaves the thinking level unspecified.

## Permissions and local data

**Manual** is the initial command policy. **Auto** requires Accept edits. **Turbo** can approve commands inside folders you add. Enable direct deletions separately for each folder. Scripts and build tools can still modify or delete files. Use automatic approvals only in trusted workspaces.

Windows encrypts the saved API key for the current user. The app keeps one active URL and key pair under `%LOCALAPPDATA%\AgyDesk\QuartzWeb` and can reuse a legacy profile in `%LOCALAPPDATA%\AgyDesk\quartz.dat`. Changing the provider requires a new key. Finish active tasks before switching. Future requests may send conversation history, attachments and tool results to the selected provider.

The relay uses the configured gateway and blocks direct Google endpoints. Child tools have a proxy exception for `api.github.com`. External tools, scripts and MCP servers can have their own network access.

The client stores settings and local conversation data on this PC. AGY settings use a separate `quartz-web` directory under the active AGY data folder. Drafts, unsent attachments and reading positions last for the current tab and clear on reload.

## Development

```powershell
npm.cmd --prefix app test
node --test windows/search-settings.test.cjs
```

The build patches the installed OpenUI package before running Next.js. Use the locked dependencies and rebuild with `.\windows\build.ps1`. Close the local server before rebuilding its active files.

## Credits and license

Based on [Quartz Desktop](https://github.com/danielwijaya93/quartz-desktop) by **Daniel Wijaya**, starting from [commit dd39e64](https://github.com/danielwijaya93/quartz-desktop/commit/dd39e6485d38a8bf8a5b00fe97c968aa31835d0e). Thanks to Daniel for the ACP workbench, session handling and OpenUI integration.

The conversation view adapts [OpenUI](https://github.com/thesysdev/openui) by **Thesys**. This independent Windows adaptation is distributed under the [MIT license](LICENSE). The [OpenUI license](OPENUI-LICENSE) is included.
