# dotfiles

Personal macOS configuration, tracked as a bare Git repo in `~/.files` with
`$HOME` as its work tree. `.zshenv` sets `ZDOTDIR` to `~/.config/zsh`.

## Set up a Mac

Install Apple Command Line Tools (`xcode-select --install`) and
[Homebrew](https://brew.sh/) first. Wait for Command Line Tools to finish.
The setup checks both prerequisites before installing anything.

Check out the dotfiles:

```sh
curl -fsSL https://raw.githubusercontent.com/blacksails/dotfiles/HEAD/scripts/install.sh | bash
```

The first checkout moves conflicting files or symlinks into a unique directory
under `~/.dotfiles-backup/`. Existing checkouts fetch and fast-forward only;
local edits and divergent history are not discarded, and update failures stop
the script instead of reporting success. Backups are ignored by Git.

Install the machine setup explicitly:

```sh
~/scripts/main.sh
exec zsh
```

- `Brewfile` is the complete app, font, and command-line package list. Setup
  uses `brew bundle install --no-upgrade`, not a blanket `brew upgrade`. Brew
  may still update a dependency when a new installation requires it.
- `.tool-versions` pins Go, Node.js, Temurin Java, and Python. Missing asdf
  plugins and pinned versions are installed automatically. Old versions stay.
- Python is built by asdf; its build dependencies are listed in `Brewfile`.
- Pi is installed with its official installer if it is missing. Existing Pi
  installations are left alone; update deliberately with `pi update`.
- Zinit installs the shell plugins, Starship, Zoxide, and go-fly on first shell
  start. Neovim installs lazy.nvim and its configured plugins on first launch.

This setup does not configure macOS defaults or uninstall existing apps.
Rex replaces Kitty, and AeroSpace is no longer managed.

## Pi and work

Pi belongs to the normal machine setup. Its config lives in
`~/.config/pi/agent`; configured Pi packages install when Pi starts.

The saved model defaults and `@work/pi-work-litellm` package are personal
preferences for using work. They are preserved, but require your work access
to use that provider. On a personal machine, use `/login` and `/model` to choose
a provider you can access. The setup does not install company tooling or
authenticate on your behalf. `workshell` is loaded only when available;
work manages tools such as `kubectl` separately.

MCP server definitions live only in `~/.config/mcp/mcp.json`. Setup does not
create harness-specific links. Credentials, OAuth state, and session data are
ignored; the definitions contain only references to secrets stored elsewhere.

## Day to day

```sh
dotf status
dotf add .config/example/config.toml
dotf commit
```

`dotf` is defined in `.config/zsh/conf.d/dotfiles.zsh`. New files are hidden
until explicitly added. To inspect untracked files in a particular directory:

```sh
dotf status -uall -- .config/nvim
```

Never run `dotf add -A` without explicit paths, or `dotf clean`: the work tree
is all of `$HOME`. Ignore rules do not protect files already tracked or
secrets pasted into a tracked config.

## Check setup scripts

```sh
python3 ~/scripts/test_setup.py
```

The tests use temporary repositories and fake package commands. They do not
install apps or contact package registries.
