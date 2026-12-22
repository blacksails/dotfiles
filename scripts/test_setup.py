#!/usr/bin/env python3
"""Isolated setup checks: local Git repositories and fake package commands only."""
import json
import os
from pathlib import Path
import shutil
import subprocess
import sys
import tempfile
import unittest

ROOT = Path(__file__).resolve().parent.parent
DRIVER = r'''
import json, os, sys
from pathlib import Path
name = Path(sys.argv[0]).name
args = sys.argv[1:]
with open(os.environ['CALLS'], 'a') as log:
    log.write(json.dumps([name, args]) + '\n')
if name == 'uname':
    print(os.environ.get('FAKE_OS', 'Darwin'))
elif name == 'xcode-select':
    sys.exit(int(os.environ.get('XCODE_STATUS', '0')))
elif name == 'brew':
    sys.exit(int(os.environ.get('BREW_STATUS', '0')))
elif name == 'asdf':
    state = Path(os.environ['PLUGINS'])
    plugins = state.read_text().splitlines() if state.exists() else []
    if args == ['plugin', 'list']:
        print('\n'.join(plugins) or 'No plugins installed')
    elif args[:2] == ['plugin', 'add']:
        assert args[2] not in plugins
        state.write_text('\n'.join(plugins + [args[2]]) + '\n')
    elif args[0] == 'install':
        assert args[1] in plugins
        sys.exit(int(os.environ.get('ASDF_STATUS', '0')))
    else:
        raise AssertionError(args)
elif name == 'curl':
    status = int(os.environ.get('CURL_STATUS', '0'))
    if status:
        sys.exit(status)
    output = Path(args[args.index('-o') + 1])
    output.write_text('#!/bin/sh\nset -e\nmkdir -p "$PI_CODING_AGENT_DIR/bin"\n'
                      'cp "$FAKE_PI_DRIVER" "$PI_CODING_AGENT_DIR/bin/pi"\n'
                      'chmod +x "$PI_CODING_AGENT_DIR/bin/pi"\n')
elif name == 'pi':
    assert args == ['--version']
    assert (Path.cwd() / '.tool-versions').is_file(), 'Pi must use the setup runtime pins'
    print('fixture-pi')
else:
    raise AssertionError(name)
'''


class SetupTests(unittest.TestCase):
    def setUp(self):
        self.temp = tempfile.TemporaryDirectory(prefix='dotfiles-setup-test-')
        self.addCleanup(self.temp.cleanup)
        self.root = Path(self.temp.name)
        self.home = self.root / 'home'
        self.home.mkdir()
        self.repo = self.root / 'repo'
        self.repo.mkdir()
        self.bin = self.root / 'bin'
        self.bin.mkdir()
        self.calls = self.root / 'calls.jsonl'
        self.env = {k: v for k, v in os.environ.items()
                    if not k.startswith(('GIT_', 'ASDF_', 'XDG_', 'PI_'))}
        self.env.update(HOME=str(self.home), PATH=f'{self.bin}:/usr/bin:/bin',
                        GIT_CONFIG_GLOBAL=os.devnull, GIT_CONFIG_NOSYSTEM='1',
                        DOTFILES_REPO=str(self.repo), CALLS=str(self.calls),
                        PLUGINS=str(self.root / 'plugins'),
                        FAKE_PI_DRIVER=str(self.bin / 'driver'))
        driver = self.bin / 'driver'
        driver.write_text(f'#!{sys.executable}\n' + DRIVER)
        driver.chmod(0o755)
        for name in ['uname', 'xcode-select', 'brew', 'asdf', 'curl']:
            (self.bin / name).symlink_to(driver)
        self.git('init', '-q', '-b', 'main')
        self.git('config', 'user.name', 'Fixture')
        self.git('config', 'user.email', 'fixture@example.invalid')

    def git(self, *args):
        return subprocess.run(['git', '-C', str(self.repo), *args], env=self.env,
                              check=True, capture_output=True, text=True).stdout

    def commit_file(self, path, content):
        target = self.repo / path
        target.parent.mkdir(parents=True, exist_ok=True)
        target.write_text(content)
        self.git('add', '--', path)
        self.git('commit', '-qm', 'fixture change')

    def install(self):
        return subprocess.run(['bash', str(ROOT / 'scripts/install.sh')], env=self.env,
                              capture_output=True, text=True)

    def setup_machine(self, **overrides):
        fixture = self.root / 'setup'
        if not fixture.exists():
            shutil.copytree(ROOT / 'scripts', fixture / 'scripts')
            for file in ['Brewfile', '.tool-versions']:
                shutil.copy2(ROOT / file, fixture / file)
            template = Path('.config/pi/agent/settings.example.json')
            (fixture / template).parent.mkdir(parents=True)
            shutil.copy2(ROOT / template, fixture / template)
        return subprocess.run(['bash', str(fixture / 'scripts/main.sh')], cwd=self.root,
                              env={**self.env, **overrides}, capture_output=True, text=True)

    def commands(self, name):
        records = self.calls.read_text().splitlines() if self.calls.exists() else []
        return [args for command, args in map(json.loads, records) if command == name]

    def assert_ok(self, result):
        self.assertEqual(result.returncode, 0, result.stdout + result.stderr)

    def test_first_checkout_preserves_files_symlinks_and_blocking_parents(self):
        for path in ['.config/file with spaces', '.linked/file', '.blocked/file', '.broken']:
            self.commit_file(path, 'repository\n')
        (self.home / '.config').mkdir()
        (self.home / '.config/file with spaces').write_text('local\n')
        outside = self.root / 'outside'
        outside.mkdir()
        (outside / 'file').write_text('outside\n')
        (self.home / '.linked').symlink_to(outside, target_is_directory=True)
        (self.home / '.blocked').write_text('parent\n')
        (self.home / '.broken').symlink_to(self.root / 'missing')
        previous = self.home / '.dotfiles-backup/previous'
        previous.mkdir(parents=True)
        (previous / 'keep').write_text('older backup\n')
        self.assert_ok(self.install())
        backups = list((self.home / '.dotfiles-backup').glob('checkout.*'))
        self.assertEqual(len(backups), 1)
        backup = backups[0]
        self.assertEqual((backup / '.config/file with spaces').read_text(), 'local\n')
        self.assertEqual((backup / '.blocked').read_text(), 'parent\n')
        self.assertTrue((backup / '.linked').is_symlink())
        self.assertTrue((backup / '.broken').is_symlink())
        self.assertEqual((outside / 'file').read_text(), 'outside\n')
        self.assertEqual((previous / 'keep').read_text(), 'older backup\n')
        for path in ['.config/file with spaces', '.linked/file', '.blocked/file', '.broken']:
            self.assertEqual((self.home / path).read_text(), 'repository\n')

    def test_repeat_checkout_and_fast_forward(self):
        self.commit_file('.sample', 'one\n')
        self.assert_ok(self.install())
        self.assert_ok(self.install())
        self.commit_file('.sample', 'two\n')
        self.assert_ok(self.install())
        self.assertEqual((self.home / '.sample').read_text(), 'two\n')
        self.assertFalse((self.home / '.dotfiles-backup').exists())

    def test_local_edit_blocks_update_without_false_success(self):
        self.commit_file('.sample', 'one\n')
        self.assert_ok(self.install())
        (self.home / '.sample').write_text('local edit\n')
        self.commit_file('.sample', 'two\n')
        result = self.install()
        self.assertNotEqual(result.returncode, 0)
        self.assertNotIn('Dotfiles ready', result.stdout)
        self.assertEqual((self.home / '.sample').read_text(), 'local edit\n')

    def test_untracked_file_blocks_update_without_overwrite(self):
        self.commit_file('.sample', 'one\n')
        self.assert_ok(self.install())
        (self.home / '.new').write_text('local\n')
        self.commit_file('.new', 'remote\n')
        result = self.install()
        self.assertNotEqual(result.returncode, 0)
        self.assertNotIn('Dotfiles ready', result.stdout)
        self.assertEqual((self.home / '.new').read_text(), 'local\n')

    def test_fetch_failure_stops_checkout(self):
        self.commit_file('.sample', 'one\n')
        self.assert_ok(self.install())
        subprocess.run(['git', '--git-dir=' + str(self.home / '.files'), 'remote',
                        'set-url', 'origin', str(self.root / 'missing')], check=True, env=self.env)
        result = self.install()
        self.assertNotEqual(result.returncode, 0)
        self.assertNotIn('Dotfiles ready', result.stdout)
        self.assertEqual((self.home / '.sample').read_text(), 'one\n')

    def test_setup_installs_four_runtimes_and_does_not_upgrade_brew(self):
        (self.bin / 'pi').symlink_to(self.bin / 'driver')
        options = {'XDG_CONFIG_HOME': str(self.home / 'config with spaces'),
                   'XDG_DATA_HOME': str(self.home / 'runtime data')}
        self.assert_ok(self.setup_machine(**options))
        self.assert_ok(self.setup_machine(**options))
        expected = [line.split() for line in (ROOT / '.tool-versions').read_text().splitlines()]
        installs = [args[1:] for args in self.commands('asdf') if args[0] == 'install']
        self.assertEqual(installs, expected * 2)
        adds = [args[2] for args in self.commands('asdf') if args[:2] == ['plugin', 'add']]
        self.assertCountEqual(adds, ['golang', 'nodejs', 'java', 'python'])
        for args in self.commands('brew'):
            self.assertEqual(args[:3], ['bundle', 'install', '--no-upgrade'])
        self.assertFalse(self.commands('curl'))

    def test_missing_command_line_tools_stop_before_packages(self):
        result = self.setup_machine(XCODE_STATUS='1')
        self.assertNotEqual(result.returncode, 0)
        self.assertIn('xcode-select --install', result.stderr)
        self.assertFalse(self.commands('brew'))
        self.assertFalse(self.commands('asdf'))

    def test_unsupported_os_stops_before_packages(self):
        result = self.setup_machine(FAKE_OS='Linux')
        self.assertNotEqual(result.returncode, 0)
        self.assertFalse(self.commands('brew'))

    def test_missing_homebrew_stops_with_install_instructions(self):
        bash_env = self.root / 'bash-env'
        bash_env.write_text('command() {\n'
                            '  if [[ $1 == -v && $2 == brew ]]; then return 1; fi\n'
                            '  builtin command "$@"\n}\n')
        result = self.setup_machine(BASH_ENV=str(bash_env))
        self.assertNotEqual(result.returncode, 0)
        self.assertIn('https://brew.sh', result.stderr)
        self.assertFalse(self.commands('brew'))
        self.assertFalse(self.commands('asdf'))

    def test_last_runtime_is_installed_without_a_final_newline(self):
        (self.bin / 'pi').symlink_to(self.bin / 'driver')
        self.assert_ok(self.setup_machine())
        versions = self.root / 'setup/.tool-versions'
        versions.write_text(versions.read_text().rstrip('\n'))
        self.calls.unlink()
        self.assert_ok(self.setup_machine())
        installs = [args[1:] for args in self.commands('asdf') if args[0] == 'install']
        self.assertEqual(installs, [line.split() for line in versions.read_text().splitlines()])

    def test_private_shell_configuration_is_optional(self):
        source = (ROOT / '.config/zsh/.zshrc').read_text()
        start = source.index('for secret in ')
        block = source[start:source.index('\ndone', start) + 5]
        command = ['/bin/zsh', '-f', '-c', block + '\nprint -r -- "${LOCAL_READY:-no}"']
        config = self.home / '.config/zsh'
        env = {**self.env, 'ZDOTDIR': str(config)}
        result = subprocess.run(command, env=env, check=True, capture_output=True, text=True)
        self.assertEqual(result.stdout.strip(), 'no')
        (config / 'secrets.d').mkdir(parents=True)
        (config / 'secrets.d/work.zsh').write_text('export LOCAL_READY=yes\n')
        result = subprocess.run(command, env=env, check=True, capture_output=True, text=True)
        self.assertEqual(result.stdout.strip(), 'yes')

    def test_brewfile_matches_the_selected_package_list(self):
        packages = {'brew': set(), 'cask': set()}
        for line in (ROOT / 'Brewfile').read_text().splitlines():
            if line.startswith(('brew ', 'cask ')):
                kind, name = line.split(maxsplit=1)
                packages[kind].add(json.loads(name))
        self.assertEqual(packages['brew'], {
            'asdf', 'neovim', 'ripgrep', 'eza', 'gh', 'stern', 'fzf', 'jq',
            'pkgconf', 'openssl@3', 'readline', 'sqlite', 'xz', 'zlib', 'zstd',
        })
        self.assertEqual(packages['cask'], {
            'rex-app', 'zen', 'firefox', 'spotify', 'obsidian', 'karabiner-elements',
            'discord', 'font-jetbrains-mono-nerd-font',
        })

    def test_brew_failure_stops_before_runtimes(self):
        result = self.setup_machine(BREW_STATUS='9')
        self.assertNotEqual(result.returncode, 0)
        self.assertFalse(self.commands('asdf'))
        self.assertNotIn('Setup complete', result.stdout)

    def test_runtime_failure_stops_before_pi(self):
        result = self.setup_machine(ASDF_STATUS='9')
        self.assertNotEqual(result.returncode, 0)
        self.assertFalse(self.commands('curl'))
        self.assertNotIn('Setup complete', result.stdout)

    def test_pi_is_installed_in_xdg_directory_when_missing(self):
        self.assert_ok(self.setup_machine())
        self.assertTrue((self.home / '.config/pi/agent/bin/pi').is_file())
        self.assertEqual(len(self.commands('curl')), 1)
        self.assertIn('https://pi.dev/install.sh', self.commands('curl')[0])
        self.assertEqual(self.commands('pi'), [['--version']])
        settings = json.loads((self.home / '.config/pi/agent/settings.json').read_text())
        self.assertEqual(settings, json.loads((ROOT / '.config/pi/agent/settings.example.json').read_text()))

    def test_private_pi_settings_are_not_overwritten(self):
        (self.bin / 'pi').symlink_to(self.bin / 'driver')
        settings = self.home / '.config/pi/agent/settings.json'
        settings.parent.mkdir(parents=True)
        private = {'defaultProvider': 'private-provider', 'defaultModel': 'private-model'}
        settings.write_text(json.dumps(private))
        self.assert_ok(self.setup_machine())
        self.assertEqual(json.loads(settings.read_text()), private)

    def test_private_pi_settings_link_is_not_replaced(self):
        (self.bin / 'pi').symlink_to(self.bin / 'driver')
        settings = self.home / '.config/pi/agent/settings.json'
        settings.parent.mkdir(parents=True)
        target = self.root / 'private-settings.json'
        settings.symlink_to(target)
        self.assert_ok(self.setup_machine())
        self.assertTrue(settings.is_symlink())
        self.assertFalse(target.exists())

    def test_failed_pi_download_does_not_report_success(self):
        result = self.setup_machine(CURL_STATUS='22')
        self.assertNotEqual(result.returncode, 0)
        self.assertFalse((self.home / '.config/pi/agent/bin/pi').exists())
        self.assertNotIn('Setup complete', result.stdout)


if __name__ == '__main__':
    unittest.main(verbosity=2)
