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

## Pi and private local configuration

Pi belongs to the normal machine setup. Portable UI defaults are tracked in
`.config/pi/agent/settings.example.json`. Setup copies that template only when
there is no live settings file; it never replaces existing private settings.
The editor helper is found through Pi's `bin` directory on `PATH`.

These live files are local-only and ignored by Git:

- `~/.config/pi/agent/settings.json`: provider, model, and package choices.
- `~/.config/pi/agent/models.json`: custom model/provider endpoints.
- `~/.config/pi/agent/model-provider-filter.json`: private model filters.
- `~/.config/mcp/mcp.json`: actual server definitions and account identifiers.

Private work integration lives under `~/.config/private/` (also ignored):

- `git/config` supplies client-specific rules through Git's optional include.
- `shell.zsh` is loaded by the ignored `~/.config/zsh/secrets.d/work.zsh`.
- `nvim.lua` is loaded by the ignored Neovim plugin spec
  `~/.config/nvim/lua/plugins/zz_local.lua`.

A fresh checkout works without these private files. Keep their backups in
approved private storage, not this repository. Git identity and email can
remain in the portable Git config.

MCP uses the XDG file above. `mcp.example.json` demonstrates the shape with a
placeholder service and an environment-variable reference; it is not a live
account configuration. Setup creates no MCP links. Credentials, OAuth state,
and session data are never intended to be tracked.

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
