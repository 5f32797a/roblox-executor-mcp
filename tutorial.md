# setup tutorial

how to get the roblox mcp server running and talking to your executor, on whatever machine you've got. termux/android, macos, windows, linux.

the short version: install node 22+, point your MCP client at `npx -y roblox-mcp-server`, then load the connector inside roblox with one loadstring. that's it. the rest of this doc is the per-platform detail and the cross-device stuff.

- [the two pieces](#the-two-pieces)
- [termux (android)](#termux-android)
- [macos](#macos)
- [windows](#windows)
- [linux](#linux)
- [load the connector in roblox](#load-the-connector-in-roblox)
- [the cli](#the-cli)
- [running the AI on a different device](#running-the-ai-on-a-different-device)
- [troubleshooting](#troubleshooting)

---

## the two pieces

there's a server and a connector.

- the **server** is this npm package (`roblox-mcp-server`). it runs on your computer (or phone), serves the dashboard + http api on port **16384**, and exposes the MCP tools your AI client calls. your MCP client (Claude, Cursor, etc) boots it with `npx -y roblox-mcp-server`.
- the **connector** is a luau script you run inside roblox with your executor. it dials back to the server, decompiles the game's scripts, and does whatever the AI asks. you don't copy it by hand, the server serves it at `/script.luau` and `roblox loader` prints the one-liner that fetches it.

server first, connector second. node 22+ on the server side is the only hard requirement.

---

## termux (android)

bare termux is flaky for node native modules (musl/glibc mismatches). so we run node inside a **proot-distro ubuntu** rootfs. that gives you a real glibc userland and `node-gyp` works.

get **Termux + the Termux:API app from F-Droid**, not Google Play. the play store builds are abandoned and `termux-api` won't work with them.

### in the bare termux shell

```bash
# update + the three packages we need
pkg update -y && pkg upgrade -y
pkg install -y proot-distro termux-api tmux

# wake lock so android doesnt freeze the cpu with the screen off
# release later with termux-wake-unlock
termux-wake-lock

# install the ubuntu rootfs (~200mb first run)
proot-distro install ubuntu

# start a tmux session BEFORE entering the proot so the server
# survives swiping termux away. detach with ctrl+b then d
tmux new -s mcp

# from inside tmux, log into ubuntu
proot-distro login ubuntu
```

also set termux's battery usage to "Unrestricted" in android settings. on android 12+ the phantom process killer can still nuke tmux, see troubleshooting if your session keeps dying.

### inside the ubuntu proot (prompt is `root@localhost`)

```bash
# prereqs for the nodesource script. no sudo, youre already root in here
apt-get update
apt-get install -y ca-certificates curl gnupg

# node 22 repo. arm64 works, 32-bit armhf does NOT
curl -fsSL https://deb.nodesource.com/setup_22.x | bash -

# node + a compiler toolchain for native modules (the whole reason for the proot)
apt-get install -y nodejs build-essential python3

# check
node --version && npm --version

# run the server
npx -y roblox-mcp-server
```

leave it running in the foreground inside tmux. dashboard is now at `http://localhost:16384` on the phone.

### reattach later

after you close and reopen termux:

```bash
tmux ls
tmux attach -t mcp
```

the server keeps running while detached as long as the wake lock holds.

### find the phone's LAN ip

if roblox is on the same phone, the connector just uses `localhost:16384`. if it's on another device on the same wifi, you need the phone's ip:

```bash
ip addr show wlan0 | grep "inet "
# if ip is missing: pkg install iproute2
```

the `inet 192.168.x.x` line is your address.

---

## macos

### install node 22+

homebrew is the easy path (no sudo, painless upgrades):

```bash
brew install node          # current default (node 26 line as of 2026, non-LTS but fine)
brew install node@24       # active LTS, recommended stable pin
# node@24 is keg-only. if `node` isnt found after:
brew link --overwrite --force node@24
```

or the official `.pkg` from [nodejs.org](https://nodejs.org) (download the LTS, double-click). either way you get `npx`.

```bash
# verify
node -v        # must be >=22
npx -v
which npx       # note this path, you may need it below
```

### point your MCP client at it

for Claude Desktop the config lives at:

```
~/Library/Application Support/Claude/claude_desktop_config.json
```

```json
{
  "mcpServers": {
    "roblox": {
      "command": "npx",
      "args": ["-y", "roblox-mcp-server"]
    }
  }
}
```

on mac/linux you call `npx` directly, no `.cmd` wrapper. if Claude can't find npx (GUI apps don't always inherit your shell PATH), put the absolute path from `which npx` as `"command"`.

for other clients (Cursor, Windsurf, VS Code, Zed, Cline, Roo, Continue) see the per-client guide in the repo root, e.g. [CLAUDE_MCP.md](./CLAUDE_MCP.md), [CURSOR_MCP.md](./CURSOR_MCP.md). all of them use `npx -y roblox-mcp-server`.

### clipboard + LAN ip

`pbcopy` is native, so `roblox loader -c` just works. for cross-device:

```bash
ipconfig getifaddr en0 || ipconfig getifaddr en1   # en0 = wifi on apple silicon
```

---

## windows

### install node 22+

```powershell
winget install -e --id OpenJS.NodeJS.LTS     # current LTS (v24 line as of 2026)
# or pin the 22 line:
winget install -e --id OpenJS.NodeJS.22
```

close and reopen the terminal so PATH refreshes, then in a **new** window:

```powershell
node --version
npm --version
```

GUI fallback: grab the x64 `.msi` from [nodejs.org/en/download](https://nodejs.org/en/download).

### the npx ENOENT gotcha (read this)

on windows, MCP clients that spawn `npx` directly fail with `spawn npx ENOENT`, because npx is really `npx.cmd` and `child_process.spawn` can't exec a `.cmd` without a shell. the fix that actually works is the `cmd /c` wrapper:

```json
{
  "mcpServers": {
    "roblox": {
      "command": "cmd",
      "args": ["/c", "npx", "-y", "roblox-mcp-server"]
    }
  }
}
```

config file is at `%APPDATA%\Claude\claude_desktop_config.json`. open it with:

```powershell
notepad $env:APPDATA\Claude\claude_desktop_config.json
```

fully quit and reopen Claude after editing. if `cmd /c` still fails it's a PATH issue, use the absolute path from `where npx`.

### clipboard, LAN ip, firewall

`clip` is built in, so `roblox loader -c` works. cross-device:

```powershell
ipconfig | findstr /i "IPv4"
```

the **first time** node listens on the port, windows defender pops a security alert. check **Private networks** and allow. if you miss it, re-add in an elevated powershell:

```powershell
New-NetFirewallRule -DisplayName "Node MCP" -Direction Inbound -Program "C:\Program Files\nodejs\node.exe" -Action Allow -Profile Private
```

---

## linux

### install node 22+

debian/ubuntu via nodesource (npm + npx bundled, don't `apt install npm` separately):

```bash
curl -fsSL https://deb.nodesource.com/setup_24.x | sudo -E bash -   # 24 = current LTS, or setup_22.x
sudo apt-get install -y nodejs
```

arch (npm is a separate package here):

```bash
sudo pacman -S nodejs npm
```

no-sudo option, nvm, any distro:

```bash
curl -o- https://raw.githubusercontent.com/nvm-sh/nvm/v0.40.5/install.sh | bash
source ~/.bashrc
nvm install 24
nvm alias default 24
```

```bash
# verify (mcp needs node 20+, 18 is EOL)
node -v
npx -v
```

### config + clipboard + ip

if you're on **Claude Code**, just let it write the config:

```bash
claude mcp add roblox -- npx -y roblox-mcp-server
```

manual config for Claude Code lives at `~/.claude.json`. (the `~/.config/Claude/claude_desktop_config.json` path is Claude *Desktop*, which has no official linux build.)

clipboard tools the cli tries, in order: `wl-copy` (wayland) → `xclip` → `xsel` (x11). install whichever matches your session:

```bash
echo $XDG_SESSION_TYPE                       # wayland or x11
sudo apt install -y wl-clipboard xclip xsel  # debian/ubuntu
sudo pacman -S wl-clipboard xclip xsel       # arch
```

LAN ip:

```bash
ip -4 addr show scope global     # routable ipv4s only
hostname -I | awk '{print $1}'   # quick, but may include vpn/docker addrs
```

---

## load the connector in roblox

server's running. now hook roblox to it.

ask the cli for the loadstring:

```bash
roblox loader
```

it prints:

```lua
local bridgeUrl = getgenv().BridgeURL or "localhost:16384"
loadstring(game:HttpGet("http://" .. bridgeUrl .. "/script.luau"))()
```

paste that into your executor and run it. `roblox loader -c` copies it straight to the clipboard. that's the whole connector step, it fetches the connector from the server you're pointed at, so it always matches the running version.

confirm it connected:

```bash
roblox status
roblox clients
```

you should see your game session listed. on first connect the connector decompiles the game's scripts and uploads them to the server (watch the dashboard), so `grep` and friends work without re-hitting the client.

---

## the cli

the package ships two bins. `roblox-mcp` is the MCP server your AI client launches. `roblox` is a standalone cli that talks to the same http api the dashboard uses, handy for driving the executor yourself.

```
roblox status            server role, uptime, connected clients
roblox clients           list connected game clients
roblox use <clientId>    set the active client
roblox exec '<lua>'      run lua, fire and forget   (-F file to load from disk)
roblox eval '<lua>'      run lua and print what it returns
roblox run <file> [-w]   run a file; -w re-runs on every save (hot reload)
roblox watch '<lua>'     re-run an eval on a loop, reprint each tick (-n 1s)
roblox grep <pattern>    search decompiled scripts
roblox logs [-f]         console output (-f tails live)
roblox spy [-f]          remote spy logs (-f tails live)
roblox tree <path>       descendants tree under an instance
roblox info              game place/job info
roblox loader [-c]       print the connector loadstring (-c copies)
roblox repl              interactive luau prompt
```

`--json` flips any command to machine output (streams emit one object per line, pipe into `jq`). data goes to stdout, status/errors to stderr, so pipes stay clean. point it at a non-default server with `--baseurl <url>` or `$ROBLOX_MCP_URL`.

hot reload example, edit `fly.lua` and it re-runs on save, tearing down the previous run first:

```bash
roblox run fly.lua -w
```

inside the file you get a `STATE` table that survives reloads and a `STATE.onCleanup(fn)` to register teardown (disconnect events, destroy guis) so saves don't stack connections.

---

## running the AI on a different device

common setup: roblox + executor on android (Delta), the AI on a laptop. or the reverse. two ways to bridge them.

### same wifi: just use the host's LAN ip (do this if you can)

no tunnel needed and it's strictly better, lower latency, native `ws://`, no third party. find the server machine's LAN ip (`ip addr` / `ipconfig` / `ip addr show wlan0`), say `192.168.1.20`, then:

connector loadstring (ask the cli, it bakes the ip in):

```bash
ROBLOX_MCP_URL=http://192.168.1.20:16384 roblox loader
```

prints:

```lua
getgenv().BridgeURL = "192.168.1.20:16384"
local bridgeUrl = getgenv().BridgeURL
loadstring(game:HttpGet("http://" .. bridgeUrl .. "/script.luau"))()
```

and your cli calls point at the same place: `ROBLOX_MCP_URL=http://192.168.1.20:16384 roblox status`.

make sure the server binds `0.0.0.0:16384` and the host firewall allows the port (see the windows firewall note above).

### different networks: tunnel, with a caveat

the connector is hardcoded to speak plain **`http://` and `ws://`** against a bare `host:port`. it does not do https/wss. that matters for tunnels:

- a **cloudflared quick tunnel** (`cloudflared tunnel --url http://localhost:16384`) gives you an `https://<random>.trycloudflare.com` url, https/443 only, no port. the connector's `ws://` channel won't upgrade over that, so it falls back to slow http polling at best. to use trycloudflare properly you'd have to patch `connector.luau` to honor a secure flag (`https://` + `wss://`). not worth it for most people.
- the no-patch path is a tunnel that hands you a real **`host:port`** over plain tcp. **ngrok tcp** does this (`ngrok tcp 16384`), but heads up: ngrok tcp needs an authtoken *and* a payment method on file even on the free tier. then `getgenv().BridgeURL = "0.tcp.ngrok.io:NNNNN"` drops straight in, no connector edits.
- **localhost.run** is http/https only, same https caveat as cloudflared, no raw tcp despite what some guides claim.

honestly, if you can get both devices on the same wifi, do the LAN ip thing and skip all of this. tunnels are for when the client is on cellular or you're stuck behind CGNAT.

for the relay details (running the server on one box and `--baseurl`-pointing a second instance at it) see [docs/advanced.md](./docs/advanced.md).

---

## troubleshooting

**`roblox status` says not reachable (exit code 2)** the server isn't running or you're pointed at the wrong address. start it (`npx -y roblox-mcp-server`) and check `$ROBLOX_MCP_URL` / `--baseurl`.

**MCP client shows the server but no tools / `spawn npx ENOENT` on windows** you're hitting the windows npx thing. use the `cmd /c` wrapper from the windows section.

**no game client listed** the connector didn't connect. re-run the loadstring in your executor, and if it's cross-device double check the ip/port and that the firewall lets the port through. `http://<server>:16384` should load the dashboard from the roblox device's browser.

**tmux session keeps dying on android 12+** phantom process killer. with adb:

```bash
adb shell "/system/bin/device_config put activity_manager max_phantom_processes 2147483647"
```

**decompile-heavy stuff crashes the executor** big whole-file decompiles can take the client down. prefer the server-side `roblox grep` (searches already-cached sources) over forcing a fresh client decompile.

**clipboard `-c` says no tool found** install one for your platform: mac has `pbcopy` built in, windows has `clip`, linux needs `wl-clipboard` (wayland) or `xclip`/`xsel` (x11), termux needs `termux-api`.
